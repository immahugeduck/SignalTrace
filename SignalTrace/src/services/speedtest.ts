import { NativeEventEmitter, NativeModules } from 'react-native';
import { SPEED_PROGRESS_EVENT, speedTestModule } from '@/native/SignalTraceNative';
import { SpeedProgress } from '@/types';
import { beginSpeedTest, endSpeedTest } from '@/services/speedTestSuppression';

const DOWN_URL = 'https://speed.cloudflare.com/__down';
const UP_URL = 'https://speed.cloudflare.com/__up';

// React Native's Android networking (OkHttp) ships with NO connect/read/write timeouts,
// and fetch() gives no upload progress, so every request below runs through XMLHttpRequest
// with a native timeout, a stall watchdog, an absolute wall-clock cap, and real abort support.
const LATENCY_REQUEST_TIMEOUT_MS = 8_000;
const LATENCY_PHASE_CAP_MS = 30_000;
const TRANSFER_STALL_MS = 12_000; // no bytes moved for this long => stalled
const TRANSFER_REQUEST_CAP_MS = 45_000; // absolute cap for one download/upload request
const DOWNLOAD_PHASE_CAP_MS = 75_000;
const UPLOAD_PHASE_CAP_MS = 75_000;
const OVERALL_CAP_MS = 180_000;
const STALL_CHECK_MS = 1_000;

const INITIAL: SpeedProgress = {
  phase: 'idle',
  latencyMs: null,
  jitterMs: null,
  downloadMbps: null,
  uploadMbps: null,
  fraction: 0,
};

type FailureKind = 'aborted' | 'timeout' | 'stalled' | 'network' | 'http';

class SpeedTestFailure extends Error {
  kind: FailureKind;
  phase: 'latency' | 'download' | 'upload';
  /** Bytes actually transferred before the failure (from real progress events). */
  bytes: number;
  ms: number;

  constructor(
    kind: FailureKind,
    phase: 'latency' | 'download' | 'upload',
    message: string,
    bytes = 0,
    ms = 0,
  ) {
    super(message);
    this.name = 'SpeedTestFailure';
    this.kind = kind;
    this.phase = phase;
    this.bytes = bytes;
    this.ms = ms;
  }
}

interface TransferResult {
  /** Bytes actually sent or received, from real progress events / Content-Length. */
  bytes: number;
  /** Milliseconds from request start until completion. */
  ms: number;
  status: number;
}

interface TransferOptions {
  method: 'GET' | 'POST';
  url: string;
  phase: 'latency' | 'download' | 'upload';
  body?: string;
  signal?: AbortSignal;
  requestTimeoutMs: number;
  stallMs?: number;
  /** Called with cumulative bytes transferred so far for this request. */
  onBytes?: (loaded: number) => void;
}

function mbps(bytes: number, ms: number): number {
  if (ms <= 0 || bytes <= 0) {
    return 0;
  }
  return (bytes * 8) / (ms / 1000) / 1_000_000;
}

function headerValue(xhr: XMLHttpRequest, name: string): string | null {
  try {
    return xhr.getResponseHeader(name);
  } catch {
    return null;
  }
}


let transferCounter = 0;

/** Which transport ran the most recent transfer (for diagnostics in the UI/export). */
export function speedTestEngine(): 'native' | 'xhr' {
  return speedTestModule ? 'native' : 'xhr';
}

interface NativeRejection {
  code?: string;
  message?: string;
}

/**
 * Native transfer through SpeedTestModule (HttpURLConnection on a background thread,
 * 16 KB streaming buffer, real connect/read timeouts, Referer set natively, instant cancel).
 */
function nativeTransfer(opts: TransferOptions): Promise<TransferResult> {
  const native = speedTestModule!;
  return new Promise<TransferResult>((resolve, reject) => {
    if (opts.signal?.aborted) {
      reject(new SpeedTestFailure('aborted', opts.phase, 'Cancelled'));
      return;
    }
    transferCounter += 1;
    const id = `st-${Date.now()}-${transferCounter}`;
    const started = Date.now();
    let lastLoaded = 0;
    let settled = false;

    const emitter = new NativeEventEmitter(NativeModules.SignalTraceSpeedTest);
    const sub = emitter.addListener(SPEED_PROGRESS_EVENT, (payload: { id: string; loaded: number }) => {
      if (payload?.id === id && typeof payload.loaded === 'number' && payload.loaded > lastLoaded) {
        lastLoaded = payload.loaded;
        opts.onBytes?.(payload.loaded);
      }
    });

    const cleanup = () => {
      sub.remove();
      opts.signal?.removeEventListener('abort', onAbort);
    };
    const settle = (fn: () => void) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      fn();
    };
    function onAbort() {
      void native.cancel(id).catch(() => undefined);
      settle(() => reject(new SpeedTestFailure('aborted', opts.phase, 'Cancelled', lastLoaded, Date.now() - started)));
    }
    opts.signal?.addEventListener('abort', onAbort);

    const uploadBytes = opts.body != null ? opts.body.length : 0;
    native
      .runTransfer(
        id,
        opts.method,
        opts.url,
        uploadBytes,
        Math.min(opts.requestTimeoutMs, 15_000),
        opts.stallMs ?? Math.min(opts.requestTimeoutMs, 15_000),
        opts.requestTimeoutMs,
      )
      .then((result) => {
        settle(() =>
          resolve({
            bytes: opts.method === 'POST' ? uploadBytes || result.bytes : result.bytes,
            ms: result.ms > 0 ? result.ms : Date.now() - started,
            status: result.status,
          }),
        );
      })
      .catch((err: NativeRejection) => {
        const code = err?.code ?? '';
        const message = err?.message ?? 'Network request failed';
        const ms = Date.now() - started;
        settle(() => {
          if (code === 'CANCELLED') {
            reject(new SpeedTestFailure('aborted', opts.phase, 'Cancelled', lastLoaded, ms));
          } else if (code === 'TIMEOUT') {
            reject(new SpeedTestFailure('timeout', opts.phase, message, lastLoaded, ms));
          } else if (code === 'STALLED') {
            reject(new SpeedTestFailure('stalled', opts.phase, message, lastLoaded, ms));
          } else if (code.startsWith('HTTP_')) {
            reject(new SpeedTestFailure('http', opts.phase, `HTTP ${code.slice(5)}`, lastLoaded, ms));
          } else {
            reject(new SpeedTestFailure('network', opts.phase, message, lastLoaded, ms));
          }
        });
      });
  });
}

/** Native module when present in this build; XMLHttpRequest fallback otherwise. */
function transfer(opts: TransferOptions): Promise<TransferResult> {
  return speedTestModule ? nativeTransfer(opts) : xhrTransfer(opts);
}

/**
 * One real HTTP transfer over XMLHttpRequest. Resolves with the real byte count and duration.
 * Rejects with SpeedTestFailure on abort, native timeout, stall (no bytes moving), or network error.
 * The response body is never decoded into JS (no blob/base64/arrayBuffer round trip).
 */
function xhrTransfer(opts: TransferOptions): Promise<TransferResult> {
  return new Promise<TransferResult>((resolve, reject) => {
    if (opts.signal?.aborted) {
      reject(new SpeedTestFailure('aborted', opts.phase, 'Cancelled'));
      return;
    }

    const xhr = new XMLHttpRequest();
    const started = Date.now();
    let lastProgressAt = started;
    let lastLoaded = 0;
    let settled = false;
    let stallTimer: ReturnType<typeof setInterval> | null = null;
    let capTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (stallTimer) {
        clearInterval(stallTimer);
        stallTimer = null;
      }
      if (capTimer) {
        clearTimeout(capTimer);
        capTimer = null;
      }
      opts.signal?.removeEventListener('abort', onAbort);
    };

    const finish = (fn: () => void) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      fn();
    };

    const fail = (kind: FailureKind, message: string) => {
      finish(() => {
        try {
          xhr.abort();
        } catch {
          // ignore abort errors
        }
        reject(new SpeedTestFailure(kind, opts.phase, message, lastLoaded, Date.now() - started));
      });
    };

    function onAbort() {
      fail('aborted', 'Cancelled');
    }

    xhr.open(opts.method, opts.url, true);
    // Keep the binary payload out of the JS heap as a decoded string where possible.
    try {
      xhr.responseType = 'blob';
    } catch {
      // Fall back to the default text response; the body is not read either way.
    }
    xhr.timeout = opts.requestTimeoutMs;
    xhr.setRequestHeader('Cache-Control', 'no-store');
    // speed.cloudflare.com answers HTTP 403 for __down sizes from ~11 MB to ~19 MB unless the
    // request carries a Referer/Origin from speed.cloudflare.com (as the official web test does).
    xhr.setRequestHeader('Referer', 'https://speed.cloudflare.com/');
    xhr.setRequestHeader('Origin', 'https://speed.cloudflare.com');
    if (opts.body != null) {
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    }

    const noteProgress = (loaded: number) => {
      if (loaded > lastLoaded) {
        lastLoaded = loaded;
        lastProgressAt = Date.now();
        opts.onBytes?.(loaded);
      }
    };

    if (opts.method === 'GET') {
      xhr.onprogress = (event) => {
        const loaded = (event as ProgressEvent).loaded;
        if (typeof loaded === 'number') {
          noteProgress(loaded);
        }
      };
    } else {
      xhr.upload.onprogress = (event) => {
        const loaded = (event as ProgressEvent).loaded;
        if (typeof loaded === 'number') {
          noteProgress(loaded);
        }
      };
    }

    xhr.onload = () => {
      const ms = Date.now() - started;
      const status = xhr.status;
      if (status < 200 || status >= 300) {
        finish(() =>
          reject(
            new SpeedTestFailure('http', opts.phase, `HTTP ${status}`, lastLoaded, ms),
          ),
        );
        return;
      }
      let bytes = lastLoaded;
      if (opts.method === 'POST') {
        bytes = opts.body?.length ?? lastLoaded;
      } else {
        const len = Number(headerValue(xhr, 'Content-Length'));
        if (Number.isFinite(len) && len > bytes) {
          bytes = len;
        }
        if (bytes === 0) {
          const blobSize = (xhr.response as { size?: number } | null)?.size;
          if (typeof blobSize === 'number' && blobSize > 0) {
            bytes = blobSize;
          }
        }
      }
      finish(() => resolve({ bytes, ms, status }));
    };

    xhr.onerror = () => fail('network', 'Network request failed');
    xhr.ontimeout = () => fail('timeout', 'Request timed out');
    xhr.onabort = () => {
      // abort() triggered by our own fail()/cancel path is already settled.
      finish(() => reject(new SpeedTestFailure('aborted', opts.phase, 'Cancelled')));
    };

    opts.signal?.addEventListener('abort', onAbort);

    if (opts.stallMs) {
      const stallMs = opts.stallMs;
      stallTimer = setInterval(() => {
        if (Date.now() - lastProgressAt >= stallMs) {
          fail('stalled', 'No data transferred');
        }
      }, STALL_CHECK_MS);
    }
    capTimer = setTimeout(() => fail('timeout', 'Request timed out'), opts.requestTimeoutMs);

    try {
      xhr.send(opts.body ?? null);
    } catch (err) {
      fail('network', err instanceof Error ? err.message : 'Could not start request');
    }
  });
}

/** Runs an async phase under an absolute wall-clock cap. */
async function withPhaseCap<T>(
  phase: 'latency' | 'download' | 'upload',
  capMs: number,
  controller: AbortController,
  work: () => Promise<T>,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const cap = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new SpeedTestFailure('timeout', phase, `${phase} phase exceeded ${Math.round(capMs / 1000)} s`));
      controller.abort();
    }, capMs);
  });
  try {
    return await Promise.race([work(), cap]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

async function measureLatency(
  signal: AbortSignal,
): Promise<{ latency: number; jitter: number }> {
  const samples: number[] = [];
  for (let i = 0; i < 6; i++) {
    const result = await transfer({
      method: 'GET',
      url: `${DOWN_URL}?bytes=0&r=${Date.now()}-${i}`,
      phase: 'latency',
      signal,
      requestTimeoutMs: LATENCY_REQUEST_TIMEOUT_MS,
    });
    samples.push(result.ms);
  }
  const useful = samples.slice(1);
  const latency = Math.min(...useful);
  const avg = useful.reduce((a, b) => a + b, 0) / useful.length;
  const jitter = useful.reduce((a, b) => a + Math.abs(b - avg), 0) / useful.length;
  return { latency, jitter };
}

interface PhaseTotals {
  bytes: number;
  ms: number;
}

async function measureDownload(
  onProgress: (speedMbps: number, fraction: number) => void,
  signal: AbortSignal,
  totals: PhaseTotals,
): Promise<number> {
  // Warm-up request opens the connection (TLS + TCP slow start) and is not counted.
  await transfer({
    method: 'GET',
    url: `${DOWN_URL}?bytes=1000000&r=${Date.now()}-warm`,
    phase: 'download',
    signal,
    requestTimeoutMs: TRANSFER_REQUEST_CAP_MS,
    stallMs: TRANSFER_STALL_MS,
  });

  const sizes = [5_000_000, 10_000_000, 15_000_000, 25_000_000];
  for (let i = 0; i < sizes.length; i++) {
    const before = totals.bytes;
    const start = Date.now();
    const result = await transfer({
      method: 'GET',
      url: `${DOWN_URL}?bytes=${sizes[i]}&r=${Date.now()}-${i}`,
      phase: 'download',
      signal,
      requestTimeoutMs: TRANSFER_REQUEST_CAP_MS,
      stallMs: TRANSFER_STALL_MS,
      onBytes: (loaded) => {
        const elapsed = totals.ms + (Date.now() - start);
        onProgress(mbps(before + Math.min(loaded, sizes[i]), elapsed), (i + Math.min(1, loaded / sizes[i])) / sizes.length);
      },
    });
    totals.ms += Date.now() - start;
    totals.bytes += result.bytes;
    onProgress(mbps(totals.bytes, totals.ms), (i + 1) / sizes.length);
  }
  return mbps(totals.bytes, totals.ms);
}

let uploadPayload: string | null = null;

/** ASCII payload: in React Native a JS string body is sent as-is (1 byte per char for ASCII). */
function getUploadPayload(size: number): string {
  if (!uploadPayload || uploadPayload.length < size) {
    uploadPayload = 'x'.repeat(size);
  }
  return uploadPayload.length === size ? uploadPayload : uploadPayload.slice(0, size);
}

async function measureUpload(
  onProgress: (speedMbps: number, fraction: number) => void,
  signal: AbortSignal,
  totals: PhaseTotals,
): Promise<number> {
  const sizes = [1_000_000, 2_000_000, 4_000_000, 8_000_000];
  for (let i = 0; i < sizes.length; i++) {
    const before = totals.bytes;
    const start = Date.now();
    const result = await transfer({
      method: 'POST',
      url: UP_URL,
      phase: 'upload',
      body: getUploadPayload(sizes[i]),
      signal,
      requestTimeoutMs: TRANSFER_REQUEST_CAP_MS,
      stallMs: TRANSFER_STALL_MS,
      onBytes: (loaded) => {
        const elapsed = totals.ms + (Date.now() - start);
        onProgress(mbps(before + Math.min(loaded, sizes[i]), elapsed), (i + Math.min(1, loaded / sizes[i])) / sizes.length);
      },
    });
    totals.ms += Date.now() - start;
    totals.bytes += result.bytes;
    onProgress(mbps(totals.bytes, totals.ms), (i + 1) / sizes.length);
  }
  return mbps(totals.bytes, totals.ms);
}

function describeFailure(failure: SpeedTestFailure, partial: boolean): string {
  const phaseName =
    failure.phase === 'latency' ? 'Latency check' : failure.phase === 'download' ? 'Download test' : 'Upload test';
  let reason: string;
  switch (failure.kind) {
    case 'stalled':
      reason = `${phaseName} stalled: no data moved for ${TRANSFER_STALL_MS / 1000} seconds (${failure.message})`;
      break;
    case 'timeout':
      reason = `${phaseName} timed out`;
      break;
    case 'http':
      reason = `${phaseName} failed: the speed test server answered ${failure.message}`;
      break;
    default:
      reason = `${phaseName} failed: ${failure.message && failure.message !== 'Network request failed' ? failure.message : 'network request failed'}`;
  }
  return partial
    ? `${reason}. The results measured before that are shown below. Check your connection and try again.`
    : `${reason}. Check your connection and try again.`;
}

export async function runSpeedTest(
  onProgress: (p: SpeedProgress) => void,
  externalSignal?: AbortSignal,
): Promise<SpeedProgress> {
  // Suppress traffic-anomaly alerts while SignalTrace's own speed test moves bytes,
  // and for a short cooldown afterwards (covers native and XHR engines alike).
  beginSpeedTest();
  try {
    return await runSpeedTestInner(onProgress, externalSignal);
  } finally {
    endSpeedTest();
  }
}

async function runSpeedTestInner(
  onProgress: (p: SpeedProgress) => void,
  externalSignal?: AbortSignal,
): Promise<SpeedProgress> {
  let state: SpeedProgress = { ...INITIAL };
  const push = (patch: Partial<SpeedProgress>) => {
    state = { ...state, ...patch };
    onProgress(state);
  };

  // Internal controller lets phase caps cancel the in-flight request too.
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  externalSignal?.addEventListener('abort', onExternalAbort);
  if (externalSignal?.aborted) {
    controller.abort();
  }
  const signal = controller.signal;

  let overallTimer: ReturnType<typeof setTimeout> | null = null;
  let overallHit = false;
  overallTimer = setTimeout(() => {
    overallHit = true;
    controller.abort();
  }, OVERALL_CAP_MS);

  const downTotals: PhaseTotals = { bytes: 0, ms: 0 };
  const upTotals: PhaseTotals = { bytes: 0, ms: 0 };
  let currentPhase: 'latency' | 'download' | 'upload' = 'latency';

  try {
    push({ phase: 'latency', fraction: 0 });
    const { latency, jitter } = await withPhaseCap('latency', LATENCY_PHASE_CAP_MS, controller, () =>
      measureLatency(signal),
    );
    push({ latencyMs: Math.round(latency), jitterMs: Math.round(jitter), fraction: 1 });

    currentPhase = 'download';
    push({ phase: 'download', fraction: 0 });
    const down = await withPhaseCap('download', DOWNLOAD_PHASE_CAP_MS, controller, () =>
      measureDownload((m, f) => push({ downloadMbps: m, fraction: f }), signal, downTotals),
    );
    push({ downloadMbps: down, fraction: 1 });

    currentPhase = 'upload';
    push({ phase: 'upload', fraction: 0 });
    const up = await withPhaseCap('upload', UPLOAD_PHASE_CAP_MS, controller, () =>
      measureUpload((m, f) => push({ uploadMbps: m, fraction: f }), signal, upTotals),
    );
    push({ uploadMbps: up, fraction: 1 });

    push({ phase: 'done', fraction: 1 });
    return state;
  } catch (err) {
    const cancelled = externalSignal?.aborted === true && !overallHit;
    if (cancelled) {
      push({ phase: 'idle', fraction: 0, error: undefined });
      return state;
    }

    let failure: SpeedTestFailure;
    if (err instanceof SpeedTestFailure && !(overallHit && err.kind === 'aborted')) {
      failure = err;
    } else if (overallHit) {
      failure = new SpeedTestFailure('timeout', currentPhase, 'Speed test exceeded its time limit');
    } else if (err instanceof SpeedTestFailure && err.kind === 'aborted') {
      // Aborted by a phase wall-clock cap, not by the user.
      failure = new SpeedTestFailure('timeout', err.phase, 'Phase timed out', err.bytes, err.ms);
    } else {
      failure = new SpeedTestFailure('network', currentPhase, err instanceof Error ? err.message : 'failed');
    }

    const patch: Partial<SpeedProgress> = { phase: 'error' };
    // Keep real partial measurements from the phase that failed, when enough data moved.
    if (failure.phase === 'download' && state.downloadMbps == null) {
      const bytes = downTotals.bytes + failure.bytes;
      const ms = downTotals.ms + failure.ms;
      if (bytes >= 250_000 && ms > 0) {
        patch.downloadMbps = mbps(bytes, ms);
      }
    }
    if (failure.phase === 'upload') {
      const bytes = upTotals.bytes + failure.bytes;
      const ms = upTotals.ms + failure.ms;
      if (bytes >= 250_000 && ms > 0) {
        patch.uploadMbps = mbps(bytes, ms);
      }
    }
    const partial =
      state.latencyMs != null || state.downloadMbps != null || patch.downloadMbps != null || patch.uploadMbps != null;
    patch.error = overallHit
      ? `Speed test stopped after ${OVERALL_CAP_MS / 1000} seconds.${partial ? ' The results measured before that are shown below.' : ''} Check your connection and try again.`
      : describeFailure(failure, partial);
    push(patch);
    return state;
  } finally {
    if (overallTimer) {
      clearTimeout(overallTimer);
    }
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

export function emptySpeedProgress(): SpeedProgress {
  return { ...INITIAL };
}

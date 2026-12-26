/**
 * Shared suppression state so SignalTrace's own in-app speed test does not trip the
 * traffic anomaly detector ("High sustained upload rate", "Outbound-heavy traffic", ...).
 *
 * While a speed test runs, and for a short trailing cooldown afterwards (so the next
 * 3-second TrafficStats delta can't still contain speed-test bytes), the traffic monitor
 * skips anomaly detection. When the cooldown ends, the monitor is told once to refresh
 * its previous byte-counter sample so the first post-test delta starts clean.
 */

export const SPEED_TEST_COOLDOWN_MS = 10_000;

let activeRuns = 0;
let cooldownUntil = 0;
let baselineResetPending = false;

/** Call when an in-app speed test starts. Supports overlapping/restarted runs via a counter. */
export function beginSpeedTest(): void {
  activeRuns += 1;
  // A new run supersedes any pending cooldown.
  cooldownUntil = 0;
}

/** Call when an in-app speed test finishes, errors, or is cancelled. Starts the cooldown. */
export function endSpeedTest(now: number = Date.now()): void {
  if (activeRuns === 0) {
    return;
  }
  activeRuns -= 1;
  if (activeRuns === 0) {
    cooldownUntil = now + SPEED_TEST_COOLDOWN_MS;
    baselineResetPending = true;
  }
}

/** Convenience setter: true marks a run started, false marks a run ended. */
export function setSpeedTestActive(active: boolean, now: number = Date.now()): void {
  if (active) {
    beginSpeedTest();
  } else {
    endSpeedTest(now);
  }
}

/** True while a speed test is running or within the trailing cooldown window. */
export function isTrafficSuppressed(now: number = Date.now()): boolean {
  return activeRuns > 0 || now < cooldownUntil;
}

export function isSpeedTestRunning(): boolean {
  return activeRuns > 0;
}

/**
 * Returns true exactly once after the cooldown has ended, telling the traffic monitor to
 * drop its previous byte-counter sample (and app-attribution window start) so the next
 * delta never includes bytes transferred by the speed test.
 */
export function consumeBaselineReset(now: number = Date.now()): boolean {
  if (!baselineResetPending || activeRuns > 0 || now < cooldownUntil) {
    return false;
  }
  baselineResetPending = false;
  cooldownUntil = 0;
  return true;
}

/** Test helper: resets all suppression state. */
export function resetSpeedTestSuppressionForTests(): void {
  activeRuns = 0;
  cooldownUntil = 0;
  baselineResetPending = false;
}

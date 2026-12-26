const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('/workspace/signaltrace-daplug/SignalTrace/node_modules/.cache/st-test/src/services/speedTestSuppression.js');
const { detectDeviceAnomalies } = require('/workspace/signaltrace-daplug/SignalTrace/node_modules/.cache/st-test/src/services/anomalyDetector.js');
const { computeTrafficSnapshot } = require('/workspace/signaltrace-daplug/SignalTrace/node_modules/.cache/st-test/src/services/trafficMonitor.js');
const K = require('/workspace/signaltrace-daplug/SignalTrace/node_modules/.cache/st-test/src/services/apiKeys.js');
const { buildExportText } = require('/workspace/signaltrace-daplug/SignalTrace/node_modules/.cache/st-test/src/services/exportLog.js');
const { __storage } = require('./rn-mock.cjs');

test('suppression: idle, active during run, cooldown after end, reset once', () => {
  S.resetSpeedTestSuppressionForTests();
  const t0 = 1000000;
  assert.equal(S.isTrafficSuppressed(t0), false);
  assert.equal(S.consumeBaselineReset(t0), false);
  S.setSpeedTestActive(true);
  assert.equal(S.isTrafficSuppressed(t0), true);
  S.endSpeedTest(t0);
  assert.equal(S.isTrafficSuppressed(t0 + 1), true);
  assert.equal(S.isTrafficSuppressed(t0 + S.SPEED_TEST_COOLDOWN_MS - 1), true);
  assert.equal(S.consumeBaselineReset(t0 + 5000), false);
  assert.equal(S.isTrafficSuppressed(t0 + S.SPEED_TEST_COOLDOWN_MS), false);
  assert.equal(S.consumeBaselineReset(t0 + S.SPEED_TEST_COOLDOWN_MS), true);
  assert.equal(S.consumeBaselineReset(t0 + S.SPEED_TEST_COOLDOWN_MS + 1), false);
});

test('suppression: overlapping runs and restart during cooldown stay suppressed', () => {
  S.resetSpeedTestSuppressionForTests();
  const t0 = 5000000;
  S.beginSpeedTest();
  S.beginSpeedTest();
  S.endSpeedTest(t0);
  assert.equal(S.isTrafficSuppressed(t0 + 60000), true);
  S.endSpeedTest(t0);
  S.beginSpeedTest();
  assert.equal(S.isTrafficSuppressed(t0 + 60000), true);
  assert.equal(S.consumeBaselineReset(t0 + 60000), false);
  S.endSpeedTest(t0 + 60000);
  assert.equal(S.isTrafficSuppressed(t0 + 60000 + S.SPEED_TEST_COOLDOWN_MS), false);
  assert.equal(S.consumeBaselineReset(t0 + 60000 + S.SPEED_TEST_COOLDOWN_MS), true);
  S.endSpeedTest(t0);
  assert.equal(S.isTrafficSuppressed(t0 + 999999), false);
});

test('speed-test upload flagged normally, suppressed during test and cooldown, detected after', () => {
  S.resetSpeedTestSuppressionForTests();
  const prev = { rxBytes: 1000000, txBytes: 1000000, timestamp: 0 };
  const cur = { rxBytes: 1045000, txBytes: 1000000 + 2100000, timestamp: 3000 };
  const snap = computeTrafficSnapshot(prev, cur, { rx: prev.rxBytes, tx: prev.txBytes });
  const found = detectDeviceAnomalies(snap).map((a) => a.title);
  assert.ok(found.includes('High sustained upload rate'));
  assert.ok(found.includes('Outbound-heavy traffic'));
  const t0 = 9000000;
  S.beginSpeedTest();
  assert.equal((S.isTrafficSuppressed(t0) ? [] : detectDeviceAnomalies(snap)).length, 0);
  S.endSpeedTest(t0);
  assert.equal((S.isTrafficSuppressed(t0 + 3000) ? [] : detectDeviceAnomalies(snap)).length, 0);
  const after = S.isTrafficSuppressed(t0 + S.SPEED_TEST_COOLDOWN_MS) ? [] : detectDeviceAnomalies(snap);
  assert.equal(after.length, found.length);
});

test('baseline reset: first post-cooldown delta excludes speed-test bytes', () => {
  S.resetSpeedTestSuppressionForTests();
  const t0 = 20000000;
  S.beginSpeedTest();
  S.endSpeedTest(t0);
  const atEnd = { rxBytes: 210000, txBytes: 6010000, timestamp: t0 + S.SPEED_TEST_COOLDOWN_MS };
  assert.equal(S.consumeBaselineReset(atEnd.timestamp), true);
  const next = { rxBytes: 260000, txBytes: 6030000, timestamp: atEnd.timestamp + 3000 };
  const snap = computeTrafficSnapshot(atEnd, next, { rx: 0, tx: 0 });
  assert.equal(snap.txDeltaBytes, 20000);
  assert.equal(detectDeviceAnomalies(snap).length, 0);
  // Without the reset, a delta spanning the test would have been flagged.
  const stale = computeTrafficSnapshot({ rxBytes: 0, txBytes: 0, timestamp: t0 - 3000 }, next, { rx: 0, tx: 0 });
  assert.ok(detectDeviceAnomalies(stale).length > 0);
});

test('api keys: resolution prefers on-device key, falls back to build-time key', () => {
  assert.equal(K.resolveApiKey('local', 'build'), 'local');
  assert.equal(K.resolveApiKey('  ', 'build'), 'build');
  assert.equal(K.resolveApiKey('', ''), '');
  assert.equal(K.resolveApiKey(undefined, undefined), '');
});

test('api keys: saved locally, resolved at runtime, cleared, never exported', async () => {
  const store = K.useApiKeyStore.getState();
  await store.load();
  assert.equal(await K.getOpenCellIdApiKey(), '');
  assert.equal(K.keySource('opencellid', K.useApiKeyStore.getState().saved), 'none');

  await store.saveKey('opencellid', '  ocid-test-value-123  ');
  await store.saveKey('wigle', 'AID123:token456');
  assert.equal(await K.getOpenCellIdApiKey(), 'ocid-test-value-123');
  assert.equal(await K.getWigleApiToken(), 'AID123:token456');
  assert.equal(K.keySource('wigle', K.useApiKeyStore.getState().saved), 'device');
  assert.equal(K.hasAnyTowerApiKey(K.useApiKeyStore.getState().saved), true);
  assert.equal(__storage.get('signaltrace.apiKey.opencellid.v1'), 'ocid-test-value-123');

  const exported = buildExportText({
    events: [],
    baseline: { knownTowers: 0, groups: 0, totalReadings: 0 },
    anomalies: [],
    findings: [],
  });
  assert.ok(!exported.includes('ocid-test-value-123'));
  assert.ok(!exported.includes('token456'));

  await store.clearKey('opencellid');
  assert.equal(await K.getOpenCellIdApiKey(), '');
  assert.equal(__storage.has('signaltrace.apiKey.opencellid.v1'), false);
  await store.clearKey('wigle');
  assert.equal(K.hasAnyTowerApiKey(K.useApiKeyStore.getState().saved), false);
});

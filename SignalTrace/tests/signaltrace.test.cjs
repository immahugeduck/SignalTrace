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

const M = require('/workspace/signaltrace-daplug/SignalTrace/node_modules/.cache/st-test/src/services/towerMapData.js');
const H = require('/workspace/signaltrace-daplug/SignalTrace/node_modules/.cache/st-test/src/services/towerMapHtml.js');

test('mapbox token: accepts public pk., rejects secret sk. and junk', async () => {
  assert.equal(K.validateMapboxPublicToken('pk.eyJ1IjoiYWJjIn0.signature123').ok, true);
  const sk = K.validateMapboxPublicToken('  sk.eyJ1IjoiYWJjIn0.secretsecret ');
  assert.equal(sk.ok, false);
  assert.equal(sk.error, 'Use a public `pk.` token, not a secret `sk.` token.');
  assert.equal(K.validateMapboxPublicToken('SK.abcdef').ok, false);
  assert.equal(K.validateMapboxPublicToken('hello').ok, false);
  assert.equal(K.validateMapboxPublicToken('pk.<script>alert(1)</script>').ok, false);
  assert.equal(K.validateMapboxPublicToken('').ok, false);

  const store = K.useApiKeyStore.getState();
  await assert.rejects(() => store.saveKey('mapbox', 'sk.eyJ1IjoiYWJjIn0.secretsecret'), /not a secret/);
  assert.equal(__storage.has('signaltrace.apiKey.mapbox.v1'), false);
  await store.saveKey('mapbox', 'pk.eyJ1IjoiYWJjIn0.signature123');
  assert.equal(await K.getMapboxPublicToken(), 'pk.eyJ1IjoiYWJjIn0.signature123');
  assert.equal(K.keySource('mapbox', K.useApiKeyStore.getState().saved), 'device');

  const exported = buildExportText({ events: [], baseline: { knownTowers: 0, groups: 0, totalReadings: 0 }, anomalies: [], findings: [] });
  assert.ok(!exported.includes('pk.eyJ1IjoiYWJjIn0.signature123'));
  assert.ok(!exported.toLowerCase().includes('mapbox'));
  await store.clearKey('mapbox');
  assert.equal(await K.getMapboxPublicToken(), '');
});

function snap(reading, tower, ghost = false) {
  return {
    reading,
    tower,
    towerLookupStatus: tower ? 'resolved' : 'not_configured',
    ghostAssessment: { score: ghost ? 80 : 0, isLikelyGhost: ghost, reasons: [] },
  };
}

test('tower map model: plots only real coordinates and classifies towers', () => {
  const t = 1000;
  const towerA = { cid: 135582231, mcc: 311, mnc: 480, latitude: 39.64, longitude: -86.86, source: 'OpenCellID', firstSeenAt: t, lastSeenAt: t, confidence: 1, rangeMeters: 1500 };
  const towerB = { cid: 58669058, mcc: 311, mnc: 480, latitude: 39.66, longitude: -86.84, source: 'WiGLE', firstSeenAt: t, lastSeenAt: t, confidence: 1 };
  const towerC = { cid: 135582236, mcc: 311, mnc: 480, latitude: 39.641, longitude: -86.861, source: 'OpenCellID', firstSeenAt: t, lastSeenAt: t, confidence: 1 };
  const snapshots = [
    snap({ timestamp: t, radioType: 'LTE', registered: true, mcc: 311, mnc: 480, tac: 1, cid: 135582231, rsrp: -110 }, towerA),
    snap({ timestamp: t + 1, radioType: 'LTE', registered: false, mcc: 311, mnc: 480, tac: 1, cid: 58669058 }, towerB),
    snap({ timestamp: t + 2, radioType: 'LTE', registered: false, mcc: 311, mnc: 480, tac: 1, cid: 135582236 }, towerC, true),
    // No coordinates -> not plotted, never invented.
    snap({ timestamp: t + 3, radioType: 'LTE', registered: false, mcc: 311, mnc: 480, tac: 1, cid: 999 }, undefined),
    // Later reading of serving cell without lookup keeps earlier real coordinates.
    snap({ timestamp: t + 4, radioType: 'LTE', registered: true, mcc: 311, mnc: 480, tac: 1, cid: 135582231, rsrp: -112 }, undefined),
  ];
  const baselineTowers = [{ key: 'k', mcc: 311, mnc: 480, area: 'lac:1', cid: 135582231, firstSeenAt: t, lastSeenAt: t, seenCount: 5 }];
  const events = [{ id: 'e1', timestamp: t, kind: 'new_tower', severity: 'warning', title: 'x', detail: 'y', cell: { cid: 58669058, mcc: 311, mnc: 480 } }];
  const model = M.buildTowerMapModel({ snapshots, baselineTowers, events, user: { latitude: 39.65, longitude: -86.85 } });
  assert.equal(model.features.length, 3);
  assert.equal(model.unresolvedCells, 1);
  const byCid = Object.fromEntries(model.features.map((f) => [f.cid, f]));
  assert.equal(byCid[135582231].serving, true);
  assert.equal(byCid[135582231].status, 'trusted');
  assert.equal(byCid[135582231].enodeb, Math.floor(135582231 / 256));
  assert.equal(byCid[135582231].sector, 135582231 % 256);
  assert.equal(byCid[135582231].canTrust, false);
  assert.equal(byCid[58669058].status, 'unfamiliar');
  assert.equal(byCid[58669058].source, 'WiGLE');
  assert.equal(byCid[58669058].canTrust, true);
  assert.equal(byCid[135582236].status, 'ghost');
  assert.ok(byCid[135582231].distanceMeters > 0);
  assert.equal(model.features[model.features.length - 1].cid, 135582231);

  const empty = M.buildTowerMapModel({ snapshots: [snapshots[3]], baselineTowers, events, user: null });
  assert.equal(empty.features.length, 0);
  assert.equal(empty.user, null);
});

test('tower map html: keyless by default, ignores non-pk tokens, bundles leaflet', () => {
  const free = H.buildTowerMapHtml({ mapboxToken: null, style: 'dark' });
  assert.ok(free.includes('Canvas/World_Dark_Gray_Base'));
  assert.ok(!free.includes('basemaps.cartocdn.com'));
  assert.ok(free.includes('tile.openstreetmap.org'));
  assert.ok(free.includes('Leaflet 1.9.4') || free.includes('leaflet'));
  assert.ok(free.includes('"mapboxToken":null'));
  assert.ok(free.includes('#8CFF40'));
  const secret = H.buildTowerMapHtml({ mapboxToken: 'sk.eyJ1IjoiYWJjIn0.secretsecret', style: 'satellite' });
  assert.ok(!secret.includes('secretsecret'));
  assert.ok(secret.includes('"mapboxToken":null'));
  const pk = H.buildTowerMapHtml({ mapboxToken: 'pk.eyJ1IjoiYWJjIn0.signature123', style: 'satellite' });
  assert.ok(pk.includes('api.mapbox.com/styles/v1/mapbox/'));
  assert.ok(pk.includes('"style":"satellite"'));
});

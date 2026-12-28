// Regression tests for false alarms. Cell IDs and TACs here are made up on purpose:
// never commit real ones, they reveal where the phone was.
const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('@/services/towerBaseline');
const { assessGhostTower } = require('@/services/ghostDetector');
const { buildNetworkFindings } = require('@/services/networkAssessment');
const { __storage } = require('./rn-mock.cjs');

const SITE = 400000;
const cid = (site, sector) => (SITE + site) * 256 + sector;
const lte = (c, tac, extra = {}) => ({
  timestamp: Date.now(), radioType: 'LTE', registered: true, mcc: 1, mnc: 1, tac, cid: c, rsrp: -95, ...extra,
});
const AREA = 'geo:0.0,0.0';
const SEEN_KEY = 'signaltrace.backgroundSeen.v1';

async function matureBaseline() {
  await B.resetBaseline();
  __storage.clear();
  for (let i = 0; i < 6; i++) {
    await B.assessAndRecordBaseline(lte(cid(1, 1), 100), AREA);
    await B.assessAndRecordBaseline(lte(cid(2, 1), 100), AREA);
  }
}

test('ghost score: serving signal is not compared with a neighbor cell', () => {
  const now = Date.now();
  const history = [
    lte(cid(1, 1), 100, { timestamp: now - 5000, rsrp: -85 }),
    { timestamp: now - 5000, radioType: 'LTE', registered: false, pci: 7, rsrp: -120 },
  ];
  const r = assessGhostTower(lte(cid(1, 1), 100, { timestamp: now, rsrp: -86 }), history, undefined, 'not_found');
  assert.ok(!r.reasons.some((x) => x.includes('too abruptly')), r.reasons.join(' | '));
  assert.equal(r.isLikelyGhost, false);
});

test('ghost score: a real jump on the same cell is still flagged', () => {
  const now = Date.now();
  const r = assessGhostTower(
    lte(cid(1, 1), 100, { timestamp: now, rsrp: -60 }),
    [lte(cid(1, 1), 100, { timestamp: now - 5000, rsrp: -110 })],
  );
  assert.ok(r.reasons.some((x) => x.includes('too abruptly')));
});

test('ghost score: hopping sectors of one site is not churn, four sites is', () => {
  const now = Date.now();
  const hop = (pairs) => pairs.map(([s, n], i) => lte(cid(s, n), 100, { timestamp: now - 1000 * (i + 1) }));
  const same = assessGhostTower(lte(cid(1, 1), 100, { timestamp: now }), hop([[1, 2], [1, 3], [1, 4], [1, 5]]));
  assert.ok(!same.reasons.some((x) => x.includes('churn')));
  const many = assessGhostTower(lte(cid(1, 1), 100, { timestamp: now }), hop([[2, 1], [3, 1], [4, 1]]));
  assert.ok(many.reasons.some((x) => x.includes('churn')));
});

test('LAC/TAC: a known cell reporting its usual TAC is not a mismatch in another area', async () => {
  await matureBaseline();
  await B.assessAndRecordBaseline(lte(cid(9, 1), 200), 'geo:1.0,1.0');
  const r = await B.assessAndRecordBaseline(lte(cid(9, 1), 200), AREA);
  assert.equal(r.lacMismatch, false, r.reasons.join(' | '));
});

test('LAC/TAC: a known cell that changes its TAC is flagged', async () => {
  await matureBaseline();
  const r = await B.assessAndRecordBaseline(lte(cid(1, 1), 999), AREA);
  assert.equal(r.lacMismatch, true);
});

test('new cell: new sector on a known site is info, new site is a warning', async () => {
  await matureBaseline();
  const sector = await B.assessAndRecordBaseline(lte(cid(1, 2), 100), AREA);
  assert.equal(sector.newTower, true);
  assert.equal(sector.newTowerSeverity, 'info');
  const odd = await B.assessAndRecordBaseline(lte(cid(1, 3), 555), AREA);
  assert.equal(odd.newTowerSeverity, 'warning', 'known site with an unexpected TAC stays a warning');
  const site = await B.assessAndRecordBaseline(lte(cid(50, 1), 100), AREA);
  assert.equal(site.newTowerSeverity, 'warning');
});

test('new cell: one already logged by Background Watch is not "never-before-seen"', async () => {
  await matureBaseline();
  __storage.set(SEEN_KEY, JSON.stringify({ [`1|1|${cid(60, 1)}`]: { area: 100, first: 1, last: 2 } }));
  const r = await B.assessAndRecordBaseline(lte(cid(60, 1), 100), AREA);
  assert.equal(r.newTower, false);
  await B.resetBaseline();
  assert.equal(__storage.has(SEEN_KEY), false, 'Reset Baseline also clears background history');
});

test('event log: merged background events are ordered by time', async () => {
  await B.clearDetectionEvents();
  await B.appendDetectionEvents([B.makeEvent('new_tower', 'warning', 'app open', '', 3000)]);
  const all = await B.appendDetectionEvents([
    B.makeEvent('new_tower', 'warning', 'bg', '', 2000), B.makeEvent('new_tower', 'warning', 'bg', '', 1000),
  ]);
  assert.deepEqual(all.map((e) => e.timestamp), [3000, 2000, 1000]);
});

test('event log: new-tower noise cannot push out a critical downgrade', async () => {
  await B.clearDetectionEvents();
  await B.appendDetectionEvents([B.makeEvent('downgrade', 'critical', 'Downgrade to 2G', '', 1)]);
  const all = await B.appendDetectionEvents(
    Array.from({ length: 250 }, (_, i) => B.makeEvent('new_tower', 'warning', 't', '', 1000 + i)),
  );
  assert.equal(all.length, 200);
  assert.ok(all.some((e) => e.kind === 'downgrade'));
});

test('network: high jitter is reported even when latency is good', () => {
  const net = { type: 'cellular', isConnected: true, isVpn: true };
  const f = buildNetworkFindings(net, null, { latencyMs: 40, jitterMs: 77 }).find((x) => x.id === 'latency');
  assert.equal(f.level, 'caution');
  assert.match(f.detail, /jitter/i);
});

const test = require('node:test');
const assert = require('node:assert/strict');

const never = () => new Promise(() => {});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const settledWithin = (p, ms) => Promise.race([p.then(() => true), wait(ms).then(() => false)]);

test('scan: a slow ping does not hold up the scan result', async () => {
  const realFetch = global.fetch;
  global.fetch = never;
  try {
    const { monitorServingCell } = require('@/services/detectionMonitor');
    const r = { timestamp: Date.now(), radioType: 'LTE', registered: true, cid: 256, rsrp: -90 };
    assert.equal(await settledWithin(monitorServingCell([r]), 300), true);
  } finally {
    global.fetch = realFetch;
  }
});

test('scan: a slow tower lookup gives up waiting, then is used once it lands', async () => {
  const { withLookupBudget } = require('@/services/towerResolver');
  let finish;
  const lookup = new Promise((r) => { finish = r; });
  assert.equal((await withLookupBudget(lookup, 50)).status, 'error');
  finish({ status: 'not_found' });
  assert.equal((await withLookupBudget(lookup, 50)).status, 'not_found');
});

test('bluetooth: a burst of advertisements causes a few screen updates, not hundreds', async () => {
  const rn = require('./rn-mock.cjs');
  const { useBleStore } = require('@/store/useBleStore');
  await useBleStore.getState().startScan();
  let updates = 0;
  const off = useBleStore.subscribe(() => { updates += 1; });
  for (let i = 0; i < 300; i++) {
    rn.__emit('SignalTraceBleDevice', { address: `dev-${i % 30}`, rssi: -60 - (i % 20), timestamp: Date.now() });
  }
  await wait(600);
  off();
  const { devices } = useBleStore.getState();
  await useBleStore.getState().stopScan();
  assert.equal(devices.length, 30);
  assert.equal(devices[0].history.length, 10, 'no reading is lost');
  assert.ok(updates <= 5, `store updated ${updates} times`);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { watchConnection } from '../src/connection.ts';

test('connection monitor distinguishes offline and server errors, ignores stale checks and cleans up', async t => {
  let monitor;
  t.after(() => monitor?.dispose());
  const browser = Object.assign(new EventTarget(), { setTimeout, clearTimeout });
  const page = Object.assign(new EventTarget(), { hidden: false });
  const network = { onLine: false };
  const fetch = t.mock.fn(async () => ({ ok: false }));
  for (const [key, value] of Object.entries({ window: browser, document: page, navigator: network, fetch })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => original ? Object.defineProperty(globalThis, key, original) : delete globalThis[key]);
  }
  const states = [];
  monitor = watchConnection(state => states.push(state));

  assert.deepEqual(states, ['offline']);
  assert.equal(fetch.mock.callCount(), 0);
  network.onLine = true;
  browser.dispatchEvent(new Event('online'));
  await Promise.resolve();
  assert.deepEqual(states.slice(-2), ['checking', 'unreachable']);
  fetch.mock.mockImplementation(async () => ({ ok: true }));
  await monitor.check();
  assert.equal(states.at(-1), 'online');
  browser.dispatchEvent(new Event('stadium:network-error'));
  network.onLine = false;
  browser.dispatchEvent(new Event('offline'));
  await Promise.resolve();
  assert.equal(states.at(-1), 'offline');
  network.onLine = true;
  page.hidden = true;
  page.dispatchEvent(new Event('visibilitychange'));
  assert.equal(fetch.mock.callCount(), 3);
  page.hidden = false;
  page.dispatchEvent(new Event('visibilitychange'));
  await Promise.resolve();
  assert.equal(states.at(-1), 'online');
  monitor.dispose();
  browser.dispatchEvent(new Event('online'));
  assert.equal(fetch.mock.callCount(), 4);
  assert.ok(fetch.mock.calls.every(call => call.arguments[0] === '/healthz'));
});


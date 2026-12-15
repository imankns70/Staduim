import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import { verifyTelegramUser } from '../server/telegramAuth.js';
import { createStadiumServer } from '../server/http.js';

const token = 'sample-token';
const user = { id: 21, first_name: 'آزمایشی' };

function signedInitData(authDate, userInfo = user) {
  const signed = `auth_date=${authDate}\nuser=${JSON.stringify(userInfo)}`;
  const secret = createHmac('sha256', 'WebAppData').update(token).digest();
  const hash = createHmac('sha256', secret).update(signed).digest('hex');
  return new URLSearchParams({ user: JSON.stringify(userInfo), hash, auth_date: authDate });
}

test('hosted authentication binds the Telegram user and rejects stale or ambiguous init data', () => {
  const now = 1765886400000;
  const seconds = now / 1000;
  const fields = signedInitData(seconds);
  assert.deepEqual(verifyTelegramUser(fields.toString(), token, now), user);
  assert.equal(verifyTelegramUser(fields.toString(), 'different-token', now), null);
  assert.equal(verifyTelegramUser(signedInitData(seconds - 86401).toString(), token, now), null);
  assert.equal(verifyTelegramUser(signedInitData(seconds + 61).toString(), token, now), null);
  fields.append('user', JSON.stringify({ id: 22 }));
  assert.equal(verifyTelegramUser(fields.toString(), token, now), null);
});

test('hosted API gates reads and writes, preserves receipts and isolates Telegram accounts', async t => {
  const nativeFetch = globalThis.fetch;
  const previous = process.env.NEON_APP_DATABASE_URL;
  process.env.NEON_APP_DATABASE_URL = 'postgresql://sample:sample@example.neon.tech/stadium';
  const probes = new Map();
  t.after(() => {
    globalThis.fetch = nativeFetch;
    if (previous === undefined) delete process.env.NEON_APP_DATABASE_URL;
    else process.env.NEON_APP_DATABASE_URL = previous;
  });

  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://example.neon.tech/sql');
    const body = JSON.parse(options.body);
    if (body.query === 'SELECT 1 AS ready') return Response.json({ rows: [{}], fields: [] });
    const [id, createdAt] = body.params;
    if (body.query.includes('INSERT INTO connection_probes')) {
      if (!probes.has(id)) probes.set(id, createdAt);
      return Response.json({ rows: [], fields: [] });
    }
    assert.match(body.query, /SELECT created_at/);
    return Response.json({ rows: probes.has(id) ? [{ createdAt: probes.get(id) }] : [],
      fields: [{ name: 'createdAt', dataTypeID: 20 }] });
  };

  const server = createStadiumServer({ botToken: token });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (endpoint, data) => nativeFetch(`${base}/api/${endpoint}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Telegram-Init-Data': data ?? '' },
    body: JSON.stringify({ userId: 99 }),
  });
  const now = Math.floor(Date.now() / 1000);
  const signed = signedInitData(now).toString();
  const other = signedInitData(now, { id: 22 }).toString();

  assert.equal((await nativeFetch(`${base}/readyz`)).status, 200);
  assert.equal((await post('writeProbe')).status, 401);
  assert.equal(probes.size, 0);
  assert.equal((await post('../telegram/webhook', signed)).status, 401);
  const first = await (await post('writeProbe', signed)).json();
  assert.equal(first.userId, 21);
  assert.ok(first.record.createdAt > 0);
  assert.deepEqual(await (await post('writeProbe', signed)).json(), first);
  assert.deepEqual(await (await post('readProbe', other)).json(), { userId: 22, record: null });
});

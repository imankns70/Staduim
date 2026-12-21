import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { openPhaseOneSqlite } from '../scripts/localSqlite.js';
import { setDatabase } from '../scripts/localEndpointSdk.js';
import { createPosterService } from '../server/posterService.js';
import { posterSvg, renderPoster } from '../server/posters.js';
import { boards, publicTable, renderPublication } from '../tgcloud/lib/publication.js';
import { POSTER_CONFIG_KEY } from '../tgcloud/lib/album.js';

const adapter = new URL('../scripts/localEndpointSdk.js', import.meta.url).href;
const sdk =
  'data:text/javascript,' +
  encodeURIComponent(`
  export { EndpointError } from ${JSON.stringify(adapter)};
  export const api = {}, kv = {};
  export const fetch = (...args) => api.render(...args);
  export class InputFile {
    constructor(bytes, name, options) { Object.assign(this, { bytes, name, options }); }
  }
`);
const hooks = registerHooks({
  resolve(name, context, next) {
    if (name === 'sdk') return { url: sdk, shortCircuit: true };
    if (name === '../lib/storage.js') return { url: adapter, shortCircuit: true };
    return next(name, context);
  },
});
const { default: publish } = await import('../tgcloud/tasks/publishDailyChampionships.js');
hooks.deregister();
const { api, kv } = await import(sdk);
const now = Date.parse('2026-12-20T09:59:00+03:30');

async function setup(t) {
  t.mock.timers.enable({ apis: ['Date'], now });
  const { sqlite, db } = await openPhaseOneSqlite();
  t.after(() => sqlite.close());
  setDatabase(db);
  const texts = [],
    albums = [];
  api.getMe = async () => ({});
  api.sendMessage = async (data) => {
    texts.push(data);
    return { message_id: 7 };
  };
  api.sendMediaGroup = async (data) => {
    albums.push(data);
  };
  kv.get = async (key) => (key === POSTER_CONFIG_KEY ? {} : -10012345);
  api.render = async () => ({ ok: false });
  return { sqlite, db, texts, albums };
}

test('one snapshot drives the real renderer and Telegram payloads, even on overlapping ticks', async (t) => {
  const { sqlite, texts, albums } = await setup(t);
  for (const id of [1, 2]) {
    sqlite
      .prepare('INSERT INTO users (user_id,display_name,created_at,updated_at) VALUES (?,?,?,?)')
      .run(id, 'بازیکن ' + id, now, now);
    sqlite
      .prepare(
        `INSERT INTO score_ledger (user_id, source, event_type, raw_score, counted_score,
      period_start, period_end, effective_at, created_at) VALUES (?, 'invite', 'joined',10,0,?,?,?,?)`,
      )
      .run(id, now - 1, now + 1, now - 1, now);
  }
  const secret = randomBytes(32).toString('hex');
  const service = createPosterService(secret);
  await new Promise((resolve) => service.listen(0, '127.0.0.1', resolve));
  t.after(() => service.close());
  const url = 'http://127.0.0.1:' + service.address().port + '/album';
  assert.equal((await fetch(url, { method: 'POST' })).status, 401);
  kv.get = async (key) => (key === POSTER_CONFIG_KEY ? { url, secret } : -10012345);
  api.getMe = async () => ({ username: 'test_example_bot', has_main_web_app: true });
  api.render = fetch;
  await Promise.all([publish(), publish()]);
  const result = await publish();
  assert.equal(result.status, 'sent');
  assert.equal(result.albumStatus, 'sent');
  assert.equal(texts.length, 1);
  assert.equal(texts[0].text.match(/🥇/g).length, 4);
  assert.equal(albums.length, 1);
  assert.equal(albums[0].media.length, 2);
  assert.ok(albums[0].media[0].caption.endsWith('https://t.me/test_example_bot?startapp'));
  assert.ok(texts[0].text.endsWith('https://t.me/test_example_bot?startapp'));
  const record = sqlite.prepare('SELECT * FROM daily_channel_publications').get();
  const data = JSON.parse(record.snapshot);
  assert.equal(data.tables.length, 2);
  assert.match(texts[0].text, /قهرمانی هفتگی/);
  assert.match(texts[0].text, /قهرمانی ماهانه/);
  assert.equal(renderPublication(data), texts[0].text);
  for (const [i, photo] of albums[0].media.entries()) {
    const png = Buffer.from(photo.media.bytes);
    assert.deepEqual(png, renderPoster(data, i));
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1080, 1350]);
  }
});

test('failed rendering retries only the album using the saved public standings', async (t) => {
  const { texts, albums, sqlite } = await setup(t);
  assert.equal((await publish()).albumStatus, 'render_failed');
  const saved = sqlite.prepare('SELECT snapshot FROM daily_channel_publications').get().snapshot;
  let received;
  api.render = async (_, options) => {
    received = options.body;
    return { ok: true, json: async () => boards.map(() => renderPoster(JSON.parse(saved), 0).toString('base64')) };
  };
  assert.equal((await publish()).albumStatus, 'sent');
  const { date, tables } = JSON.parse(saved);
  assert.deepEqual(JSON.parse(received), { date, tables });
  assert.equal(texts.length, 1);
  assert.equal(albums.length, 1);
});

test('an uncertain Telegram result stays claimed and is never replayed', async (t) => {
  const { texts } = await setup(t);
  api.sendMessage = async (data) => {
    texts.push(data);
    throw new Error('timeout');
  };
  kv.get = async (key) => (key === POSTER_CONFIG_KEY ? null : -10012345);
  assert.equal((await publish()).status, 'sending');
  assert.equal((await publish()).albumStatus, 'not_configured');
  assert.equal(texts.length, 1);
  t.mock.timers.tick(60000);
  assert.equal((await publish()).status, 'outside_window');
});

test('aliases are plain text, XML-safe, and the snapshot excludes IDs', () => {
  const table = publicTable({
    start: now,
    end: now + 1000,
    leaderboard: [{ rank: 1, alias: '<a>&\nسارا', score: 40, userId: 123 }],
  });
  assert.deepEqual(table.rows, [{ rank: 1, alias: '<a>& سارا', score: 40 }]);
  assert.match(posterSvg({ date: now, tables: [table] }, 0), /&lt;a&gt;&amp; سارا/);
});

test('a rejected album can retry, but a lost acknowledgement cannot send it twice', async (t) => {
  const { texts, albums, sqlite } = await setup(t);
  const bytes = renderPoster({ date: now, tables: [{ start: now, end: now + 1000, rows: [] }] }, 0).toString(
    'base64',
  );
  api.render = async () => ({ ok: true, json: async () => boards.map(() => bytes) });
  api.sendMediaGroup = async (data) => {
    albums.push(data);
    if (albums.length === 1) throw Object.assign(new Error('rate limited'), { code: 429 });
    throw new Error('lost acknowledgement');
  };
  assert.equal((await publish()).albumStatus, 'pending');
  assert.equal((await publish()).albumStatus, 'sending');
  await publish();
  assert.equal(albums.length, 2);
  assert.equal(texts.length, 1);
  assert.equal(sqlite.prepare('SELECT status FROM daily_channel_publications').get().status, 'sent');
});

test('legacy posts and delayed ticks do not publish fresh standings against an old message', async (t) => {
  const { sqlite, texts, albums } = await setup(t);
  await publish({}, { task: { schedule: { time: (now - 86400000) / 1000 } } });
  assert.equal(texts.length, 0);
  sqlite
    .prepare(
      `INSERT INTO daily_channel_publications (tehran_day,target_minute,status,created_at)
    VALUES (?,0,'sent',?)`,
    )
    .run(Date.parse('2026-12-20T00:00:00+03:30'), now);
  await publish();
  assert.equal(texts.length, 0);
  assert.equal(albums.length, 0);
});

test('old two-board standings cannot publish after the scoring change', async (t) => {
  const { sqlite, texts, albums } = await setup(t);
  sqlite.prepare(`INSERT INTO daily_channel_publications (tehran_day,target_minute,status,created_at,snapshot)
    VALUES (?,0,'sent',?,?)`).run(Date.parse('2026-12-20T00:00:00+03:30'), now,
    JSON.stringify({ date: now, tables: [{}, {}] }));
  assert.equal((await publish()).status, 'legacy_snapshot');
  assert.equal(texts.length + albums.length, 0);
});

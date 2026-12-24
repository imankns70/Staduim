import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openPhaseOneSqlite } from '../scripts/localSqlite.js';
import invites from '../tgcloud/lib/application/invites.js';
import { dailyKeyboard } from '../tgcloud/lib/channelPosts.js';
import { telegramBot } from '../worker/telegram.js';

async function setup(t) {
  const { db, sqlite } = await openPhaseOneSqlite();
  t.after(() => sqlite.close());
  sqlite.exec("INSERT INTO users (user_id, display_name, is_admin, created_at, updated_at) VALUES (1, 'admin', 1, 1, 1)");
  const photos = [], pins = [];
  const bot = telegramBot('test', async (url, request) => {
    const input = JSON.parse(request.body);
    if (url.endsWith('/getMe')) return Response.json({ ok: true, result: { username: 'test_bot', has_main_web_app: true } });
    if (url.endsWith('/sendPhoto')) {
      photos.push(input);
      return Response.json({ ok: true, result: { message_id: 71 } });
    }
    pins.push(input);
    if (pins.length === 1) return Response.json({ ok: false, error_code: 403 }, { status: 403 });
    return Response.json({ ok: true, result: true });
  });
  const call = (action, data = {}, id = 1) => invites(db, { ...data, action },
    { initData: { user: { id } } }, { channelId: -10021, bot });
  const draft = { ...await call('channel_settings'), banner: 'https://example.org/banner.png' };
  return { db, bot, call, draft, photos, pins };
}

test('channel admin controls target, inputs and revision', async t => {
  const { call, draft, photos } = await setup(t);
  for (const action of ['channel_settings', 'save_channel', 'publish_channel'])
    await assert.rejects(call(action, draft, 2), { code: 'ADMIN_REQUIRED' });
  for (const change of [{ banner: 'file:///test' }, { caption: ' ' }, { label: 'x'.repeat(65) }, { style: 'other' }])
    await assert.rejects(call('save_channel', { ...draft, ...change }), { code: 'INVALID_INPUT' });
  await assert.rejects(call('save_channel', { ...draft, channelId: -2 }), { code: 'CHANNEL_CHANGED' });
  await call('save_channel', draft);
  await assert.rejects(call('publish_channel', draft), { code: 'CHANNEL_CHANGED' });
  assert.equal(photos.length, 0);
});

test('send once, retry pin by saved message id, share button with reports', async t => {
  const { call, draft, photos, pins, db } = await setup(t);
  const saved = await call('save_channel', draft);
  const publish = () => call('publish_channel', { ...saved, caption: 'ignored' });
  assert.equal((await publish()).status, 'sent');
  assert.equal((await publish()).status, 'pinned');
  assert.equal((await publish()).status, 'pinned');
  assert.deepEqual(pins, Array(2).fill({ chat_id: -10021, message_id: 71 }));
  assert.deepEqual(photos, [{ chat_id: -10021, photo: draft.banner, caption: draft.caption,
    reply_markup: { inline_keyboard: [[{ text: '⚽ ورود به استادیوم', style: 'success', url: 'https://t.me/test_bot?startapp' }]] } }]);
  const next = await call('save_channel', { ...await call('channel_settings'), style: 'primary', label: 'بازی' });
  await Promise.all([call('publish_channel', next), call('publish_channel', next)]);
  assert.equal(photos.length, 2);
  assert.equal(photos[1].reply_markup.inline_keyboard[0][0].style, 'primary');
  const button = (await dailyKeyboard(db, -10021)).inline_keyboard[0][0];
  assert.deepEqual(button, { ...photos[1].reply_markup.inline_keyboard[0][0], url: 'https://t.me/test_bot?startapp=results' });
});

test('explicit rejection leaves the draft available for a safe retry', async t => {
  const { call, draft, bot } = await setup(t);
  const saved = await call('save_channel', draft);
  bot.sendPhoto = async () => { throw Object.assign(new Error(), { telegramCode: 400 }); };
  await assert.rejects(call('publish_channel', saved), { code: 'CHANNEL_REJECTED' });
  assert.equal((await call('channel_settings')).status, 'draft');
});

test('ambiguous sends cannot be automatically repeated', async t => {
  const { bot, call, draft } = await setup(t);
  const saved = await call('save_channel', draft);
  let count = 0;
  bot.sendPhoto = async () => { count++; throw new Error('timeout'); };
  for (let i = 0; i < 2; i++) assert.equal((await call('publish_channel', saved)).status, 'sending');
  await assert.rejects(call('save_channel', saved), { code: 'CHANNEL_CHANGED' });
  assert.equal(count, 1);
});

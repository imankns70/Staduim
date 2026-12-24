import { RequestError } from './auth.js';

const defaults = {
  label: '⚽ ورود به استادیوم', style: 'success',
  caption: '🏟 استادیوم\n\nفوتبال رو چقدر خوب می‌شناسی؟\n⚽ توی مسابقه روزانه بازی کن\n🎯 نتیجه بازی‌ها رو پیش‌بینی کن\n🏆 رتبه‌ات رو در جدول قهرمانی ببین',
  revision: 0, status: 'draft', banner: '', messageId: null,
};
const validName = name => typeof name === 'string' && /^[a-zA-Z0-9_]+$/.test(name);
function keyboard(name, { label, style } = defaults, target = '') {
  if (!validName(name)) return undefined;
  return { inline_keyboard: [[{ text: label, style, url: 'https://t.me/' + name + '?startapp' + target }]] };
}

export async function dailyKeyboard(db, channel, name) {
  const saved = await db.get('SELECT label, style, bot_name AS "botName" FROM channel_posts WHERE channel_id = :id',
    { ':id': channel });
  return keyboard(name || saved?.botName, saved ?? { ...defaults, label: '⚽ نتیجه و رتبهٔ من' }, '=results');
}

export async function matchKeyboard(db, channel, name, roundId) {
  const saved = await db.get('SELECT style, bot_name AS "botName" FROM channel_posts WHERE channel_id = :id',
    { ':id': channel });
  return keyboard(name || saved?.botName, { label: '⚽ پیش‌بینی این بازی', style: saved?.style ?? defaults.style },
    '=match_' + roundId);
}

function validate({ banner, caption, label, style }) {
  const clean = value => typeof value === 'string' ? value.trim() : '';
  banner = clean(banner);
  caption = clean(caption);
  label = clean(label);
  let url;
  try { url = new URL(banner); } catch { /* rejected below */ }
  if (url?.protocol !== 'https:' || url.username || url.password || banner.length > 2048 ||
      !caption || caption.length > 1024 || !label || label.length > 64 || /[\r\n]/.test(label) ||
      !['success', 'primary', 'danger'].includes(style)) {
    throw new RequestError('INVALID_INPUT', 'Invalid channel post');
  }
  return { ':banner': banner, ':caption': caption, ':label': label, ':style': style };
}

export async function manageChannel(db, bot, channelId, input) {
  if (!channelId) throw new RequestError('CHANNEL_MISSING', 'Channel not configured');
  const id = { ':id': channelId };
  const read = async () => ({ channelId, ...(await db.get(
    `SELECT revision, banner, caption, label, style, status, message_id AS "messageId"
     FROM channel_posts WHERE channel_id = :id`, id) ?? defaults) });
  const current = await read();
  if (input.action === 'channel_settings') return current;
  const stale = () => { throw new RequestError('CHANNEL_CHANGED', 'Reload channel settings'); };
  if (input.channelId !== channelId || input.revision !== current.revision) stale();
  const params = { ...id, ':revision': current.revision };
  if (input.action === 'save_channel') {
    if (input.status !== current.status) stale();
    const fields = validate(input);
    const me = await bot.getMe();
    if (!me.has_main_web_app || !validName(me.username)) throw new RequestError('APP_MISSING', 'Main Mini App required');
    const saved = await db.run(
      `INSERT INTO channel_posts (channel_id, revision, banner, caption, label, style, bot_name, status, changed_at)
       VALUES (:id, 1, :banner, :caption, :label, :style, :bot, 'draft', :now)
       ON CONFLICT (channel_id) DO UPDATE SET revision = channel_posts.revision + 1,
         banner = excluded.banner, caption = excluded.caption, label = excluded.label, style = excluded.style,
         bot_name = excluded.bot_name, status = 'draft', message_id = NULL, changed_at = excluded.changed_at
       WHERE channel_posts.revision = :revision AND channel_posts.status = :previous
         AND (channel_posts.status <> 'sending' OR channel_posts.changed_at < :cutoff)`,
      { ...params, ...fields, ':bot': me.username, ':now': Date.now(), ':previous': current.status, ':cutoff': Date.now() - 120000 });
    if (!saved.rowsAffected) stale();
    return read();
  }

  if (!current.revision) stale();
  if (current.status === 'pinned' || current.status === 'sending') return current;
  let messageId = current.messageId;
  if (current.status === 'draft') {
    const claim = await db.get(`UPDATE channel_posts SET status = 'sending', changed_at = :now
      WHERE channel_id = :id AND revision = :revision AND status = 'draft' RETURNING bot_name AS "botName"`,
    { ...params, ':now': Date.now() });
    if (!claim) return read();
    try {
      const result = await bot.sendPhoto({ chat_id: channelId, photo: current.banner, caption: current.caption,
        reply_markup: keyboard(claim.botName, current) });
      messageId = result.message_id;
      if (!Number.isSafeInteger(messageId) || messageId <= 0) return read();
    } catch (error) {
      // Only explicit Telegram rejections are safe to retry.
      if (![400, 401, 403, 429].includes(error.telegramCode ?? error.code)) return read();
      await db.run(`UPDATE channel_posts SET status = 'draft' WHERE channel_id = :id AND revision = :revision`, params);
      throw new RequestError('CHANNEL_REJECTED', 'Telegram rejected the post');
    }
    const saved = await db.run(`UPDATE channel_posts SET status = 'sent', message_id = :message
      WHERE channel_id = :id AND revision = :revision AND status = 'sending'`, { ...params, ':message': messageId });
    if (!saved.rowsAffected) stale();
  }
  try {
    await bot.pinChatMessage({ chat_id: channelId, message_id: messageId });
  } catch { return read(); }
  await db.run(`UPDATE channel_posts SET status = 'pinned' WHERE channel_id = :id AND revision = :revision`, params);
  return read();
}

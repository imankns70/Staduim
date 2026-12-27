import { getOrCreateUser } from '../tgcloud/lib/db.js';
import { championship } from '../tgcloud/lib/championship.js';
import { getChannelInvite, MONTHLY_INVITE_LIMIT } from '../tgcloud/lib/invites.js';

export const commands = [
  ['start', 'شروع و ورود به بازی'], ['score', 'امتیاز و رتبهٔ من'],
  ['invite', 'لینک اختصاصی دعوت دوستان'], ['remind', 'تنظیم یادآوری روزانه'],
  ['stop', 'لغو همهٔ اعلان‌ها'],
].map(([command, description]) => ({ command, description }));

const fa = value => Number(value).toLocaleString('fa-IR');
const actions = new Set(['score','invite','remind','remind_on','remind_off']);

export function keyboard(env, enabled) {
  const rows = [];
  if (env.MINI_APP_URL?.startsWith('https://')) {
    rows.push([{ text: '⚽ ورود به استادیوم', web_app: { url: env.MINI_APP_URL } }]);
  }
  rows.push([{ text: 'امتیاز و رتبه', callback_data: 'score' }, { text: 'دعوت دوستان', callback_data: 'invite' }]);
  rows.push([enabled ? { text: 'لغو یادآوری روزانه', callback_data: 'remind_off' }
    : { text: 'فعال‌سازی یادآوری ساعت ۲۰ تهران', callback_data: 'remind_on' }]);
  return { inline_keyboard: rows };
}

export async function handleBotCommand(db, bot, env, channel, update, now = Date.now()) {
  const cb = update.callback_query;
  const message = cb ? cb.message : update.message;
  const user = cb ? cb.from : message?.from;
  if (message?.chat?.type !== 'private' || !Number.isSafeInteger(user?.id) ||
      user.id <= 0 || user.is_bot || message.chat.id !== user.id) {
    console.info('Telegram bot update ignored', {
      updateId: update.update_id,
      reason: 'not_a_valid_private_user_message',
    });
    return;
  }
  let action;
  if (cb) {
    if (typeof cb.id !== 'string') return;
    await bot.answerCallbackQuery({ callback_query_id: cb.id }).catch(() => {});
    if (!actions.has(cb.data)) return;
    action = cb.data;
  } else {
    const match = /^\/(\w+)(?:@(\w+))?(?:\s|$)/.exec(message.text ?? '');
    if (!match || (match[2] && match[2].toLowerCase() !== env.TELEGRAM_BOT_USERNAME?.replace(/^@/,'').toLowerCase())) {
      console.info('Telegram bot command ignored', { updateId: update.update_id, reason: 'command_or_bot_username_mismatch' });
      return;
    }
    action = match[1].toLowerCase();
    if (!commands.some(c => c.command === action)) {
      console.info('Telegram bot command ignored', { updateId: update.update_id, reason: 'unsupported_command' });
      return;
    }
  }
  console.info('Telegram bot command accepted', { updateId: update.update_id, command: action });
  let state;
  try {
    await getOrCreateUser(db, user.id, user);
    // The receipt and preference update commit together. Older callbacks cannot undo a newer opt-out.
    state = await db.get(`WITH accepted AS (
      INSERT INTO worker_telegram_updates (update_id, received_at) VALUES (:id,:now)
      ON CONFLICT DO NOTHING RETURNING update_id
    ) INSERT INTO worker_bot_chats AS c (user_id, active_since, remind_since, last_update, last_at)
      SELECT :user, CASE WHEN :action = 'stop' THEN NULL ELSE CAST(:now AS BIGINT) END,
        CASE WHEN :action = 'remind_on' THEN CAST(:now AS BIGINT) END, update_id, :now FROM accepted
      ON CONFLICT (user_id) DO UPDATE SET
        last_update=excluded.last_update, last_at=excluded.last_at,
        active_since=CASE WHEN :action='stop' THEN NULL WHEN :action IN ('start','remind_on')
          THEN COALESCE(c.active_since,excluded.last_at) ELSE c.active_since END,
        remind_since=CASE WHEN :action IN ('stop','remind_off') THEN NULL WHEN :action='remind_on'
          THEN COALESCE(c.remind_since,excluded.last_at) ELSE c.remind_since END
      WHERE c.last_update < excluded.last_update OR c.last_at < excluded.last_at - 604800000
      RETURNING active_since, remind_since`, {
    ':user': user.id, ':now': now, ':id': update.update_id, ':action': action,
    });
  } catch (error) {
    console.error('Telegram bot database step failed', {
      updateId: update.update_id, command: action, errorName: error?.name ?? 'Error',
    });
    throw error;
  }
  if (!state) {
    console.warn('Telegram bot command skipped', {
      updateId: update.update_id, command: action, reason: 'duplicate_or_stale_update',
    });
    return;
  }
  console.info('Telegram bot command stored', { updateId: update.update_id, command: action });
  const enabled = state.remind_since != null;
  let text;
  try {
    if (action === 'start') {
      text = 'به استادیوم خوش اومدی ⚽\n۵ سؤال، ۹۰ ثانیه و هر پاسخ درست ۲۰ امتیاز. هرچند بار خواستی بازی کن. فقط بهترین رکورد امروزت حساب می‌شه.\nخبر امتیاز دعوت رو همین‌جا می‌گیری. برای لغو اعلان‌ها /stop رو بزن.';
    } else if (action === 'score') {
      const result = await championship(db, user.id);
      text = '🏆 امتیاز کل تو ' + fa(result.myTotal) + '\n' +
        (result.myRank ? 'رتبهٔ تو در جدول کل ' + fa(result.myRank) : 'هنوز رتبه نداری. اولین امتیازت رو بگیر!');
    } else if (action === 'invite') {
      const url = await getChannelInvite(db, bot, user.id, channel);
      text = 'لینک اختصاصی دعوتت رو برای دوستات بفرست 👇\n' + url +
        '\n\nهر ماه شمسی تا ' + fa(MONTHLY_INVITE_LIMIT) + ' عضویت جدید با این لینک امتیاز داره. هر کدوم ۱۰ امتیاز داره. اگر دوستت در سه روز متفاوت مسابقه بده، ۲۵ امتیاز دیگه می‌گیری.';
    } else if (action === 'stop') {
      text = 'همهٔ اعلان‌ها لغو شد. با /start می‌تونی اعلان امتیاز دعوت رو دوباره فعال کنی.';
    } else {
      text = enabled ? 'یادآوری فعاله. روزهایی که هنوز بازی نکردی، ساعت ۲۰ به وقت تهران بهت پیام می‌دیم.'
        : 'یادآوری خاموشه. اگر بخوای، روزهایی که بازی نکردی ساعت ۲۰ به وقت تهران بهت یادآوری می‌کنیم.';
    }
  } catch (error) {
    console.error('Telegram bot command action failed', {
      updateId: update.update_id, command: action, errorName: error?.name ?? 'Error',
    });
    text = 'این درخواست انجام نشد. لطفاً چند لحظهٔ دیگه دوباره امتحان کن.';
  }
  try {
    await bot.sendMessage({ chat_id: user.id, text, link_preview_options: { is_disabled: true },
      ...(action === 'stop' ? {} : { reply_markup: keyboard(env, enabled) }) });
    console.info('Telegram bot reply sent', { updateId: update.update_id, command: action });
  } catch (error) {
    console.error('Telegram bot reply failed', {
      updateId: update.update_id, command: action,
      errorName: error?.name ?? 'Error',
      ...(Number.isSafeInteger(error?.telegramCode) ? { telegramCode: error.telegramCode } : {}),
    });
    throw error;
  }
}

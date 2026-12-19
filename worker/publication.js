import { clockParts, renderPublication } from '../tgcloud/lib/application/championshipPublication.js';
import { sourceLeaderboard } from '../tgcloud/lib/rankings.js';
import { tehranDayStart } from '../tgcloud/lib/tehranTime.js';
import { ownsLease } from './lease.js';

const escapeHtml = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

export async function publishChampionships(db, bot, channel, scheduledAt, lease,
  { image, now = Date.now, random = Math.random } = {}) {
  const clock = clockParts(scheduledAt);
  const day = tehranDayStart(scheduledAt);
  const inWindow = () => clockParts(now()).hour === 9 && tehranDayStart(now()) === day;
  if (!channel || clock.hour !== 9 || !inWindow()) return 'outside_window_or_unconfigured';

  await db.run(`INSERT INTO daily_channel_publications (tehran_day, target_minute, status, created_at)
    SELECT :day, :minute, 'pending', :now WHERE ` + ownsLease + ' ON CONFLICT (tehran_day) DO NOTHING',
  { ...lease, ':day': day, ':minute': clock.minute + Math.floor(random() * (60 - clock.minute)), ':now': now() });
  const pending = await db.get(`SELECT target_minute FROM daily_channel_publications
    WHERE tehran_day = :day AND status = 'pending' AND target_minute <= :minute
      AND COALESCE(retry_at, 0) <= :now`,
  { ':day': day, ':minute': clockParts(now()).minute, ':now': now() });
  if (!pending) return 'not_due';

  const time = now();
  const boards = {};
  for (const [source, prefix] of [['daily_contest', 'contest'], ['prediction', 'prediction']]) {
    for (const [period, suffix] of [['weekly', 'Weekly'], ['monthly', 'Monthly']]) {
      boards[prefix + suffix] = await sourceLeaderboard(db, null, { source, period }, time);
    }
  }
  const text = renderPublication(boards, time);
  let png;
  if (image) {
    try {
      png = await image('<!doctype html><meta charset="utf-8"><main dir="rtl" style="width:720px;padding:24px;' +
        'font:18px sans-serif;white-space:pre-wrap">' + escapeHtml(text) + '</main>');
    } catch { /* Rendering failed before contacting Telegram. Text can still be published. */ }
  }
  if (!inWindow()) return 'outside_window';
  const claim = await db.run(`UPDATE daily_channel_publications SET status = 'sending'
    WHERE tehran_day = :day AND status = 'pending' AND target_minute <= :minute
      AND COALESCE(retry_at, 0) <= :now AND ` + ownsLease,
  { ...lease, ':day': day, ':minute': clockParts(now()).minute, ':now': now() });
  if (!claim.rowsAffected) return 'already_claimed';

  try {
    const sent = png ? await bot.sendPhoto(channel, png) : await bot.sendMessage({ chat_id: channel, text });
    await db.run(`UPDATE daily_channel_publications SET status = 'sent', sent_at = :now, telegram_message_id = :message
      WHERE tehran_day = :day AND status = 'sending'`,
    { ':day': day, ':now': now(), ':message': sent.message_id });
  } catch (error) {
    if (error.retryAfterMs != null) {
      // A definitive 429 rejected the send. Transport failures leave 'sending' for operator review.
      await db.run(`UPDATE daily_channel_publications SET status = 'pending', retry_at = :retry
        WHERE tehran_day = :day AND status = 'sending'`,
      { ':day': day, ':retry': now() + error.retryAfterMs });
      return 'rate_limited';
    }
    throw error;
  }
  return 'sent';
}

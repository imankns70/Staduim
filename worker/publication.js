import { eligibleEveningMatch, eveningEnd, eveningMatch, eveningStart, matchWindow } from '../tgcloud/lib/eveningMatch.js';
import { dailyKeyboard, matchKeyboard } from '../tgcloud/lib/channelPosts.js';
import { clockParts } from '../tgcloud/lib/application/championshipPublication.js';
import { digestSettings } from '../tgcloud/lib/digestSettings.js';
import { buildDigest } from '../tgcloud/lib/digestData.js';
import { digestPoster, posterHeight } from '../tgcloud/lib/digestPoster.js';
import { tehranDayStart } from '../tgcloud/lib/tehranTime.js';
import { reconcileClosedSubmissions } from '../tgcloud/lib/scoreLedger.js';
import { reconcileInviteRewards } from '../tgcloud/lib/invites.js';
import { ownsLease } from './lease.js';

async function resolveBotName(bot, configured) {
  if (configured) return configured;
  try {
    const me = await bot.getMe();
    if (me.has_main_web_app) return me.username;
  } catch { /* The channel may already have a saved bot name. */ }
}

export async function publishChampionships(db, bot, channel, scheduledAt, lease,
  { image, botName, now = Date.now } = {}) {
  const clock = clockParts(scheduledAt);
  const day = tehranDayStart(scheduledAt);
  const inside = time => clockParts(time).hour === 9 && tehranDayStart(time) === day;
  if (!channel || clock.hour !== 9 || !inside(now())) return 'outside_window_or_unconfigured';
  const previous = await db.get(`SELECT status, snapshot, album_status, retry_at
    FROM daily_channel_publications WHERE tehran_day = :day`, { ':day': day });
  if (previous && (previous.status !== 'pending' || previous.album_status !== 'pending' ||
      previous.retry_at > now())) return 'not_due';
  if (previous?.snapshot) {
    const saved = JSON.parse(previous.snapshot);
    if (saved.version !== 4 || saved.quiet) return 'not_due';
  }
  const settings = await digestSettings(db, channel);
  if (!settings.enabled || Math.min(clock.minute, clockParts(now()).minute) < settings.minute) return 'not_due';
  const date = now();
  await reconcileClosedSubmissions(db, 0, date + 1, date);
  await reconcileInviteRewards(db, 0, date + 1, date);
  const data = await buildDigest(db, date, settings);
  const params = { ...lease, ':day': day, ':minute': settings.minute, ':now': date,
    ':channel': channel, ':revision': settings.revision };
  const current = `COALESCE((SELECT revision FROM channel_digest_settings WHERE channel_id = :channel), 0) = :revision AND ${ownsLease}`;
  const record = await db.run(`INSERT INTO daily_channel_publications AS d
    (tehran_day, target_minute, status, created_at, snapshot)
    SELECT :day, :minute, 'pending', :now, :snapshot WHERE ${current}
    ON CONFLICT (tehran_day) DO UPDATE SET snapshot = excluded.snapshot, target_minute = excluded.target_minute
    WHERE d.status = 'pending' AND d.album_status = 'pending' AND COALESCE(d.retry_at, 0) <= :now`,
  { ...params, ':snapshot': JSON.stringify(data || { version: 4, quiet: true }) });
  if (!record.rowsAffected) return 'already_claimed';
  if (!data) return 'quiet';

  const markup = await dailyKeyboard(db, channel, await resolveBotName(bot, botName));
  let photo;
  if (settings.photo && image) {
    try {
      const rendered = await image('<!doctype html><meta charset="utf-8"><body dir="rtl" style="margin:0;line-height:0">' +
        '<div dir="ltr">' + digestPoster(data) + '</div></body>', posterHeight(data.positions.length));
      if (rendered?.size && rendered.type === 'image/png') {
        const signature = new Uint8Array(await rendered.slice(0, 8).arrayBuffer());
        if (signature.join(',') === '137,80,78,71,13,10,26,10') photo = rendered;
      }
    } catch { console.warn('Digest poster unavailable, using text'); }
  }
  if (!inside(now())) return 'outside_window';
  // The lease fences stale workers. Both formats compete for the same, irreversible send claim.
  const claim = await db.run(`UPDATE daily_channel_publications SET status = 'sending'
    WHERE tehran_day = :day AND status = 'pending' AND album_status = 'pending'
      AND COALESCE(retry_at, 0) <= :now AND ${current}`, { ...params, ':now': now() });
  if (!claim.rowsAffected) return 'already_claimed';
  const common = { chat_id: channel, reply_markup: markup };
  let sent;
  try {
    sent = photo ? await bot.sendPhoto({ ...common, photo, caption: data.caption })
      : await bot.sendMessage({ ...common, text: data.text });
  } catch (error) {
    if (error.retryAfterMs == null) throw error;
    await db.run(`UPDATE daily_channel_publications SET status = 'pending', retry_at = :retry
      WHERE tehran_day = :day AND status = 'sending'`, { ':day': day, ':retry': now() + error.retryAfterMs });
    return 'rate_limited';
  }
  if (!Number.isSafeInteger(sent?.message_id) || sent.message_id < 1) throw new Error('Missing Telegram receipt');
  await db.run(`UPDATE daily_channel_publications SET status = 'sent', sent_at = :now,
    telegram_message_id = :message, retry_at = NULL${photo ? ", album_status = 'sent', album_sent_at = :now" : ''}
    WHERE tehran_day = :day AND status = 'sending'`,
  { ':day': day, ':now': now(), ':message': sent.message_id });
  return 'sent';
}

export async function publishEveningMatch(db, bot, channel, scheduledAt, lease, { botName, now = Date.now } = {}) {
  const day = tehranDayStart(scheduledAt);
  const inside = value => value >= eveningStart(day) && value < eveningEnd(day);
  if (!channel || !inside(scheduledAt) || !inside(now())) return 'outside_window_or_unconfigured';
  const previous = await db.get(`SELECT status, retry_at FROM evening_channel_publications WHERE tehran_day = :day`,
    { ':day': day });
  if (previous && (previous.status !== 'pending' || previous.retry_at > now())) return 'not_due';
  const settings = await digestSettings(db, channel);
  if (!settings.enabled || !settings.evening) return 'disabled';
  const match = await eveningMatch(db, now());
  if (!match) return 'quiet';
  const markup = await matchKeyboard(db, channel, await resolveBotName(bot, botName), match.roundId);
  if (!markup) return 'missing_link';
  const date = now();
  if (!inside(date)) return 'outside_window';
  // Recheck the exact fixture and saved settings after resolving the button. Never replay an uncertain send.
  const claim = await db.run(`INSERT INTO evening_channel_publications AS e (tehran_day, round_id, status, snapshot)
    SELECT :day, :round, 'sending', :snapshot
    WHERE ${ownsLease}
      AND COALESCE((SELECT revision FROM channel_digest_settings WHERE channel_id = :channel), 0) = :revision
      AND NOT EXISTS (SELECT 1 FROM daily_channel_publications WHERE tehran_day = :day
        AND (status = 'sending' OR (status = 'sent' AND (sent_at IS NULL OR sent_at > :cutoff))))
      AND EXISTS (SELECT 1 ${eligibleEveningMatch} AND r.round_id = :round
        AND m.scheduled_kickoff_at = :kickoff AND r.deadline_at = :deadline
        AND m.home_team = :home AND m.away_team = :away)
    ON CONFLICT (tehran_day) DO UPDATE SET status = 'sending', snapshot = excluded.snapshot,
      round_id = excluded.round_id, retry_at = NULL
    WHERE e.status = 'pending' AND e.retry_at <= :now`, {
    ...lease, ...matchWindow(date), ':day': day, ':round': match.roundId, ':snapshot': JSON.stringify(match),
    ':channel': channel, ':revision': settings.revision, ':cutoff': date - 8 * 3600000,
    ':kickoff': match.kickoff, ':deadline': match.deadline, ':home': match.home, ':away': match.away,
  });
  if (!claim.rowsAffected) return 'not_due';
  let sent;
  try {
    sent = await bot.sendMessage({ chat_id: channel, text: match.text, reply_markup: markup });
  } catch (error) {
    if (error.retryAfterMs == null) throw error;
    await db.run(`UPDATE evening_channel_publications SET status = 'pending', retry_at = :retry
      WHERE tehran_day = :day AND status = 'sending'`, { ':day': day, ':retry': now() + error.retryAfterMs });
    return 'rate_limited';
  }
  if (!Number.isSafeInteger(sent?.message_id) || sent.message_id < 1) throw new Error('Missing Telegram receipt');
  await db.run(`UPDATE evening_channel_publications SET status = 'sent', sent_at = :now, telegram_message_id = :message
    WHERE tehran_day = :day AND status = 'sending'`, { ':day': day, ':now': now(), ':message': sent.message_id });
  return 'sent';
}

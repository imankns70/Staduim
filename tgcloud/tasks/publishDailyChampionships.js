import { api, kv } from 'sdk';
import { getDatabase } from '../lib/storage.js';
import { INVITE_CHANNEL_KEY, referralChannel } from '../lib/invites.js';
import { sourceLeaderboard } from '../lib/rankings.js';
import { tehranDayStart } from '../lib/tehranTime.js';

import { clockParts, renderPublication } from '../lib/application/championshipPublication.js';

export default async function publishDailyChampionships(input = {}, ctx = {}) {
  const now = Date.now();
  const scheduledAt = Number.isSafeInteger(ctx?.task?.schedule?.time)
    ? ctx.task.schedule.time * 1000 : now;
  const clock = clockParts(scheduledAt);
  const actualClock = clockParts(now);
  if (clock.hour !== 9 || actualClock.hour !== 9) return { status: 'outside_window' };

  const channelId = referralChannel(await kv.get(INVITE_CHANNEL_KEY, { consistent: true }));
  if (!channelId) return { status: 'channel_not_configured' };

  const db = getDatabase();
  const day = tehranDayStart(scheduledAt);
  await db.run(
    `INSERT INTO daily_channel_publications (tehran_day, target_minute, status, created_at)
     VALUES (:day, :minute, 'pending', :now)
     ON CONFLICT (tehran_day) DO NOTHING`,
    { ':day': day, ':minute': clock.minute + Math.floor(Math.random() * (60 - clock.minute)), ':now': now },
  );
  const publication = await db.get(
    'SELECT target_minute AS "targetMinute", status FROM daily_channel_publications WHERE tehran_day = :day',
    { ':day': day },
  );
  if (!publication || publication.status !== 'pending' || clock.minute < publication.targetMinute) {
    return { status: publication?.status ?? 'not_scheduled', targetMinute: publication?.targetMinute ?? null };
  }

  const contestWeekly = await sourceLeaderboard(db, null, { source: 'daily_contest', period: 'weekly' }, now);
  const contestMonthly = await sourceLeaderboard(db, null, { source: 'daily_contest', period: 'monthly' }, now);
  const predictionWeekly = await sourceLeaderboard(db, null, { source: 'prediction', period: 'weekly' }, now);
  const predictionMonthly = await sourceLeaderboard(db, null, { source: 'prediction', period: 'monthly' }, now);
  const text = renderPublication({ contestWeekly, contestMonthly, predictionWeekly, predictionMonthly }, scheduledAt);

  // Claim before calling Telegram. A crash after the external send must not cause
  // a duplicate broadcast on the next minute's schedule tick.
  const claim = await db.run(
    `UPDATE daily_channel_publications SET status = 'sending'
     WHERE tehran_day = :day AND status = 'pending' AND target_minute <= :minute`,
    { ':day': day, ':minute': clock.minute },
  );
  if (!claim.rowsAffected) return { status: 'already_claimed' };

  const sent = await api.sendMessage({ chat_id: channelId, text });
  await db.run(
    `UPDATE daily_channel_publications SET status = 'sent', sent_at = :now
     WHERE tehran_day = :day AND status = 'sending'`,
    { ':day': day, ':now': Date.now() },
  );
  return { status: 'sent', messageId: sent.message_id, targetMinute: publication.targetMinute };
}

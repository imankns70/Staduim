import { reconcileInviteRewards } from '../tgcloud/lib/invites.js';
import { DAY, tehranDayStart } from '../tgcloud/lib/tehranTime.js';
import { keyboard } from './bot.js';
import { ownsLease } from './lease.js';

export async function notifyPlayers(db, bot, env, now, lease) {
  const day = tehranDayStart(now);
  const hour = Math.floor((now - day) / 3600000);
  const reminders = hour === 20;
  if (!await db.get('SELECT 1 FROM worker_bot_chats WHERE active_since IS NOT NULL LIMIT 1')) return;
  // Materialize both milestones even if nobody has opened the leaderboard.
  const since = now - 7 * DAY;
  await reconcileInviteRewards(db, since, now + 1, now);
  const rows = await db.all(`WITH candidates AS (
    SELECT s.event_key AS k, s.user_id, s.event_type AS kind, s.raw_score AS points, s.effective_at AS earned
    FROM score_ledger s JOIN worker_bot_chats c ON c.user_id=s.user_id
    WHERE s.source='invite' AND s.voided=0 AND s.effective_at >= :since
      AND s.effective_at >= c.active_since AND s.effective_at <= :now
    UNION ALL
    SELECT 'daily:' || CAST(:day AS BIGINT) || ':' || c.user_id, c.user_id, 'daily', 0, :now
    FROM worker_bot_chats c WHERE :enabled = 1 AND c.remind_since <= :now AND c.active_since IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM quiz_runs q WHERE q.user_id=c.user_id AND q.contest_date=:day
        AND (q.finished_at IS NOT NULL OR q.deadline_at > :now))
      AND NOT EXISTS (SELECT 1 FROM final_submissions f WHERE f.user_id=c.user_id AND f.contest_date=:day AND f.is_void=0)
  ) SELECT a.* FROM candidates a LEFT JOIN worker_bot_deliveries d ON d.delivery_key=a.k
    WHERE d.delivery_key IS NULL OR (d.status='retry' AND d.retry_at <= :now)
    ORDER BY a.earned,a.k LIMIT 15`, {
    ':day': day, ':enabled': Number(reminders), ':since': since, ':now': now,
  });
  for (const row of rows) {
    const daily = row.kind === 'daily';
    // Reserve before sending. A network timeout may mean Telegram already accepted the message.
    const claimed = await db.get(`INSERT INTO worker_bot_deliveries AS d (delivery_key,user_id,claimed_at,status)
      SELECT :key,c.user_id,:now,'sending' FROM worker_bot_chats c
      WHERE c.user_id=:user AND c.active_since <= :earned AND (:daily=0 OR c.remind_since <= :now) AND ` + ownsLease + `
      ON CONFLICT (delivery_key) DO UPDATE SET status='sending', claimed_at=excluded.claimed_at, retry_at=NULL
        WHERE d.status='retry' AND d.retry_at <= :now RETURNING user_id`,
    { ...lease, ':key': row.k, ':user': row.user_id, ':earned': row.earned, ':now': now, ':daily': Number(daily) });
    if (!claimed) continue;
    const text = daily ? '⚽ هنوز مسابقهٔ امروز رو بازی نکردی. ۹۰ ثانیه وقت داری تا رکورد امروزت رو بسازی!'
      : (row.kind === 'joined' ? 'دوستت با لینک تو عضو کانال شد.' : 'دوستت در سه روز متفاوت مسابقه داد.') +
        '\n🎉 ' + Number(row.points).toLocaleString('fa-IR') + ' امتیاز دعوت گرفتی!';
    let status = 'sent', retry = null;
    try {
      await bot.sendMessage({ chat_id: row.user_id, text, ...(daily ? { reply_markup: keyboard(env,true) } : {}) });
    } catch (error) {
      status = error.retryAfterMs ? 'retry' : 'failed';
      if (error.retryAfterMs) retry = now + error.retryAfterMs;
      if (error.telegramCode === 403) {
        await db.run('UPDATE worker_bot_chats SET active_since=NULL, remind_since=NULL WHERE user_id=:user AND last_at<=:now',
          { ':user': row.user_id, ':now': now });
      }
    }
    await db.run('UPDATE worker_bot_deliveries SET status=:status,retry_at=:retry WHERE delivery_key=:key',
      { ':status': status, ':retry': retry, ':key': row.k });
    if (retry) break;
  }
}

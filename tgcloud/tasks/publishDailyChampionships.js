import { api, kv } from 'sdk';
import { getDatabase } from '../lib/storage.js';
import { INVITE_CHANNEL_KEY, referralChannel } from '../lib/invites.js';
import { sourceLeaderboard } from '../lib/rankings.js';
import { tehranDayStart } from '../lib/tehranTime.js';

const tehranClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Tehran', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const tehranDate = new Intl.DateTimeFormat('fa-IR', {
  timeZone: 'Asia/Tehran', dateStyle: 'medium',
});
const number = new Intl.NumberFormat('fa-IR');

function clockParts(now) {
  const parts = Object.fromEntries(tehranClock.formatToParts(now)
    .filter(part => part.type !== 'literal').map(part => [part.type, Number(part.value)]));
  return parts;
}

function formatBoard(title, board) {
  const range = tehranDate.format(board.start) + ' تا ' + tehranDate.format(board.end - 1);
  const lines = [title + ' (' + range + ')'];
  if (!board.leaderboard.length) {
    lines.push('هنوز امتیازی ثبت نشده است.');
    return lines;
  }
  for (const row of board.leaderboard) {
    const winner = row.isWinner ? ' 🏆' : '';
    lines.push(number.format(row.place) + '. ' + row.alias + ' — ' +
      number.format(row.score) + ' امتیاز' + winner);
  }
  return lines;
}

function renderPublication(boards, now) {
  const date = tehranDate.format(now);
  const parts = [
    'رتبه‌بندی روزانه استادیوم · ' + date,
    'سه رتبهٔ اول هر جدول برندهٔ دوره هستند.',
    '',
    ...formatBoard('مسابقه عمومی · هفتگی', boards.contestWeekly),
    '',
    ...formatBoard('مسابقه عمومی · ماهانه شمسی', boards.contestMonthly),
    '',
    ...formatBoard('پیش‌بینی فوتبال · هفتگی', boards.predictionWeekly),
    '',
    ...formatBoard('پیش‌بینی فوتبال · ماهانه شمسی', boards.predictionMonthly),
  ];
  return parts.join('\n');
}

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

import { clockParts } from '../tgcloud/lib/application/championshipPublication.js';
import { championship } from '../tgcloud/lib/championship.js';
import { boards, entryLink, formatDate, publicTable, renderPublication } from '../tgcloud/lib/publication.js';
import { posterSvg } from '../server/posterSvg.js';
import { tehranDayStart } from '../tgcloud/lib/tehranTime.js';
import { ownsLease } from './lease.js';

export async function publishChampionships(db, bot, channel, scheduledAt, lease,
  { image, botName, now = Date.now, random = Math.random } = {}) {
  const clock = clockParts(scheduledAt);
  const day = tehranDayStart(scheduledAt);
  const inWindow = () => clockParts(now()).hour === 9 && tehranDayStart(now()) === day;
  if (!channel || clock.hour !== 9 || !inWindow()) return 'outside_window_or_unconfigured';

  await db.run(`INSERT INTO daily_channel_publications (tehran_day, target_minute, status, created_at)
    SELECT :day, :minute, 'pending', :now WHERE ` + ownsLease + ' ON CONFLICT (tehran_day) DO NOTHING',
  { ...lease, ':day': day, ':minute': clock.minute + Math.floor(random() * (60 - clock.minute)), ':now': now() });
  const record = await db.get(`SELECT status, album_status, snapshot FROM daily_channel_publications
    WHERE tehran_day = :day AND target_minute <= :minute AND COALESCE(retry_at, 0) <= :now`,
  { ':day': day, ':minute': clockParts(now()).minute, ':now': now() });
  if (!record) return 'not_due';
  const needText = record.status === 'pending';
  const needAlbum = image && record.album_status === 'pending';
  if (!needText && (!needAlbum || !record.snapshot)) return 'not_due';

  let data;
  if (record.snapshot) {
    data = JSON.parse(record.snapshot);
    if (data.scoringVersion !== 2 || data.tables.length !== boards.length) return 'legacy_snapshot';
  } else {
    const date = now();
    const tables = [];
    for (const board of boards) tables.push(publicTable(await championship(db, null, board, date)));
    data = { scoringVersion: 2, date, tables, botName };
    const saved = await db.run(`UPDATE daily_channel_publications SET snapshot = :snapshot
      WHERE tehran_day = :day AND snapshot IS NULL AND ` + ownsLease,
    { ...lease, ':day': day, ':snapshot': JSON.stringify(data) });
    if (!saved.rowsAffected) return 'already_claimed';
  }

  async function deliver(album, send) {
    if (!inWindow()) return 'outside_window';
    const column = album ? 'album_status' : 'status';
    const claim = await db.run(`UPDATE daily_channel_publications SET ${column} = 'sending'
      WHERE tehran_day = :day AND ${column} = 'pending' AND COALESCE(retry_at, 0) <= :now AND ` + ownsLease,
    { ...lease, ':day': day, ':now': now() });
    if (!claim.rowsAffected) return 'already_claimed';
    try {
      const sent = await send();
      const confirmation = album ? "album_status = 'sent', album_sent_at = :now"
        : "status = 'sent', sent_at = :now, telegram_message_id = :message";
      await db.run(`UPDATE daily_channel_publications SET ${confirmation}
        WHERE tehran_day = :day AND ${column} = 'sending'`,
      { ':day': day, ':now': now(), ':message': sent.message_id });
      return 'sent';
    } catch (error) {
      if (error.retryAfterMs == null) throw error;
      await db.run(`UPDATE daily_channel_publications SET ${column} = 'pending', retry_at = :retry
        WHERE tehran_day = :day AND ${column} = 'sending'`,
      { ':day': day, ':retry': now() + error.retryAfterMs });
      return 'rate_limited';
    }
  }

  if (needText) {
    const text = renderPublication(data);
    const status = await deliver(false, () => bot.sendMessage({ chat_id: channel, text }));
    if (status !== 'sent') return status;
  }
  if (!needAlbum) return 'sent';
  const photos = [];
  for (let i = 0; i < boards.length; i++) {
    const svg = posterSvg(data, i);
    photos.push(await image('<!doctype html><meta charset="utf-8"><body dir="rtl" style="margin:0">' +
      '<div dir="ltr" style="line-height:0">' + svg + '</div></body>'));
  }
  const caption = '🏆 قهرمانان استادیوم · ' + formatDate(data.date) + entryLink(data);
  return deliver(true, () => bot.sendAlbum(channel, photos, caption));
}

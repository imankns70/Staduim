import { api, kv, fetch, InputFile } from 'sdk';
import { boards, publicTable, renderPublication } from '../lib/publication.js';
import { POSTER_CONFIG_KEY, makeAlbum } from '../lib/album.js';
import { getDatabase } from '../lib/storage.js';
import { INVITE_CHANNEL_KEY, referralChannel } from '../lib/invites.js';
import { championship } from '../lib/championship.js';
import { tehranDayStart } from '../lib/tehranTime.js';

const tehranClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Tehran',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function clockParts(now) {
  const parts = Object.fromEntries(
    tehranClock
      .formatToParts(now)
      .filter((part) => part.type !== 'literal')
      .map((part) => [part.type, Number(part.value)]),
  );
  return parts;
}

// Never retry a send with an ambiguous outcome. A later cron tick may retry
// an explicit rate-limit rejection or a render failure before the send.
async function deliver(db, day, album, send) {
  const status = album ? 'album_status' : 'status';
  const sentAt = album ? 'album_sent_at' : 'sent_at';
  const claim = await db.run(
    `UPDATE daily_channel_publications SET ${status} = 'sending'
     WHERE tehran_day = :day AND ${status} = 'pending'`,
    { ':day': day },
  );
  if (!claim.rowsAffected) return 'already_claimed';
  try {
    await send();
  } catch (error) {
    if (error?.code === 429) {
      await db.run(
        `UPDATE daily_channel_publications SET ${status} = 'pending'
        WHERE tehran_day = :day AND ${status} = 'sending'`,
        { ':day': day },
      );
      return 'pending';
    }
    console.warn(album ? 'Check album delivery' : 'Check text delivery');
    return 'sending';
  }
  await db.run(
    `UPDATE daily_channel_publications SET ${status} = 'sent', ${sentAt} = :now
    WHERE tehran_day = :day AND ${status} = 'sending'`,
    { ':day': day, ':now': Date.now() },
  );
  return 'sent';
}

export default async function publishDailyChampionships(input = {}, ctx = {}) {
  const now = Date.now();
  const scheduledAt = Number.isSafeInteger(ctx?.task?.schedule?.time) ? ctx.task.schedule.time * 1000 : now;
  const clock = clockParts(scheduledAt);
  const actualClock = clockParts(now);
  if (clock.hour !== 9 || actualClock.hour !== 9 || tehranDayStart(scheduledAt) !== tehranDayStart(now))
    return { status: 'outside_window' };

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
    'SELECT target_minute AS "targetMinute", status, album_status AS "albumStatus", snapshot FROM daily_channel_publications WHERE tehran_day = :day',
    { ':day': day },
  );
  if (!publication || clock.minute < publication.targetMinute) {
    return { status: publication?.status ?? 'not_scheduled', targetMinute: publication?.targetMinute ?? null };
  }

  const { targetMinute } = publication;
  let { status, albumStatus, snapshot } = publication;
  // Pre-migration posts have no saved standings. Do not mix in a newer album.
  if ((!snapshot || albumStatus !== 'pending') && status !== 'pending')
    return { status, albumStatus, targetMinute };

  if (!snapshot) {
    const tables = [];
    for (const board of boards) {
      tables.push(publicTable(await championship(db, null, board, now)));
    }
    let botName;
    try {
      const bot = await api.getMe();
      if (bot.has_main_web_app && /^[a-zA-Z0-9_]+$/.test(bot.username)) botName = bot.username;
    } catch {
      /* The public standings are still useful without a link. */
    }
    snapshot = JSON.stringify({ scoringVersion: 2, date: now, tables, botName });
    const saved = await db.run(
      `UPDATE daily_channel_publications SET snapshot = :snapshot
       WHERE tehran_day = :day AND snapshot IS NULL`,
      { ':day': day, ':snapshot': snapshot },
    );
    if (!saved.rowsAffected) return { status: 'already_claimed', targetMinute };
  }

  const data = JSON.parse(snapshot);
  // Do not publish saved totals calculated under the previous scoring rules.
  if (data.scoringVersion !== 2 || data.tables.length !== boards.length) return { status: 'legacy_snapshot', targetMinute };
  let messageId;
  if (status === 'pending') {
    const text = renderPublication(data);
    status = await deliver(db, day, false, async () => {
      messageId = (await api.sendMessage({ chat_id: channelId, text })).message_id;
    });
  }

  if (albumStatus === 'pending') {
    const config = await kv.get(POSTER_CONFIG_KEY, { consistent: true });
    if (!config) return { status, messageId, targetMinute, albumStatus: 'not_configured' };
    let media;
    try {
      media = await makeAlbum(config, data, fetch, InputFile);
    } catch {
      console.warn('Poster generation failed before delivery');
      return { status, messageId, targetMinute, albumStatus: 'render_failed' };
    }
    albumStatus = await deliver(db, day, true, () => api.sendMediaGroup({ chat_id: channelId, media }));
  }
  return { status, messageId, targetMinute, albumStatus };
}

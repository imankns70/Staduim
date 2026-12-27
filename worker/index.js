import { RequestError, requireUser } from '../tgcloud/lib/auth.js';
import { readProbe, writeProbe } from '../tgcloud/lib/probe.js';
import { referralChannel } from '../tgcloud/lib/invites.js';
import adminContest from '../tgcloud/lib/application/adminContest.js';
import adminQuestions from '../tgcloud/lib/application/adminQuestions.js';
import invites from '../tgcloud/lib/application/invites.js';
import leaderboard from '../tgcloud/lib/application/leaderboard.js';
import player from '../tgcloud/lib/application/player.js';
import predictions from '../tgcloud/lib/application/predictions.js';
import { adminPredictions } from './adminPredictions.js';
import { createDatabase } from './database.js';
import { ensureFixtures, runScheduled } from './jobs.js';
import { refreshCalendar } from './calendar.js';
import { predictionPolicies } from './fixtures.js';
import { tehranDayStart } from '../tgcloud/lib/tehranTime.js';
import { telegramBot, verifyTelegramUser, webhookAuthenticated } from './telegram.js';
import { recordUpdate } from './webhook.js';
import { handleBotCommand } from './bot.js';

const endpoints = new Map(Object.entries({
  adminContest, adminQuestions, adminPredictions, invites, leaderboard, player, predictions,
  readProbe: (db, _input, ctx) => readProbe(db, requireUser(ctx)),
  writeProbe: (db, _input, ctx) => writeProbe(db, requireUser(ctx)),
}));

class HttpError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
  }
}

function json(data, status = 200, version) {
  return Response.json(data ?? null, { status, headers: {
    'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
    ...(version && { 'X-Stadium-Worker-Version': version }),
  } });
}

async function body(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type') ?? '')) {
    throw new HttpError(415, 'INVALID_INPUT');
  }
  if (!request.body) throw new HttpError(400, 'INVALID_INPUT');
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 65536) {
        await reader.cancel();
        throw new HttpError(413, 'INVALID_INPUT');
      }
      text += decoder.decode(value, { stream: true });
    }
    const value = JSON.parse(text + decoder.decode());
    if (!value || Array.isArray(value) || typeof value !== 'object') throw new Error();
    return value;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, 'INVALID_INPUT');
  } finally {
    reader.releaseLock();
  }
}

export function createWorker({ database = createDatabase, bot = telegramBot, fetchImpl = fetch } = {}) {
  return {
    async fetch(request, env, ctx) {
      const { pathname } = new URL(request.url);
      try {
        if (pathname === '/healthz' && request.method === 'GET') return json({ ok: true }, 200, env.WORKER_VERSION?.id);
        if (pathname === '/readyz' && request.method === 'GET') {
          try {
            await database(env.DATABASE_URL).get(`SELECT
              EXISTS (SELECT 1 FROM worker_job_leases) AS jobs,
              EXISTS (SELECT 1 FROM prediction_result_views) AS result_views,
              EXISTS (SELECT 1 FROM channel_posts) AS posts,
              EXISTS (SELECT 1 FROM channel_digest_settings) AS digest_settings,
              EXISTS (SELECT 1 FROM evening_channel_publications) AS evening_posts`);
            return json({ ok: true }, 200, env.WORKER_VERSION?.id);
          } catch { return json({ ok: false }, 503); }
        }
        if (pathname === '/telegram/webhook' && request.method === 'POST') {
          if (!webhookAuthenticated(request.headers.get('X-Telegram-Bot-Api-Secret-Token'), env.TELEGRAM_WEBHOOK_SECRET)) {
            throw new HttpError(401, 'USER_REQUIRED');
          }
          const channel = referralChannel(env.TELEGRAM_CHANNEL_ID);
          if (!channel) throw new HttpError(503, 'UNAVAILABLE');
          const update = await body(request);
          if (!Number.isSafeInteger(update.update_id) || update.update_id < 0 ||
              ('chat_member' in update && (!update.chat_member || typeof update.chat_member !== 'object' ||
                Array.isArray(update.chat_member)))) throw new HttpError(400, 'INVALID_INPUT');
          const db = database(env.DATABASE_URL);
          if (update.message || update.callback_query) {
            console.info('Telegram webhook update received', {
              updateId: update.update_id,
              kind: update.callback_query ? 'callback_query' : 'message',
            });
            await handleBotCommand(db, bot(env.TELEGRAM_BOT_TOKEN), env, channel, update);
          } else {
            await recordUpdate(db, channel, update);
          }
          return json({ ok: true });
        }
        if (pathname.startsWith('/api/')) {
          const handler = endpoints.get(pathname.slice(5));
          if (!handler) throw new HttpError(404, 'NOT_FOUND');
          if (request.method !== 'POST') throw new HttpError(405, 'METHOD_NOT_ALLOWED');
          const user = await verifyTelegramUser(request.headers.get('X-Telegram-Init-Data'), env.TELEGRAM_BOT_TOKEN);
          if (!user) throw new HttpError(401, 'USER_REQUIRED');
          const input = await body(request);
          const db = database(env.DATABASE_URL);
          if (handler === predictions && (input.action === 'list' || input.action === 'calendar' ||
              (input.action === 'schedule' && (input.day === undefined || input.day === tehranDayStart())))) {
            try { await ensureFixtures(db, env, fetchImpl); }
            catch { console.error('Fixture refresh failed, serving saved schedule'); }
          }
          if (handler === predictions && (input.action === 'calendar' || input.action === 'list' ||
              (input.action === 'schedule' && input.day > tehranDayStart()))) {
            try {
              const work = predictionPolicies(db, env, fetchImpl)
                .then(policies => refreshCalendar(db, policies, fetchImpl))
                .catch(() => console.error('Calendar refresh failed, serving saved fixtures'));
              if (ctx?.waitUntil) {
                // Leave time for the schedule query even when a league is slow to respond.
                ctx.waitUntil(work);
                let timer;
                try {
                  await Promise.race([work, new Promise(resolve => { timer = setTimeout(resolve, 3500); })]);
                } finally { clearTimeout(timer); }
              } else await work;
            }
            catch { console.error('Calendar refresh failed, serving saved fixtures'); }
          }
          return json(await handler(db, input, { initData: { user } }, {
            getPayoutKey: () => env.PAYOUT_KEY,
            bot: bot(env.TELEGRAM_BOT_TOKEN), channelId: referralChannel(env.TELEGRAM_CHANNEL_ID),
          }), 200, env.WORKER_VERSION?.id);
        }
        if (['/healthz', '/readyz', '/telegram/webhook'].includes(pathname)) {
          throw new HttpError(405, 'METHOD_NOT_ALLOWED');
        }
        if (request.method !== 'GET' && request.method !== 'HEAD') throw new HttpError(404, 'NOT_FOUND');
        return env.ASSETS?.fetch(request) ?? json({ code: 'NOT_FOUND' }, 404);
      } catch (error) {
        if (error instanceof HttpError) return json({ code: error.message }, error.status);
        if (error instanceof RequestError) {
          const status = error.code === 'USER_REQUIRED' ? 401 : error.code === 'ADMIN_REQUIRED' ? 403 : 400;
          return json({ code: error.code }, status);
        }
        console.error('Worker request failed', {
          path: pathname,
          errorName: error?.name ?? 'Error',
          ...(Number.isSafeInteger(error?.telegramCode) ? { telegramCode: error.telegramCode } : {}),
        });
        return json({ code: 'SERVER_ERROR' }, 500);
      }
    },
    scheduled(event, env, ctx) {
      ctx.waitUntil(runScheduled(database(env.DATABASE_URL), bot(env.TELEGRAM_BOT_TOKEN), env, event, fetchImpl));
    },
  };
}

export default createWorker();

import { RequestError, requireUser } from '../tgcloud/lib/auth.js';
import { readProbe, writeProbe } from '../tgcloud/lib/probe.js';
import { referralChannel } from '../tgcloud/lib/invites.js';
import adminContest from '../tgcloud/lib/application/adminContest.js';
import adminQuestions from '../tgcloud/lib/application/adminQuestions.js';
import adminTopicChallenges from '../tgcloud/lib/application/adminTopicChallenges.js';
import invites from '../tgcloud/lib/application/invites.js';
import leaderboard from '../tgcloud/lib/application/leaderboard.js';
import player from '../tgcloud/lib/application/player.js';
import predictions from '../tgcloud/lib/application/predictions.js';
import topicChallenges from '../tgcloud/lib/application/topicChallenges.js';
import { adminPredictions } from './adminPredictions.js';
import { createDatabase } from './database.js';
import { runScheduled } from './jobs.js';
import { telegramBot, verifyTelegramUser, webhookAuthenticated } from './telegram.js';
import { recordUpdate } from './webhook.js';

const endpoints = new Map(Object.entries({
  adminContest, adminQuestions, adminTopicChallenges, adminPredictions, invites, leaderboard, player, predictions, topicChallenges,
  readProbe: (db, _input, ctx) => readProbe(db, requireUser(ctx)),
  writeProbe: (db, _input, ctx) => writeProbe(db, requireUser(ctx)),
}));

class HttpError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
  }
}

function json(data, status = 200) {
  return Response.json(data ?? null, { status, headers: {
    'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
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

export function createWorker({ database = createDatabase, bot = telegramBot } = {}) {
  return {
    async fetch(request, env) {
      const { pathname } = new URL(request.url);
      try {
        if (pathname === '/healthz' && request.method === 'GET') return json({ ok: true });
        if (pathname === '/readyz' && request.method === 'GET') {
          try {
            await database(env.DATABASE_URL).get('SELECT 1 FROM worker_job_leases LIMIT 1');
            return json({ ok: true });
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
          await recordUpdate(database(env.DATABASE_URL), channel, update);
          return json({ ok: true });
        }
        if (pathname.startsWith('/api/')) {
          const handler = endpoints.get(pathname.slice(5));
          if (!handler) throw new HttpError(404, 'NOT_FOUND');
          if (request.method !== 'POST') throw new HttpError(405, 'METHOD_NOT_ALLOWED');
          const user = await verifyTelegramUser(request.headers.get('X-Telegram-Init-Data'), env.TELEGRAM_BOT_TOKEN);
          if (!user) throw new HttpError(401, 'USER_REQUIRED');
          const input = await body(request);
          return json(await handler(database(env.DATABASE_URL), input, { initData: { user } }, {
            bot: bot(env.TELEGRAM_BOT_TOKEN), channelId: referralChannel(env.TELEGRAM_CHANNEL_ID),
          }));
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
        console.error('Worker request failed');
        return json({ code: 'SERVER_ERROR' }, 500);
      }
    },
    scheduled(event, env, ctx) {
      ctx.waitUntil(runScheduled(database(env.DATABASE_URL), bot(env.TELEGRAM_BOT_TOKEN), env, event));
    },
  };
}

export default createWorker();

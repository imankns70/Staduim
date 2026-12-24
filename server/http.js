import './register.js';
import { timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { verifyTelegramUser } from './telegramAuth.js';
import { database, EndpointError } from './sdk.js';

const endpointNames = ['player', 'leaderboard', 'predictions', 'invites',
  'adminQuestions', 'adminContest', 'readProbe', 'writeProbe'];
const endpoints = new Map(await Promise.all(endpointNames.map(async name => [name,
  (await import(`../tgcloud/endpoints/${name}.js`)).default,
])));
const { default: recordMembership } = await import('../tgcloud/handlers/chat_member.js');
const { default: expireQuizzes } = await import('../tgcloud/tasks/finalizeDailyQuiz.js');
const mime = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };
const dist = new URL('../dist/', import.meta.url);

class HttpError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
  }
}

function sendJson(response, status, payload) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(payload));
}

async function readJson(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] ?? '')) {
    throw new HttpError(415, 'INVALID_INPUT');
  }
  // Keep the connection usable long enough to reply with 413 when reading a chunked body.
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > 65536) throw new HttpError(413, 'INVALID_INPUT');
    chunks.push(chunk);
  }
  let data;
  try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch {
    throw new HttpError(400, 'INVALID_INPUT');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new HttpError(400, 'INVALID_INPUT');
  return data;
}

function webhookAuthenticated(value, secret) {
  if (!secret || typeof value !== 'string') return false;
  const received = Buffer.from(value);
  const expected = Buffer.from(secret);
  return received.length === expected.length && timingSafeEqual(received, expected);
}

export function createStadiumServer({
  botToken = process.env.TELEGRAM_BOT_TOKEN,
  webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET,
  referralChannel = process.env.TELEGRAM_REFERRAL_CHANNEL_ID,
} = {}) {
  if (!botToken || !process.env.NEON_APP_DATABASE_URL) throw new Error('Set TELEGRAM_BOT_TOKEN and NEON_APP_DATABASE_URL');
  if (referralChannel && !/^[A-Za-z0-9_-]{1,256}$/.test(webhookSecret ?? '')) {
    throw new Error('Set TELEGRAM_WEBHOOK_SECRET to enable channel invites');
  }

  return createServer(async (request, response) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    const path = request.url?.split('?')[0];
    try {
      if (request.method === 'GET' && path === '/healthz') return sendJson(response, 200, { ok: true });
      if (request.method === 'GET' && path === '/readyz') {
        try {
          await database.get('SELECT 1 AS ready');
          return sendJson(response, 200, { ok: true });
        } catch {
          return sendJson(response, 503, { ok: false });
        }
      }
      if (request.method === 'POST' && path === '/telegram/webhook') {
        if (!referralChannel || !webhookAuthenticated(request.headers['x-telegram-bot-api-secret-token'], webhookSecret)) {
          throw new HttpError(401, 'USER_REQUIRED');
        }
        const update = await readJson(request);
        if (update.chat_member) await recordMembership(update.chat_member);
        return sendJson(response, 200, { ok: true });
      }
      if (request.method === 'POST' && path?.startsWith('/api/')) {
        const handler = endpoints.get(path.slice('/api/'.length));
        if (!handler) throw new HttpError(404, 'NOT_FOUND');
        const user = verifyTelegramUser(request.headers['x-telegram-init-data'], botToken);
        if (!user) throw new HttpError(401, 'USER_REQUIRED');
        const result = await handler(await readJson(request), { initData: { user } });
        return sendJson(response, 200, result ?? null);
      }
      if (request.method === 'GET' || request.method === 'HEAD') {
        const isIndex = path === '/' || path === '/index.html';
        const asset = /^\/assets\/[\w.-]+(\.[a-z][a-z0-9]*)$/.exec(path ?? '');
        const contentType = isIndex ? 'text/html' : path === '/stadium-mini-app-cover.png' ? 'image/png' : mime[asset?.[1]];
        if (contentType) {
          const file = await readFile(new URL(isIndex ? 'index.html' : path.slice(1), dist));
          response.writeHead(200, { 'Content-Type': `${contentType}${/^(text\/|image\/svg)/.test(contentType) ? '; charset=utf-8' : ''}`,
            'Content-Length': file.length, 'Cache-Control': asset ? 'public, max-age=31536000, immutable' : 'no-cache' });
          return response.end(request.method === 'HEAD' ? undefined : file);
        }
      }
      throw new HttpError(404, 'NOT_FOUND');
    } catch (error) {
      if (error instanceof HttpError) return sendJson(response, error.status, { code: error.message });
      if (error instanceof EndpointError) {
        const code = error.parameters?.code ?? 'INVALID_INPUT';
        const status = code === 'USER_REQUIRED' ? 401 : code === 'ADMIN_REQUIRED' ? 403 : 400;
        return sendJson(response, status, { code });
      }
      if (error?.code === 'ENOENT') return sendJson(response, 404, { code: 'NOT_FOUND' });
      console.error('Hosted request failed');
      return sendJson(response, 500, { code: 'SERVER_ERROR' });
    }
  }, { requestTimeout: 20000, headersTimeout: 10000 });
}

export function startStadium() {
  const server = createStadiumServer();
  let sweepRunning = false;
  async function sweep() {
    if (sweepRunning) return;
    sweepRunning = true;
    try { await expireQuizzes(); } catch { console.warn('Quiz expiry sweep failed and will retry'); }
    finally { sweepRunning = false; }
  }
  const interval = setInterval(sweep, 60000).unref();
  server.once('close', () => clearInterval(interval));
  server.listen(Number(process.env.PORT ?? 3000), '0.0.0.0', () => {
    console.log(`STADIUM listening on port ${server.address().port}`);
    void sweep();
  });
}

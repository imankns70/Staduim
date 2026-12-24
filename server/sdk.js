import { createNeonDatabase, NEON_CONFIG_KEY } from '../tgcloud/lib/neon.js';
import { INVITE_CHANNEL_KEY } from '../tgcloud/lib/invites.js';

export class EndpointError extends Error {
  constructor(message, parameters) {
    super(message);
    this.parameters = parameters;
  }
}

export const fetch = (url, options) => globalThis.fetch(url, {
  ...options, redirect: 'error', signal: AbortSignal.timeout(10000),
});

export const kv = {
  async get(key) {
    if (key === 'stadium:payout-key') return process.env.PAYOUT_KEY;
    if (key === NEON_CONFIG_KEY) return process.env.NEON_APP_DATABASE_URL;
    if (key === INVITE_CHANNEL_KEY) return Number(process.env.TELEGRAM_REFERRAL_CHANNEL_ID) || null;
    return null;
  },
};

export const database = createNeonDatabase(fetch, () => kv.get(NEON_CONFIG_KEY));

// The hosted runtime sweeps expired attempts every minute and on startup.
export const tasks = { async enqueue() {} };

async function callBot(method, input) {
  const response = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  });
  const result = await response.json();
  if (!response.ok || !result.ok) {
    const error = new Error(`Telegram Bot API ${method} failed (HTTP ${response.status})`);
    error.telegramCode = result.error_code;
    throw error;
  }
  return result.result;
}

export const api = {
  getMe: () => callBot('getMe', {}),
  sendPhoto: input => callBot('sendPhoto', input),
  pinChatMessage: input => callBot('pinChatMessage', input),
  createChatInviteLink: input => callBot('createChatInviteLink', input),
  revokeChatInviteLink: input => callBot('revokeChatInviteLink', input),
  setWebhook: input => callBot('setWebhook', input),
  sendMessage: input => callBot('sendMessage', input),
};

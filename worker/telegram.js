const encoder = new TextEncoder();
const hmac = { name: 'HMAC', hash: 'SHA-256' };
const importKey = (bytes, use) => crypto.subtle.importKey('raw', bytes, hmac, false, [use]);

export async function verifyTelegramUser(initData, token, now = Date.now()) {
  if (!initData || initData.length > 16384 || !token) return null;
  const fields = new URLSearchParams(initData);
  if (new Set(fields.keys()).size !== fields.size) return null;
  const hash = fields.get('hash');
  const authDate = Number(fields.get('auth_date'));
  const age = Math.floor(now / 1000) - authDate;
  if (!/^[a-f0-9]{64}$/i.test(hash ?? '') || !Number.isSafeInteger(authDate) ||
      authDate <= 0 || age < -60 || age > 86400) return null;

  fields.delete('hash');
  fields.sort();
  const data = [...fields].map(([key, value]) => key + '=' + value).join('\n');
  const salt = await importKey(encoder.encode('WebAppData'), 'sign');
  const secret = await crypto.subtle.sign(hmac, salt, encoder.encode(token));
  const key = await importKey(secret, 'verify');
  const signature = Uint8Array.from(hash.match(/../g), byte => parseInt(byte, 16));
  if (!await crypto.subtle.verify(hmac, key, signature, encoder.encode(data))) return null;

  try {
    const user = JSON.parse(fields.get('user'));
    return Number.isSafeInteger(user?.id) && user.id > 0 ? user : null;
  } catch {
    return null;
  }
}

export function webhookAuthenticated(value, secret) {
  if (!/^[A-Za-z0-9_-]{1,256}$/.test(secret ?? '') ||
      typeof value !== 'string' || value.length !== secret.length) return false;
  let different = 0;
  for (let i = 0; i < secret.length; i++) different |= secret.charCodeAt(i) ^ value.charCodeAt(i);
  return different === 0;
}

export function telegramBot(token, fetchImpl = fetch) {
  async function call(method, input = {}) {
    if (!token) throw new Error('TELEGRAM_BOT_TOKEN is required');
    const multipart = input instanceof FormData;
    const response = await fetchImpl('https://api.telegram.org/bot' + token + '/' + method, {
      method: 'POST',
      headers: multipart ? undefined : { 'Content-Type': 'application/json' },
      body: multipart ? input : JSON.stringify(input),
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    });
    let payload;
    try { payload = await response.json(); } catch { throw new Error('Invalid Telegram response'); }
    if (!response.ok || !payload.ok) {
      const error = new Error('Telegram request failed');
      error.telegramCode = payload.error_code;
      if (response.status === 429 && payload.error_code === 429) {
        const retry = payload.parameters?.retry_after;
        error.retryAfterMs = Number.isSafeInteger(retry) && retry > 0 ? retry * 1000 : 60000;
      }
      throw error;
    }
    return payload.result;
  }
  return {
    answerCallbackQuery: input => call('answerCallbackQuery', input),
    setMyCommands: input => call('setMyCommands', input),
    setChatMenuButton: input => call('setChatMenuButton', input),
    getChatMenuButton: input => call('getChatMenuButton', input),
    createChatInviteLink: input => call('createChatInviteLink', input),
    revokeChatInviteLink: input => call('revokeChatInviteLink', input),
    sendMessage: input => call('sendMessage', input),
    pinChatMessage: input => call('pinChatMessage', input),
    sendPhoto(input) {
      if (typeof input.photo === 'string') return call('sendPhoto', input);
      const { chat_id: chatId, photo, caption, reply_markup: markup } = input;
      const data = new FormData();
      if (markup) data.set('reply_markup', JSON.stringify(markup));
      data.set('chat_id', String(chatId));
      data.set('photo', photo, 'stadium.png');
      data.set('caption', caption);
      return call('sendPhoto', data);
    },
    setWebhook: input => call('setWebhook', input),
    deleteWebhook: input => call('deleteWebhook', input),
    getWebhookInfo: () => call('getWebhookInfo'),
    getMe: () => call('getMe'),
    getChatMember: input => call('getChatMember', input),
  };
}

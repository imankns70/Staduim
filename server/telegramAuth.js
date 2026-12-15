import { createHmac, timingSafeEqual } from 'node:crypto';

export function verifyTelegramUser(initData, token, now = Date.now()) {
  if (typeof initData !== 'string' || !initData || !token) return null;
  const fields = new URLSearchParams(initData);
  if (new Set(fields.keys()).size !== fields.size) return null;
  const hash = fields.get('hash');
  if (!/^[a-f0-9]{64}$/i.test(hash ?? '')) return null;
  fields.delete('hash');
  fields.sort();
  const signed = [...fields].map(([key, value]) => `${key}=${value}`).join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(token).digest();
  const expected = createHmac('sha256', secret).update(signed).digest();
  if (!timingSafeEqual(expected, Buffer.from(hash, 'hex'))) return null;

  const authDate = Number(fields.get('auth_date'));
  const age = Math.floor(now / 1000) - authDate;
  if (!Number.isSafeInteger(authDate) || authDate <= 0 || age < -60 || age > 86400) return null;
  try {
    const user = JSON.parse(fields.get('user'));
    return Number.isSafeInteger(user?.id) && user.id > 0 ? user : null;
  } catch {
    return null;
  }
}

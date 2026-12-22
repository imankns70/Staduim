import { RequestError, requireId } from './auth.js';

const encoder = new TextEncoder();
const hex = bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
const bytes = value => Uint8Array.from(value.match(/../g), pair => parseInt(pair, 16));
const unavailable = () => new RequestError('BANK_UNAVAILABLE', 'Payment details unavailable');

async function bankKey(getKey, usage) {
  const key = await getKey?.();
  if (typeof key !== 'string' || !/^[a-f0-9]{64}$/i.test(key)) throw unavailable();
  return crypto.subtle.importKey('raw', bytes(key), 'AES-GCM', false, [usage]);
}

function parameters(user, kind, lastFour, iv) {
  return { name: 'AES-GCM', iv, additionalData: encoder.encode('payout:' + user + ':' + kind + ':' + lastFour) };
}

function normalize(kind, value) {
  const raw = typeof value === 'string' ? value.replace(/[۰-۹٠-٩]/g, d => String(d.charCodeAt(0) & 15))
    .replace(/[\s-]/g, '').toUpperCase() : '';
  if (kind === 'card') {
    if (/^\d{16}$/.test(raw) && !/^(\d)\1+$/.test(raw)) {
      const sum = Array.from(raw).reduce((total, digit, i) => {
        const n = Number(digit) * (i % 2 ? 1 : 2);
        return total + (n > 9 ? n - 9 : n);
      }, 0);
      if (sum % 10 === 0) return raw;
    }
    throw new RequestError('INVALID_CARD', 'Invalid card');
  }
  const digits = raw.replace(/^IR/, '');
  if (!/^\d{24}$/.test(digits) || /^0+$/.test(digits.slice(2)) ||
      BigInt(digits.slice(2) + '1827' + digits.slice(0, 2)) % 97n !== 1n) {
    throw new RequestError('INVALID_SHEBA', 'Invalid IBAN');
  }
  return 'IR' + digits;
}

export function maskedAccounts(db, user) {
  return db.all('SELECT kind, last_four AS "lastFour" FROM payout_accounts WHERE user_id = :user ORDER BY kind',
    { ':user': user });
}

export async function changeAccount(db, user, input, getKey) {
  const { kind } = input;
  if (!['card', 'sheba'].includes(kind)) throw new RequestError('INVALID_INPUT', 'Invalid account type');
  const bindings = { ':user': user, ':kind': kind };
  if (input.action === 'remove_account') {
    await db.run('DELETE FROM payout_accounts WHERE user_id = :user AND kind = :kind', bindings);
  } else {
    const value = normalize(kind, input.value);
    const key = await bankKey(getKey, 'encrypt');
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const lastFour = value.slice(-4);
    const encrypted = await crypto.subtle.encrypt(parameters(user, kind, lastFour, iv), key, encoder.encode(value));
    await db.run(
      `INSERT INTO payout_accounts (user_id, kind, encrypted_value, nonce, last_four)
       VALUES (:user, :kind, :value, :nonce, :last)
       ON CONFLICT (user_id, kind) DO UPDATE SET encrypted_value = excluded.encrypted_value,
         nonce = excluded.nonce, last_four = excluded.last_four`,
      { ...bindings, ':value': hex(encrypted), ':nonce': hex(iv), ':last': lastFour });
  }
  return maskedAccounts(db, user);
}

// Called only after settlePrize has verified the administrator and month.
export async function winnerAccounts(db, input, getKey) {
  const user = requireId(input.userId);
  const rows = await db.all(
    `SELECT b.kind, b.encrypted_value, b.nonce, b.last_four FROM prize_awards a
     JOIN payout_accounts b ON b.user_id = a.user_id
     WHERE a.user_id = :user AND a.month_start = :start
       AND NOT EXISTS (SELECT 1 FROM prize_payments p WHERE p.award_id = a.award_id)
     ORDER BY b.kind DESC`, { ':user': user, ':start': input.start });
  if (!rows.length) return [];
  const key = await bankKey(getKey, 'decrypt');
  return Promise.all(rows.map(async row => {
    try {
      const algorithm = parameters(user, row.kind, row.last_four, bytes(row.nonce));
      const decrypted = await crypto.subtle.decrypt(algorithm, key, bytes(row.encrypted_value));
      return { kind: row.kind, value: new TextDecoder().decode(decrypted), version: row.nonce };
    } catch { throw unavailable(); }
  }));
}

import { RequestError, requireAdmin } from './auth.js';
import { tehranSolarMonthStart, tehranSolarMonthEnd } from './tehranTime.js';

export async function monthlyPrize(db, start) {
  return await db.get('SELECT amount, winners, revision FROM monthly_prizes WHERE month_start = :start',
    { ':start': start }) ?? { amount: 0, winners: 0, revision: 0 };
}

export async function managePrize(db, input, ctx) {
  const admin = await requireAdmin(db, ctx);
  const now = Date.now();
  const current = tehranSolarMonthStart(now);
  const { start = current, amount, winners, revision } = input;
  if (!Number.isSafeInteger(start) || start <= 0 || start >= Date.UTC(9999, 10, 1) ||
      start !== tehranSolarMonthStart(start)) throw new RequestError('INVALID_INPUT', 'Invalid month');
  const month = { start, current, previous: tehranSolarMonthStart(start - 1), next: tehranSolarMonthEnd(start) };
  if (input.action === 'prize_settings') return { ...month, ...await monthlyPrize(db, start) };
  if (input.start == null || start < current || ![amount, winners, revision].every(Number.isSafeInteger) ||
      revision < 0 || winners < 0 || amount < winners || (amount === 0) !== (winners === 0)) {
    throw new RequestError('INVALID_INPUT', 'Invalid prize settings');
  }
  const saved = await db.get(
    `INSERT INTO monthly_prizes (month_start, amount, winners, revision, updated_by, updated_at)
     VALUES (:start, :amount, :winners, 1, :admin, :now)
     ON CONFLICT (month_start) DO UPDATE SET amount = excluded.amount, winners = excluded.winners,
       revision = monthly_prizes.revision + 1, updated_by = excluded.updated_by, updated_at = excluded.updated_at
     WHERE monthly_prizes.revision = :revision
     RETURNING amount, winners, revision`,
    { ':start': start, ':amount': amount, ':winners': winners, ':revision': revision, ':admin': admin, ':now': now });
  if (!saved) {
    const existing = await monthlyPrize(db, start);
    if (existing.amount === amount && existing.winners === winners) return { ...month, ...existing };
    throw new RequestError('PRIZE_CHANGED', 'Refresh prize settings');
  }
  return { ...month, ...saved };
}

// Use actual positions, not dense ranks. Split only the slots occupied by a tied group.
export function allocatePrize({ amount, winners }, rows) {
  const share = winners ? Math.floor(amount / winners) : 0;
  const cutoff = rows[winners - 1]?.score ?? null;
  let mine = 0;
  let allocated = 0;
  for (let i = 0; i < rows.length && i < winners;) {
    let end = i + 1;
    while (end < rows.length && rows[end].score === rows[i].score) end++;
    const value = Math.floor(share * (Math.min(end, winners) - i) / (end - i));
    for (; i < end; i++) {
      rows[i].prize = value;
      allocated += value;
      if (rows[i].isMine) mine = value;
    }
  }
  return { amount, winners, share, cutoff, mine, unallocated: amount - allocated };
}

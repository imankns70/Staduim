import { winnerAccounts } from './payoutAccounts.js';
import { RequestError, requireAdmin, requireId } from './auth.js';
import { championship } from './championship.js';
import { tehranSolarMonthStart } from './tehranTime.js';

const paymentFields = 'p.tracking_code AS "trackingCode", p.recorded_at AS "recordedAt", p.destination_kind AS "destinationKind", p.destination_last_four AS "destinationLastFour"';

export function userPrizes(db, userId) {
  return db.all(
    `SELECT a.month_start AS start, a.place_rank AS rank, a.amount, ${paymentFields}
     FROM prize_awards a LEFT JOIN prize_payments p ON p.award_id = a.award_id
     WHERE a.user_id = :user ORDER BY a.month_start DESC`, { ':user': userId });
}

async function finalReport(db, start) {
  const final = await db.get(
    'SELECT finalized_at AS "finalizedAt", unallocated FROM prize_finals WHERE month_start = :start',
    { ':start': start });
  if (!final) return null;
  const recipients = await db.all(
    `SELECT a.user_id AS "userId", a.alias, a.place_rank AS rank, a.score, a.amount, ${paymentFields}
     FROM prize_awards a LEFT JOIN prize_payments p ON p.award_id = a.award_id
     WHERE a.month_start = :start ORDER BY a.place_rank, a.user_id`, { ':start': start });
  return { ...final, recipients };
}

async function recordPayment(db, input, admin, now) {
  const { start } = input;
  const user = requireId(input.userId);
  const code = typeof input.trackingCode === 'string' ? input.trackingCode.trim() : '';
  if (!/^[A-Za-z0-9۰-۹٠-٩][A-Za-z0-9۰-۹٠-٩._/-]{0,79}$/.test(code)) {
    throw new RequestError('INVALID_TRACKING', 'Invalid tracking code');
  }
  const version = input.version ?? null;
  if (version !== null && (typeof version !== 'string' || !/^[a-f0-9]{24}$/.test(version))) {
    throw new RequestError('INVALID_INPUT', 'Invalid destination');
  }
  // Capture the exact account the admin reviewed. Legacy manual payments are allowed without a saved account.
  await db.run(
    `INSERT INTO prize_payments (award_id, tracking_code, recorded_at, recorded_by,
       destination_kind, destination_last_four, destination_nonce)
     SELECT a.award_id, :code, :now, :admin, b.kind, b.last_four, b.nonce FROM prize_awards a
     LEFT JOIN payout_accounts b ON b.user_id = a.user_id
     WHERE a.month_start = :start AND a.user_id = :user
       AND (b.nonce = :version OR (CAST(:version AS TEXT) IS NULL AND b.user_id IS NULL))
     ON CONFLICT (award_id) DO NOTHING`,
    { ':start': start, ':user': user, ':code': code, ':now': now, ':admin': admin, ':version': version });
  const report = await finalReport(db, start);
  const award = report?.recipients.find(row => row.userId === user);
  if (!award) throw new RequestError('INVALID_INPUT', 'No finalized award');
  if (!award.recordedAt) throw new RequestError('ACCOUNT_CHANGED', 'Refresh payment details');
  if (award.trackingCode !== code) throw new RequestError('ALREADY_PAID', 'Payment already recorded');
  return report;
}

export async function settlePrize(db, input, ctx, getPayoutKey) {
  const admin = await requireAdmin(db, ctx);
  const now = Date.now();
  const current = tehranSolarMonthStart(now);
  const { start } = input;
  if (!Number.isSafeInteger(start) || start <= 0 || start > current || start !== tehranSolarMonthStart(start) ||
      (input.action !== 'prize_report' && start === current)) {
    throw new RequestError('INVALID_INPUT', 'Choose a completed month');
  }
  if (input.action === 'winner_accounts') return winnerAccounts(db, input, getPayoutKey);
  if (input.action === 'record_payment') return recordPayment(db, input, admin, now);
  const saved = await finalReport(db, start);
  if (saved) return saved;
  const report = await championship(db, admin, { period: 'monthly', start }, now, true);
  const data = new TextEncoder().encode(JSON.stringify([start, report]));
  const digest = await crypto.subtle.digest('SHA-256', data);
  const preview = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  if (input.action === 'prize_report') return { ...report, preview };
  if (!report.recipients.length) throw new RequestError('INVALID_INPUT', 'No winners');
  if (input.preview !== preview) throw new RequestError('PRIZE_STALE', 'Review the new standings');

  // A unique month header and its awards commit together. Concurrent attempts read the first receipt.
  try {
    await db.transaction([
      { sql: 'SET TRANSACTION ISOLATION LEVEL READ COMMITTED' },
      { sql: `INSERT INTO prize_finals (month_start, finalized_at, finalized_by, unallocated)
              VALUES (:start, :now, :admin, :remaining)`,
        bindings: { ':start': start, ':now': now, ':admin': admin, ':remaining': report.unallocated } },
      ...report.recipients.map(row => ({
        sql: `INSERT INTO prize_awards (award_id, month_start, user_id, alias, place_rank, score, amount)
              VALUES (:id, :start, :user, :alias, :rank, :score, :amount)`,
        bindings: { ':id': start + '-' + row.userId, ':start': start, ':user': row.userId,
          ':alias': row.alias, ':rank': row.rank, ':score': row.score, ':amount': row.amount },
      })),
    ]);
  } catch (error) {
    const receipt = await finalReport(db, start);
    if (receipt) return receipt;
    throw error;
  }
  return finalReport(db, start);
}

import { requireUser, RequestError } from '../auth.js';
import { settlePrize } from '../prizeSettlements.js';
import { weeklyLeaderboard } from '../leaderboard.js';
import { championship } from '../championship.js';
import { sourceLeaderboard } from '../rankings.js';
import { managePrize } from '../monthlyPrizes.js';

export default async function leaderboard(db, input, ctx, { getPayoutKey } = {}) {
  const userId = requireUser(ctx);
  if (input.action === 'prize_settings' || input.action === 'save_prize') return managePrize(db, input, ctx);
  if (['prize_report', 'finalize_prize', 'winner_accounts', 'record_payment'].includes(input.action)) return settlePrize(db, input, ctx, getPayoutKey);
  if (input.action === 'championship') return championship(db, userId, input);
  if (input.action === 'ranking') return sourceLeaderboard(db, userId, input);
  if (input.action !== 'weekly') throw new RequestError('INVALID_INPUT', 'Unknown action');
  return weeklyLeaderboard(db, userId, input.weekStart);
}

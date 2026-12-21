import { requireUser, RequestError } from '../auth.js';
import { weeklyLeaderboard } from '../leaderboard.js';
import { championship } from '../championship.js';
import { sourceLeaderboard } from '../rankings.js';

export default function leaderboard(db, input, ctx) {
  const userId = requireUser(ctx);
  if (input.action === 'championship') return championship(db, userId, input);
  if (input.action === 'ranking') return sourceLeaderboard(db, userId, input);
  if (input.action !== 'weekly') throw new RequestError('INVALID_INPUT', 'Unknown action');
  return weeklyLeaderboard(db, userId, input.weekStart);
}

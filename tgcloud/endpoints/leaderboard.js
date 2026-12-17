import { EndpointError } from 'sdk';
import { getDatabase } from '../lib/storage.js';
import { endpoint, requireUser, RequestError } from '../lib/auth.js';
import { weeklyLeaderboard } from '../lib/leaderboard.js';
import { championship } from '../lib/championship.js';
import { sourceLeaderboard } from '../lib/rankings.js';

export default endpoint((db, input, ctx) => {
  const userId = requireUser(ctx);
  if (input.action === 'championship') return championship(db, userId, input);
  if (input.action === 'ranking') return sourceLeaderboard(db, userId, input);
  if (input.action !== 'weekly') throw new RequestError('INVALID_INPUT', 'Unknown action');
  return weeklyLeaderboard(db, userId, input.weekStart);
}, getDatabase, EndpointError);

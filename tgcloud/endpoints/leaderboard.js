import { EndpointError, kv } from 'sdk';
import { endpoint } from '../lib/auth.js';
import { getDatabase } from '../lib/storage.js';
import leaderboard from '../lib/application/leaderboard.js';

export default endpoint((db, input, ctx) => leaderboard(db, input, ctx, {
  getPayoutKey: () => kv.get('stadium:payout-key', { consistent: true }),
}), getDatabase, EndpointError);

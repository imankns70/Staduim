import { EndpointError, tasks, kv } from 'sdk';
import { endpoint } from '../lib/auth.js';
import { getDatabase } from '../lib/storage.js';
import player from '../lib/application/player.js';

export default endpoint((db, input, ctx) => player(db, input, ctx, {
  getPayoutKey: () => kv.get('stadium:payout-key', { consistent: true }),
  scheduleQuiz: (userId, deadline) => tasks.enqueue('finalizeDailyQuiz', { userId }, { at: Math.ceil(deadline / 1000) }),
}), getDatabase, EndpointError);

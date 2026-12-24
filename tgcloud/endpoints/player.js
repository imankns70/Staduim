import { EndpointError, kv } from 'sdk';
import { endpoint } from '../lib/auth.js';
import { getDatabase } from '../lib/storage.js';
import player from '../lib/application/player.js';

export default endpoint((db, input, ctx) => player(db, input, ctx, {
  getPayoutKey: () => kv.get('stadium:payout-key', { consistent: true }),
}), getDatabase, EndpointError);

import { api, EndpointError, kv } from 'sdk';
import { endpoint } from '../lib/auth.js';
import { getDatabase } from '../lib/storage.js';
import { INVITE_CHANNEL_KEY, referralChannel } from '../lib/invites.js';
import invites from '../lib/application/invites.js';

export default endpoint(async (db, input, ctx) => invites(db, input, ctx, {
  bot: api, channelId: referralChannel(await kv.get(INVITE_CHANNEL_KEY, { consistent: true })),
}), getDatabase, EndpointError);

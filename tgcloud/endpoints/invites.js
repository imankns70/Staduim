import { api, EndpointError, kv } from 'sdk';
import { endpoint, requireAdmin, requireUser, RequestError } from '../lib/auth.js';
import { getOrCreateUser } from '../lib/db.js';
import { getChannelInvite, INVITE_CHANNEL_KEY, INVITE_REWARDS, reconcileInviteRewards,
  referralChannel, referralReport } from '../lib/invites.js';
import { getDatabase } from '../lib/storage.js';

export default endpoint(async (db, input, ctx) => {
  const userId = requireUser(ctx);
  const channelId = referralChannel(await kv.get(INVITE_CHANNEL_KEY, { consistent: true }));
  switch (input.action) {
    case 'get_link':
      await getOrCreateUser(db, userId, ctx.initData.user);
      return { url: await getChannelInvite(db, api, userId, channelId) };
    case 'get_progress': {
      const now = Date.now();
      await reconcileInviteRewards(db, 0, now + 1, now);
      return { configured: channelId !== null, rewards: INVITE_REWARDS, ...await referralReport(db, userId, channelId) };
    }
    case 'report':
      await requireAdmin(db, ctx);
      return referralReport(db, null, channelId);
    default:
      throw new RequestError('INVALID_INPUT', 'Unknown action');
  }
}, getDatabase, EndpointError);

import { manageDigest } from '../digestSettings.js';
import { manageChannel } from '../channelPosts.js';
import { requireAdmin, requireUser, RequestError } from '../auth.js';
import { getOrCreateUser } from '../db.js';
import { getChannelInvite, inviteQuota, INVITE_REWARDS, reconcileInviteRewards,
  referralReport } from '../invites.js';

export default async function invites(db, input, ctx, { bot, channelId }) {
  const userId = requireUser(ctx);
  switch (input.action) {
    case 'digest_settings':
    case 'preview_digest':
    case 'preview_evening':
    case 'save_digest':
      await requireAdmin(db, ctx);
      return manageDigest(db, channelId, input);
    case 'channel_settings':
    case 'save_channel':
    case 'publish_channel':
      await requireAdmin(db, ctx);
      return manageChannel(db, bot, channelId, input);
    case 'get_link':
      await getOrCreateUser(db, userId, ctx.initData.user);
      return { url: await getChannelInvite(db, bot, userId, channelId) };
    case 'get_progress': {
      const now = Date.now();
      await reconcileInviteRewards(db, 0, now + 1, now);
      return { quota: await inviteQuota(db, userId, now), configured: channelId !== null, rewards: INVITE_REWARDS, ...await referralReport(db, userId, channelId) };
    }
    case 'report':
      await requireAdmin(db, ctx);
      return referralReport(db, null, channelId);
    default:
      throw new RequestError('INVALID_INPUT', 'Unknown action');
  }
}

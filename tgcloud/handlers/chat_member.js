import { kv } from 'sdk';
import { INVITE_CHANNEL_KEY, recordChannelMembership, referralChannel } from '../lib/invites.js';
import { getDatabase } from '../lib/storage.js';

export default async function (membership) {
  const channelId = referralChannel(await kv.get(INVITE_CHANNEL_KEY, { consistent: true }));
  return recordChannelMembership(getDatabase(), channelId, membership);
}

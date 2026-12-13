import { api, kv } from 'sdk';
import { RequestError } from '../lib/auth.js';
import { INVITE_CHANNEL_KEY, referralChannel } from '../lib/invites.js';

export default async function (input = {}) {
  const channelId = referralChannel(input.channelId);
  if (!channelId || (await api.getChat({ chat_id: channelId })).type !== 'channel') {
    throw new RequestError('INVALID_INPUT', 'Choose a Telegram channel');
  }
  const bot = await api.getMe();
  const membership = await api.getChatMember({ chat_id: channelId, user_id: bot.id });
  if (membership.status !== 'creator' && !(membership.status === 'administrator' && membership.can_invite_users)) {
    throw new RequestError('INVALID_INPUT', 'The bot needs permission to invite channel members');
  }
  await kv.set(INVITE_CHANNEL_KEY, channelId);
  return { channelId };
}

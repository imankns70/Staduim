import { telegramBot } from '../worker/telegram.js';
import { commands } from '../worker/bot.js';

const [action, origin] = process.argv.slice(2);
const { TELEGRAM_BOT_TOKEN, TELEGRAM_BOT_USERNAME, TELEGRAM_WEBHOOK_SECRET } = process.env;

try {
  if (!['status', 'register', 'unregister'].includes(action) || !TELEGRAM_BOT_TOKEN || !TELEGRAM_BOT_USERNAME) {
    throw new Error('Provide status, register or unregister and configure the intended bot credentials');
  }
  const bot = telegramBot(TELEGRAM_BOT_TOKEN);
  const identity = await bot.getMe();
  if (identity.username?.toLowerCase() !== TELEGRAM_BOT_USERNAME.replace(/^@/, '').toLowerCase()) {
    throw new Error('Bot identity does not match configuration');
  }

  let expected;
  if (origin != null) {
    const url = URL.parse(origin);
    if (!url || url.protocol !== 'https:' || url.username || url.password ||
        url.pathname !== '/' || url.search || url.hash) throw new Error('Provide a public HTTPS origin');
    expected = new URL('/telegram/webhook', url).href;
  }

  if (action === 'register') {
    if (!expected || !/^[A-Za-z0-9_-]{1,256}$/.test(TELEGRAM_WEBHOOK_SECRET ?? '')) {
      throw new Error('Provide the Worker origin and webhook secret');
    }
    await bot.setMyCommands({ commands, scope: { type: 'all_private_chats' } });
    await bot.setWebhook({
      url: expected, secret_token: TELEGRAM_WEBHOOK_SECRET,
      allowed_updates: ['message', 'callback_query', 'chat_member'], drop_pending_updates: false,
    });
  } else if (action === 'unregister') {
    await bot.deleteWebhook({ drop_pending_updates: false });
  }

  const info = await bot.getWebhookInfo();
  const channelId = process.env.TELEGRAM_REFERRAL_CHANNEL_ID ?? process.env.TELEGRAM_CHANNEL_ID;
  let channelAccess = { configured: Boolean(channelId), ready: false };
  if (channelId) {
    try {
      const member = await bot.getChatMember({ chat_id: channelId, user_id: identity.id });
      const isAdmin = member.status === 'administrator' || member.status === 'creator';
      channelAccess = {
        configured: true,
        status: member.status,
        isAdmin,
        canInviteUsers: member.status === 'creator' || member.can_invite_users === true,
        ready: isAdmin && (member.status === 'creator' || member.can_invite_users === true),
      };
    } catch {
      channelAccess = { configured: true, ready: false, checkFailed: true };
    }
  }
  console.log(JSON.stringify({ bot: identity.username, configured: Boolean(info.url),
    matchesExpected: expected === undefined ? undefined : info.url === expected,
    pendingUpdates: info.pending_update_count, lastErrorAt: info.last_error_date,
    allowedUpdates: info.allowed_updates, channelAccess }, null, 2));
} catch {
  console.error('Webhook operation failed. Verify the bot identity, credentials and HTTPS origin.');
  process.exitCode = 1;
}

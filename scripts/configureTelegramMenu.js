import { telegramBot } from '../worker/telegram.js';

const { TELEGRAM_BOT_TOKEN, TELEGRAM_BOT_USERNAME } = process.env;

try {
  if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_BOT_USERNAME) {
    throw new Error('TELEGRAM_BOT_TOKEN and TELEGRAM_BOT_USERNAME are required');
  }

  const bot = telegramBot(TELEGRAM_BOT_TOKEN);
  const identity = await bot.getMe();
  const expectedUsername = TELEGRAM_BOT_USERNAME.replace(/^@/, '').toLowerCase();
  if (identity.username?.toLowerCase() !== expectedUsername) {
    throw new Error('Bot identity does not match TELEGRAM_BOT_USERNAME');
  }

  // Restore Telegram's native default Menu button instead of a custom Web App button.
  await bot.setChatMenuButton({ menu_button: { type: 'default' } });

  const configured = await bot.getChatMenuButton();
  if (configured.type !== 'default') {
    throw new Error('Telegram did not restore the default menu button');
  }

  console.log(JSON.stringify({
    configured: true,
    bot: identity.username,
    menuButton: configured,
  }, null, 2));
} catch (error) {
  console.error('Could not restore Telegram default menu button:', error.message);
  process.exitCode = 1;
}

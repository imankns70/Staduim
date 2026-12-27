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

  const setResult = await bot.setChatMenuButton({ menu_button: { type: 'default' } });
  const configured = await bot.getChatMenuButton();

  console.log(JSON.stringify({
    bot: identity.username,
    setResult,
    menuButton: configured,
    isDefault: configured.type === 'default',
  }, null, 2));
} catch (error) {
  console.error('Could not restore Telegram default menu button:', error.message);
  process.exitCode = 1;
}

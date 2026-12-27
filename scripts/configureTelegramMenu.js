import { telegramBot } from '../worker/telegram.js';

const { TELEGRAM_BOT_TOKEN, TELEGRAM_BOT_USERNAME } = process.env;
const MINI_APP_URL = 'https://stadium.cafegharardad.ir/';
// Prefix with RIGHT-TO-LEFT MARK so Telegram's mobile UI treats the label as RTL.
const MENU_TEXT = '\u200Fاستادیوم';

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

  await bot.setChatMenuButton({
    menu_button: {
      type: 'web_app',
      text: MENU_TEXT,
      web_app: { url: MINI_APP_URL },
    },
  });

  const configured = await bot.getChatMenuButton();
  if (configured.type !== 'web_app' || configured.text !== MENU_TEXT ||
      configured.web_app?.url !== MINI_APP_URL) {
    throw new Error('Telegram did not return the expected chat menu button configuration');
  }

  console.log(JSON.stringify({
    configured: true,
    bot: identity.username,
    menuButton: configured,
  }, null, 2));
} catch (error) {
  console.error('Could not configure Telegram menu button:', error.message);
  process.exitCode = 1;
}

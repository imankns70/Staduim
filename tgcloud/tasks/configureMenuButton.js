import { api } from 'sdk';

const MENU_TEXT = 'ورود استادیوم';

export default async function (input = {}) {
  const rawUrl = typeof input.url === 'string' ? input.url.trim() : '';
  let url;
  try { url = new URL(rawUrl); } catch { throw new Error('A valid HTTPS Mini App URL is required'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error('Mini App URL must be HTTPS and must not contain credentials, query parameters or a fragment');
  }

  const bot = await api.getMe();
  await api.setChatMenuButton({
    menu_button: {
      type: 'web_app',
      text: MENU_TEXT,
      web_app: { url: url.toString() },
    },
  });

  return {
    configured: true,
    botUsername: bot.username,
    text: MENU_TEXT,
    url: url.toString(),
  };
}

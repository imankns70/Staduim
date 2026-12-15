import './register.js';
import { api } from './sdk.js';
import { RequestError } from '../tgcloud/lib/auth.js';
import { referralChannel } from '../tgcloud/lib/invites.js';

async function setWebhook({ origin }) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!token || !/^[A-Za-z0-9_-]{1,256}$/.test(secret ?? '') || !referralChannel(process.env.TELEGRAM_REFERRAL_CHANNEL_ID)) {
    throw new RequestError('INVALID_INPUT', 'Configure the bot token, referral channel and webhook secret first');
  }
  const url = URL.parse(origin);
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new RequestError('INVALID_INPUT', 'Provide the public HTTPS origin of the service');
  }
  return api.setWebhook({ url: new URL('/telegram/webhook', url).href, secret_token: secret, allowed_updates: ['chat_member'] });
}

const tasks = ['provisionAdmin', 'managePredictionMatch', 'settlePrediction', 'finalizeDailyQuiz', 'setWebhook'];
const name = process.argv[2];
if (!tasks.includes(name)) {
  console.error('Choose an owner task: ' + tasks.join(', '));
  process.exitCode = 1;
} else {
  try {
    let text = process.argv[3];
    if (text === undefined && !process.stdin.isTTY) {
      process.stdin.setEncoding('utf8');
      text = '';
      for await (const chunk of process.stdin) text += chunk;
    }
    const input = JSON.parse(text?.trim() || '{}');
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new SyntaxError('Expected JSON object');
    const task = name === 'setWebhook' ? setWebhook : (await import(`../tgcloud/tasks/${name}.js`)).default;
    const result = await task(input);
    console.log(JSON.stringify(result ?? { ok: true }, null, 2));
  } catch (error) {
    console.error(error instanceof SyntaxError ? 'Provide a JSON object' :
      error instanceof RequestError ? error.message : 'Owner task failed. Check service configuration and access.');
    process.exitCode = 1;
  }
}

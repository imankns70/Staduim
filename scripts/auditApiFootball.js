import { apiFootballAudit, collectApiFootball } from '../tgcloud/lib/apiFootball.js';

const [options = '{}'] = process.argv.slice(2);
const snapshot = await collectApiFootball(
  (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(15000) }),
  process.env.API_FOOTBALL_KEY, JSON.parse(options),
);
console.log(JSON.stringify(apiFootballAudit(snapshot), null, 2));

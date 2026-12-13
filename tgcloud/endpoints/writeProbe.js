import { EndpointError } from 'sdk';
import { getDatabase } from '../lib/storage.js';
import { verifiedUserId, writeProbe } from '../lib/probe.js';

export default async function (_input, ctx) {
  const userId = verifiedUserId(ctx);
  if (userId === null) {
    throw new EndpointError('Verified Telegram user required', { code: 'USER_REQUIRED' });
  }
  return writeProbe(getDatabase(), userId);
}

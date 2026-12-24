import { eveningMatch } from './eveningMatch.js';
import { RequestError } from './auth.js';
import { buildDigest } from './digestData.js';
import { digestPoster } from './digestPoster.js';

const defaults = { enabled: true, evening: true, photo: true, predictions: true, quiz: true, weekly: true, finals: true };

export async function digestSettings(db, channelId) {
  const row = await db.get('SELECT revision, target_minute AS minute, options FROM channel_digest_settings WHERE channel_id = :id',
    { ':id': channelId });
  return { channelId, minute: row?.minute ?? 15, revision: row?.revision ?? 0,
    ...defaults, ...JSON.parse(row?.options ?? '{}') };
}

export async function manageDigest(db, channelId, input) {
  if (!channelId) throw new RequestError('CHANNEL_MISSING', 'Channel not configured');
  const current = await digestSettings(db, channelId);
  if (input.action === 'digest_settings') return current;
  const stale = () => { throw new RequestError('CHANNEL_CHANGED', 'Reload settings'); };
  if (input.channelId !== channelId || current.revision !== input.revision) stale();
  if (input.action === 'preview_evening') {
    const match = await eveningMatch(db, Date.now());
    return match && { text: match.text, reason: match.reason };
  }
  const options = {};
  for (const key of Object.keys(defaults)) {
    if (key === 'evening' && input.evening === undefined) {
      options.evening = current.evening;
      continue;
    }
    if (typeof input[key] !== 'boolean') throw new RequestError('INVALID_INPUT', 'Invalid section');
    options[key] = input[key];
  }
  if (input.action === 'preview_digest') {
    const data = await buildDigest(db, Date.now(), options);
    return data ? { caption: data.caption, poster: options.photo ? digestPoster(data) : null, text: data.text } : null;
  }
  if (input.action !== 'save_digest' || !Number.isInteger(input.minute) || input.minute < 0 || input.minute > 59)
    throw new RequestError('INVALID_INPUT', 'Invalid publication time');
  const result = await db.run(`INSERT INTO channel_digest_settings (channel_id, revision, target_minute, options)
    VALUES (:id, 1, :minute, :options) ON CONFLICT (channel_id) DO UPDATE SET
    revision = channel_digest_settings.revision + 1, target_minute = excluded.target_minute, options = excluded.options
    WHERE channel_digest_settings.revision = :revision`, { ':id': channelId, ':revision': current.revision,
    ':minute': input.minute, ':options': JSON.stringify(options) });
  if (!result.rowsAffected) stale();
  return digestSettings(db, channelId);
}

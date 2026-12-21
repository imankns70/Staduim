import { channelMembershipStatement } from '../tgcloud/lib/invites.js';

export async function recordUpdate(db, channel, update, now = Date.now()) {
  const receipt = `INSERT INTO worker_telegram_updates (update_id, received_at)
    VALUES (:update, :received) ON CONFLICT (update_id) DO NOTHING`;
  const bindings = { ':update': update.update_id, ':received': now };
  const membership = update.chat_member && channelMembershipStatement(channel, update.chat_member, true);
  if (!membership) return db.run(receipt, bindings);

  // The receiving and membership statements share a single atomic PostgreSQL command.
  return db.run('WITH accepted AS (' + receipt + ' RETURNING update_id) ' + membership.sql,
    { ...bindings, ...membership.bindings });
}

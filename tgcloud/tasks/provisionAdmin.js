import { getDatabase } from '../lib/storage.js';
import { requireId } from '../lib/auth.js';

export default async function (input) {
  const userId = requireId(input.userId);
  const now = Date.now();
  await getDatabase().run(
    `INSERT INTO users (user_id, is_admin, created_at, updated_at) VALUES (:id, 1, :now, :now)
     ON CONFLICT (user_id) DO UPDATE SET is_admin = 1, updated_at = excluded.updated_at`,
    { ':id': userId, ':now': now },
  );
}

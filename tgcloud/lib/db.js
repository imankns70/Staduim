export async function getOrCreateUser(db, userId, user = {}) {
  const now = Date.now();
  await db.run(
    `INSERT INTO users (user_id, username, first_name, last_name, is_admin, created_at, updated_at)
     VALUES (:id, :username, :firstName, :lastName, 0, :now, :now)
     ON CONFLICT (user_id) DO UPDATE SET
       username = excluded.username, first_name = excluded.first_name,
       last_name = excluded.last_name, updated_at = excluded.updated_at`,
    {
      ':id': userId, ':username': user.username ?? null, ':firstName': user.first_name ?? null,
      ':lastName': user.last_name ?? null, ':now': now,
    },
  );
}

export async function getUserProfile(db, userId) {
  return db.get(
    `SELECT user_id, username, first_name, last_name, is_admin, display_name
     FROM users WHERE user_id = :id`,
    { ':id': userId },
  );
}

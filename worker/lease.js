export const databaseClock = 'CAST(FLOOR(EXTRACT(EPOCH FROM clock_timestamp()) * 1000) AS BIGINT)';

export const ownsLease = 'EXISTS (SELECT 1 FROM worker_job_leases WHERE job = :job AND owner = :owner' +
  ' AND expires_at > ' + databaseClock + ' FOR SHARE)';

export async function withLease(db, job, work, durationMs = 90000) {
  const bindings = { ':job': job, ':owner': crypto.randomUUID() };
  const lease = await db.get(
    'INSERT INTO worker_job_leases AS l (job, owner, expires_at) ' +
    'VALUES (:job, :owner, ' + databaseClock + ' + :duration) ' +
    'ON CONFLICT (job) DO UPDATE SET owner = EXCLUDED.owner, expires_at = ' + databaseClock + ' + :duration ' +
    'WHERE l.expires_at <= ' + databaseClock + ' RETURNING owner',
    { ...bindings, ':duration': durationMs },
  );
  if (!lease) return false;
  try {
    await work(bindings);
    return true;
  } finally {
    await db.run('UPDATE worker_job_leases SET expires_at = 0 WHERE job = :job AND owner = :owner', bindings);
  }
}

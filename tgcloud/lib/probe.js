const readQuery = 'SELECT created_at AS "createdAt" FROM connection_probes WHERE user_id = :userId';
const writeQuery = `
  INSERT INTO connection_probes (user_id, created_at)
  VALUES (:userId, :createdAt)
  ON CONFLICT (user_id) DO NOTHING
`;

export function verifiedUserId(ctx) {
  const id = ctx?.initData?.user?.id;
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export async function readProbe(db, userId) {
  const record = await db.get(readQuery, { ':userId': userId });
  return { userId, record: record ?? null };
}

export async function writeProbe(db, userId) {
  await db.run(writeQuery, { ':userId': userId, ':createdAt': Date.now() });
  const result = await readProbe(db, userId);
  if (!result.record) {
    throw new Error('Probe write could not be read back');
  }
  return result;
}

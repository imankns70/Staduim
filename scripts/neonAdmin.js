import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { createNeonDatabase } from '../tgcloud/lib/neon.js';

const directory = new URL('../database/neon/', import.meta.url);
const connectionString = process.env.DATABASE_URL?.trim() ||
  await readFile(new URL('../.neon/database-url', import.meta.url), 'utf8').then(text => text.trim(), error => {
    if (error.code === 'ENOENT') throw new Error('Set DATABASE_URL locally to the Neon owner URL.');
    throw error;
  });
const db = createNeonDatabase((url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(20000) }), () => connectionString);

await db.run(`
  CREATE TABLE IF NOT EXISTS stadium_migrations (
    filename TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )
`);
for (const filename of (await readdir(directory)).filter(name => /^\d+_[a-z0-9_]+\.sql$/.test(name)).sort()) {
  const source = (await readFile(new URL(filename, directory), 'utf8')).replaceAll('\r\n', '\n');
  const checksum = createHash('sha256').update(source).digest('hex');
  const applied = await db.get('SELECT checksum FROM stadium_migrations WHERE filename = :filename', { ':filename': filename });
  if (applied) {
    if (applied.checksum !== checksum) throw new Error('Applied migration was edited: ' + filename);
    console.log('Already applied: ' + filename);
    continue;
  }
  // Migration files use one top-level statement per delimiter line and no procedural SQL.
  const statements = source.split(/;[ \t]*(?:\n|$)/).map(text => text.trim()).filter(Boolean);
  await db.transaction([
    ...statements.map(sql => ({ sql })),
    {
      sql: 'INSERT INTO stadium_migrations (filename, checksum) VALUES (:filename, :checksum)',
      bindings: { ':filename': filename, ':checksum': checksum },
    },
  ]);
  console.log('Applied: ' + filename);
}

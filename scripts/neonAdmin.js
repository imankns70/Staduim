import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { Client } from '@neondatabase/serverless';
import { neonSqlUrl } from '../tgcloud/lib/neon.js';

const directory = new URL('../database/neon/', import.meta.url);
// Already published files are immutable. Mark new online-safe files at their first line.
const reviewedOnline = new Set(['021_prediction_result_views.sql', '022_channel_posts.sql']);

export async function migrate(client, online, folder = directory) {
  await client.query(online ? "SET lock_timeout = '750ms'" : "SET lock_timeout = '5s'");
  await client.query(online ? "SET statement_timeout = '5s'" : "SET statement_timeout = '120s'");
  const { rows: [lock] } = await client.query('SELECT pg_try_advisory_lock(578721, 1) AS acquired');
  if (!lock.acquired) throw new Error('Another Stadium migration is running on this database.');

  await client.query(`
    CREATE TABLE IF NOT EXISTS stadium_migrations (
      filename TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
  const filenames = (await readdir(folder)).filter(name => /^\d+_[a-z0-9_]+\.sql$/.test(name)).sort();
  const { rows } = await client.query('SELECT filename, checksum FROM stadium_migrations');
  const applied = new Map(rows.map(row => [row.filename, row.checksum]));
  if (rows.some(row => !filenames.includes(row.filename))) {
    throw new Error('Database contains a migration missing from this checkout.');
  }

  const pending = [];
  for (const filename of filenames) {
    const source = (await readFile(new URL(filename, folder), 'utf8')).replaceAll('\r\n', '\n');
    const checksum = createHash('sha256').update(source).digest('hex');
    if (applied.has(filename)) {
      if (applied.get(filename) !== checksum) throw new Error('Applied migration was edited: ' + filename);
    } else {
      pending.push({ filename, source, checksum });
    }
  }
  if (online) {
    const blocked = pending.filter(({ filename, source }) =>
      !reviewedOnline.has(filename) && !/^-- online-safe\n/.test(source));
    if (blocked.length) {
      throw new Error('Pending migrations require a planned release: ' + blocked.map(row => row.filename).join(', '));
    }
  }

  for (const { filename, source, checksum } of pending) {
    // Migration files use one top-level statement per delimiter line.
    const statements = source.split(/;[ \t]*(?:\n|$)/).map(text => text.trim()).filter(Boolean);
    await client.query('BEGIN');
    try {
      for (const sql of statements) await client.query(sql);
      await client.query('INSERT INTO stadium_migrations (filename, checksum) VALUES ($1, $2)', [filename, checksum]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      const state = /^[0-9A-Z]{5}$/.test(error.code) ? ' (SQLSTATE ' + error.code + ')' : '';
      throw new Error('Migration failed: ' + filename + state);
    }
    console.log('Applied: ' + filename);
  }
  if (!pending.length) console.log('No pending Neon migrations.');
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 1 || args[0] !== '--online')) {
    throw new Error('Usage: npm run neon:migrate -- [--online]');
  }
  const configured = process.env.DATABASE_URL?.trim();
  if (process.env.CI && !configured) throw new Error('Set the CI database owner secret.');
  const connectionString = configured || await readFile(new URL('../.neon/database-url', import.meta.url), 'utf8')
    .then(text => text.trim(), error => {
      if (error.code === 'ENOENT') throw new Error('Set DATABASE_URL locally to the Neon owner URL.');
      throw error;
    });
  neonSqlUrl(connectionString);
  const direct = new URL(connectionString);
  direct.hostname = direct.hostname.replace(/-pooler(?=\.)/, '');
  const client = new Client({ connectionString: direct.href, connectionTimeoutMillis: 15000 });
  client.on('error', () => { console.error('Neon migration connection was interrupted.'); process.exitCode = 1; });
  try {
    try { await client.connect(); }
    catch { throw new Error('Could not connect to Neon with the migration role.'); }
    await migrate(client, args[0] === '--online');
  } finally {
    await client.end();
  }
}

if (import.meta.main) main().catch(error => {
  // Driver diagnostics can contain SQL or server details. Only print controlled messages.
  const message = error.code ? 'Neon migration could not complete.' : error.message;
  console.error(message);
  process.exitCode = 1;
});

import assert from 'node:assert/strict';
import { mkdtemp, rm, rmdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { migrate } from '../scripts/neonAdmin.js';

test('online migrations preflight all pending files and record only committed changes', async t => {
  const path = await mkdtemp(join(tmpdir(), 'stadium-migrations-'));
  const folder = pathToFileURL(path + sep);
  const db = new PGlite();
  const first = new URL('001_create_receipts.sql', folder);
  const next = new URL('002_insert_receipt.sql', folder);
  t.after(async () => {
    await db.close();
    await rm(first, { force: true });
    await rm(next, { force: true });
    await rmdir(path);
  });
  const ledger = async () => (await db.query('SELECT filename FROM stadium_migrations ORDER BY filename')).rows;
  const initial = '-- online-safe\nCREATE TABLE receipts (id INTEGER PRIMARY KEY);\n';
  await writeFile(first, initial);
  await writeFile(next, 'INSERT INTO receipts VALUES (1);\n');

  await assert.rejects(migrate(db, true, folder), /planned release: 002_insert_receipt.sql/);
  assert.deepEqual(await ledger(), []);

  await writeFile(next, '-- online-safe\nINSERT INTO receipts VALUES (1);\nINSERT INTO receipts VALUES (1);\n');
  await assert.rejects(migrate(db, true, folder), /002_insert_receipt.sql.*23505/);
  assert.deepEqual(await ledger(), [{ filename: '001_create_receipts.sql' }]);
  assert.deepEqual((await db.query('SELECT id FROM receipts')).rows, []);

  await writeFile(next, '-- online-safe\nINSERT INTO receipts VALUES (1);\n');
  await migrate(db, true, folder);
  await migrate(db, true, folder);
  assert.deepEqual((await db.query('SELECT id FROM receipts')).rows, [{ id: 1 }]);

  await writeFile(first, initial + '-- Edited after application\n');
  await assert.rejects(migrate(db, true, folder), /Applied migration was edited: 001_create_receipts.sql/);
});

import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { readProbe, verifiedUserId, writeProbe } from '../tgcloud/lib/probe.js';

function openProbeDatabase(path) {
  const sqlite = new DatabaseSync(path);
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS connection_probes (
      user_id INTEGER PRIMARY KEY,
      created_at INTEGER NOT NULL
    )
  `);
  return {
    sqlite,
    db: {
      async get(sql, bindings) {
        return sqlite.prepare(sql).get(bindings);
      },
      async run(sql, bindings) {
        return sqlite.prepare(sql).run(bindings);
      },
    },
  };
}

test('accepts a user only from Serverless context', () => {
  assert.equal(verifiedUserId({ initData: { user: { id: 2 ** 40 } } }), 2 ** 40);
  assert.equal(verifiedUserId({ user: { id: 123 } }), null);
  assert.equal(verifiedUserId({ initData: {} }), null);
  assert.equal(verifiedUserId({ initData: { user: { id: '123' } } }), null);
  assert.equal(verifiedUserId({ initData: { user: { id: -1 } } }), null);
});

test('writes one SQLite row per user and preserves the row after reopening', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'stadium-probe-'));
  const path = join(folder, 'probe.sqlite');
  let connection = openProbeDatabase(path);

  try {
    assert.deepEqual(await readProbe(connection.db, 11), { userId: 11, record: null });
    const written = await writeProbe(connection.db, 11);
    assert.ok(written.record.createdAt > 0);
    assert.deepEqual(await writeProbe(connection.db, 11), written);
    assert.deepEqual(await readProbe(connection.db, 22), { userId: 22, record: null });
    await writeProbe(connection.db, 22);
    assert.equal(connection.sqlite.prepare('SELECT count(*) AS total FROM connection_probes').get().total, 2);

    connection.sqlite.close();
    connection = openProbeDatabase(path);
    assert.deepEqual(await readProbe(connection.db, 11), written);
  } finally {
    if (connection.sqlite.isOpen) connection.sqlite.close();
    await rm(folder, { recursive: true, force: true });
  }
});

test('restores a SQLite backup into a separate file', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'stadium-restore-'));
  const source = openProbeDatabase(join(folder, 'source.sqlite'));
  const restoredPath = join(folder, 'restored.sqlite');
  try {
    const written = await writeProbe(source.db, 11);
    await backup(source.sqlite, restoredPath);
    const restored = openProbeDatabase(restoredPath);
    try {
      assert.deepEqual(await readProbe(restored.db, 11), written);
    } finally {
      restored.sqlite.close();
    }
  } finally {
    source.sqlite.close();
    await rm(folder, { recursive: true, force: true });
  }
});

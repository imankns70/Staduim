import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bindPostgres, createNeonDatabase, neonSqlUrl } from '../tgcloud/lib/neon.js';

const demoUrl = 'postgresql://stadium_app:demo@ep-demo.us-east-2.aws.neon.tech/stadium?sslmode=require';

test('converts named bindings without altering literals, identifiers or casts', () => {
  assert.deepEqual(
    bindPostgres('SELECT :value::bigint AS "camelCase", :value, \':literal\', :empty -- :comment', {
      ':value': 9876543210123, ':empty': null,
    }),
    { query: 'SELECT $1::bigint AS "camelCase", $1, \':literal\', $2 -- :comment', params: ['9876543210123', null] },
  );
  assert.throws(() => bindPostgres('SELECT :missing', {}), /Missing SQL parameter/);
  assert.throws(() => neonSqlUrl(demoUrl.replace('.neon.tech', '.example.com')), /Neon PostgreSQL/);
});

test('Neon transport preserves exact safe IDs and binds every input', async () => {
  const requests = [];
  let connectionReads = 0;
  const db = createNeonDatabase(async (url, init) => {
    requests.push({ url, method: init.method, body: JSON.parse(init.body) });
    assert.equal(init.headers['Neon-Connection-String'], demoUrl);
    return {
      ok: true,
      async json() {
        return {
          rows: [{ userId: '9876543210123', score: '55', alias: 'آزمون' }],
          rowCount: 1,
          fields: [
            { name: 'userId', dataTypeID: 20 },
            { name: 'score', dataTypeID: 1700 },
            { name: 'alias', dataTypeID: 25 },
          ],
        };
      },
    };
  }, () => { connectionReads++; return demoUrl; });
  const sql = 'SELECT :id::bigint AS "userId"';
  const row = await db.get(sql, { ':id': 9876543210123 });
  assert.deepEqual(row, { userId: 9876543210123, score: 55, alias: 'آزمون' });
  assert.equal((await db.run(sql, { ':id': 9876543210123 })).rowsAffected, 1);
  assert.equal(connectionReads, 1);
  assert.deepEqual(requests[0], {
    url: 'https://ep-demo.us-east-2.aws.neon.tech/sql',
    method: 'POST',
    body: { query: 'SELECT $1::bigint AS "userId"', params: ['9876543210123'] },
  });
});

test('provider errors do not reveal credentials or SQL text', async () => {
  const db = createNeonDatabase(async () => ({
    ok: false, status: 400,
    async json() { return { code: '42601', message: demoUrl + ' SELECT private_value' }; },
  }), () => demoUrl);
  await assert.rejects(db.get('SELECT private_value'), {
    message: 'Neon query failed (HTTP 400, SQLSTATE 42601)',
  });
});

import { neon } from '@neondatabase/serverless';
import { bindPostgres } from '../tgcloud/lib/neon.js';

function decode({ rows, fields, rowCount }) {
  for (const { name, dataTypeID } of fields) {
    if (![20, 21, 23, 1700].includes(dataTypeID)) continue;
    for (const row of rows) {
      if (row[name] === null) continue;
      const value = Number(row[name]);
      if (!Number.isSafeInteger(value)) throw new Error('Unsupported PostgreSQL integer');
      row[name] = value;
    }
  }
  return { rows, rowsAffected: rowCount ?? 0 };
}

export function createDatabase(url) {
  if (!url) throw new Error('DATABASE_URL is required');
  const sql = neon(url, { fullResults: true });
  const query = (statement, bindings) => {
    const { query, params } = bindPostgres(statement, bindings);
    return sql.query(query, params);
  };
  const fetchOptions = () => ({ redirect: 'error', signal: AbortSignal.timeout(15000) });
  async function run(statement, bindings = {}) {
    const { query, params } = bindPostgres(statement, bindings);
    return decode(await sql.query(query, params, { fetchOptions: fetchOptions() }));
  }
  return {
    run,
    async all(statement, bindings) { return (await run(statement, bindings)).rows; },
    async get(statement, bindings) { return (await run(statement, bindings)).rows[0] ?? null; },
    async transaction(statements) {
      return (await sql.transaction(
        statements.map(({ sql: statement, bindings = {} }) => query(statement, bindings)),
        { fetchOptions: fetchOptions() },
      )).map(decode);
    },
  };
}

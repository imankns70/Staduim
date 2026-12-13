export const NEON_CONFIG_KEY = 'stadium:postgres-url';

export function neonSqlUrl(connectionString) {
  const match = typeof connectionString === 'string' && connectionString.match(
    /^postgres(?:ql)?:\/\/[^@\s/]+@([a-z0-9.-]+\.neon\.tech)(?::5432)?\/[^\s/?#]+(?:\?[^\s#]*)?$/i,
  );
  if (!match) throw new Error('A Neon PostgreSQL connection URL is required');
  return 'https://' + match[1].toLowerCase() + '/sql';
}

export function bindPostgres(sql, bindings) {
  const slots = new Map();
  const params = [];
  const query = sql.replace(/'(?:''|[^'])*'|"(?:""|[^"])*"|--[^\r\n]*|\/\*[\s\S]*?\*\/|::|:([A-Za-z_]\w*)/g, (token, name) => {
    if (!name) return token;
    if (!slots.has(token)) {
      if (!Object.hasOwn(bindings, token) || bindings[token] === undefined) {
        throw new Error('Missing SQL parameter: ' + name);
      }
      const value = bindings[token];
      if (value !== null && !['string', 'number', 'boolean'].includes(typeof value)) {
        throw new Error('Unsupported SQL parameter: ' + name);
      }
      params.push(value === null ? null : String(value));
      slots.set(token, params.length);
    }
    return '$' + slots.get(token);
  });
  return { query, params };
}

function decodeRow(row, fields) {
  for (const field of fields) {
    const { name, dataTypeID } = field;
    const value = row[name];
    if (value === null) continue;
    if ([20, 21, 23, 1700].includes(dataTypeID)) {
      const number = Number(value);
      if (!Number.isSafeInteger(number)) throw new Error('Database integer exceeds the supported range');
      row[name] = number;
    } else if (dataTypeID === 16) {
      row[name] = value === 't';
    }
  }
  return row;
}

function decodeResult(result) {
  return {
    rows: result.rows.map(row => decodeRow(row, result.fields)),
    rowsAffected: result.rowCount ?? 0,
  };
}

// Uses the HTTPS SQL transport of Neon's serverless driver with Telegram's own fetch.
export function createNeonDatabase(fetch, getConnectionString) {
  let connection;
  async function post(body) {
    const connectionString = await (connection ??= getConnectionString());
    const url = neonSqlUrl(connectionString);
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Neon-Connection-String': connectionString,
        'Neon-Array-Mode': 'false',
        'Neon-Raw-Text-Output': 'true',
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      let code;
      try { code = (await response.json()).code; } catch { /* Non-JSON upstream error. */ }
      throw new Error('Neon query failed (HTTP ' + response.status +
        (typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code) ? ', SQLSTATE ' + code : '') + ')');
    }
    return response.json();
  }
  async function run(sql, bindings = {}) {
    const result = await post(bindPostgres(sql, bindings));
    return decodeResult(result);
  }
  return {
    run,
    async transaction(statements) {
      const result = await post({ queries: statements.map(({ sql, bindings = {} }) => bindPostgres(sql, bindings)) });
      return result.results.map(decodeResult);
    },
    async all(sql, bindings) { return (await run(sql, bindings)).rows; },
    async get(sql, bindings) { return (await run(sql, bindings)).rows[0] ?? null; },
  };
}

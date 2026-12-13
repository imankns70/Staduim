import { DatabaseSync } from 'node:sqlite';

const quote = name => '"' + name.replaceAll('"', '""') + '"';
const literal = value => typeof value === 'string' ? "'" + value.replaceAll("'", "''") + "'" : Number(value);

function column(name, type, values) {
  const constraints = values ? ['CHECK (' + quote(name) + ' IN (' + values.map(literal).join(',') + '))'] : [];
  return {
    name,
    primaryKey() { constraints.push('PRIMARY KEY'); return this; },
    notNull() { constraints.push('NOT NULL'); return this; },
    check(condition) { constraints.push('CHECK (' + condition + ')'); return this; },
    references(table, column) { constraints.push('REFERENCES ' + quote(table) + '(' + quote(column) + ')'); return this; },
    default(value) { constraints.push('DEFAULT ' + literal(value)); return this; },
    sql() { return [quote(name), type, ...constraints].join(' '); },
  };
}

// Local mirror of the small schema DSL used by this project, never deployed.
export const integer = name => column(name, 'INTEGER');
export const text = (name, config) => column(name, 'TEXT', config?.enum);
export const unique = name => ({ on: (...columns) => ({ name, columns, unique: true }) });
export const index = name => ({ on: (...columns) => ({ name, columns, unique: false }) });
export function table(name, columns, indexes) {
  return {
    create: 'CREATE TABLE ' + quote(name) + ' (' + Object.values(columns).map(field => field.sql()).join(', ') + ');',
    indexes: Object.values(indexes?.(columns) ?? {}).map(({ name: indexName, columns: fields, unique: isUnique }) =>
      'CREATE ' + (isUnique ? 'UNIQUE ' : '') + 'INDEX ' + quote(indexName) + ' ON ' + quote(name) +
      '(' + fields.map(field => quote(field.name)).join(', ') + ');'),
  };
}

async function loadDdl() {
  const schema = await import('./sqliteSchema.js');
  return Object.values(schema).flatMap(({ create, indexes }) => [create, ...indexes]).join('\n');
}

let ddl;
export async function openPhaseOneSqlite(path = ':memory:') {
  const statements = await (ddl ??= loadDdl());
  const sqlite = new DatabaseSync(path);
  sqlite.exec(statements);
  sqlite.function('least', { varargs: true }, (...values) => Math.min(...values.filter(value => value !== null)));
  return {
    sqlite,
    db: {
      async get(sql, bindings = {}) { return sqlite.prepare(sql).get(bindings); },
      async all(sql, bindings = {}) { return sqlite.prepare(sql).all(bindings); },
      async run(sql, bindings = {}) {
        const { changes, lastInsertRowid } = sqlite.prepare(sql).run(bindings);
        return { rowsAffected: changes, lastInsertRowid };
      },
      async transaction(statements) {
        sqlite.exec('BEGIN IMMEDIATE');
        try {
          const results = statements.map(({ sql, bindings = {} }) => {
            if (sql === 'SET TRANSACTION ISOLATION LEVEL READ COMMITTED') return null;
            const query = sqlite.prepare(sql.replace(/ FOR UPDATE$/, ''));
            if (!query.columns().length) return { rows: [], rowsAffected: query.run(bindings).changes };
            const rows = query.all(bindings);
            return { rows, rowsAffected: rows.length };
          });
          sqlite.exec('COMMIT');
          return results;
        } catch (error) {
          sqlite.exec('ROLLBACK');
          throw error;
        }
      },
    },
  };
}

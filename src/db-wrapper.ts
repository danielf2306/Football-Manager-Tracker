// Database abstraction layer supporting both SQLite (better-sqlite3) and PostgreSQL (pg)
import { timed } from './requestTiming';

export interface DbRunResult {
  lastInsertRowid: number | bigint;
  changes: number;
}

export interface DbClient {
  all(sql: string, ...params: any[]): Promise<any[]>;
  get(sql: string, ...params: any[]): Promise<any | undefined>;
  run(sql: string, ...params: any[]): Promise<DbRunResult>;
}

export interface Db extends DbClient {
  exec(sql: string): Promise<void>;
  transaction<T>(fn: (client: DbClient) => Promise<T>): Promise<T>;
  close(): void;
  isPg: boolean;
}

// ─── SQL Conversion Utilities (SQLite → PostgreSQL) ─────────────────────────

function convertPlaceholders(sql: string): string {
  let idx = 0;
  let inString = false;
  let result = '';
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'") {
      if (inString && i + 1 < sql.length && sql[i + 1] === "'") {
        // Escaped quote ('') inside a string — skip both
        result += "''";
        i++;
      } else {
        inString = !inString;
        result += ch;
      }
    } else if (ch === '?' && !inString) {
      result += `$${++idx}`;
    } else {
      result += ch;
    }
  }
  return result;
}

function convertSqlForPg(sql: string): string {
  let s = sql;

  // INSERT OR IGNORE INTO → INSERT INTO ... ON CONFLICT DO NOTHING
  if (/INSERT\s+OR\s+IGNORE\s+INTO/i.test(s)) {
    s = s.replace(/INSERT\s+OR\s+IGNORE\s+INTO/i, 'INSERT INTO');
    if (!/ON\s+CONFLICT/i.test(s)) {
      // Append before any trailing semicolon/whitespace
      s = s.replace(/\s*;?\s*$/, ' ON CONFLICT DO NOTHING');
    }
  }

  // INSERT OR REPLACE INTO → INSERT INTO ... ON CONFLICT (id) DO UPDATE SET ...
  if (/INSERT\s+OR\s+REPLACE\s+INTO/i.test(s)) {
    s = s.replace(/INSERT\s+OR\s+REPLACE\s+INTO/i, 'INSERT INTO');
    // Extract column names from INSERT INTO table (col1, col2, ...) VALUES (...)
    const colMatch = s.match(/INTO\s+\w+\s*\(([^)]+)\)/i);
    if (colMatch) {
      const cols = colMatch[1].split(',').map(c => c.trim());
      const updateCols = cols
        .filter(c => c.toLowerCase() !== 'id')
        .map(c => `${c} = EXCLUDED.${c}`)
        .join(', ');
      if (updateCols) {
        s = s.replace(/\s*;?\s*$/, ` ON CONFLICT (id) DO UPDATE SET ${updateCols}`);
      }
    }
  }

  // UPDATE OR IGNORE → just UPDATE (caller should catch errors)
  s = s.replace(/UPDATE\s+OR\s+IGNORE/gi, 'UPDATE');

  // Convert ? placeholders to $1, $2, ...
  s = convertPlaceholders(s);

  return s;
}

// ─── SQLite Backend ─────────────────────────────────────────────────────────

export function createSqliteDb(sqliteDb: any): Db {
  let txQueue: Promise<any> = Promise.resolve();
  let txDepth = 0;

  // Serialize a unit of work: when a transaction is in flight, plain
  // read/write calls wait for it to finish so they can't interleave with
  // its BEGIN…COMMIT and accidentally join (or read dirty state from) it.
  // txDepth is incremented synchronously in transaction() so that calls
  // made in the same tick are guaranteed to see the guard.
  function serialize<T>(fn: () => T | Promise<T>): Promise<T> {
    if (txDepth === 0) return Promise.resolve().then(fn);
    return txQueue.then(fn, fn);
  }

  const db: Db = {
    isPg: false,

    async all(sql: string, ...params: any[]): Promise<any[]> {
      return timed('db', () => serialize(() => sqliteDb.prepare(sql).all(...params)));
    },

    async get(sql: string, ...params: any[]): Promise<any | undefined> {
      return timed('db', () => serialize(() => sqliteDb.prepare(sql).get(...params)));
    },

    async run(sql: string, ...params: any[]): Promise<DbRunResult> {
      return timed('db', () => serialize(() => {
        const result = sqliteDb.prepare(sql).run(...params);
        return { lastInsertRowid: result.lastInsertRowid, changes: result.changes };
      }));
    },

    async exec(sql: string): Promise<void> {
      return serialize(() => sqliteDb.exec(sql));
    },

    async transaction<T>(fn: (client: DbClient) => Promise<T>): Promise<T> {
      // Increment synchronously so that any serialize() call in the same
      // tick sees txDepth > 0 and chains onto txQueue instead of running
      // immediately on the shared connection.
      txDepth++;
      const run = async (): Promise<T> => {
        sqliteDb.exec('BEGIN');
        // Direct client that bypasses serialize() — calls from WITHIN a
        // transaction must not chain on txQueue (which IS this transaction),
        // otherwise they deadlock.
        const txClient: DbClient = {
          async all(sql: string, ...params: any[]): Promise<any[]> {
            return sqliteDb.prepare(sql).all(...params);
          },
          async get(sql: string, ...params: any[]): Promise<any | undefined> {
            return sqliteDb.prepare(sql).get(...params);
          },
          async run(sql: string, ...params: any[]): Promise<DbRunResult> {
            const result = sqliteDb.prepare(sql).run(...params);
            return { lastInsertRowid: result.lastInsertRowid, changes: result.changes };
          },
        };
        try {
          const result = await fn(txClient);
          sqliteDb.exec('COMMIT');
          return result;
        } catch (e) {
          try { sqliteDb.exec('ROLLBACK'); } catch (_) { /* already rolled back */ }
          throw e;
        } finally {
          txDepth--;
        }
      };
      const p = txQueue.then(run, run);
      txQueue = p.catch(() => {});
      return p;
    },

    close(): void {
      sqliteDb.close();
    },
  };

  return db;
}

// ─── PostgreSQL Backend ─────────────────────────────────────────────────────

function createPgClient(queryFn: (sql: string, params?: any[]) => Promise<any>): DbClient {
  return {
    async all(sql: string, ...params: any[]): Promise<any[]> {
      const pgSql = convertSqlForPg(sql);
      const result = await queryFn(pgSql, params);
      return result.rows;
    },

    async get(sql: string, ...params: any[]): Promise<any | undefined> {
      const pgSql = convertSqlForPg(sql);
      const result = await queryFn(pgSql, params);
      return result.rows[0];
    },

    async run(sql: string, ...params: any[]): Promise<DbRunResult> {
      let pgSql = convertSqlForPg(sql);
      const isInsert = /^\s*INSERT/i.test(pgSql);

      // For INSERT statements, add RETURNING * to get lastInsertRowid
      // (using * instead of id because some tables like preferences have no id column)
      if (isInsert && !/RETURNING/i.test(pgSql)) {
        pgSql += ' RETURNING *';
      }

      const result = await queryFn(pgSql, params);

      let lastInsertRowid: number | bigint = 0;
      if (isInsert && result.rows && result.rows.length > 0 && result.rows[0]?.id != null) {
        lastInsertRowid = result.rows[0].id;
      }

      return {
        lastInsertRowid,
        changes: result.rowCount || 0,
      };
    },
  };
}

export function createPgDb(pool: any): Db {
  const poolClient = createPgClient((sql, params) => timed('db', () => pool.query(sql, params)));

  const db: Db = {
    isPg: true,

    all: poolClient.all,
    get: poolClient.get,
    run: poolClient.run,

    async exec(sql: string): Promise<void> {
      await pool.query(sql);
    },

    async transaction<T>(fn: (client: DbClient) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const txClient = createPgClient((sql, params) => timed('db', () => client.query(sql, params)));
        const result = await fn(txClient);
        await client.query('COMMIT');
        return result;
      } catch (e) {
        try { await client.query('ROLLBACK'); } catch (_) { /* connection may be dead */ }
        throw e;
      } finally {
        client.release();
      }
    },

    close(): void {
      pool.end();
    },
  };

  return db;
}

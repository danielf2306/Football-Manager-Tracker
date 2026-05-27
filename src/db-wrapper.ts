// Database abstraction layer supporting both SQLite (better-sqlite3) and PostgreSQL (pg)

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
  // Don't convert ? inside single-quoted strings
  let inString = false;
  let result = '';
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'" && !inString) {
      inString = true;
      result += ch;
    } else if (ch === "'" && inString) {
      if (i + 1 < sql.length && sql[i + 1] === "'") {
        result += "''";
        i++;
      } else {
        inString = false;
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

  // INSERT OR REPLACE INTO → INSERT INTO ... ON CONFLICT (...) DO UPDATE SET ...
  if (/INSERT\s+OR\s+REPLACE\s+INTO/i.test(s)) {
    s = s.replace(/INSERT\s+OR\s+REPLACE\s+INTO/i, 'INSERT INTO');
    // Extract table name and column names
    const tableMatch = s.match(/INTO\s+(\w+)\s*\(([^)]+)\)/i);
    if (tableMatch) {
      const tableName = tableMatch[1].toLowerCase();
      const cols = tableMatch[2].split(',').map(c => c.trim());
      // Use the correct primary key for each table
      const pkCol = tableName === 'preferences' ? 'key' : 'id';
      const updateCols = cols
        .filter(c => c.toLowerCase() !== pkCol)
        .map(c => `${c} = EXCLUDED.${c}`)
        .join(', ');
      if (updateCols) {
        s = s.replace(/\s*;?\s*$/, ` ON CONFLICT (${pkCol}) DO UPDATE SET ${updateCols}`);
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
  const db: Db = {
    isPg: false,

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

    async exec(sql: string): Promise<void> {
      sqliteDb.exec(sql);
    },

    async transaction<T>(fn: (client: DbClient) => Promise<T>): Promise<T> {
      sqliteDb.exec('BEGIN');
      try {
        const result = await fn(db);
        sqliteDb.exec('COMMIT');
        return result;
      } catch (e) {
        try { sqliteDb.exec('ROLLBACK'); } catch (_) { /* already rolled back */ }
        throw e;
      }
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

      // For INSERT statements, add RETURNING id to get lastInsertRowid
      if (isInsert && !/RETURNING/i.test(pgSql)) {
        pgSql += ' RETURNING id';
      }

      const result = await queryFn(pgSql, params);

      let lastInsertRowid: number | bigint = 0;
      if (isInsert && result.rows && result.rows.length > 0 && result.rows[0].id != null) {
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
  const poolClient = createPgClient((sql, params) => pool.query(sql, params));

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
        const txClient = createPgClient((sql, params) => client.query(sql, params));
        const result = await fn(txClient);
        await client.query('COMMIT');
        return result;
      } catch (e) {
        await client.query('ROLLBACK');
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

import fs from 'fs';
import path from 'path';
import type {
  CloudflareEnv,
  D1Database,
  D1PreparedStatement,
  D1Result,
} from './d1.js';
import type { R2Bucket, R2ObjectBody, R2PutOptions } from './r2.js';

interface SqliteStatementSync {
  all(...params: unknown[]): Record<string, unknown>[];
  get(...params: unknown[]): Record<string, unknown> | undefined;
  run(...params: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint };
}

interface SqliteDatabaseSync {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatementSync;
}

function normalizeSqlValue(v: unknown): string | number | bigint | Uint8Array | null {
  if (v === undefined || v === null) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (
    typeof v === 'string' ||
    typeof v === 'number' ||
    typeof v === 'bigint' ||
    v instanceof Uint8Array
  ) {
    return v;
  }
  return String(v);
}

class LocalSqlitePreparedStatement implements D1PreparedStatement {
  private readonly sqlite: SqliteDatabaseSync;
  private readonly query: string;
  private params: Array<string | number | bigint | Uint8Array | null> = [];

  constructor(
    sqlite: SqliteDatabaseSync,
    query: string,
    params: Array<string | number | bigint | Uint8Array | null> = []
  ) {
    this.sqlite = sqlite;
    this.query = query;
    this.params = params;
  }

  bind(...values: unknown[]): D1PreparedStatement {
    return new LocalSqlitePreparedStatement(
      this.sqlite,
      this.query,
      values.map(normalizeSqlValue)
    );
  }

  async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    const stmt = this.sqlite.prepare(this.query);
    const rows = stmt.all(...this.params) as T[];
    return {
      results: rows,
      success: true,
      meta: { changes: 0, last_row_id: 0, duration: 0 },
    };
  }

  async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
    const stmt = this.sqlite.prepare(this.query);
    const row = stmt.get(...this.params);
    if (!row) return null;
    if (colName) {
      return (row[colName] ?? null) as T | null;
    }
    return row as T;
  }

  async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    const trimmed = this.query.trim();
    if (/^PRAGMA\s+/i.test(trimmed)) {
      this.sqlite.exec(this.query);
      return {
        results: [],
        success: true,
        meta: { changes: 0, last_row_id: 0, duration: 0 },
      };
    }
    const stmt = this.sqlite.prepare(this.query);
    const res = stmt.run(...this.params);
    return {
      results: [],
      success: true,
      meta: {
        changes: Number(res.changes || 0),
        last_row_id: Number(res.lastInsertRowid || 0),
        duration: 0,
      },
    };
  }
}

function createLocalR2Bucket(bucketDir: string): R2Bucket {
  fs.mkdirSync(bucketDir, { recursive: true });

  const resolveSafe = (key: string) => {
    const clean = String(key || '').replace(/^\/+/, '');
    const target = path.resolve(bucketDir, clean);
    if (!target.startsWith(path.resolve(bucketDir) + path.sep)) {
      throw new Error('Invalid local R2 key');
    }
    return target;
  };

  return {
    async put(key: string, value, options?: R2PutOptions) {
      const target = resolveSafe(key);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      let buf: Buffer;
      if (value === null) {
        buf = Buffer.alloc(0);
      } else if (typeof value === 'string') {
        buf = Buffer.from(value, 'utf8');
      } else if (value instanceof Uint8Array) {
        buf = Buffer.from(value);
      } else if (value instanceof ArrayBuffer) {
        buf = Buffer.from(value);
      } else if (ArrayBuffer.isView(value)) {
        buf = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
      } else if (typeof Blob !== 'undefined' && value instanceof Blob) {
        buf = Buffer.from(await value.arrayBuffer());
      } else {
        const chunks: Uint8Array[] = [];
        const reader = (value as ReadableStream<Uint8Array>).getReader();
        while (true) {
          const { done, value: chunk } = await reader.read();
          if (done) break;
          if (chunk) chunks.push(chunk);
        }
        buf = Buffer.concat(chunks);
      }
      fs.writeFileSync(target, buf);
      fs.writeFileSync(
        `${target}.meta.json`,
        JSON.stringify(options?.httpMetadata || {}),
        'utf8'
      );
      return { key };
    },

    async get(key: string): Promise<R2ObjectBody | null> {
      const target = resolveSafe(key);
      if (!fs.existsSync(target)) return null;
      const buf = fs.readFileSync(target);
      let httpMetadata: R2ObjectBody['httpMetadata'];
      const metaPath = `${target}.meta.json`;
      if (fs.existsSync(metaPath)) {
        try {
          httpMetadata = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
        } catch {
          // Ignore invalid metadata sidecar
        }
      }
      return {
        key,
        size: buf.byteLength,
        httpMetadata,
        async arrayBuffer() {
          return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
        },
      };
    },

    async delete(keys: string | string[]) {
      const list = Array.isArray(keys) ? keys : [keys];
      for (const k of list) {
        const target = resolveSafe(k);
        if (fs.existsSync(target)) fs.unlinkSync(target);
        if (fs.existsSync(`${target}.meta.json`)) fs.unlinkSync(`${target}.meta.json`);
      }
    },
  };
}

/**
 * Local Node.js development adapter ONLY.
 * Never imported by Cloudflare Pages Functions; activated only when `server.ts`
 * starts locally without an external Cloudflare D1/R2 binding.
 */
export async function createLocalDevCloudflareEnv(): Promise<CloudflareEnv> {
  const devDir = path.resolve(process.cwd(), '.local-dev');
  fs.mkdirSync(devDir, { recursive: true });
  const dbPath = path.join(devDir, 'menumaker.sqlite');

  const modName = 'node:sqlite';
  const sqliteModule = (await import(modName)) as {
    DatabaseSync: new (location: string) => SqliteDatabaseSync;
  };
  const sqlite = new sqliteModule.DatabaseSync(dbPath);
  sqlite.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');

  const localDb: D1Database = {
    prepare(query: string): D1PreparedStatement {
      return new LocalSqlitePreparedStatement(sqlite, query);
    },
    async batch<T = Record<string, unknown>>(
      statements: D1PreparedStatement[]
    ): Promise<D1Result<T>[]> {
      const results: D1Result<T>[] = [];
      sqlite.exec('BEGIN');
      try {
        for (const stmt of statements) {
          results.push(await stmt.run<T>());
        }
        sqlite.exec('COMMIT');
        return results;
      } catch (err) {
        try {
          sqlite.exec('ROLLBACK');
        } catch {
          // Ignore rollback error
        }
        throw err;
      }
    },
    async exec(query: string) {
      sqlite.exec(query);
      return { count: 1, duration: 0 };
    },
  };

  const localBucket = createLocalR2Bucket(path.join(devDir, 'bucket'));

  return {
    DB: localDb,
    BUCKET: localBucket,
    ADMIN_EMAIL: process.env.ADMIN_EMAIL || process.env.OWNER_EMAIL,
    ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || process.env.OWNER_PASSWORD,
    SESSION_SECRET: process.env.SESSION_SECRET,
  };
}

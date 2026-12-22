import {
  dbGetSiteSetting,
  dbListMenus,
  dbSetSiteSetting,
} from './db.js';
import {
  ensureD1Schema,
  isD1Configured,
  type CloudflareEnv,
} from './d1.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const THIRTY_DAYS_MS = 30 * DAY_MS;
const SEVEN_DAYS_MS = 7 * DAY_MS;

const EXCLUDED_INTERNAL_TABLES = new Set([
  'admin_credentials',
  'sqlite_sequence',
  'sqlite_stat1',
  'sqlite_stat4',
  '_cf_KV',
]);

const FORBIDDEN_RESTORE_PATTERNS = [
  /\bATTACH\b/i,
  /\bDETACH\b/i,
  /\bLOAD_EXTENSION\b/i,
  /\bADMIN_CREDENTIALS\b/i,
  /\bVACUUM\s+INTO\b/i,
];

function escapeSqlValue(val: unknown): string {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'number') {
    return Number.isFinite(val) ? String(val) : 'NULL';
  }
  if (typeof val === 'bigint') return val.toString();
  if (typeof val === 'boolean') return val ? '1' : '0';
  if (val instanceof Uint8Array || Buffer.isBuffer(val)) {
    const hex = Buffer.from(val).toString('hex');
    return `X'${hex}'`;
  }
  const str = typeof val === 'object' ? JSON.stringify(val) : String(val);
  return `'${str.replace(/'/g, "''")}'`;
}

function quoteIdent(ident: string): string {
  return `"${ident.replace(/"/g, '""')}"`;
}

export function splitSqlStatements(sqlText: string): string[] {
  const statements: string[] = [];
  let current = '';
  let i = 0;
  const len = sqlText.length;
  let inSingle = false;
  let inDouble = false;
  let inLineComment = false;
  let inBlockComment = false;

  while (i < len) {
    const ch = sqlText[i];
    const next = i + 1 < len ? sqlText[i + 1] : '';

    if (inLineComment) {
      if (ch === '\n' || ch === '\r') {
        inLineComment = false;
        current += '\n';
      }
      i++;
      continue;
    }

    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i += 2;
        continue;
      }
      i++;
      continue;
    }

    if (!inSingle && !inDouble) {
      if (ch === '-' && next === '-') {
        inLineComment = true;
        i += 2;
        continue;
      }
      if (ch === '/' && next === '*') {
        inBlockComment = true;
        i += 2;
        continue;
      }
    }

    if (ch === "'" && !inDouble) {
      current += ch;
      if (inSingle && next === "'") {
        current += next;
        i += 2;
        continue;
      }
      inSingle = !inSingle;
      i++;
      continue;
    }

    if (ch === '"' && !inSingle) {
      current += ch;
      if (inDouble && next === '"') {
        current += next;
        i += 2;
        continue;
      }
      inDouble = !inDouble;
      i++;
      continue;
    }

    if (ch === ';' && !inSingle && !inDouble) {
      const trimmed = current.trim();
      if (trimmed) statements.push(trimmed);
      current = '';
      i++;
      continue;
    }

    current += ch;
    i++;
  }

  const tail = current.trim();
  if (tail) statements.push(tail);
  return statements;
}

function assertSafeRestoreStatement(stmt: string): void {
  for (const pat of FORBIDDEN_RESTORE_PATTERNS) {
    if (pat.test(stmt)) {
      throw new Error(`Unsafe SQL statement rejected during restore`);
    }
  }
  const allowedStart =
    /^(BEGIN|COMMIT|ROLLBACK|PRAGMA|DROP\s+TABLE|CREATE\s+TABLE|CREATE\s+(UNIQUE\s+)?INDEX|ALTER\s+TABLE|INSERT\s+(OR\s+REPLACE\s+|OR\s+IGNORE\s+)?INTO|DELETE\s+FROM|UPDATE\s+)/i;
  if (!allowedStart.test(stmt.trim())) {
    throw new Error(`Unsupported SQL statement type in backup file`);
  }
}

function buildInsertStatement(
  table: string,
  columns: string[],
  values: unknown[]
): string {
  const colsSql = columns.map(quoteIdent).join(', ');
  const valsSql = values.map(escapeSqlValue).join(', ');
  return `INSERT INTO ${quoteIdent(table)} (${colsSql}) VALUES (${valsSql});`;
}

export async function generateSqlBackup(env?: CloudflareEnv): Promise<{
  filename: string;
  sql: string;
  tables: string[];
  rowCount: number;
  dateStr: string;
}> {
  if (!isD1Configured(env)) {
    throw new Error('Cloudflare D1 binding (DB) is not configured');
  }
  const db = await ensureD1Schema(env);
  if (!db) {
    throw new Error('Cloudflare D1 binding (DB) unavailable');
  }

  const now = new Date();
  const dateStr = now.toISOString().slice(0, 10);
  const filename = `backup-${dateStr}.sql`;

  const tablesRes = await db
    .prepare(
      `SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY rowid ASC`
    )
    .all<{ name?: string; sql?: string }>();

  const lines: string[] = [
    `-- Menu Maker Cloudflare D1 SQL Backup`,
    `-- Generated at: ${now.toISOString()}`,
    `-- Database Engine: Cloudflare D1 (SQLite)`,
    `PRAGMA foreign_keys=OFF;`,
    `BEGIN TRANSACTION;`,
    ``,
  ];

  const dumpedTables: string[] = [];
  let totalRows = 0;

  for (const row of tablesRes.results || []) {
    const tableName = String(row.name || '');
    const createSql = String(row.sql || '');
    if (!tableName || EXCLUDED_INTERNAL_TABLES.has(tableName)) continue;

    dumpedTables.push(tableName);
    lines.push(`-- Table: ${tableName}`);
    lines.push(`DROP TABLE IF EXISTS ${quoteIdent(tableName)};`);
    if (createSql) {
      lines.push(`${createSql.replace(/;+\s*$/, '')};`);
    }

    const dataRes = await db
      .prepare(`SELECT * FROM ${quoteIdent(tableName)}`)
      .all<Record<string, unknown>>();
    const rows = dataRes.results || [];
    if (rows.length > 0) {
      const cols = Object.keys(rows[0]);
      for (const dataRow of rows) {
        const vals = cols.map((col) => dataRow[col]);
        lines.push(buildInsertStatement(tableName, cols, vals));
        totalRows++;
      }
    }
    lines.push('');
  }

  lines.push(`COMMIT;`);
  lines.push(`PRAGMA foreign_keys=ON;`);

  await dbSetSiteSetting('last_backup_at', now.toISOString());
  await dbSetSiteSetting('backup_reminder_dismissed_until', '');

  return {
    filename,
    sql: lines.join('\n'),
    tables: dumpedTables,
    rowCount: totalRows,
    dateStr,
  };
}

export async function restoreSqlBackup(
  sqlText: string,
  env?: CloudflareEnv
): Promise<{
  ok: boolean;
  statementsExecuted: number;
  tablesRestored: string[];
}> {
  if (!isD1Configured(env)) {
    throw new Error('Cloudflare D1 binding (DB) is not configured');
  }
  if (!sqlText || typeof sqlText !== 'string') {
    throw new Error('Empty SQL backup content');
  }
  if (sqlText.length > 25 * 1024 * 1024) {
    throw new Error('SQL backup file exceeds 25MB limit');
  }

  const rawStatements = splitSqlStatements(sqlText);
  if (rawStatements.length === 0) {
    throw new Error('No SQL statements found in backup file');
  }

  for (const stmt of rawStatements) {
    assertSafeRestoreStatement(stmt);
  }

  const tableNamesSet = new Set<string>();
  for (const stmt of rawStatements) {
    const m = stmt.match(
      /^(?:CREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?|INSERT\s+(?:OR\s+(?:REPLACE|IGNORE)\s+)?INTO)\s+"?([a-zA-Z0-9_]+)"?/i
    );
    if (m?.[1] && !EXCLUDED_INTERNAL_TABLES.has(m[1])) {
      tableNamesSet.add(m[1]);
    }
  }

  if (tableNamesSet.size === 0) {
    throw new Error(
      'Backup file does not contain valid table definitions or rows'
    );
  }

  const db = await ensureD1Schema(env);
  if (!db) throw new Error('Cloudflare D1 binding (DB) unavailable');

  const executable = rawStatements.filter(
    (s) =>
      !/^(BEGIN(\s+TRANSACTION)?|COMMIT|ROLLBACK|PRAGMA\s+foreign_keys)/i.test(
        s.trim()
      )
  );

  await db.prepare('PRAGMA foreign_keys=OFF').run();
  try {
    await db.batch(executable.map((sql) => db.prepare(sql)));
  } finally {
    await db.prepare('PRAGMA foreign_keys=ON').run();
    await ensureD1Schema(true);
  }

  return {
    ok: true,
    statementsExecuted: executable.length,
    tablesRestored: Array.from(tableNamesSet),
  };
}

export async function getBackupReminderStatus(): Promise<{
  lastBackupAt: string | null;
  dismissedUntil: string | null;
  daysSinceLastBackup: number | null;
  shouldRemind: boolean;
}> {
  const now = Date.now();
  const lastBackupAt = await dbGetSiteSetting('last_backup_at');
  const dismissedUntil = await dbGetSiteSetting(
    'backup_reminder_dismissed_until'
  );

  let firstSeenAt = await dbGetSiteSetting('first_seen_at');
  if (!firstSeenAt) {
    firstSeenAt = new Date(now).toISOString();
    await dbSetSiteSetting('first_seen_at', firstSeenAt);
  }

  let referenceMs: number | null = null;
  if (lastBackupAt) {
    const parsed = Date.parse(lastBackupAt);
    if (!Number.isNaN(parsed)) referenceMs = parsed;
  } else {
    const { menus } = await dbListMenus();
    let oldestMs = Date.parse(firstSeenAt);
    for (const m of menus) {
      if (m.createdAt) {
        const ms = Date.parse(m.createdAt);
        if (!Number.isNaN(ms) && ms < oldestMs) oldestMs = ms;
      }
    }
    referenceMs = oldestMs;
  }

  const elapsedMs = referenceMs !== null ? Math.max(0, now - referenceMs) : 0;
  const daysSinceLastBackup =
    lastBackupAt || elapsedMs >= THIRTY_DAYS_MS
      ? Math.floor(elapsedMs / DAY_MS)
      : null;

  const dismissedMs = dismissedUntil ? Date.parse(dismissedUntil) : 0;
  const isDismissed = !Number.isNaN(dismissedMs) && dismissedMs > now;
  const shouldRemind = elapsedMs >= THIRTY_DAYS_MS && !isDismissed;

  return {
    lastBackupAt: lastBackupAt || null,
    dismissedUntil: dismissedUntil || null,
    daysSinceLastBackup,
    shouldRemind,
  };
}

export async function dismissBackupReminderFor7Days(): Promise<{
  dismissedUntil: string;
}> {
  const until = new Date(Date.now() + SEVEN_DAYS_MS).toISOString();
  await dbSetSiteSetting('backup_reminder_dismissed_until', until);
  return { dismissedUntil: until };
}

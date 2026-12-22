import {
  dbGetAllTemplateSettings,
  dbGetSiteSetting,
  dbListMenus,
  dbSetSiteSetting,
  extractImagesFromMenu,
  readLocalStore,
  writeLocalStore,
} from './db.js';
import {
  D1_SCHEMA_STATEMENTS,
  ensureD1Schema,
  isD1Configured,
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

export async function generateSqlBackup(): Promise<{
  filename: string;
  sql: string;
  tables: string[];
  rowCount: number;
  dateStr: string;
}> {
  const now = new Date();
  const dateStr = now.toISOString().slice(0, 10);
  const filename = `backup-${dateStr}.sql`;

  if (isD1Configured()) {
    const db = await ensureD1Schema();
    if (!db) throw new Error('Cloudflare D1 binding (DB) unavailable');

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

  // Fallback unified D1-compatible SQL dump for local preview store
  const [{ menus, trashed }, templateSettingsMap, lastBackupVal, dismissedVal] =
    await Promise.all([
      dbListMenus(),
      dbGetAllTemplateSettings(),
      dbGetSiteSetting('last_backup_at'),
      dbGetSiteSetting('backup_reminder_dismissed_until'),
    ]);

  const allMenusWithFlag = [
    ...menus.map((m) => ({ menu: m, deletedAt: null as number | null })),
    ...trashed.map((t) => ({ menu: t.menu, deletedAt: t.deletedAt })),
  ];

  const lines: string[] = [
    `-- Menu Maker Cloudflare D1-Compatible SQL Backup`,
    `-- Generated at: ${now.toISOString()}`,
    `-- Tables: menus, categories, products, menu_items, branches, template_settings, social_links, settings, site_settings, images`,
    `PRAGMA foreign_keys=OFF;`,
    `BEGIN TRANSACTION;`,
    ``,
  ];

  const dumpedTables = [
    'menus',
    'categories',
    'products',
    'menu_items',
    'branches',
    'template_settings',
    'social_links',
    'settings',
    'site_settings',
    'images',
  ];

  for (const ddl of D1_SCHEMA_STATEMENTS) {
    if (/\badmin_credentials\b/i.test(ddl)) continue;
    const tblMatch = ddl.match(/CREATE TABLE IF NOT EXISTS (\w+)/i);
    if (tblMatch?.[1]) {
      lines.push(`DROP TABLE IF EXISTS ${quoteIdent(tblMatch[1])};`);
    }
    lines.push(`${ddl.replace(/IF NOT EXISTS\s+/i, '')};`);
  }
  lines.push('');

  let totalRows = 0;

  for (const entry of allMenusWithFlag) {
    const m = entry.menu;
    const menuId = m.id || m.shortCode || `client-${Date.now()}`;
    const shortCode = m.shortCode || menuId;

    lines.push(
      buildInsertStatement(
        'menus',
        [
          'id',
          'short_code',
          'restaurant_type',
          'restaurant_name_ar',
          'restaurant_name_en',
          'menu_language_mode',
          'phone',
          'whatsapp_phone',
          'phone2',
          'phone3',
          'phone4',
          'address_ar',
          'address_en',
          'welcome_ar',
          'welcome_en',
          'show_welcome_phrase',
          'open_time',
          'close_time',
          'has_delivery',
          'has_takeaway',
          'has_dine_in',
          'min_order',
          'delivery_fee',
          'logo_url',
          'logo_public_id',
          'keep_original_logo',
          'brand_bg_image_url',
          'brand_bg_image_public_id',
          'menu_bg_mode',
          'menu_bg_image_url',
          'menu_bg_image_public_id',
          'menu_bg_color',
          'theme',
          'template_id',
          'template_settings',
          'allow_customer_color_choice',
          'show_qr_code',
          'custom_domain',
          'is_active',
          'menu_status',
          'deleted_at',
          'menu_data_json',
        ],
        [
          menuId,
          shortCode,
          m.restaurantType || 'restaurant',
          m.restaurantNameAr || '',
          m.restaurantNameEn || '',
          m.menuLanguageMode || 'both',
          m.phone || '',
          m.whatsappPhone || '',
          m.phone2 || '',
          m.phone3 || '',
          m.phone4 || '',
          m.addressAr || '',
          m.addressEn || '',
          m.welcomeAr || '',
          m.welcomeEn || '',
          m.showWelcomePhrase !== false ? 1 : 0,
          m.openTime || '',
          m.closeTime || '',
          m.hasDelivery ? 1 : 0,
          m.hasTakeaway ? 1 : 0,
          m.hasDineIn ? 1 : 0,
          Number(m.minOrder || 0),
          Number(m.deliveryFee || 0),
          m.logo || '',
          m.logoPublicId || '',
          m.keepOriginalLogo !== false ? 1 : 0,
          m.brandBgImage || '',
          m.brandBgImagePublicId || '',
          m.menuBgMode || 'solid',
          m.menuBgImage || '',
          m.menuBgImagePublicId || '',
          m.menuBgColor || '',
          m.theme || 'black-gold',
          m.templateId || '',
          m.templateSettings ? JSON.stringify(m.templateSettings) : null,
          m.allowCustomerColorChoice ? 1 : 0,
          m.showQrCode ? 1 : 0,
          m.customDomain || '',
          m.isActive !== false ? 1 : 0,
          m.menuStatus || (m.isActive !== false ? 'active' : 'closed'),
          entry.deletedAt,
          JSON.stringify(m),
        ]
      )
    );
    totalRows++;

    const categories = m.categories || [];
    for (let ci = 0; ci < categories.length; ci++) {
      const cat = categories[ci];
      const catDbId = `${menuId}::${cat.id}`;
      lines.push(
        buildInsertStatement(
          'categories',
          ['id', 'menu_id', 'name_ar', 'name_en', 'sort_order'],
          [catDbId, menuId, cat.nameAr || '', cat.nameEn || '', ci]
        )
      );
      totalRows++;

      const items = cat.items || [];
      for (let ii = 0; ii < items.length; ii++) {
        const it = items[ii];
        const prodDbId = `${menuId}::${it.id}`;
        const cols = [
          'id',
          'menu_id',
          'category_id',
          'name_ar',
          'name_en',
          'desc_ar',
          'desc_en',
          'price',
          'old_price',
          'image_url',
          'image_public_id',
          'is_best_seller',
          'is_offer',
          'is_available',
          'is_enhanced',
          'sort_order',
        ];
        const vals = [
          prodDbId,
          menuId,
          catDbId,
          it.nameAr || '',
          it.nameEn || '',
          it.descAr || '',
          it.descEn || '',
          Number(it.price || 0),
          it.oldPrice !== undefined ? Number(it.oldPrice) : null,
          it.image || '',
          it.imagePublicId || '',
          it.isBestSeller ? 1 : 0,
          it.isOffer ? 1 : 0,
          it.isAvailable !== false ? 1 : 0,
          it.isEnhanced ? 1 : 0,
          ii,
        ];
        lines.push(buildInsertStatement('products', cols, vals));
        lines.push(buildInsertStatement('menu_items', cols, vals));
        totalRows += 2;
      }
    }

    const branches = m.branches || [];
    for (let bi = 0; bi < branches.length; bi++) {
      const b = branches[bi];
      lines.push(
        buildInsertStatement(
          'branches',
          [
            'id',
            'menu_id',
            'name_ar',
            'name_en',
            'address_ar',
            'address_en',
            'phone',
            'whatsapp',
            'working_hours',
            'google_maps_url',
            'google_maps_embed_url',
            'google_reviews_url',
            'sort_order',
          ],
          [
            `${menuId}::${b.id}`,
            menuId,
            b.nameAr || '',
            b.nameEn || '',
            b.addressAr || '',
            b.addressEn || '',
            b.phone || '',
            b.whatsapp || '',
            b.workingHours || '',
            b.googleMapsUrl || '',
            b.googleMapsEmbedUrl || '',
            b.googleReviewsUrl || '',
            bi,
          ]
        )
      );
      totalRows++;
    }

    const s = m.socialLinks || {};
    lines.push(
      buildInsertStatement(
        'social_links',
        [
          'menu_id',
          'phone',
          'show_phone',
          'whatsapp_number',
          'whatsapp_link',
          'show_whatsapp',
          'instagram_link',
          'show_instagram',
          'tiktok_link',
          'show_tiktok',
          'facebook_link',
          'show_facebook',
        ],
        [
          menuId,
          s.phone ?? m.phone ?? '',
          s.showPhone !== false ? 1 : 0,
          s.whatsappNumber ?? m.whatsappPhone ?? '',
          s.whatsappLink ?? '',
          s.showWhatsapp !== false ? 1 : 0,
          s.instagramLink ?? '',
          s.showInstagram !== false ? 1 : 0,
          s.tiktokLink ?? '',
          s.showTiktok !== false ? 1 : 0,
          s.facebookLink ?? '',
          s.showFacebook !== false ? 1 : 0,
        ]
      )
    );
    totalRows++;

    for (const img of extractImagesFromMenu(m)) {
      lines.push(
        buildInsertStatement(
          'images',
          [
            'id',
            'menu_id',
            'entity_type',
            'entity_id',
            'folder',
            'secure_url',
            'public_id',
            'caption',
            'slot',
          ],
          [
            img.id,
            img.menu_id,
            img.entity_type,
            img.entity_id,
            img.folder,
            img.secure_url,
            img.public_id,
            img.caption,
            img.slot,
          ]
        )
      );
      totalRows++;
    }
  }

  for (const [tid, ts] of Object.entries(templateSettingsMap)) {
    lines.push(
      buildInsertStatement(
        'template_settings',
        ['template_id', 'colors', 'fonts', 'design', 'layout_order', 'backgrounds'],
        [
          tid,
          JSON.stringify(ts.colors || {}),
          JSON.stringify(ts.fonts || {}),
          JSON.stringify(ts.design || {}),
          JSON.stringify(ts.layout_order || []),
          JSON.stringify(ts.backgrounds || {}),
        ]
      )
    );
    totalRows++;
  }

  const settingsEntries: Array<[string, string]> = [
    ['last_backup_at', now.toISOString()],
    ['backup_reminder_dismissed_until', dismissedVal || ''],
  ];
  if (lastBackupVal && lastBackupVal !== now.toISOString()) {
    settingsEntries.push(['previous_backup_at', lastBackupVal]);
  }
  for (const [k, v] of settingsEntries) {
    lines.push(buildInsertStatement('settings', ['key', 'value'], [k, v]));
    lines.push(buildInsertStatement('site_settings', ['key', 'value'], [k, v]));
    totalRows += 2;
  }

  lines.push('');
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

function parseSqlLiteralList(listStr: string): unknown[] {
  const result: unknown[] = [];
  let i = 0;
  const len = listStr.length;

  while (i < len) {
    while (i < len && /[\s,]/.test(listStr[i])) i++;
    if (i >= len) break;

    const ch = listStr[i];
    if (ch === "'") {
      i++;
      let str = '';
      while (i < len) {
        if (listStr[i] === "'" && listStr[i + 1] === "'") {
          str += "'";
          i += 2;
        } else if (listStr[i] === "'") {
          i++;
          break;
        } else {
          str += listStr[i];
          i++;
        }
      }
      result.push(str);
    } else if ((ch === 'X' || ch === 'x') && listStr[i + 1] === "'") {
      i += 2;
      let hex = '';
      while (i < len && listStr[i] !== "'") {
        hex += listStr[i];
        i++;
      }
      i++;
      result.push(hex);
    } else {
      let token = '';
      while (i < len && listStr[i] !== ',') {
        token += listStr[i];
        i++;
      }
      const trimmed = token.trim();
      if (/^NULL$/i.test(trimmed)) {
        result.push(null);
      } else if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
        result.push(Number(trimmed));
      } else {
        result.push(trimmed);
      }
    }
  }
  return result;
}

function parseInsertStatement(stmt: string): {
  table: string;
  columns: string[];
  values: unknown[];
} | null {
  const match = stmt.match(
    /^INSERT\s+(?:OR\s+(?:REPLACE|IGNORE)\s+)?INTO\s+"?([a-zA-Z0-9_]+)"?\s*\(([^)]+)\)\s*VALUES\s*\(([\s\S]*)\)\s*$/i
  );
  if (!match) return null;
  const table = match[1];
  const columns = match[2]
    .split(',')
    .map((c) => c.trim().replace(/^"|"$/g, ''));
  const values = parseSqlLiteralList(match[3]);
  return { table, columns, values };
}

export async function restoreSqlBackup(sqlText: string): Promise<{
  ok: boolean;
  statementsExecuted: number;
  tablesRestored: string[];
}> {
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

  if (isD1Configured()) {
    const db = await ensureD1Schema();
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

  // Fallback restore for offline local preview store
  const parsedInserts: Record<string, Array<Record<string, any>>> = {};
  for (const stmt of rawStatements) {
    const ins = parseInsertStatement(stmt);
    if (!ins) continue;
    const obj: Record<string, any> = {};
    ins.columns.forEach((col, idx) => {
      obj[col] = ins.values[idx] ?? null;
    });
    if (!parsedInserts[ins.table]) parsedInserts[ins.table] = [];
    parsedInserts[ins.table].push(obj);
  }

  const menusRows = parsedInserts['menus'] || [];
  const catRows = parsedInserts['categories'] || [];
  const prodRows =
    (parsedInserts['products'] && parsedInserts['products'].length > 0
      ? parsedInserts['products']
      : parsedInserts['menu_items']) || [];
  const branchRows = parsedInserts['branches'] || [];
  const socialRows = parsedInserts['social_links'] || [];
  const imageRows = parsedInserts['images'] || [];
  const templateRows = parsedInserts['template_settings'] || [];
  const settingsRows =
    (parsedInserts['site_settings'] && parsedInserts['site_settings'].length > 0
      ? parsedInserts['site_settings']
      : parsedInserts['settings']) || [];

  const reconstructedMenus: Array<{ menu: any; deletedAt: number | null }> = [];
  for (const row of menusRows) {
    let menuObj: any = null;
    if (row.menu_data_json) {
      try {
        menuObj =
          typeof row.menu_data_json === 'string'
            ? JSON.parse(row.menu_data_json)
            : row.menu_data_json;
      } catch {
        menuObj = null;
      }
    }
    const menuId = String(row.id || row.short_code || `client-${Date.now()}`);
    if (!menuObj) {
      const mCats = catRows
        .filter((c) => c.menu_id === menuId)
        .sort((a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0))
        .map((c) => {
          const catId = String(c.id).replace(`${menuId}::`, '');
          const items = prodRows
            .filter((p) => p.category_id === c.id)
            .sort((a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0))
            .map((p) => ({
              id: String(p.id).replace(`${menuId}::`, ''),
              nameAr: String(p.name_ar || ''),
              nameEn: String(p.name_en || ''),
              descAr: String(p.desc_ar || ''),
              descEn: String(p.desc_en || ''),
              price: Number(p.price || 0),
              oldPrice:
                p.old_price !== null && p.old_price !== undefined
                  ? Number(p.old_price)
                  : undefined,
              image: String(p.image_url || ''),
              imagePublicId: String(p.image_public_id || '') || undefined,
              isBestSeller: Boolean(Number(p.is_best_seller || 0)),
              isOffer: Boolean(Number(p.is_offer || 0)),
              isAvailable: Number(p.is_available ?? 1) !== 0,
              isEnhanced: Boolean(Number(p.is_enhanced || 0)),
            }));
          return {
            id: catId,
            nameAr: String(c.name_ar || ''),
            nameEn: String(c.name_en || ''),
            items,
          };
        });

      const mBranches = branchRows
        .filter((b) => b.menu_id === menuId)
        .sort((a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0))
        .map((b) => ({
          id: String(b.id).replace(`${menuId}::`, ''),
          nameAr: String(b.name_ar || ''),
          nameEn: String(b.name_en || ''),
          addressAr: String(b.address_ar || ''),
          addressEn: String(b.address_en || ''),
          phone: String(b.phone || ''),
          whatsapp: String(b.whatsapp || ''),
          workingHours: String(b.working_hours || ''),
          googleMapsUrl: String(b.google_maps_url || ''),
          googleMapsEmbedUrl: String(b.google_maps_embed_url || ''),
          googleReviewsUrl: String(b.google_reviews_url || ''),
        }));

      const soc = socialRows.find((s) => s.menu_id === menuId);
      menuObj = {
        id: menuId,
        shortCode: String(row.short_code || menuId),
        restaurantType: String(row.restaurant_type || 'restaurant'),
        restaurantNameAr: String(row.restaurant_name_ar || ''),
        restaurantNameEn: String(row.restaurant_name_en || ''),
        menuLanguageMode: String(row.menu_language_mode || 'both'),
        phone: String(row.phone || ''),
        whatsappPhone: String(row.whatsapp_phone || ''),
        phone2: String(row.phone2 || ''),
        phone3: String(row.phone3 || ''),
        phone4: String(row.phone4 || ''),
        addressAr: String(row.address_ar || ''),
        addressEn: String(row.address_en || ''),
        welcomeAr: String(row.welcome_ar || ''),
        welcomeEn: String(row.welcome_en || ''),
        showWelcomePhrase: Number(row.show_welcome_phrase ?? 1) !== 0,
        openTime: String(row.open_time || ''),
        closeTime: String(row.close_time || ''),
        hasDelivery: Boolean(Number(row.has_delivery || 0)),
        hasTakeaway: Boolean(Number(row.has_takeaway || 0)),
        hasDineIn: Boolean(Number(row.has_dine_in || 0)),
        minOrder: Number(row.min_order || 0),
        deliveryFee: Number(row.delivery_fee || 0),
        logo: String(row.logo_url || ''),
        logoPublicId: String(row.logo_public_id || '') || undefined,
        keepOriginalLogo: Number(row.keep_original_logo ?? 1) !== 0,
        brandBgImage: String(row.brand_bg_image_url || ''),
        brandBgImagePublicId:
          String(row.brand_bg_image_public_id || '') || undefined,
        menuBgMode: String(row.menu_bg_mode || 'solid'),
        menuBgImage: String(row.menu_bg_image_url || ''),
        menuBgImagePublicId:
          String(row.menu_bg_image_public_id || '') || undefined,
        menuBgColor: String(row.menu_bg_color || ''),
        theme: String(row.theme || 'black-gold'),
        templateId: String(row.template_id || '') || undefined,
        templateSettings: row.template_settings
          ? JSON.parse(String(row.template_settings))
          : undefined,
        allowCustomerColorChoice: Boolean(
          Number(row.allow_customer_color_choice || 0)
        ),
        showQrCode: Boolean(Number(row.show_qr_code || 0)),
        customDomain: String(row.custom_domain || '') || undefined,
        menuStatus:
          row.menu_status === 'active' ||
          row.menu_status === 'paused' ||
          row.menu_status === 'closed'
            ? row.menu_status
            : Number(row.is_active ?? 1) !== 0
            ? 'active'
            : 'closed',
        isActive: row.menu_status
          ? row.menu_status === 'active'
          : Number(row.is_active ?? 1) !== 0,
        categories: mCats,
        branches: mBranches,
        socialLinks: soc
          ? {
              phone: String(soc.phone || ''),
              showPhone: Number(soc.show_phone ?? 1) !== 0,
              whatsappNumber: String(soc.whatsapp_number || ''),
              whatsappLink: String(soc.whatsapp_link || ''),
              showWhatsapp: Number(soc.show_whatsapp ?? 1) !== 0,
              instagramLink: String(soc.instagram_link || ''),
              showInstagram: Number(soc.show_instagram ?? 1) !== 0,
              tiktokLink: String(soc.tiktok_link || ''),
              showTiktok: Number(soc.show_tiktok ?? 1) !== 0,
              facebookLink: String(soc.facebook_link || ''),
              showFacebook: Number(soc.show_facebook ?? 1) !== 0,
            }
          : undefined,
      };
    }

    reconstructedMenus.push({
      menu: menuObj,
      deletedAt: row.deleted_at ? Number(row.deleted_at) : null,
    });
  }

  const existing = readLocalStore();
  const nextMenus: Record<string, any> = {};
  const nextTrashed: Record<string, { menu: any; deletedAt: number }> = {};
  for (const entry of reconstructedMenus) {
    const key = entry.menu.id || entry.menu.shortCode;
    if (entry.deletedAt) {
      nextTrashed[key] = { menu: entry.menu, deletedAt: entry.deletedAt };
    } else {
      nextMenus[key] = entry.menu;
    }
  }
  const nextTemplateSettings: Record<string, any> = {};
  for (const row of templateRows) {
    const tid = String(row.template_id);
    nextTemplateSettings[tid] = {
      template_id: tid,
      colors: JSON.parse(String(row.colors || '{}')),
      fonts: JSON.parse(String(row.fonts || '{}')),
      design: JSON.parse(String(row.design || '{}')),
      layout_order: JSON.parse(String(row.layout_order || '[]')),
      backgrounds: JSON.parse(String(row.backgrounds || '{}')),
      updated_at: new Date().toISOString(),
    };
  }
  const nextImages: Record<string, any> = {};
  for (const row of imageRows) {
    if (row.public_id) {
      nextImages[String(row.public_id)] = row;
    }
  }
  const nextSiteSettings: Record<string, string> = {};
  for (const row of settingsRows) {
    if (row.key) nextSiteSettings[String(row.key)] = String(row.value || '');
  }

  writeLocalStore({
    menus: nextMenus,
    trashed: nextTrashed,
    templateSettings: nextTemplateSettings,
    images: nextImages,
    siteSettings: nextSiteSettings,
    adminCredentials: existing.adminCredentials,
    users: existing.users,
    admins: existing.admins,
    orders: existing.orders,
  });

  return {
    ok: true,
    statementsExecuted: rawStatements.length,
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

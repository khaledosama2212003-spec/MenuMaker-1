import { createClient, type Client } from '@libsql/client';

let tursoClient: Client | null = null;
let tursoSchemaReady = false;

export function isTursoConfigured(): boolean {
  return Boolean((process.env.TURSO_DATABASE_URL || '').trim());
}

export function getTursoClient(): Client | null {
  const url = (process.env.TURSO_DATABASE_URL || '').trim();
  if (!url) return null;
  if (!tursoClient) {
    const authToken = (process.env.TURSO_AUTH_TOKEN || '').trim() || undefined;
    tursoClient = createClient({
      url,
      authToken,
    });
  }
  return tursoClient;
}

export const TURSO_SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS menus (
    id TEXT PRIMARY KEY,
    short_code TEXT UNIQUE NOT NULL,
    restaurant_type TEXT DEFAULT 'restaurant',
    restaurant_name_ar TEXT NOT NULL DEFAULT '',
    restaurant_name_en TEXT NOT NULL DEFAULT '',
    menu_language_mode TEXT DEFAULT 'both',
    phone TEXT NOT NULL DEFAULT '',
    whatsapp_phone TEXT DEFAULT '',
    phone2 TEXT DEFAULT '',
    phone3 TEXT DEFAULT '',
    phone4 TEXT DEFAULT '',
    address_ar TEXT DEFAULT '',
    address_en TEXT DEFAULT '',
    welcome_ar TEXT DEFAULT '',
    welcome_en TEXT DEFAULT '',
    show_welcome_phrase INTEGER DEFAULT 1,
    open_time TEXT DEFAULT '',
    close_time TEXT DEFAULT '',
    has_delivery INTEGER DEFAULT 0,
    has_takeaway INTEGER DEFAULT 0,
    has_dine_in INTEGER DEFAULT 0,
    min_order REAL DEFAULT 0,
    delivery_fee REAL DEFAULT 0,
    logo_url TEXT DEFAULT '',
    logo_public_id TEXT DEFAULT '',
    keep_original_logo INTEGER DEFAULT 1,
    brand_bg_image_url TEXT DEFAULT '',
    brand_bg_image_public_id TEXT DEFAULT '',
    menu_bg_mode TEXT DEFAULT 'solid',
    menu_bg_image_url TEXT DEFAULT '',
    menu_bg_image_public_id TEXT DEFAULT '',
    menu_bg_color TEXT DEFAULT '',
    theme TEXT DEFAULT 'black-gold',
    template_id TEXT DEFAULT '',
    template_settings TEXT,
    allow_customer_color_choice INTEGER DEFAULT 0,
    show_qr_code INTEGER DEFAULT 0,
    custom_domain TEXT DEFAULT '',
    is_active INTEGER DEFAULT 1,
    menu_status TEXT DEFAULT 'active',
    deleted_at INTEGER,
    menu_data_json TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS categories (
    id TEXT PRIMARY KEY,
    menu_id TEXT NOT NULL,
    name_ar TEXT NOT NULL DEFAULT '',
    name_en TEXT NOT NULL DEFAULT '',
    sort_order INTEGER DEFAULT 0,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS products (
    id TEXT PRIMARY KEY,
    menu_id TEXT NOT NULL,
    category_id TEXT NOT NULL,
    name_ar TEXT NOT NULL DEFAULT '',
    name_en TEXT NOT NULL DEFAULT '',
    desc_ar TEXT DEFAULT '',
    desc_en TEXT DEFAULT '',
    price REAL NOT NULL DEFAULT 0,
    old_price REAL,
    image_url TEXT DEFAULT '',
    image_public_id TEXT DEFAULT '',
    is_best_seller INTEGER DEFAULT 0,
    is_offer INTEGER DEFAULT 0,
    is_available INTEGER DEFAULT 1,
    is_enhanced INTEGER DEFAULT 0,
    sort_order INTEGER DEFAULT 0,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS menu_items (
    id TEXT PRIMARY KEY,
    menu_id TEXT NOT NULL,
    category_id TEXT NOT NULL,
    name_ar TEXT NOT NULL DEFAULT '',
    name_en TEXT NOT NULL DEFAULT '',
    desc_ar TEXT DEFAULT '',
    desc_en TEXT DEFAULT '',
    price REAL NOT NULL DEFAULT 0,
    old_price REAL,
    image_url TEXT DEFAULT '',
    image_public_id TEXT DEFAULT '',
    is_best_seller INTEGER DEFAULT 0,
    is_offer INTEGER DEFAULT 0,
    is_available INTEGER DEFAULT 1,
    is_enhanced INTEGER DEFAULT 0,
    sort_order INTEGER DEFAULT 0,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS branches (
    id TEXT PRIMARY KEY,
    menu_id TEXT NOT NULL,
    name_ar TEXT DEFAULT '',
    name_en TEXT DEFAULT '',
    address_ar TEXT DEFAULT '',
    address_en TEXT DEFAULT '',
    phone TEXT DEFAULT '',
    whatsapp TEXT DEFAULT '',
    working_hours TEXT DEFAULT '',
    google_maps_url TEXT DEFAULT '',
    google_maps_embed_url TEXT DEFAULT '',
    google_reviews_url TEXT DEFAULT '',
    sort_order INTEGER DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS social_links (
    menu_id TEXT PRIMARY KEY,
    phone TEXT DEFAULT '',
    show_phone INTEGER DEFAULT 1,
    whatsapp_number TEXT DEFAULT '',
    whatsapp_link TEXT DEFAULT '',
    show_whatsapp INTEGER DEFAULT 1,
    instagram_link TEXT DEFAULT '',
    show_instagram INTEGER DEFAULT 1,
    tiktok_link TEXT DEFAULT '',
    show_tiktok INTEGER DEFAULT 1,
    facebook_link TEXT DEFAULT '',
    show_facebook INTEGER DEFAULT 1,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS template_settings (
    template_id TEXT PRIMARY KEY,
    colors TEXT NOT NULL DEFAULT '{}',
    fonts TEXT NOT NULL DEFAULT '{}',
    design TEXT NOT NULL DEFAULT '{}',
    layout_order TEXT NOT NULL DEFAULT '[]',
    backgrounds TEXT NOT NULL DEFAULT '{}',
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS images (
    id TEXT PRIMARY KEY,
    menu_id TEXT NOT NULL,
    entity_type TEXT NOT NULL DEFAULT 'product',
    entity_id TEXT DEFAULT '',
    folder TEXT NOT NULL DEFAULT 'products',
    secure_url TEXT NOT NULL,
    public_id TEXT NOT NULL,
    caption TEXT DEFAULT '',
    slot INTEGER,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL DEFAULT '',
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS site_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL DEFAULT '',
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS admin_credentials (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL DEFAULT '',
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS admins (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL DEFAULT 'Khaled',
    role TEXT NOT NULL DEFAULT 'owner',
    password_hash TEXT NOT NULL DEFAULT '',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    order_number TEXT NOT NULL,
    menu_id TEXT NOT NULL,
    short_code TEXT NOT NULL DEFAULT '',
    restaurant_name TEXT NOT NULL DEFAULT '',
    customer_name TEXT NOT NULL,
    customer_phone TEXT NOT NULL,
    customer_address TEXT DEFAULT '',
    order_type TEXT NOT NULL DEFAULT 'delivery',
    payment_method TEXT NOT NULL DEFAULT 'cash',
    notes TEXT DEFAULT '',
    subtotal REAL NOT NULL DEFAULT 0,
    delivery_fee REAL NOT NULL DEFAULT 0,
    total REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'new',
    items_json TEXT NOT NULL DEFAULT '[]',
    whatsapp_url TEXT DEFAULT '',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS order_items (
    id TEXT PRIMARY KEY,
    order_id TEXT NOT NULL,
    item_id TEXT NOT NULL DEFAULT '',
    name_ar TEXT NOT NULL DEFAULT '',
    name_en TEXT NOT NULL DEFAULT '',
    quantity INTEGER NOT NULL DEFAULT 1,
    unit_price REAL NOT NULL DEFAULT 0,
    notes TEXT DEFAULT '',
    line_total REAL NOT NULL DEFAULT 0
  )`,
];

export async function ensureTursoSchema(force = false): Promise<Client | null> {
  const client = getTursoClient();
  if (!client) return null;
  if (!tursoSchemaReady || force) {
    for (const stmt of TURSO_SCHEMA_STATEMENTS) {
      await client.execute(stmt);
    }
    try {
      const info = await client.execute(`PRAGMA table_info(menus)`);
      const hasMenuStatus = info.rows.some(
        (r) => String(r.name || '') === 'menu_status'
      );
      if (!hasMenuStatus) {
        await client.execute(
          `ALTER TABLE menus ADD COLUMN menu_status TEXT DEFAULT 'active'`
        );
      }
    } catch {
      // Ignore if already added or unsupported
    }
    tursoSchemaReady = true;
  }
  return client;
}

export async function tursoGetSetting(key: string): Promise<string | null> {
  const client = await ensureTursoSchema();
  if (!client) return null;
  const res = await client.execute({
    sql: `SELECT value FROM site_settings WHERE key = ? LIMIT 1`,
    args: [key],
  });
  if (res.rows[0]?.value !== undefined && res.rows[0]?.value !== null) {
    return String(res.rows[0].value);
  }
  const res2 = await client.execute({
    sql: `SELECT value FROM settings WHERE key = ? LIMIT 1`,
    args: [key],
  });
  if (res2.rows[0]?.value !== undefined && res2.rows[0]?.value !== null) {
    return String(res2.rows[0].value);
  }
  return null;
}

export async function tursoSetSetting(key: string, value: string): Promise<void> {
  const client = await ensureTursoSchema();
  if (!client) return;
  await client.batch(
    [
      {
        sql: `INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
              ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`,
        args: [key, value],
      },
      {
        sql: `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
              ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`,
        args: [key, value],
      },
    ],
    'write'
  );
}

export async function tursoGetAdminCredential(key: string): Promise<string | null> {
  const client = await ensureTursoSchema();
  if (!client) return null;
  const res = await client.execute({
    sql: `SELECT value FROM admin_credentials WHERE key = ? LIMIT 1`,
    args: [key],
  });
  const val = res.rows[0]?.value;
  return val !== undefined && val !== null ? String(val) : null;
}

export async function tursoSetAdminCredential(key: string, value: string): Promise<void> {
  const client = await ensureTursoSchema();
  if (!client) return;
  await client.execute({
    sql: `INSERT INTO admin_credentials (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
          ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`,
    args: [key, value],
  });
}

export async function tursoListMenus(): Promise<{
  menus: any[];
  trashed: Array<{ menu: any; deletedAt: number }>;
}> {
  const client = await ensureTursoSchema();
  if (!client) return { menus: [], trashed: [] };

  const res = await client.execute(`SELECT * FROM menus ORDER BY updated_at DESC`);
  const menus: any[] = [];
  const trashed: Array<{ menu: any; deletedAt: number }> = [];
  const now = Date.now();
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

  for (const row of res.rows) {
    let parsed: any = null;
    if (row.menu_data_json) {
      try {
        parsed = JSON.parse(String(row.menu_data_json));
      } catch {
        parsed = null;
      }
    }
    const rowStatusRaw = row.menu_status ? String(row.menu_status) : '';
    const parsedStatusRaw = parsed?.menuStatus ? String(parsed.menuStatus) : '';
    const effectiveIsActive = Number(row.is_active ?? 1) === 1;
    const resolvedStatus =
      parsedStatusRaw === 'active' ||
      parsedStatusRaw === 'paused' ||
      parsedStatusRaw === 'closed'
        ? parsedStatusRaw
        : rowStatusRaw === 'active' ||
          rowStatusRaw === 'paused' ||
          rowStatusRaw === 'closed'
        ? rowStatusRaw
        : parsed?.isActive === false || !effectiveIsActive
        ? 'closed'
        : 'active';

    const hydrated = parsed
      ? {
          ...parsed,
          menuStatus: resolvedStatus,
          isActive: resolvedStatus === 'active',
        }
      : {
          id: String(row.id),
          shortCode: String(row.short_code),
          restaurantType: String(row.restaurant_type || 'restaurant'),
          restaurantNameAr: String(row.restaurant_name_ar || ''),
          restaurantNameEn: String(row.restaurant_name_en || ''),
          menuLanguageMode: String(row.menu_language_mode || 'both'),
          phone: String(row.phone || ''),
          whatsappPhone: String(row.whatsapp_phone || ''),
          logo: String(row.logo_url || ''),
          logoPublicId: String(row.logo_public_id || ''),
          theme: String(row.theme || 'black-gold'),
          menuStatus: resolvedStatus,
          isActive: resolvedStatus === 'active',
          categories: [],
        };
    const deletedAt = row.deleted_at ? Number(row.deleted_at) : null;
    if (deletedAt) {
      if (now - deletedAt < sevenDaysMs) {
        trashed.push({ menu: hydrated, deletedAt });
      }
    } else {
      menus.push(hydrated);
    }
  }
  return { menus, trashed };
}

export async function tursoGetMenuByShortCode(shortCode: string): Promise<any | null> {
  const client = await ensureTursoSchema();
  if (!client) return null;
  const res = await client.execute({
    sql: `SELECT menu_data_json, menu_status, is_active FROM menus WHERE short_code = ? AND deleted_at IS NULL LIMIT 1`,
    args: [shortCode],
  });
  const row = res.rows[0];
  if (!row?.menu_data_json) return null;
  try {
    const parsed = JSON.parse(String(row.menu_data_json));
    const rowStatusRaw = row.menu_status ? String(row.menu_status) : '';
    const parsedStatusRaw = parsed?.menuStatus ? String(parsed.menuStatus) : '';
    const resolvedStatus =
      rowStatusRaw === 'active' ||
      rowStatusRaw === 'paused' ||
      rowStatusRaw === 'closed'
        ? rowStatusRaw
        : parsedStatusRaw === 'active' ||
          parsedStatusRaw === 'paused' ||
          parsedStatusRaw === 'closed'
        ? parsedStatusRaw
        : Number(row.is_active ?? 1) === 0 || parsed?.isActive === false
        ? 'closed'
        : 'active';
    return {
      ...parsed,
      menuStatus: resolvedStatus,
      isActive: resolvedStatus === 'active',
    };
  } catch {
    return null;
  }
}

export async function tursoUpdateMenuStatus(
  idOrCode: string,
  menuStatus: 'active' | 'paused' | 'closed'
): Promise<any | null> {
  const client = await ensureTursoSchema();
  if (!client) return null;
  const res = await client.execute({
    sql: `SELECT id, menu_data_json FROM menus WHERE id = ? OR short_code = ? LIMIT 1`,
    args: [idOrCode, idOrCode],
  });
  const row = res.rows[0];
  if (!row) return null;

  let parsed: any = {};
  if (row.menu_data_json) {
    try {
      parsed = JSON.parse(String(row.menu_data_json));
    } catch {
      parsed = {};
    }
  }
  const updated = {
    ...parsed,
    id: String(row.id),
    menuStatus,
    isActive: menuStatus === 'active',
  };
  await client.execute({
    sql: `UPDATE menus SET menu_status = ?, is_active = ?, menu_data_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
    args: [
      menuStatus,
      menuStatus === 'active' ? 1 : 0,
      JSON.stringify(updated),
      String(row.id),
    ],
  });
  return updated;
}

export async function tursoUpsertMenu(
  normalized: any,
  extractedImages: Array<any>
): Promise<any> {
  const client = await ensureTursoSchema();
  if (!client) return normalized;

  const menuId = normalized.id;
  const shortCode = normalized.shortCode;
  const statements: Array<{ sql: string; args: any[] }> = [];

  statements.push({
    sql: `INSERT INTO menus (
      id, short_code, restaurant_type, restaurant_name_ar, restaurant_name_en,
      menu_language_mode, phone, whatsapp_phone, phone2, phone3, phone4,
      address_ar, address_en, welcome_ar, welcome_en, show_welcome_phrase,
      open_time, close_time, has_delivery, has_takeaway, has_dine_in,
      min_order, delivery_fee, logo_url, logo_public_id, keep_original_logo,
      brand_bg_image_url, brand_bg_image_public_id,
      menu_bg_mode, menu_bg_image_url, menu_bg_image_public_id, menu_bg_color,
      theme, template_id, template_settings,
      allow_customer_color_choice, show_qr_code, custom_domain,
      is_active, menu_status, deleted_at, menu_data_json, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(id) DO UPDATE SET
      short_code = excluded.short_code,
      restaurant_type = excluded.restaurant_type,
      restaurant_name_ar = excluded.restaurant_name_ar,
      restaurant_name_en = excluded.restaurant_name_en,
      menu_language_mode = excluded.menu_language_mode,
      phone = excluded.phone,
      whatsapp_phone = excluded.whatsapp_phone,
      phone2 = excluded.phone2,
      phone3 = excluded.phone3,
      phone4 = excluded.phone4,
      address_ar = excluded.address_ar,
      address_en = excluded.address_en,
      welcome_ar = excluded.welcome_ar,
      welcome_en = excluded.welcome_en,
      show_welcome_phrase = excluded.show_welcome_phrase,
      open_time = excluded.open_time,
      close_time = excluded.close_time,
      has_delivery = excluded.has_delivery,
      has_takeaway = excluded.has_takeaway,
      has_dine_in = excluded.has_dine_in,
      min_order = excluded.min_order,
      delivery_fee = excluded.delivery_fee,
      logo_url = excluded.logo_url,
      logo_public_id = excluded.logo_public_id,
      keep_original_logo = excluded.keep_original_logo,
      brand_bg_image_url = excluded.brand_bg_image_url,
      brand_bg_image_public_id = excluded.brand_bg_image_public_id,
      menu_bg_mode = excluded.menu_bg_mode,
      menu_bg_image_url = excluded.menu_bg_image_url,
      menu_bg_image_public_id = excluded.menu_bg_image_public_id,
      menu_bg_color = excluded.menu_bg_color,
      theme = excluded.theme,
      template_id = excluded.template_id,
      template_settings = excluded.template_settings,
      allow_customer_color_choice = excluded.allow_customer_color_choice,
      show_qr_code = excluded.show_qr_code,
      custom_domain = excluded.custom_domain,
      is_active = excluded.is_active,
      menu_status = excluded.menu_status,
      deleted_at = NULL,
      menu_data_json = excluded.menu_data_json,
      updated_at = CURRENT_TIMESTAMP`,
    args: [
      menuId,
      shortCode,
      normalized.restaurantType || 'restaurant',
      normalized.restaurantNameAr || '',
      normalized.restaurantNameEn || '',
      normalized.menuLanguageMode || 'both',
      normalized.phone || '',
      normalized.whatsappPhone || '',
      normalized.phone2 || '',
      normalized.phone3 || '',
      normalized.phone4 || '',
      normalized.addressAr || '',
      normalized.addressEn || '',
      normalized.welcomeAr || '',
      normalized.welcomeEn || '',
      normalized.showWelcomePhrase !== false ? 1 : 0,
      normalized.openTime || '',
      normalized.closeTime || '',
      normalized.hasDelivery ? 1 : 0,
      normalized.hasTakeaway ? 1 : 0,
      normalized.hasDineIn ? 1 : 0,
      Number(normalized.minOrder || 0),
      Number(normalized.deliveryFee || 0),
      normalized.logo || '',
      normalized.logoPublicId || '',
      normalized.keepOriginalLogo !== false ? 1 : 0,
      normalized.brandBgImage || '',
      normalized.brandBgImagePublicId || '',
      normalized.menuBgMode || 'solid',
      normalized.menuBgImage || '',
      normalized.menuBgImagePublicId || '',
      normalized.menuBgColor || '',
      normalized.theme || 'black-gold',
      normalized.templateId || '',
      normalized.templateSettings ? JSON.stringify(normalized.templateSettings) : null,
      normalized.allowCustomerColorChoice ? 1 : 0,
      normalized.showQrCode ? 1 : 0,
      normalized.customDomain || '',
      normalized.isActive !== false ? 1 : 0,
      normalized.menuStatus || (normalized.isActive !== false ? 'active' : 'closed'),
      JSON.stringify(normalized),
    ],
  });

  statements.push({ sql: `DELETE FROM products WHERE menu_id = ?`, args: [menuId] });
  statements.push({ sql: `DELETE FROM menu_items WHERE menu_id = ?`, args: [menuId] });
  statements.push({ sql: `DELETE FROM categories WHERE menu_id = ?`, args: [menuId] });

  const categories = normalized.categories || [];
  for (let ci = 0; ci < categories.length; ci++) {
    const cat = categories[ci];
    const catDbId = `${menuId}::${cat.id}`;
    statements.push({
      sql: `INSERT INTO categories (id, menu_id, name_ar, name_en, sort_order) VALUES (?, ?, ?, ?, ?)`,
      args: [catDbId, menuId, cat.nameAr || '', cat.nameEn || '', ci],
    });
    const items = cat.items || [];
    for (let ii = 0; ii < items.length; ii++) {
      const it = items[ii];
      const prodDbId = `${menuId}::${it.id}`;
      const args = [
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
      statements.push({
        sql: `INSERT INTO products (id, menu_id, category_id, name_ar, name_en, desc_ar, desc_en, price, old_price, image_url, image_public_id, is_best_seller, is_offer, is_available, is_enhanced, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args,
      });
      statements.push({
        sql: `INSERT INTO menu_items (id, menu_id, category_id, name_ar, name_en, desc_ar, desc_en, price, old_price, image_url, image_public_id, is_best_seller, is_offer, is_available, is_enhanced, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args,
      });
    }
  }

  statements.push({ sql: `DELETE FROM branches WHERE menu_id = ?`, args: [menuId] });
  const branches = normalized.branches || [];
  for (let bi = 0; bi < branches.length; bi++) {
    const b = branches[bi];
    statements.push({
      sql: `INSERT INTO branches (id, menu_id, name_ar, name_en, address_ar, address_en, phone, whatsapp, working_hours, google_maps_url, google_maps_embed_url, google_reviews_url, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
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
      ],
    });
  }

  const s = normalized.socialLinks || {};
  statements.push({
    sql: `INSERT INTO social_links (menu_id, phone, show_phone, whatsapp_number, whatsapp_link, show_whatsapp, instagram_link, show_instagram, tiktok_link, show_tiktok, facebook_link, show_facebook, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
          ON CONFLICT(menu_id) DO UPDATE SET
            phone = excluded.phone,
            show_phone = excluded.show_phone,
            whatsapp_number = excluded.whatsapp_number,
            whatsapp_link = excluded.whatsapp_link,
            show_whatsapp = excluded.show_whatsapp,
            instagram_link = excluded.instagram_link,
            show_instagram = excluded.show_instagram,
            tiktok_link = excluded.tiktok_link,
            show_tiktok = excluded.show_tiktok,
            facebook_link = excluded.facebook_link,
            show_facebook = excluded.show_facebook,
            updated_at = CURRENT_TIMESTAMP`,
    args: [
      menuId,
      s.phone ?? normalized.phone ?? '',
      s.showPhone !== false ? 1 : 0,
      s.whatsappNumber ?? normalized.whatsappPhone ?? '',
      s.whatsappLink ?? '',
      s.showWhatsapp !== false ? 1 : 0,
      s.instagramLink ?? '',
      s.showInstagram !== false ? 1 : 0,
      s.tiktokLink ?? '',
      s.showTiktok !== false ? 1 : 0,
      s.facebookLink ?? '',
      s.showFacebook !== false ? 1 : 0,
    ],
  });

  statements.push({ sql: `DELETE FROM images WHERE menu_id = ?`, args: [menuId] });
  for (const img of extractedImages) {
    statements.push({
      sql: `INSERT INTO images (id, menu_id, entity_type, entity_id, folder, secure_url, public_id, caption, slot) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        img.id,
        img.menu_id,
        img.entity_type,
        img.entity_id,
        img.folder,
        img.secure_url,
        img.public_id,
        img.caption,
        img.slot,
      ],
    });
  }

  await client.batch(statements, 'write');
  return normalized;
}

export async function tursoGetOwnerAdmin(): Promise<{
  id: string;
  email: string;
  name: string;
  role: 'owner' | 'admin';
  passwordHash: string;
} | null> {
  const client = await ensureTursoSchema();
  if (!client) return null;
  const res = await client.execute(
    `SELECT id, email, name, role, password_hash FROM admins WHERE role = 'owner' LIMIT 1`
  );
  const row = res.rows[0];
  if (!row) return null;
  return {
    id: String(row.id || 'owner'),
    email: String(row.email || ''),
    name: String(row.name || 'Khaled'),
    role: row.role === 'admin' ? 'admin' : 'owner',
    passwordHash: String(row.password_hash || ''),
  };
}

export async function tursoUpsertOwnerAdmin(params: {
  email: string;
  name: string;
  passwordHash: string;
}): Promise<void> {
  const client = await ensureTursoSchema();
  if (!client) return;
  const normalizedEmail = params.email.trim().toLowerCase();
  const safeName = params.name.trim() || 'Khaled';
  const existing = await client.execute({
    sql: `SELECT id FROM admins WHERE lower(email) = ? LIMIT 1`,
    args: [normalizedEmail],
  });
  const targetId = existing.rows[0]?.id
    ? String(existing.rows[0].id)
    : 'owner-khaled';

  await client.batch(
    [
      {
        sql: `UPDATE admins SET role = 'admin', updated_at = CURRENT_TIMESTAMP WHERE lower(email) != ?`,
        args: [normalizedEmail],
      },
      {
        sql: `INSERT INTO admins (id, email, name, role, password_hash, updated_at)
              VALUES (?, ?, ?, 'owner', ?, CURRENT_TIMESTAMP)
              ON CONFLICT(email) DO UPDATE SET
                name = excluded.name,
                role = 'owner',
                password_hash = CASE
                  WHEN excluded.password_hash != '' THEN excluded.password_hash
                  ELSE admins.password_hash
                END,
                updated_at = CURRENT_TIMESTAMP`,
        args: [targetId, normalizedEmail, safeName, params.passwordHash],
      },
    ],
    'write'
  );
}

export async function tursoCreateOrder(order: any): Promise<any> {
  const client = await ensureTursoSchema();
  if (!client) return order;
  const statements: Array<{ sql: string; args: any[] }> = [
    {
      sql: `INSERT INTO orders (
              id, order_number, menu_id, short_code, restaurant_name,
              customer_name, customer_phone, customer_address,
              order_type, payment_method, notes, subtotal, delivery_fee, total,
              status, items_json, whatsapp_url, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        order.id,
        order.orderNumber,
        order.menuId,
        order.shortCode,
        order.restaurantName,
        order.customerName,
        order.customerPhone,
        order.customerAddress,
        order.orderType,
        order.paymentMethod,
        order.notes,
        Number(order.subtotal || 0),
        Number(order.deliveryFee || 0),
        Number(order.total || 0),
        order.status,
        JSON.stringify(order.items || []),
        order.whatsappUrl || '',
        order.createdAt,
        order.updatedAt,
      ],
    },
  ];
  for (let i = 0; i < (order.items || []).length; i++) {
    const it = order.items[i];
    statements.push({
      sql: `INSERT INTO order_items (id, order_id, item_id, name_ar, name_en, quantity, unit_price, notes, line_total)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        `${order.id}::${i + 1}`,
        order.id,
        it.itemId || '',
        it.nameAr || '',
        it.nameEn || '',
        Number(it.quantity || 1),
        Number(it.unitPrice || 0),
        it.notes || '',
        Number(it.lineTotal || 0),
      ],
    });
  }
  await client.batch(statements, 'write');
  return order;
}

export async function tursoListOrders(): Promise<any[]> {
  const client = await ensureTursoSchema();
  if (!client) return [];
  const res = await client.execute(
    `SELECT * FROM orders ORDER BY created_at DESC LIMIT 300`
  );
  return res.rows.map((row) => {
    let items: any[] = [];
    try {
      items = JSON.parse(String(row.items_json || '[]'));
    } catch {
      items = [];
    }
    return {
      id: String(row.id || ''),
      orderNumber: String(row.order_number || ''),
      menuId: String(row.menu_id || ''),
      shortCode: String(row.short_code || ''),
      restaurantName: String(row.restaurant_name || ''),
      customerName: String(row.customer_name || ''),
      customerPhone: String(row.customer_phone || ''),
      customerAddress: String(row.customer_address || ''),
      orderType: row.order_type === 'pickup' ? 'pickup' : 'delivery',
      paymentMethod:
        row.payment_method === 'vodafone_cash' || row.payment_method === 'instapay'
          ? row.payment_method
          : 'cash',
      notes: String(row.notes || ''),
      subtotal: Number(row.subtotal || 0),
      deliveryFee: Number(row.delivery_fee || 0),
      total: Number(row.total || 0),
      status: String(row.status || 'new'),
      items: Array.isArray(items) ? items : [],
      whatsappUrl: String(row.whatsapp_url || ''),
      createdAt: String(row.created_at || ''),
      updatedAt: String(row.updated_at || ''),
    };
  });
}

export async function tursoUpdateOrderStatus(
  orderId: string,
  status: string
): Promise<boolean> {
  const client = await ensureTursoSchema();
  if (!client) return false;
  const res = await client.execute({
    sql: `UPDATE orders SET status = ?, updated_at = ? WHERE id = ? OR order_number = ?`,
    args: [status, new Date().toISOString(), orderId, orderId],
  });
  return (res.rowsAffected || 0) > 0;
}


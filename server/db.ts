import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Pool } from 'pg';
import {
  ensureTursoSchema,
  isTursoConfigured,
  tursoCreateOrder,
  tursoGetAdminCredential,
  tursoGetMenuByShortCode,
  tursoGetOwnerAdmin,
  tursoGetSetting,
  tursoListMenus,
  tursoListOrders,
  tursoSetAdminCredential,
  tursoSetSetting,
  tursoUpdateMenuStatus,
  tursoUpdateOrderStatus,
  tursoUpsertMenu,
  tursoUpsertOwnerAdmin,
} from './turso.js';

export type ServerMenuStatus = 'active' | 'paused' | 'closed';

export function resolveServerMenuStatus(menu: any): ServerMenuStatus {
  if (
    menu?.menuStatus === 'active' ||
    menu?.menuStatus === 'paused' ||
    menu?.menuStatus === 'closed'
  ) {
    return menu.menuStatus;
  }
  return menu?.isActive === false ? 'closed' : 'active';
}

const CONNECTION_STRING =
  process.env.DATABASE_URL ||
  process.env.POSTGRES_URL ||
  process.env.POSTGRES_PRISMA_URL ||
  '';

const CLOUDINARY_CLOUD_NAME =
  process.env.CLOUDINARY_CLOUD_NAME ||
  process.env.VITE_CLOUDINARY_CLOUD_NAME ||
  'unl6znge';
const CLOUDINARY_UPLOAD_PRESET =
  process.env.CLOUDINARY_UPLOAD_PRESET ||
  process.env.VITE_CLOUDINARY_UPLOAD_PRESET ||
  'my_site_upload';
const CLOUDINARY_API_KEY = process.env.CLOUDINARY_API_KEY || '';
const CLOUDINARY_API_SECRET = process.env.CLOUDINARY_API_SECRET || '';

let pgPool: Pool | null = null;
let migrationDone = false;

export function getPool(): Pool | null {
  if (!CONNECTION_STRING) return null;
  if (!pgPool) {
    const isLocal =
      CONNECTION_STRING.includes('localhost') ||
      CONNECTION_STRING.includes('127.0.0.1');
    pgPool = new Pool({
      connectionString: CONNECTION_STRING,
      ssl: isLocal ? undefined : { rejectUnauthorized: false },
      max: 5,
    });
  }
  return pgPool;
}

const MIGRATION_STATEMENTS = [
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
    show_welcome_phrase BOOLEAN DEFAULT TRUE,
    open_time TEXT DEFAULT '',
    close_time TEXT DEFAULT '',
    has_delivery BOOLEAN DEFAULT FALSE,
    has_takeaway BOOLEAN DEFAULT FALSE,
    has_dine_in BOOLEAN DEFAULT FALSE,
    min_order NUMERIC DEFAULT 0,
    delivery_fee NUMERIC DEFAULT 0,
    logo_url TEXT DEFAULT '',
    logo_public_id TEXT DEFAULT '',
    keep_original_logo BOOLEAN DEFAULT TRUE,
    brand_bg_image_url TEXT DEFAULT '',
    brand_bg_image_public_id TEXT DEFAULT '',
    menu_bg_mode TEXT DEFAULT 'solid',
    menu_bg_image_url TEXT DEFAULT '',
    menu_bg_image_public_id TEXT DEFAULT '',
    menu_bg_color TEXT DEFAULT '',
    theme TEXT DEFAULT 'black-gold',
    template_id TEXT DEFAULT '',
    template_settings JSONB,
    allow_customer_color_choice BOOLEAN DEFAULT FALSE,
    show_qr_code BOOLEAN DEFAULT FALSE,
    custom_domain TEXT DEFAULT '',
    is_active BOOLEAN DEFAULT TRUE,
    menu_status TEXT DEFAULT 'active',
    deleted_at BIGINT,
    menu_data_json JSONB,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
  )`,
  `ALTER TABLE menus ADD COLUMN IF NOT EXISTS brand_bg_image_url TEXT DEFAULT ''`,
  `ALTER TABLE menus ADD COLUMN IF NOT EXISTS brand_bg_image_public_id TEXT DEFAULT ''`,
  `ALTER TABLE menus ADD COLUMN IF NOT EXISTS menu_bg_mode TEXT DEFAULT 'solid'`,
  `ALTER TABLE menus ADD COLUMN IF NOT EXISTS menu_bg_image_url TEXT DEFAULT ''`,
  `ALTER TABLE menus ADD COLUMN IF NOT EXISTS menu_bg_image_public_id TEXT DEFAULT ''`,
  `ALTER TABLE menus ADD COLUMN IF NOT EXISTS menu_bg_color TEXT DEFAULT ''`,
  `ALTER TABLE menus ADD COLUMN IF NOT EXISTS logo_public_id TEXT DEFAULT ''`,
  `ALTER TABLE menus ADD COLUMN IF NOT EXISTS template_id TEXT DEFAULT ''`,
  `ALTER TABLE menus ADD COLUMN IF NOT EXISTS template_settings JSONB`,
  `ALTER TABLE menus ADD COLUMN IF NOT EXISTS menu_status TEXT DEFAULT 'active'`,
  `ALTER TABLE menus ADD COLUMN IF NOT EXISTS deleted_at BIGINT`,
  `ALTER TABLE menus ADD COLUMN IF NOT EXISTS menu_data_json JSONB`,
  `CREATE TABLE IF NOT EXISTS categories (
    id TEXT PRIMARY KEY,
    menu_id TEXT NOT NULL REFERENCES menus(id) ON DELETE CASCADE,
    name_ar TEXT NOT NULL DEFAULT '',
    name_en TEXT NOT NULL DEFAULT '',
    sort_order INTEGER DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS products (
    id TEXT PRIMARY KEY,
    menu_id TEXT NOT NULL REFERENCES menus(id) ON DELETE CASCADE,
    category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
    name_ar TEXT NOT NULL DEFAULT '',
    name_en TEXT NOT NULL DEFAULT '',
    desc_ar TEXT DEFAULT '',
    desc_en TEXT DEFAULT '',
    price NUMERIC NOT NULL DEFAULT 0,
    old_price NUMERIC,
    image_url TEXT DEFAULT '',
    image_public_id TEXT DEFAULT '',
    is_best_seller BOOLEAN DEFAULT FALSE,
    is_offer BOOLEAN DEFAULT FALSE,
    is_available BOOLEAN DEFAULT TRUE,
    is_enhanced BOOLEAN DEFAULT FALSE,
    sort_order INTEGER DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT NOW()
  )`,
  `ALTER TABLE products ADD COLUMN IF NOT EXISTS old_price NUMERIC`,
  `ALTER TABLE products ADD COLUMN IF NOT EXISTS image_public_id TEXT DEFAULT ''`,
  `ALTER TABLE products ADD COLUMN IF NOT EXISTS is_offer BOOLEAN DEFAULT FALSE`,
  `CREATE TABLE IF NOT EXISTS images (
    id TEXT PRIMARY KEY,
    menu_id TEXT NOT NULL REFERENCES menus(id) ON DELETE CASCADE,
    entity_type TEXT NOT NULL DEFAULT 'product',
    entity_id TEXT DEFAULT '',
    folder TEXT NOT NULL DEFAULT 'products',
    secure_url TEXT NOT NULL,
    public_id TEXT NOT NULL,
    caption TEXT DEFAULT '',
    slot INTEGER,
    created_at TIMESTAMPTZ DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_images_public_id ON images(public_id)`,
  `CREATE INDEX IF NOT EXISTS idx_images_menu_id ON images(menu_id)`,
  `CREATE TABLE IF NOT EXISTS branches (
    id TEXT PRIMARY KEY,
    menu_id TEXT NOT NULL REFERENCES menus(id) ON DELETE CASCADE,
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
  `ALTER TABLE branches ADD COLUMN IF NOT EXISTS google_maps_url TEXT DEFAULT ''`,
  `ALTER TABLE branches ADD COLUMN IF NOT EXISTS google_maps_embed_url TEXT DEFAULT ''`,
  `ALTER TABLE branches ADD COLUMN IF NOT EXISTS google_reviews_url TEXT DEFAULT ''`,
  `CREATE TABLE IF NOT EXISTS social_links (
    menu_id TEXT PRIMARY KEY REFERENCES menus(id) ON DELETE CASCADE,
    phone TEXT DEFAULT '',
    show_phone BOOLEAN DEFAULT TRUE,
    whatsapp_number TEXT DEFAULT '',
    whatsapp_link TEXT DEFAULT '',
    show_whatsapp BOOLEAN DEFAULT TRUE,
    instagram_link TEXT DEFAULT '',
    show_instagram BOOLEAN DEFAULT TRUE,
    tiktok_link TEXT DEFAULT '',
    show_tiktok BOOLEAN DEFAULT TRUE,
    facebook_link TEXT DEFAULT '',
    show_facebook BOOLEAN DEFAULT TRUE,
    updated_at TIMESTAMPTZ DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS template_settings (
    template_id TEXT PRIMARY KEY,
    colors JSONB NOT NULL DEFAULT '{}'::jsonb,
    fonts JSONB NOT NULL DEFAULT '{}'::jsonb,
    design JSONB NOT NULL DEFAULT '{}'::jsonb,
    layout_order JSONB NOT NULL DEFAULT '[]'::jsonb,
    backgrounds JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS menu_items (
    id TEXT PRIMARY KEY,
    menu_id TEXT NOT NULL REFERENCES menus(id) ON DELETE CASCADE,
    category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
    name_ar TEXT NOT NULL DEFAULT '',
    name_en TEXT NOT NULL DEFAULT '',
    desc_ar TEXT DEFAULT '',
    desc_en TEXT DEFAULT '',
    price NUMERIC NOT NULL DEFAULT 0,
    old_price NUMERIC,
    image_url TEXT DEFAULT '',
    image_public_id TEXT DEFAULT '',
    is_best_seller BOOLEAN DEFAULT FALSE,
    is_offer BOOLEAN DEFAULT FALSE,
    is_available BOOLEAN DEFAULT TRUE,
    is_enhanced BOOLEAN DEFAULT FALSE,
    sort_order INTEGER DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL DEFAULT '',
    updated_at TIMESTAMPTZ DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS site_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL DEFAULT '',
    updated_at TIMESTAMPTZ DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS admin_credentials (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL DEFAULT '',
    updated_at TIMESTAMPTZ DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS admins (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL DEFAULT 'Khaled',
    role TEXT NOT NULL DEFAULT 'owner',
    password_hash TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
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
    subtotal NUMERIC NOT NULL DEFAULT 0,
    delivery_fee NUMERIC NOT NULL DEFAULT 0,
    total NUMERIC NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'new',
    items_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    whatsapp_url TEXT DEFAULT '',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS order_items (
    id TEXT PRIMARY KEY,
    order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL DEFAULT '',
    name_ar TEXT NOT NULL DEFAULT '',
    name_en TEXT NOT NULL DEFAULT '',
    quantity INTEGER NOT NULL DEFAULT 1,
    unit_price NUMERIC NOT NULL DEFAULT 0,
    notes TEXT DEFAULT '',
    line_total NUMERIC NOT NULL DEFAULT 0
  )`,
];

export async function ensureMigrated(): Promise<{
  mode: 'turso' | 'postgres' | 'file';
  connected: boolean;
}> {
  if (isTursoConfigured()) {
    await ensureTursoSchema();
    return { mode: 'turso', connected: true };
  }
  const pool = getPool();
  if (!pool) {
    return { mode: 'file', connected: true };
  }
  if (migrationDone) {
    return { mode: 'postgres', connected: true };
  }
  const client = await pool.connect();
  try {
    for (const stmt of MIGRATION_STATEMENTS) {
      await client.query(stmt);
    }
    migrationDone = true;
    return { mode: 'postgres', connected: true };
  } finally {
    client.release();
  }
}

// Local JSON file persistence fallback when DATABASE_URL is not configured (e.g. preview sandbox)
interface LocalStoreShape {
  menus: Record<string, any>;
  trashed: Record<string, { menu: any; deletedAt: number }>;
  templateSettings: Record<string, any>;
  images: Record<string, any>;
  siteSettings: Record<string, string>;
  adminCredentials: Record<string, string>;
  admins?: Array<{
    id: string;
    email: string;
    name: string;
    role: 'owner' | 'admin';
    passwordHash: string;
  }>;
  orders?: ServerOrderRecord[];
}

function getLocalStorePath(): string {
  const preferTmp = process.env.VERCEL === '1' || process.env.VERCEL === 'true';
  if (preferTmp) return '/tmp/menu_maker_db.json';
  const dir = path.resolve(process.cwd(), '.data');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return path.join(dir, 'menu_maker_db.json');
}

export function readLocalStore(): LocalStoreShape {
  try {
    const file = getLocalStorePath();
    if (!fs.existsSync(file)) {
      return {
        menus: {},
        trashed: {},
        templateSettings: {},
        images: {},
        siteSettings: {},
        adminCredentials: {},
        admins: [],
        orders: [],
      };
    }
    const raw = fs.readFileSync(file, 'utf-8');
    const parsed = JSON.parse(raw);
    return {
      menus: parsed.menus || {},
      trashed: parsed.trashed || {},
      templateSettings: parsed.templateSettings || {},
      images: parsed.images || {},
      siteSettings: parsed.siteSettings || {},
      adminCredentials: parsed.adminCredentials || {},
      admins: Array.isArray(parsed.admins) ? parsed.admins : [],
      orders: Array.isArray(parsed.orders) ? parsed.orders : [],
    };
  } catch {
    return {
      menus: {},
      trashed: {},
      templateSettings: {},
      images: {},
      siteSettings: {},
      adminCredentials: {},
      admins: [],
      orders: [],
    };
  }
}

export function writeLocalStore(store: LocalStoreShape): void {
  try {
    const file = getLocalStorePath();
    fs.writeFileSync(file, JSON.stringify(store, null, 2), 'utf-8');
  } catch {
    // Ignore write failure on read-only FS
  }
}

export function extractImagesFromMenu(menu: any): Array<{
  id: string;
  menu_id: string;
  entity_type: string;
  entity_id: string;
  folder: string;
  secure_url: string;
  public_id: string;
  caption: string;
  slot: number | null;
}> {
  const menuId = menu.id || menu.shortCode || 'client-1';
  const list: Array<any> = [];

  if (menu.logoPublicId && menu.logo) {
    list.push({
      id: `logo-${menuId}`,
      menu_id: menuId,
      entity_type: 'avatar',
      entity_id: menuId,
      folder: 'avatars',
      secure_url: menu.logo,
      public_id: menu.logoPublicId,
      caption: 'Logo',
      slot: null,
    });
  }
  if (menu.brandBgImagePublicId && menu.brandBgImage) {
    list.push({
      id: `brand-bg-${menuId}`,
      menu_id: menuId,
      entity_type: 'brand_bg',
      entity_id: menuId,
      folder: 'uploads',
      secure_url: menu.brandBgImage,
      public_id: menu.brandBgImagePublicId,
      caption: 'Brand Background',
      slot: null,
    });
  }
  if (menu.menuBgImagePublicId && menu.menuBgImage) {
    list.push({
      id: `menu-bg-${menuId}`,
      menu_id: menuId,
      entity_type: 'menu_bg',
      entity_id: menuId,
      folder: 'uploads',
      secure_url: menu.menuBgImage,
      public_id: menu.menuBgImagePublicId,
      caption: 'Menu Background',
      slot: null,
    });
  }
  for (const cat of menu.categories || []) {
    for (const item of cat.items || []) {
      if (item.imagePublicId && item.image) {
        list.push({
          id: `prod-${item.id}`,
          menu_id: menuId,
          entity_type: 'product',
          entity_id: item.id,
          folder: 'products',
          secure_url: item.image,
          public_id: item.imagePublicId,
          caption: item.nameEn || item.nameAr || '',
          slot: null,
        });
      }
    }
  }
  for (const g of menu.galleryPhotos || []) {
    if (g.publicId && g.image) {
      list.push({
        id: `gal-${menuId}-${g.slot}`,
        menu_id: menuId,
        entity_type: 'gallery',
        entity_id: String(g.slot),
        folder: 'uploads',
        secure_url: g.image,
        public_id: g.publicId,
        caption: g.caption || '',
        slot: g.slot,
      });
    }
  }
  return list;
}

export async function dbGetHealth() {
  if (isTursoConfigured()) {
    let connected = true;
    let error: string | undefined;
    try {
      const client = await ensureTursoSchema();
      await client?.execute('SELECT 1');
    } catch (err: any) {
      connected = false;
      error = err?.message || 'Turso connection failed';
    }
    return {
      ok: connected,
      dbMode: 'turso' as const,
      tursoConfigured: true,
      cloudinary: {
        cloudName: CLOUDINARY_CLOUD_NAME,
        uploadPreset: CLOUDINARY_UPLOAD_PRESET,
        deleteConfigured: Boolean(CLOUDINARY_API_KEY && CLOUDINARY_API_SECRET),
      },
      error,
    };
  }

  const pool = getPool();
  let dbConnected = true;
  let dbMode: 'turso' | 'postgres' | 'file' = pool ? 'postgres' : 'file';
  let error: string | undefined;

  if (pool) {
    try {
      await ensureMigrated();
      await pool.query('SELECT 1');
    } catch (err: any) {
      dbConnected = false;
      error = err?.message || 'Database connection failed';
    }
  }

  return {
    ok: dbConnected,
    dbMode,
    tursoConfigured: false,
    cloudinary: {
      cloudName: CLOUDINARY_CLOUD_NAME,
      uploadPreset: CLOUDINARY_UPLOAD_PRESET,
      deleteConfigured: Boolean(CLOUDINARY_API_KEY && CLOUDINARY_API_SECRET),
    },
    error,
  };
}

export async function dbListMenus(): Promise<{
  menus: any[];
  trashed: Array<{ menu: any; deletedAt: number }>;
}> {
  if (isTursoConfigured()) {
    return tursoListMenus();
  }
  const pool = getPool();
  if (!pool) {
    const store = readLocalStore();
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
    const now = Date.now();
    const trashed = Object.values(store.trashed).filter(
      (entry) => now - entry.deletedAt < sevenDaysMs
    );
    return {
      menus: Object.values(store.menus),
      trashed,
    };
  }

  await ensureMigrated();
  const res = await pool.query(
    `SELECT * FROM menus ORDER BY updated_at DESC`
  );
  const menus: any[] = [];
  const trashed: Array<{ menu: any; deletedAt: number }> = [];
  const now = Date.now();
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

  for (const row of res.rows) {
    const hydrated = row.menu_data_json || {
      id: row.id,
      shortCode: row.short_code,
      restaurantType: row.restaurant_type,
      restaurantNameAr: row.restaurant_name_ar,
      restaurantNameEn: row.restaurant_name_en,
      menuLanguageMode: row.menu_language_mode,
      phone: row.phone,
      whatsappPhone: row.whatsapp_phone,
      logo: row.logo_url,
      logoPublicId: row.logo_public_id,
      theme: row.theme,
      isActive: row.is_active,
      categories: [],
    };
    if (row.deleted_at) {
      if (now - Number(row.deleted_at) < sevenDaysMs) {
        trashed.push({ menu: hydrated, deletedAt: Number(row.deleted_at) });
      }
    } else {
      menus.push(hydrated);
    }
  }
  return { menus, trashed };
}

export async function dbGetMenuByShortCode(shortCode: string): Promise<any | null> {
  if (isTursoConfigured()) {
    return tursoGetMenuByShortCode(shortCode);
  }
  const pool = getPool();
  if (!pool) {
    const store = readLocalStore();
    const found =
      Object.values(store.menus).find((m) => m.shortCode === shortCode) || null;
    if (!found) return null;
    const status = resolveServerMenuStatus(found);
    return { ...found, menuStatus: status, isActive: status === 'active' };
  }
  await ensureMigrated();
  const res = await pool.query(
    `SELECT menu_data_json, menu_status, is_active FROM menus WHERE short_code = $1 AND deleted_at IS NULL LIMIT 1`,
    [shortCode]
  );
  const row = res.rows[0];
  if (!row?.menu_data_json) return null;
  const parsed = row.menu_data_json;
  const status = resolveServerMenuStatus({
    menuStatus: row.menu_status || parsed.menuStatus,
    isActive: row.is_active !== false && parsed.isActive !== false,
  });
  return { ...parsed, menuStatus: status, isActive: status === 'active' };
}

export async function dbUpdateMenuStatus(
  idOrCode: string,
  menuStatus: ServerMenuStatus,
  fallbackMenu?: any
): Promise<any | null> {
  if (isTursoConfigured()) {
    const updated = await tursoUpdateMenuStatus(idOrCode, menuStatus);
    if (updated) return updated;
    if (fallbackMenu) {
      return dbUpsertMenu({
        ...fallbackMenu,
        id: fallbackMenu.id || idOrCode,
        menuStatus,
        isActive: menuStatus === 'active',
      });
    }
    return null;
  }

  const pool = getPool();
  if (!pool) {
    const store = readLocalStore();
    const matchKey = Object.keys(store.menus).find(
      (k) => k === idOrCode || store.menus[k]?.shortCode === idOrCode
    );
    if (matchKey) {
      const next = {
        ...store.menus[matchKey],
        menuStatus,
        isActive: menuStatus === 'active',
      };
      store.menus[matchKey] = next;
      writeLocalStore(store);
      return next;
    }
    if (fallbackMenu) {
      return dbUpsertMenu({
        ...fallbackMenu,
        id: fallbackMenu.id || idOrCode,
        menuStatus,
        isActive: menuStatus === 'active',
      });
    }
    return null;
  }

  await ensureMigrated();
  const res = await pool.query(
    `SELECT id, menu_data_json FROM menus WHERE id = $1 OR short_code = $1 LIMIT 1`,
    [idOrCode]
  );
  const row = res.rows[0];
  if (!row) {
    if (fallbackMenu) {
      return dbUpsertMenu({
        ...fallbackMenu,
        id: fallbackMenu.id || idOrCode,
        menuStatus,
        isActive: menuStatus === 'active',
      });
    }
    return null;
  }
  const next = {
    ...(row.menu_data_json || {}),
    id: row.id,
    menuStatus,
    isActive: menuStatus === 'active',
  };
  await pool.query(
    `UPDATE menus SET menu_status = $1, is_active = $2, menu_data_json = $3::jsonb, updated_at = NOW() WHERE id = $4`,
    [menuStatus, menuStatus === 'active', JSON.stringify(next), row.id]
  );
  return next;
}

export async function dbUpsertMenu(menu: any): Promise<any> {
  const menuId = menu.id || menu.shortCode || `client-${Date.now()}`;
  const shortCode = menu.shortCode || menuId;
  const status = resolveServerMenuStatus(menu);
  const normalized = {
    ...menu,
    id: menuId,
    shortCode,
    menuStatus: status,
    isActive: status === 'active',
  };

  if (isTursoConfigured()) {
    return tursoUpsertMenu(normalized, extractImagesFromMenu(normalized));
  }

  const pool = getPool();
  if (!pool) {
    const store = readLocalStore();
    store.menus[menuId] = normalized;
    delete store.trashed[menuId];
    for (const img of extractImagesFromMenu(normalized)) {
      store.images[img.public_id] = img;
    }
    writeLocalStore(store);
    return normalized;
  }

  await ensureMigrated();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    await client.query(
      `INSERT INTO menus (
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
      ) VALUES (
        $1, $2, $3, $4, $5,
        $6, $7, $8, $9, $10, $11,
        $12, $13, $14, $15, $16,
        $17, $18, $19, $20, $21,
        $22, $23, $24, $25, $26,
        $27, $28,
        $29, $30, $31, $32,
        $33, $34, $35::jsonb,
        $36, $37, $38,
        $39, $40, NULL, $41::jsonb, NOW()
      )
      ON CONFLICT (id) DO UPDATE SET
        short_code = EXCLUDED.short_code,
        restaurant_type = EXCLUDED.restaurant_type,
        restaurant_name_ar = EXCLUDED.restaurant_name_ar,
        restaurant_name_en = EXCLUDED.restaurant_name_en,
        menu_language_mode = EXCLUDED.menu_language_mode,
        phone = EXCLUDED.phone,
        whatsapp_phone = EXCLUDED.whatsapp_phone,
        phone2 = EXCLUDED.phone2,
        phone3 = EXCLUDED.phone3,
        phone4 = EXCLUDED.phone4,
        address_ar = EXCLUDED.address_ar,
        address_en = EXCLUDED.address_en,
        welcome_ar = EXCLUDED.welcome_ar,
        welcome_en = EXCLUDED.welcome_en,
        show_welcome_phrase = EXCLUDED.show_welcome_phrase,
        open_time = EXCLUDED.open_time,
        close_time = EXCLUDED.close_time,
        has_delivery = EXCLUDED.has_delivery,
        has_takeaway = EXCLUDED.has_takeaway,
        has_dine_in = EXCLUDED.has_dine_in,
        min_order = EXCLUDED.min_order,
        delivery_fee = EXCLUDED.delivery_fee,
        logo_url = EXCLUDED.logo_url,
        logo_public_id = EXCLUDED.logo_public_id,
        keep_original_logo = EXCLUDED.keep_original_logo,
        brand_bg_image_url = EXCLUDED.brand_bg_image_url,
        brand_bg_image_public_id = EXCLUDED.brand_bg_image_public_id,
        menu_bg_mode = EXCLUDED.menu_bg_mode,
        menu_bg_image_url = EXCLUDED.menu_bg_image_url,
        menu_bg_image_public_id = EXCLUDED.menu_bg_image_public_id,
        menu_bg_color = EXCLUDED.menu_bg_color,
        theme = EXCLUDED.theme,
        template_id = EXCLUDED.template_id,
        template_settings = EXCLUDED.template_settings,
        allow_customer_color_choice = EXCLUDED.allow_customer_color_choice,
        show_qr_code = EXCLUDED.show_qr_code,
        custom_domain = EXCLUDED.custom_domain,
        is_active = EXCLUDED.is_active,
        menu_status = EXCLUDED.menu_status,
        deleted_at = NULL,
        menu_data_json = EXCLUDED.menu_data_json,
        updated_at = NOW()`,
      [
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
        normalized.showWelcomePhrase !== false,
        normalized.openTime || '',
        normalized.closeTime || '',
        Boolean(normalized.hasDelivery),
        Boolean(normalized.hasTakeaway),
        Boolean(normalized.hasDineIn),
        Number(normalized.minOrder || 0),
        Number(normalized.deliveryFee || 0),
        normalized.logo || '',
        normalized.logoPublicId || '',
        normalized.keepOriginalLogo !== false,
        normalized.brandBgImage || '',
        normalized.brandBgImagePublicId || '',
        normalized.menuBgMode || 'solid',
        normalized.menuBgImage || '',
        normalized.menuBgImagePublicId || '',
        normalized.menuBgColor || '',
        normalized.theme || 'black-gold',
        normalized.templateId || '',
        normalized.templateSettings
          ? JSON.stringify(normalized.templateSettings)
          : null,
        Boolean(normalized.allowCustomerColorChoice),
        Boolean(normalized.showQrCode),
        normalized.customDomain || '',
        normalized.isActive !== false,
        normalized.menuStatus,
        JSON.stringify(normalized),
      ]
    );

    // Sync categories, products & menu_items
    await client.query(`DELETE FROM categories WHERE menu_id = $1`, [menuId]);
    const categories = normalized.categories || [];
    for (let ci = 0; ci < categories.length; ci++) {
      const cat = categories[ci];
      const catDbId = `${menuId}::${cat.id}`;
      await client.query(
        `INSERT INTO categories (id, menu_id, name_ar, name_en, sort_order)
         VALUES ($1, $2, $3, $4, $5)`,
        [catDbId, menuId, cat.nameAr || '', cat.nameEn || '', ci]
      );
      const items = cat.items || [];
      for (let ii = 0; ii < items.length; ii++) {
        const it = items[ii];
        const prodDbId = `${menuId}::${it.id}`;
        const itemArgs = [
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
          Boolean(it.isBestSeller),
          Boolean(it.isOffer),
          it.isAvailable !== false,
          Boolean(it.isEnhanced),
          ii,
        ];
        await client.query(
          `INSERT INTO products (
            id, menu_id, category_id, name_ar, name_en, desc_ar, desc_en,
            price, old_price, image_url, image_public_id,
            is_best_seller, is_offer, is_available, is_enhanced, sort_order
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
          itemArgs
        );
        await client.query(
          `INSERT INTO menu_items (
            id, menu_id, category_id, name_ar, name_en, desc_ar, desc_en,
            price, old_price, image_url, image_public_id,
            is_best_seller, is_offer, is_available, is_enhanced, sort_order
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
          itemArgs
        );
      }
    }

    // Sync branches
    await client.query(`DELETE FROM branches WHERE menu_id = $1`, [menuId]);
    const branches = normalized.branches || [];
    for (let bi = 0; bi < branches.length; bi++) {
      const b = branches[bi];
      await client.query(
        `INSERT INTO branches (
          id, menu_id, name_ar, name_en, address_ar, address_en,
          phone, whatsapp, working_hours, google_maps_url, google_maps_embed_url, google_reviews_url, sort_order
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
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
      );
    }

    // Sync social_links
    const s = normalized.socialLinks || {};
    await client.query(
      `INSERT INTO social_links (
        menu_id, phone, show_phone, whatsapp_number, whatsapp_link, show_whatsapp,
        instagram_link, show_instagram, tiktok_link, show_tiktok, facebook_link, show_facebook, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NOW())
      ON CONFLICT (menu_id) DO UPDATE SET
        phone = EXCLUDED.phone,
        show_phone = EXCLUDED.show_phone,
        whatsapp_number = EXCLUDED.whatsapp_number,
        whatsapp_link = EXCLUDED.whatsapp_link,
        show_whatsapp = EXCLUDED.show_whatsapp,
        instagram_link = EXCLUDED.instagram_link,
        show_instagram = EXCLUDED.show_instagram,
        tiktok_link = EXCLUDED.tiktok_link,
        show_tiktok = EXCLUDED.show_tiktok,
        facebook_link = EXCLUDED.facebook_link,
        show_facebook = EXCLUDED.show_facebook,
        updated_at = NOW()`,
      [
        menuId,
        s.phone ?? normalized.phone ?? '',
        s.showPhone !== false,
        s.whatsappNumber ?? normalized.whatsappPhone ?? '',
        s.whatsappLink ?? '',
        s.showWhatsapp !== false,
        s.instagramLink ?? '',
        s.showInstagram !== false,
        s.tiktokLink ?? '',
        s.showTiktok !== false,
        s.facebookLink ?? '',
        s.showFacebook !== false,
      ]
    );

    // Sync images table (ONLY secure_url + public_id)
    await client.query(`DELETE FROM images WHERE menu_id = $1`, [menuId]);
    for (const img of extractImagesFromMenu(normalized)) {
      await client.query(
        `INSERT INTO images (id, menu_id, entity_type, entity_id, folder, secure_url, public_id, caption, slot)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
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
      );
    }

    await client.query('COMMIT');
    return normalized;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function dbTrashMenus(menuIds: string[]): Promise<void> {
  if (menuIds.length === 0) return;
  const now = Date.now();
  if (isTursoConfigured()) {
    const client = await ensureTursoSchema();
    if (!client) return;
    await client.batch(
      menuIds.map((id) => ({
        sql: `UPDATE menus SET deleted_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? OR short_code = ?`,
        args: [now, id, id],
      })),
      'write'
    );
    return;
  }
  const pool = getPool();
  if (!pool) {
    const store = readLocalStore();
    for (const id of menuIds) {
      if (store.menus[id]) {
        store.trashed[id] = { menu: store.menus[id], deletedAt: now };
        delete store.menus[id];
      }
    }
    writeLocalStore(store);
    return;
  }
  await ensureMigrated();
  await pool.query(
    `UPDATE menus SET deleted_at = $1, updated_at = NOW() WHERE id = ANY($2::text[]) OR short_code = ANY($2::text[])`,
    [now, menuIds]
  );
}

export async function dbRestoreMenu(menuId: string): Promise<void> {
  if (isTursoConfigured()) {
    const client = await ensureTursoSchema();
    if (!client) return;
    await client.execute({
      sql: `UPDATE menus SET deleted_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ? OR short_code = ?`,
      args: [menuId, menuId],
    });
    return;
  }
  const pool = getPool();
  if (!pool) {
    const store = readLocalStore();
    if (store.trashed[menuId]) {
      store.menus[menuId] = store.trashed[menuId].menu;
      delete store.trashed[menuId];
      writeLocalStore(store);
    }
    return;
  }
  await ensureMigrated();
  await pool.query(
    `UPDATE menus SET deleted_at = NULL, updated_at = NOW() WHERE id = $1 OR short_code = $1`,
    [menuId]
  );
}

export async function dbPermanentDeleteMenu(menuId: string): Promise<void> {
  if (isTursoConfigured()) {
    const client = await ensureTursoSchema();
    if (!client) return;
    await client.batch(
      [
        { sql: `DELETE FROM products WHERE menu_id = ?`, args: [menuId] },
        { sql: `DELETE FROM menu_items WHERE menu_id = ?`, args: [menuId] },
        { sql: `DELETE FROM categories WHERE menu_id = ?`, args: [menuId] },
        { sql: `DELETE FROM branches WHERE menu_id = ?`, args: [menuId] },
        { sql: `DELETE FROM social_links WHERE menu_id = ?`, args: [menuId] },
        { sql: `DELETE FROM images WHERE menu_id = ?`, args: [menuId] },
        { sql: `DELETE FROM menus WHERE id = ? OR short_code = ?`, args: [menuId, menuId] },
      ],
      'write'
    );
    return;
  }
  const pool = getPool();
  if (!pool) {
    const store = readLocalStore();
    delete store.trashed[menuId];
    delete store.menus[menuId];
    writeLocalStore(store);
    return;
  }
  await ensureMigrated();
  await pool.query(`DELETE FROM menus WHERE id = $1 OR short_code = $1`, [menuId]);
}

export async function dbGetAllTemplateSettings(): Promise<Record<string, any>> {
  if (isTursoConfigured()) {
    const client = await ensureTursoSchema();
    if (!client) return {};
    const res = await client.execute(`SELECT * FROM template_settings`);
    const map: Record<string, any> = {};
    for (const row of res.rows) {
      map[String(row.template_id)] = {
        template_id: String(row.template_id),
        colors: JSON.parse(String(row.colors || '{}')),
        fonts: JSON.parse(String(row.fonts || '{}')),
        design: JSON.parse(String(row.design || '{}')),
        layout_order: JSON.parse(String(row.layout_order || '[]')),
        backgrounds: JSON.parse(String(row.backgrounds || '{}')),
        updated_at: row.updated_at ? String(row.updated_at) : undefined,
      };
    }
    return map;
  }
  const pool = getPool();
  if (!pool) {
    const store = readLocalStore();
    return store.templateSettings;
  }
  await ensureMigrated();
  const res = await pool.query(`SELECT * FROM template_settings`);
  const map: Record<string, any> = {};
  for (const row of res.rows) {
    map[row.template_id] = {
      template_id: row.template_id,
      colors: row.colors || {},
      fonts: row.fonts || {},
      design: row.design || {},
      layout_order: row.layout_order || [],
      backgrounds: row.backgrounds || {},
      updated_at: row.updated_at,
    };
  }
  return map;
}

export async function dbSaveTemplateSettings(templateId: string, settings: any): Promise<any> {
  const payload = {
    template_id: templateId,
    colors: settings.colors || {},
    fonts: settings.fonts || {},
    design: settings.design || {},
    layout_order: settings.layout_order || [],
    backgrounds: settings.backgrounds || {},
    updated_at: new Date().toISOString(),
  };

  if (isTursoConfigured()) {
    const client = await ensureTursoSchema();
    if (!client) return payload;
    await client.execute({
      sql: `INSERT INTO template_settings (template_id, colors, fonts, design, layout_order, backgrounds, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(template_id) DO UPDATE SET
              colors = excluded.colors,
              fonts = excluded.fonts,
              design = excluded.design,
              layout_order = excluded.layout_order,
              backgrounds = excluded.backgrounds,
              updated_at = CURRENT_TIMESTAMP`,
      args: [
        templateId,
        JSON.stringify(payload.colors),
        JSON.stringify(payload.fonts),
        JSON.stringify(payload.design),
        JSON.stringify(payload.layout_order),
        JSON.stringify(payload.backgrounds),
      ],
    });
    return payload;
  }

  const pool = getPool();
  if (!pool) {
    const store = readLocalStore();
    store.templateSettings[templateId] = payload;
    writeLocalStore(store);
    return payload;
  }

  await ensureMigrated();
  await pool.query(
    `INSERT INTO template_settings (template_id, colors, fonts, design, layout_order, backgrounds, updated_at)
     VALUES ($1, $2::jsonb, $3::jsonb, $4::jsonb, $5::jsonb, $6::jsonb, NOW())
     ON CONFLICT (template_id) DO UPDATE SET
       colors = EXCLUDED.colors,
       fonts = EXCLUDED.fonts,
       design = EXCLUDED.design,
       layout_order = EXCLUDED.layout_order,
       backgrounds = EXCLUDED.backgrounds,
       updated_at = NOW()`,
    [
      templateId,
      JSON.stringify(payload.colors),
      JSON.stringify(payload.fonts),
      JSON.stringify(payload.design),
      JSON.stringify(payload.layout_order),
      JSON.stringify(payload.backgrounds),
    ]
  );
  return payload;
}

export async function dbGetSiteSetting(key: string): Promise<string | null> {
  if (isTursoConfigured()) {
    return tursoGetSetting(key);
  }
  const pool = getPool();
  if (!pool) {
    const store = readLocalStore();
    return store.siteSettings[key] ?? null;
  }
  await ensureMigrated();
  const res = await pool.query(
    `SELECT value FROM site_settings WHERE key = $1 LIMIT 1`,
    [key]
  );
  return res.rows[0]?.value ?? null;
}

export async function dbSetSiteSetting(key: string, value: string): Promise<void> {
  if (isTursoConfigured()) {
    await tursoSetSetting(key, value);
    return;
  }
  const pool = getPool();
  if (!pool) {
    const store = readLocalStore();
    store.siteSettings[key] = value;
    writeLocalStore(store);
    return;
  }
  await ensureMigrated();
  await pool.query(
    `INSERT INTO site_settings (key, value, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [key, value]
  );
  await pool.query(
    `INSERT INTO settings (key, value, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [key, value]
  );
}

export async function dbGetAdminCredential(key: string): Promise<string | null> {
  if (isTursoConfigured()) {
    return tursoGetAdminCredential(key);
  }
  const pool = getPool();
  if (!pool) {
    const store = readLocalStore();
    return store.adminCredentials[key] ?? null;
  }
  await ensureMigrated();
  const res = await pool.query(
    `SELECT value FROM admin_credentials WHERE key = $1 LIMIT 1`,
    [key]
  );
  return res.rows[0]?.value ?? null;
}

export async function dbSetAdminCredential(key: string, value: string): Promise<void> {
  if (isTursoConfigured()) {
    await tursoSetAdminCredential(key, value);
    return;
  }
  const pool = getPool();
  if (!pool) {
    const store = readLocalStore();
    store.adminCredentials[key] = value;
    writeLocalStore(store);
    return;
  }
  await ensureMigrated();
  await pool.query(
    `INSERT INTO admin_credentials (key, value, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [key, value]
  );
}

export async function dbDeleteImageAndCloudinary(publicId: string): Promise<{
  dbDeleted: boolean;
  cloudinaryDeleted: boolean;
  cloudinaryNote?: string;
}> {
  let dbDeleted = false;
  if (isTursoConfigured()) {
    const client = await ensureTursoSchema();
    if (client) {
      const res = await client.execute({
        sql: `DELETE FROM images WHERE public_id = ?`,
        args: [publicId],
      });
      dbDeleted = (res.rowsAffected || 0) > 0;
    }
  } else {
    const pool = getPool();
    if (!pool) {
      const store = readLocalStore();
      if (store.images[publicId]) {
        delete store.images[publicId];
        writeLocalStore(store);
        dbDeleted = true;
      }
    } else {
      await ensureMigrated();
      const res = await pool.query(`DELETE FROM images WHERE public_id = $1`, [publicId]);
      dbDeleted = (res.rowCount || 0) > 0;
    }
  }

  // Delete from Cloudinary Destroy API using server-side secret only
  if (!publicId || !CLOUDINARY_API_KEY || !CLOUDINARY_API_SECRET) {
    return {
      dbDeleted,
      cloudinaryDeleted: false,
      cloudinaryNote:
        'CLOUDINARY_API_KEY / CLOUDINARY_API_SECRET not set on server; removed from database.',
    };
  }

  try {
    const timestamp = Math.floor(Date.now() / 1000);
    const toSign = `public_id=${publicId}&timestamp=${timestamp}${CLOUDINARY_API_SECRET}`;
    const signature = crypto.createHash('sha1').update(toSign).digest('hex');

    const body = new URLSearchParams({
      public_id: publicId,
      api_key: CLOUDINARY_API_KEY,
      timestamp: String(timestamp),
      signature,
    });

    const resp = await fetch(
      `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/destroy`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      }
    );
    const data = (await resp.json()) as { result?: string };
    return {
      dbDeleted,
      cloudinaryDeleted: resp.ok && (data.result === 'ok' || data.result === 'not found'),
      cloudinaryNote: data.result,
    };
  } catch (err: any) {
    return {
      dbDeleted,
      cloudinaryDeleted: false,
      cloudinaryNote: err?.message || 'Cloudinary request error',
    };
  }
}

export interface ServerMenuAnalytics {
  menuKey: string;
  totalViews: number;
  totalItemClicks: number;
  itemClicks: Record<
    string,
    { itemId: string; nameAr: string; nameEn: string; clicks: number }
  >;
  dailyViews: Record<string, number>;
  updatedAt: string;
}

function normalizeAnalyticsKey(idOrCode: string): string {
  return idOrCode.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
}

function emptyAnalytics(menuKey: string): ServerMenuAnalytics {
  return {
    menuKey,
    totalViews: 0,
    totalItemClicks: 0,
    itemClicks: {},
    dailyViews: {},
    updatedAt: new Date().toISOString(),
  };
}

export async function dbGetMenuAnalytics(
  idOrCode: string
): Promise<ServerMenuAnalytics> {
  const safeKey = normalizeAnalyticsKey(idOrCode);
  if (!safeKey) return emptyAnalytics(idOrCode);
  const raw = await dbGetSiteSetting(`analytics:${safeKey}`);
  if (!raw) return emptyAnalytics(idOrCode);
  try {
    const parsed = JSON.parse(raw) as Partial<ServerMenuAnalytics>;
    return {
      menuKey: idOrCode,
      totalViews: Number(parsed.totalViews || 0),
      totalItemClicks: Number(parsed.totalItemClicks || 0),
      itemClicks:
        parsed.itemClicks && typeof parsed.itemClicks === 'object'
          ? parsed.itemClicks
          : {},
      dailyViews:
        parsed.dailyViews && typeof parsed.dailyViews === 'object'
          ? parsed.dailyViews
          : {},
      updatedAt: parsed.updatedAt || new Date().toISOString(),
    };
  } catch {
    return emptyAnalytics(idOrCode);
  }
}

export async function dbTrackMenuAnalyticsEvent(
  idOrCode: string,
  event:
    | { type: 'view' }
    | { type: 'item_click'; itemId: string; nameAr?: string; nameEn?: string }
): Promise<ServerMenuAnalytics> {
  const safeKey = normalizeAnalyticsKey(idOrCode);
  const current = await dbGetMenuAnalytics(idOrCode);
  const today = new Date().toISOString().slice(0, 10);

  if (event.type === 'view') {
    current.totalViews += 1;
    current.dailyViews[today] = Number(current.dailyViews[today] || 0) + 1;
  } else if (event.type === 'item_click' && event.itemId) {
    const existing = current.itemClicks[event.itemId] || {
      itemId: event.itemId,
      nameAr: event.nameAr || '',
      nameEn: event.nameEn || '',
      clicks: 0,
    };
    existing.clicks += 1;
    if (event.nameAr) existing.nameAr = event.nameAr;
    if (event.nameEn) existing.nameEn = event.nameEn;
    current.itemClicks[event.itemId] = existing;
    current.totalItemClicks += 1;
  }

  current.updatedAt = new Date().toISOString();
  if (safeKey) {
    await dbSetSiteSetting(`analytics:${safeKey}`, JSON.stringify(current));
  }
  return current;
}

export interface ServerAdminRecord {
  id: string;
  email: string;
  name: string;
  role: 'owner' | 'admin';
  passwordHash: string;
}

export async function dbGetOwnerAdmin(): Promise<ServerAdminRecord | null> {
  if (isTursoConfigured()) {
    return tursoGetOwnerAdmin();
  }
  const pool = getPool();
  if (!pool) {
    const store = readLocalStore();
    return (store.admins || []).find((a) => a.role === 'owner') || null;
  }
  await ensureMigrated();
  const res = await pool.query(
    `SELECT id, email, name, role, password_hash FROM admins WHERE role = 'owner' LIMIT 1`
  );
  const row = res.rows[0];
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    name: row.name || 'Khaled',
    role: row.role === 'admin' ? 'admin' : 'owner',
    passwordHash: row.password_hash || '',
  };
}

export async function dbUpsertOwnerAdmin(params: {
  email: string;
  name?: string;
  passwordHash: string;
}): Promise<void> {
  const email = params.email.trim().toLowerCase();
  const name = (params.name || 'Khaled').trim() || 'Khaled';
  if (!email) return;

  if (isTursoConfigured()) {
    await tursoUpsertOwnerAdmin({
      email,
      name,
      passwordHash: params.passwordHash,
    });
    return;
  }

  const pool = getPool();
  if (!pool) {
    const store = readLocalStore();
    const list = (store.admins || []).map((a) => ({
      ...a,
      role: a.email.toLowerCase() === email ? ('owner' as const) : ('admin' as const),
    }));
    const idx = list.findIndex((a) => a.email.toLowerCase() === email);
    if (idx >= 0) {
      list[idx] = {
        ...list[idx],
        name,
        role: 'owner',
        passwordHash: params.passwordHash || list[idx].passwordHash,
      };
    } else {
      list.push({
        id: 'owner-khaled',
        email,
        name,
        role: 'owner',
        passwordHash: params.passwordHash,
      });
    }
    store.admins = list;
    writeLocalStore(store);
    return;
  }

  await ensureMigrated();
  await pool.query(
    `UPDATE admins SET role = 'admin', updated_at = NOW() WHERE lower(email) != $1`,
    [email]
  );
  await pool.query(
    `INSERT INTO admins (id, email, name, role, password_hash, updated_at)
     VALUES ($1, $2, $3, 'owner', $4, NOW())
     ON CONFLICT (email) DO UPDATE SET
       name = EXCLUDED.name,
       role = 'owner',
       password_hash = CASE
         WHEN EXCLUDED.password_hash != '' THEN EXCLUDED.password_hash
         ELSE admins.password_hash
       END,
       updated_at = NOW()`,
    ['owner-khaled', email, name, params.passwordHash]
  );
}

export type ServerOrderStatus =
  | 'new'
  | 'confirmed'
  | 'preparing'
  | 'delivered'
  | 'cancelled';

export interface ServerOrderItemRecord {
  itemId: string;
  nameAr: string;
  nameEn: string;
  quantity: number;
  unitPrice: number;
  notes?: string;
  lineTotal: number;
}

export interface ServerOrderRecord {
  id: string;
  orderNumber: string;
  menuId: string;
  shortCode: string;
  restaurantName: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  orderType: 'delivery' | 'pickup';
  paymentMethod: 'cash' | 'vodafone_cash' | 'instapay';
  notes: string;
  subtotal: number;
  deliveryFee: number;
  total: number;
  status: ServerOrderStatus;
  items: ServerOrderItemRecord[];
  whatsappUrl: string;
  createdAt: string;
  updatedAt: string;
}

export async function dbCreateOrder(
  order: ServerOrderRecord
): Promise<ServerOrderRecord> {
  if (isTursoConfigured()) {
    return tursoCreateOrder(order);
  }
  const pool = getPool();
  if (!pool) {
    const store = readLocalStore();
    store.orders = [order, ...(store.orders || [])].slice(0, 500);
    writeLocalStore(store);
    return order;
  }
  await ensureMigrated();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO orders (
         id, order_number, menu_id, short_code, restaurant_name,
         customer_name, customer_phone, customer_address,
         order_type, payment_method, notes, subtotal, delivery_fee, total,
         status, items_json, whatsapp_url, created_at, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb,$17,$18,$19)`,
      [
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
        order.subtotal,
        order.deliveryFee,
        order.total,
        order.status,
        JSON.stringify(order.items),
        order.whatsappUrl,
        order.createdAt,
        order.updatedAt,
      ]
    );
    for (let i = 0; i < order.items.length; i++) {
      const it = order.items[i];
      await client.query(
        `INSERT INTO order_items (id, order_id, item_id, name_ar, name_en, quantity, unit_price, notes, line_total)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          `${order.id}::${i + 1}`,
          order.id,
          it.itemId,
          it.nameAr,
          it.nameEn,
          it.quantity,
          it.unitPrice,
          it.notes || '',
          it.lineTotal,
        ]
      );
    }
    await client.query('COMMIT');
    return order;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function dbListOrders(): Promise<ServerOrderRecord[]> {
  if (isTursoConfigured()) {
    return tursoListOrders();
  }
  const pool = getPool();
  if (!pool) {
    const store = readLocalStore();
    return (store.orders || []).slice().sort((a, b) =>
      String(b.createdAt).localeCompare(String(a.createdAt))
    );
  }
  await ensureMigrated();
  const res = await pool.query(
    `SELECT * FROM orders ORDER BY created_at DESC LIMIT 300`
  );
  return res.rows.map((row) => ({
    id: row.id,
    orderNumber: row.order_number,
    menuId: row.menu_id,
    shortCode: row.short_code || '',
    restaurantName: row.restaurant_name || '',
    customerName: row.customer_name || '',
    customerPhone: row.customer_phone || '',
    customerAddress: row.customer_address || '',
    orderType: row.order_type === 'pickup' ? 'pickup' : 'delivery',
    paymentMethod:
      row.payment_method === 'vodafone_cash' || row.payment_method === 'instapay'
        ? row.payment_method
        : 'cash',
    notes: row.notes || '',
    subtotal: Number(row.subtotal || 0),
    deliveryFee: Number(row.delivery_fee || 0),
    total: Number(row.total || 0),
    status: (row.status || 'new') as ServerOrderStatus,
    items: Array.isArray(row.items_json) ? row.items_json : [],
    whatsappUrl: row.whatsapp_url || '',
    createdAt:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.created_at || ''),
    updatedAt:
      row.updated_at instanceof Date
        ? row.updated_at.toISOString()
        : String(row.updated_at || ''),
  }));
}

export async function dbUpdateOrderStatus(
  orderId: string,
  status: ServerOrderStatus
): Promise<boolean> {
  if (isTursoConfigured()) {
    return tursoUpdateOrderStatus(orderId, status);
  }
  const pool = getPool();
  if (!pool) {
    const store = readLocalStore();
    const list = store.orders || [];
    let found = false;
    store.orders = list.map((o) => {
      if (o.id === orderId || o.orderNumber === orderId) {
        found = true;
        return { ...o, status, updatedAt: new Date().toISOString() };
      }
      return o;
    });
    if (found) writeLocalStore(store);
    return found;
  }
  await ensureMigrated();
  const res = await pool.query(
    `UPDATE orders SET status = $1, updated_at = NOW() WHERE id = $2 OR order_number = $2`,
    [status, orderId]
  );
  return (res.rowCount || 0) > 0;
}



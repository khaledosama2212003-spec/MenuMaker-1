import crypto from 'crypto';
import {
  computeDiscountCodeStatus,
  normalizeDiscountCode,
  type DiscountCodeRuleRecord,
} from './validation.js';

// Minimal Cloudflare D1 runtime interfaces (zero external dependencies)
export interface D1Meta {
  changes?: number;
  last_row_id?: number;
  duration?: number;
}

export interface D1Result<T = Record<string, unknown>> {
  results?: T[];
  success?: boolean;
  meta?: D1Meta;
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  run<T = Record<string, unknown>>(): Promise<D1Result<T>>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = Record<string, unknown>>(
    statements: D1PreparedStatement[]
  ): Promise<D1Result<T>[]>;
  exec?(query: string): Promise<{ count: number; duration: number }>;
}

export interface CloudflareEnv {
  DB?: D1Database;
  BUCKET?: unknown;
  ADMIN_EMAIL?: string;
  ADMIN_PASSWORD?: string;
  OWNER_EMAIL?: string;
  OWNER_PASSWORD?: string;
  SESSION_SECRET?: string;
}

let activeCloudflareEnv: CloudflareEnv | null = null;
let activeD1Database: D1Database | null = null;
let d1SchemaReady = false;
let d1SchemaReadyFor: D1Database | null = null;
let d1SchemaInitPromise: Promise<void> | null = null;

function getGlobalCloudflareEnv(): CloudflareEnv | undefined {
  const g = globalThis as unknown as {
    __CF_ENV__?: CloudflareEnv;
    env?: CloudflareEnv;
    DB?: D1Database;
  };
  if (g.__CF_ENV__) return g.__CF_ENV__;
  if (g.env) return g.env;
  if (g.DB) return { DB: g.DB };
  return undefined;
}

export function setCloudflareEnv(env: CloudflareEnv | null): void {
  activeCloudflareEnv = env;
  if (env?.DB) {
    setD1Database(env.DB);
  }
}

export function getCloudflareEnv(env?: CloudflareEnv): CloudflareEnv | undefined {
  return env || activeCloudflareEnv || getGlobalCloudflareEnv();
}

export function setD1Database(db: D1Database | null): void {
  if (db !== activeD1Database) {
    activeD1Database = db;
    if (db !== d1SchemaReadyFor) {
      d1SchemaReady = false;
      d1SchemaReadyFor = null;
      d1SchemaInitPromise = null;
    }
  }
}

export function getD1Database(env?: CloudflareEnv): D1Database | null {
  if (env?.DB) return env.DB;
  if (activeD1Database) return activeD1Database;
  if (activeCloudflareEnv?.DB) return activeCloudflareEnv.DB;
  const globalEnv = getGlobalCloudflareEnv();
  if (globalEnv?.DB) return globalEnv.DB;
  return null;
}

export function isD1Configured(env?: CloudflareEnv): boolean {
  return Boolean(getD1Database(env));
}

function hashSeedPassword(password: string): string {
  const saltHex = crypto.randomBytes(16).toString('hex');
  const saltBytes = Buffer.from(saltHex, 'hex');
  const hashHex = crypto
    .pbkdf2Sync(password, saltBytes, 100_000, 32, 'sha256')
    .toString('hex');
  return `pbkdf2$${saltHex}$${hashHex}`;
}

export const D1_SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL DEFAULT 'Admin',
    role TEXT NOT NULL DEFAULT 'owner',
    password_hash TEXT NOT NULL DEFAULT '',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS admins (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL DEFAULT 'Admin',
    role TEXT NOT NULL DEFAULT 'owner',
    password_hash TEXT NOT NULL DEFAULT '',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    token_hash TEXT UNIQUE NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  )`,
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
    name TEXT NOT NULL DEFAULT '',
    name_ar TEXT NOT NULL DEFAULT '',
    name_en TEXT NOT NULL DEFAULT '',
    description TEXT DEFAULT '',
    image_url TEXT DEFAULT '',
    sort_order INTEGER DEFAULT 0,
    is_active INTEGER DEFAULT 1,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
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
    has_sizes INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER DEFAULT 0,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE CASCADE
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
    has_sizes INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER DEFAULT 0,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS product_sizes (
    id TEXT PRIMARY KEY,
    product_id TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    price REAL NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    is_default INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER DEFAULT 0,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS branches (
    id TEXT PRIMARY KEY,
    menu_id TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL DEFAULT '',
    name_ar TEXT DEFAULT '',
    name_en TEXT DEFAULT '',
    address TEXT DEFAULT '',
    address_ar TEXT DEFAULT '',
    address_en TEXT DEFAULT '',
    phone TEXT DEFAULT '',
    whatsapp TEXT DEFAULT '',
    working_hours TEXT DEFAULT '',
    google_maps_url TEXT DEFAULT '',
    google_maps_embed_url TEXT DEFAULT '',
    google_reviews_url TEXT DEFAULT '',
    latitude REAL,
    longitude REAL,
    is_active INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER DEFAULT 0,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS delivery_zones (
    id TEXT PRIMARY KEY,
    branch_id TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    delivery_fee REAL NOT NULL DEFAULT 0,
    estimated_minutes INTEGER NOT NULL DEFAULT 30,
    is_active INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER DEFAULT 0,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE RESTRICT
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
  `CREATE TABLE IF NOT EXISTS discount_codes (
    id TEXT PRIMARY KEY,
    code TEXT UNIQUE NOT NULL,
    discount_type TEXT NOT NULL DEFAULT 'percent',
    discount_value REAL NOT NULL DEFAULT 0,
    min_order_amount REAL,
    max_discount_amount REAL,
    usage_limit INTEGER,
    used_count INTEGER NOT NULL DEFAULT 0,
    starts_at TEXT,
    expires_at TEXT,
    branch_id TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    order_number TEXT NOT NULL,
    menu_id TEXT NOT NULL,
    short_code TEXT NOT NULL DEFAULT '',
    restaurant_name TEXT NOT NULL DEFAULT '',
    branch_id TEXT DEFAULT '',
    branch_name TEXT DEFAULT '',
    delivery_zone_id TEXT DEFAULT '',
    delivery_zone_name TEXT DEFAULT '',
    discount_code_id TEXT DEFAULT '',
    discount_code TEXT DEFAULT '',
    discount_amount REAL NOT NULL DEFAULT 0,
    customer_name TEXT NOT NULL,
    customer_phone TEXT NOT NULL,
    secondary_phone TEXT DEFAULT '',
    whatsapp_number TEXT DEFAULT '',
    landline TEXT DEFAULT '',
    customer_address TEXT DEFAULT '',
    customer_latitude REAL,
    customer_longitude REAL,
    customer_maps_url TEXT DEFAULT '',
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
    size_id TEXT DEFAULT '',
    size_name TEXT DEFAULT '',
    name_ar TEXT NOT NULL DEFAULT '',
    name_en TEXT NOT NULL DEFAULT '',
    quantity INTEGER NOT NULL DEFAULT 1,
    unit_price REAL NOT NULL DEFAULT 0,
    notes TEXT DEFAULT '',
    line_total REAL NOT NULL DEFAULT 0,
    FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
  )`,
];

export const D1_INDEX_STATEMENTS = [
  `CREATE INDEX IF NOT EXISTS idx_users_email ON users(email)`,
  `CREATE INDEX IF NOT EXISTS idx_users_role ON users(role)`,
  `CREATE INDEX IF NOT EXISTS idx_admins_email ON admins(email)`,
  `CREATE INDEX IF NOT EXISTS idx_admins_role ON admins(role)`,
  `CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_sessions_token_hash ON sessions(token_hash)`,
  `CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at)`,
  `CREATE INDEX IF NOT EXISTS idx_menus_short_code ON menus(short_code)`,
  `CREATE INDEX IF NOT EXISTS idx_menus_status ON menus(menu_status)`,
  `CREATE INDEX IF NOT EXISTS idx_menus_deleted_at ON menus(deleted_at)`,
  `CREATE INDEX IF NOT EXISTS idx_categories_menu_id ON categories(menu_id)`,
  `CREATE INDEX IF NOT EXISTS idx_categories_sort_order ON categories(menu_id, sort_order)`,
  `CREATE INDEX IF NOT EXISTS idx_products_menu_id ON products(menu_id)`,
  `CREATE INDEX IF NOT EXISTS idx_products_category_id ON products(category_id)`,
  `CREATE INDEX IF NOT EXISTS idx_products_available ON products(is_available)`,
  `CREATE INDEX IF NOT EXISTS idx_menu_items_menu_id ON menu_items(menu_id)`,
  `CREATE INDEX IF NOT EXISTS idx_menu_items_category_id ON menu_items(category_id)`,
  `CREATE INDEX IF NOT EXISTS idx_menu_items_available ON menu_items(is_available)`,
  `CREATE INDEX IF NOT EXISTS idx_branches_menu_id ON branches(menu_id)`,
  `CREATE INDEX IF NOT EXISTS idx_branches_active ON branches(is_active)`,
  `CREATE INDEX IF NOT EXISTS idx_delivery_zones_branch_id ON delivery_zones(branch_id)`,
  `CREATE INDEX IF NOT EXISTS idx_delivery_zones_active ON delivery_zones(is_active)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_discount_codes_code ON discount_codes(code)`,
  `CREATE INDEX IF NOT EXISTS idx_discount_codes_branch_id ON discount_codes(branch_id)`,
  `CREATE INDEX IF NOT EXISTS idx_discount_codes_active ON discount_codes(is_active)`,
  `CREATE INDEX IF NOT EXISTS idx_images_menu_id ON images(menu_id)`,
  `CREATE INDEX IF NOT EXISTS idx_images_public_id ON images(public_id)`,
  `CREATE INDEX IF NOT EXISTS idx_orders_menu_id ON orders(menu_id)`,
  `CREATE INDEX IF NOT EXISTS idx_orders_branch_id ON orders(branch_id)`,
  `CREATE INDEX IF NOT EXISTS idx_orders_delivery_zone_id ON orders(delivery_zone_id)`,
  `CREATE INDEX IF NOT EXISTS idx_orders_discount_code_id ON orders(discount_code_id)`,
  `CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status)`,
  `CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders(created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON order_items(order_id)`,
  `CREATE INDEX IF NOT EXISTS idx_order_items_item_id ON order_items(item_id)`,
  `CREATE INDEX IF NOT EXISTS idx_order_items_size_id ON order_items(size_id)`,
  `CREATE INDEX IF NOT EXISTS idx_product_sizes_product_id ON product_sizes(product_id)`,
  `CREATE INDEX IF NOT EXISTS idx_product_sizes_active ON product_sizes(is_active)`,
];

const D1_COLUMN_MIGRATIONS: Record<string, Array<{ name: string; alterSql: string }>> = {
  users: [
    { name: 'email', alterSql: `ALTER TABLE users ADD COLUMN email TEXT NOT NULL DEFAULT ''` },
    { name: 'name', alterSql: `ALTER TABLE users ADD COLUMN name TEXT NOT NULL DEFAULT 'Admin'` },
    { name: 'role', alterSql: `ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'owner'` },
    { name: 'password_hash', alterSql: `ALTER TABLE users ADD COLUMN password_hash TEXT NOT NULL DEFAULT ''` },
    { name: 'created_at', alterSql: `ALTER TABLE users ADD COLUMN created_at TEXT DEFAULT ''` },
    { name: 'updated_at', alterSql: `ALTER TABLE users ADD COLUMN updated_at TEXT DEFAULT ''` },
  ],
  admins: [
    { name: 'email', alterSql: `ALTER TABLE admins ADD COLUMN email TEXT NOT NULL DEFAULT ''` },
    { name: 'name', alterSql: `ALTER TABLE admins ADD COLUMN name TEXT NOT NULL DEFAULT 'Admin'` },
    { name: 'role', alterSql: `ALTER TABLE admins ADD COLUMN role TEXT NOT NULL DEFAULT 'owner'` },
    { name: 'password_hash', alterSql: `ALTER TABLE admins ADD COLUMN password_hash TEXT NOT NULL DEFAULT ''` },
    { name: 'created_at', alterSql: `ALTER TABLE admins ADD COLUMN created_at TEXT DEFAULT ''` },
    { name: 'updated_at', alterSql: `ALTER TABLE admins ADD COLUMN updated_at TEXT DEFAULT ''` },
  ],
  sessions: [
    { name: 'user_id', alterSql: `ALTER TABLE sessions ADD COLUMN user_id TEXT NOT NULL DEFAULT ''` },
    { name: 'token_hash', alterSql: `ALTER TABLE sessions ADD COLUMN token_hash TEXT NOT NULL DEFAULT ''` },
    { name: 'expires_at', alterSql: `ALTER TABLE sessions ADD COLUMN expires_at TEXT NOT NULL DEFAULT ''` },
    { name: 'created_at', alterSql: `ALTER TABLE sessions ADD COLUMN created_at TEXT DEFAULT ''` },
  ],
  menus: [
    { name: 'short_code', alterSql: `ALTER TABLE menus ADD COLUMN short_code TEXT NOT NULL DEFAULT ''` },
    { name: 'restaurant_type', alterSql: `ALTER TABLE menus ADD COLUMN restaurant_type TEXT DEFAULT 'restaurant'` },
    { name: 'restaurant_name_ar', alterSql: `ALTER TABLE menus ADD COLUMN restaurant_name_ar TEXT NOT NULL DEFAULT ''` },
    { name: 'restaurant_name_en', alterSql: `ALTER TABLE menus ADD COLUMN restaurant_name_en TEXT NOT NULL DEFAULT ''` },
    { name: 'menu_language_mode', alterSql: `ALTER TABLE menus ADD COLUMN menu_language_mode TEXT DEFAULT 'both'` },
    { name: 'phone', alterSql: `ALTER TABLE menus ADD COLUMN phone TEXT NOT NULL DEFAULT ''` },
    { name: 'whatsapp_phone', alterSql: `ALTER TABLE menus ADD COLUMN whatsapp_phone TEXT DEFAULT ''` },
    { name: 'phone2', alterSql: `ALTER TABLE menus ADD COLUMN phone2 TEXT DEFAULT ''` },
    { name: 'phone3', alterSql: `ALTER TABLE menus ADD COLUMN phone3 TEXT DEFAULT ''` },
    { name: 'phone4', alterSql: `ALTER TABLE menus ADD COLUMN phone4 TEXT DEFAULT ''` },
    { name: 'address_ar', alterSql: `ALTER TABLE menus ADD COLUMN address_ar TEXT DEFAULT ''` },
    { name: 'address_en', alterSql: `ALTER TABLE menus ADD COLUMN address_en TEXT DEFAULT ''` },
    { name: 'welcome_ar', alterSql: `ALTER TABLE menus ADD COLUMN welcome_ar TEXT DEFAULT ''` },
    { name: 'welcome_en', alterSql: `ALTER TABLE menus ADD COLUMN welcome_en TEXT DEFAULT ''` },
    { name: 'show_welcome_phrase', alterSql: `ALTER TABLE menus ADD COLUMN show_welcome_phrase INTEGER DEFAULT 1` },
    { name: 'open_time', alterSql: `ALTER TABLE menus ADD COLUMN open_time TEXT DEFAULT ''` },
    { name: 'close_time', alterSql: `ALTER TABLE menus ADD COLUMN close_time TEXT DEFAULT ''` },
    { name: 'has_delivery', alterSql: `ALTER TABLE menus ADD COLUMN has_delivery INTEGER DEFAULT 0` },
    { name: 'has_takeaway', alterSql: `ALTER TABLE menus ADD COLUMN has_takeaway INTEGER DEFAULT 0` },
    { name: 'has_dine_in', alterSql: `ALTER TABLE menus ADD COLUMN has_dine_in INTEGER DEFAULT 0` },
    { name: 'min_order', alterSql: `ALTER TABLE menus ADD COLUMN min_order REAL DEFAULT 0` },
    { name: 'delivery_fee', alterSql: `ALTER TABLE menus ADD COLUMN delivery_fee REAL DEFAULT 0` },
    { name: 'logo_url', alterSql: `ALTER TABLE menus ADD COLUMN logo_url TEXT DEFAULT ''` },
    { name: 'logo_public_id', alterSql: `ALTER TABLE menus ADD COLUMN logo_public_id TEXT DEFAULT ''` },
    { name: 'keep_original_logo', alterSql: `ALTER TABLE menus ADD COLUMN keep_original_logo INTEGER DEFAULT 1` },
    { name: 'brand_bg_image_url', alterSql: `ALTER TABLE menus ADD COLUMN brand_bg_image_url TEXT DEFAULT ''` },
    { name: 'brand_bg_image_public_id', alterSql: `ALTER TABLE menus ADD COLUMN brand_bg_image_public_id TEXT DEFAULT ''` },
    { name: 'menu_bg_mode', alterSql: `ALTER TABLE menus ADD COLUMN menu_bg_mode TEXT DEFAULT 'solid'` },
    { name: 'menu_bg_image_url', alterSql: `ALTER TABLE menus ADD COLUMN menu_bg_image_url TEXT DEFAULT ''` },
    { name: 'menu_bg_image_public_id', alterSql: `ALTER TABLE menus ADD COLUMN menu_bg_image_public_id TEXT DEFAULT ''` },
    { name: 'menu_bg_color', alterSql: `ALTER TABLE menus ADD COLUMN menu_bg_color TEXT DEFAULT ''` },
    { name: 'theme', alterSql: `ALTER TABLE menus ADD COLUMN theme TEXT DEFAULT 'black-gold'` },
    { name: 'template_id', alterSql: `ALTER TABLE menus ADD COLUMN template_id TEXT DEFAULT ''` },
    { name: 'template_settings', alterSql: `ALTER TABLE menus ADD COLUMN template_settings TEXT` },
    { name: 'allow_customer_color_choice', alterSql: `ALTER TABLE menus ADD COLUMN allow_customer_color_choice INTEGER DEFAULT 0` },
    { name: 'show_qr_code', alterSql: `ALTER TABLE menus ADD COLUMN show_qr_code INTEGER DEFAULT 0` },
    { name: 'custom_domain', alterSql: `ALTER TABLE menus ADD COLUMN custom_domain TEXT DEFAULT ''` },
    { name: 'is_active', alterSql: `ALTER TABLE menus ADD COLUMN is_active INTEGER DEFAULT 1` },
    { name: 'menu_status', alterSql: `ALTER TABLE menus ADD COLUMN menu_status TEXT DEFAULT 'active'` },
    { name: 'deleted_at', alterSql: `ALTER TABLE menus ADD COLUMN deleted_at INTEGER` },
    { name: 'menu_data_json', alterSql: `ALTER TABLE menus ADD COLUMN menu_data_json TEXT` },
    { name: 'created_at', alterSql: `ALTER TABLE menus ADD COLUMN created_at TEXT DEFAULT ''` },
    { name: 'updated_at', alterSql: `ALTER TABLE menus ADD COLUMN updated_at TEXT DEFAULT ''` },
  ],
  categories: [
    { name: 'menu_id', alterSql: `ALTER TABLE categories ADD COLUMN menu_id TEXT NOT NULL DEFAULT ''` },
    { name: 'name', alterSql: `ALTER TABLE categories ADD COLUMN name TEXT NOT NULL DEFAULT ''` },
    { name: 'name_ar', alterSql: `ALTER TABLE categories ADD COLUMN name_ar TEXT NOT NULL DEFAULT ''` },
    { name: 'name_en', alterSql: `ALTER TABLE categories ADD COLUMN name_en TEXT NOT NULL DEFAULT ''` },
    { name: 'description', alterSql: `ALTER TABLE categories ADD COLUMN description TEXT DEFAULT ''` },
    { name: 'image_url', alterSql: `ALTER TABLE categories ADD COLUMN image_url TEXT DEFAULT ''` },
    { name: 'sort_order', alterSql: `ALTER TABLE categories ADD COLUMN sort_order INTEGER DEFAULT 0` },
    { name: 'is_active', alterSql: `ALTER TABLE categories ADD COLUMN is_active INTEGER DEFAULT 1` },
    { name: 'created_at', alterSql: `ALTER TABLE categories ADD COLUMN created_at TEXT DEFAULT ''` },
    { name: 'updated_at', alterSql: `ALTER TABLE categories ADD COLUMN updated_at TEXT DEFAULT ''` },
  ],
  products: [
    { name: 'menu_id', alterSql: `ALTER TABLE products ADD COLUMN menu_id TEXT NOT NULL DEFAULT ''` },
    { name: 'category_id', alterSql: `ALTER TABLE products ADD COLUMN category_id TEXT NOT NULL DEFAULT ''` },
    { name: 'name_ar', alterSql: `ALTER TABLE products ADD COLUMN name_ar TEXT NOT NULL DEFAULT ''` },
    { name: 'name_en', alterSql: `ALTER TABLE products ADD COLUMN name_en TEXT NOT NULL DEFAULT ''` },
    { name: 'desc_ar', alterSql: `ALTER TABLE products ADD COLUMN desc_ar TEXT DEFAULT ''` },
    { name: 'desc_en', alterSql: `ALTER TABLE products ADD COLUMN desc_en TEXT DEFAULT ''` },
    { name: 'price', alterSql: `ALTER TABLE products ADD COLUMN price REAL NOT NULL DEFAULT 0` },
    { name: 'old_price', alterSql: `ALTER TABLE products ADD COLUMN old_price REAL` },
    { name: 'image_url', alterSql: `ALTER TABLE products ADD COLUMN image_url TEXT DEFAULT ''` },
    { name: 'image_public_id', alterSql: `ALTER TABLE products ADD COLUMN image_public_id TEXT DEFAULT ''` },
    { name: 'is_best_seller', alterSql: `ALTER TABLE products ADD COLUMN is_best_seller INTEGER DEFAULT 0` },
    { name: 'is_offer', alterSql: `ALTER TABLE products ADD COLUMN is_offer INTEGER DEFAULT 0` },
    { name: 'is_available', alterSql: `ALTER TABLE products ADD COLUMN is_available INTEGER DEFAULT 1` },
    { name: 'is_enhanced', alterSql: `ALTER TABLE products ADD COLUMN is_enhanced INTEGER DEFAULT 0` },
    { name: 'has_sizes', alterSql: `ALTER TABLE products ADD COLUMN has_sizes INTEGER NOT NULL DEFAULT 0` },
    { name: 'sort_order', alterSql: `ALTER TABLE products ADD COLUMN sort_order INTEGER DEFAULT 0` },
    { name: 'created_at', alterSql: `ALTER TABLE products ADD COLUMN created_at TEXT DEFAULT ''` },
    { name: 'updated_at', alterSql: `ALTER TABLE products ADD COLUMN updated_at TEXT DEFAULT ''` },
  ],
  menu_items: [
    { name: 'menu_id', alterSql: `ALTER TABLE menu_items ADD COLUMN menu_id TEXT NOT NULL DEFAULT ''` },
    { name: 'category_id', alterSql: `ALTER TABLE menu_items ADD COLUMN category_id TEXT NOT NULL DEFAULT ''` },
    { name: 'name_ar', alterSql: `ALTER TABLE menu_items ADD COLUMN name_ar TEXT NOT NULL DEFAULT ''` },
    { name: 'name_en', alterSql: `ALTER TABLE menu_items ADD COLUMN name_en TEXT NOT NULL DEFAULT ''` },
    { name: 'desc_ar', alterSql: `ALTER TABLE menu_items ADD COLUMN desc_ar TEXT DEFAULT ''` },
    { name: 'desc_en', alterSql: `ALTER TABLE menu_items ADD COLUMN desc_en TEXT DEFAULT ''` },
    { name: 'price', alterSql: `ALTER TABLE menu_items ADD COLUMN price REAL NOT NULL DEFAULT 0` },
    { name: 'old_price', alterSql: `ALTER TABLE menu_items ADD COLUMN old_price REAL` },
    { name: 'image_url', alterSql: `ALTER TABLE menu_items ADD COLUMN image_url TEXT DEFAULT ''` },
    { name: 'image_public_id', alterSql: `ALTER TABLE menu_items ADD COLUMN image_public_id TEXT DEFAULT ''` },
    { name: 'is_best_seller', alterSql: `ALTER TABLE menu_items ADD COLUMN is_best_seller INTEGER DEFAULT 0` },
    { name: 'is_offer', alterSql: `ALTER TABLE menu_items ADD COLUMN is_offer INTEGER DEFAULT 0` },
    { name: 'is_available', alterSql: `ALTER TABLE menu_items ADD COLUMN is_available INTEGER DEFAULT 1` },
    { name: 'is_enhanced', alterSql: `ALTER TABLE menu_items ADD COLUMN is_enhanced INTEGER DEFAULT 0` },
    { name: 'has_sizes', alterSql: `ALTER TABLE menu_items ADD COLUMN has_sizes INTEGER NOT NULL DEFAULT 0` },
    { name: 'sort_order', alterSql: `ALTER TABLE menu_items ADD COLUMN sort_order INTEGER DEFAULT 0` },
    { name: 'created_at', alterSql: `ALTER TABLE menu_items ADD COLUMN created_at TEXT DEFAULT ''` },
    { name: 'updated_at', alterSql: `ALTER TABLE menu_items ADD COLUMN updated_at TEXT DEFAULT ''` },
  ],
  product_sizes: [
    { name: 'product_id', alterSql: `ALTER TABLE product_sizes ADD COLUMN product_id TEXT NOT NULL DEFAULT ''` },
    { name: 'name', alterSql: `ALTER TABLE product_sizes ADD COLUMN name TEXT NOT NULL DEFAULT ''` },
    { name: 'price', alterSql: `ALTER TABLE product_sizes ADD COLUMN price REAL NOT NULL DEFAULT 0` },
    { name: 'is_active', alterSql: `ALTER TABLE product_sizes ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1` },
    { name: 'is_default', alterSql: `ALTER TABLE product_sizes ADD COLUMN is_default INTEGER NOT NULL DEFAULT 0` },
    { name: 'sort_order', alterSql: `ALTER TABLE product_sizes ADD COLUMN sort_order INTEGER DEFAULT 0` },
    { name: 'created_at', alterSql: `ALTER TABLE product_sizes ADD COLUMN created_at TEXT DEFAULT ''` },
    { name: 'updated_at', alterSql: `ALTER TABLE product_sizes ADD COLUMN updated_at TEXT DEFAULT ''` },
  ],
  branches: [
    { name: 'menu_id', alterSql: `ALTER TABLE branches ADD COLUMN menu_id TEXT NOT NULL DEFAULT ''` },
    { name: 'name', alterSql: `ALTER TABLE branches ADD COLUMN name TEXT NOT NULL DEFAULT ''` },
    { name: 'name_ar', alterSql: `ALTER TABLE branches ADD COLUMN name_ar TEXT DEFAULT ''` },
    { name: 'name_en', alterSql: `ALTER TABLE branches ADD COLUMN name_en TEXT DEFAULT ''` },
    { name: 'address', alterSql: `ALTER TABLE branches ADD COLUMN address TEXT DEFAULT ''` },
    { name: 'address_ar', alterSql: `ALTER TABLE branches ADD COLUMN address_ar TEXT DEFAULT ''` },
    { name: 'address_en', alterSql: `ALTER TABLE branches ADD COLUMN address_en TEXT DEFAULT ''` },
    { name: 'phone', alterSql: `ALTER TABLE branches ADD COLUMN phone TEXT DEFAULT ''` },
    { name: 'whatsapp', alterSql: `ALTER TABLE branches ADD COLUMN whatsapp TEXT DEFAULT ''` },
    { name: 'working_hours', alterSql: `ALTER TABLE branches ADD COLUMN working_hours TEXT DEFAULT ''` },
    { name: 'google_maps_url', alterSql: `ALTER TABLE branches ADD COLUMN google_maps_url TEXT DEFAULT ''` },
    { name: 'google_maps_embed_url', alterSql: `ALTER TABLE branches ADD COLUMN google_maps_embed_url TEXT DEFAULT ''` },
    { name: 'google_reviews_url', alterSql: `ALTER TABLE branches ADD COLUMN google_reviews_url TEXT DEFAULT ''` },
    { name: 'latitude', alterSql: `ALTER TABLE branches ADD COLUMN latitude REAL` },
    { name: 'longitude', alterSql: `ALTER TABLE branches ADD COLUMN longitude REAL` },
    { name: 'is_active', alterSql: `ALTER TABLE branches ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1` },
    { name: 'sort_order', alterSql: `ALTER TABLE branches ADD COLUMN sort_order INTEGER DEFAULT 0` },
    { name: 'created_at', alterSql: `ALTER TABLE branches ADD COLUMN created_at TEXT DEFAULT ''` },
    { name: 'updated_at', alterSql: `ALTER TABLE branches ADD COLUMN updated_at TEXT DEFAULT ''` },
  ],
  delivery_zones: [
    { name: 'branch_id', alterSql: `ALTER TABLE delivery_zones ADD COLUMN branch_id TEXT NOT NULL DEFAULT ''` },
    { name: 'name', alterSql: `ALTER TABLE delivery_zones ADD COLUMN name TEXT NOT NULL DEFAULT ''` },
    { name: 'delivery_fee', alterSql: `ALTER TABLE delivery_zones ADD COLUMN delivery_fee REAL NOT NULL DEFAULT 0` },
    { name: 'estimated_minutes', alterSql: `ALTER TABLE delivery_zones ADD COLUMN estimated_minutes INTEGER NOT NULL DEFAULT 30` },
    { name: 'is_active', alterSql: `ALTER TABLE delivery_zones ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1` },
    { name: 'sort_order', alterSql: `ALTER TABLE delivery_zones ADD COLUMN sort_order INTEGER DEFAULT 0` },
    { name: 'created_at', alterSql: `ALTER TABLE delivery_zones ADD COLUMN created_at TEXT DEFAULT ''` },
    { name: 'updated_at', alterSql: `ALTER TABLE delivery_zones ADD COLUMN updated_at TEXT DEFAULT ''` },
  ],
  social_links: [
    { name: 'phone', alterSql: `ALTER TABLE social_links ADD COLUMN phone TEXT DEFAULT ''` },
    { name: 'show_phone', alterSql: `ALTER TABLE social_links ADD COLUMN show_phone INTEGER DEFAULT 1` },
    { name: 'whatsapp_number', alterSql: `ALTER TABLE social_links ADD COLUMN whatsapp_number TEXT DEFAULT ''` },
    { name: 'whatsapp_link', alterSql: `ALTER TABLE social_links ADD COLUMN whatsapp_link TEXT DEFAULT ''` },
    { name: 'show_whatsapp', alterSql: `ALTER TABLE social_links ADD COLUMN show_whatsapp INTEGER DEFAULT 1` },
    { name: 'instagram_link', alterSql: `ALTER TABLE social_links ADD COLUMN instagram_link TEXT DEFAULT ''` },
    { name: 'show_instagram', alterSql: `ALTER TABLE social_links ADD COLUMN show_instagram INTEGER DEFAULT 1` },
    { name: 'tiktok_link', alterSql: `ALTER TABLE social_links ADD COLUMN tiktok_link TEXT DEFAULT ''` },
    { name: 'show_tiktok', alterSql: `ALTER TABLE social_links ADD COLUMN show_tiktok INTEGER DEFAULT 1` },
    { name: 'facebook_link', alterSql: `ALTER TABLE social_links ADD COLUMN facebook_link TEXT DEFAULT ''` },
    { name: 'show_facebook', alterSql: `ALTER TABLE social_links ADD COLUMN show_facebook INTEGER DEFAULT 1` },
    { name: 'updated_at', alterSql: `ALTER TABLE social_links ADD COLUMN updated_at TEXT DEFAULT ''` },
  ],
  template_settings: [
    { name: 'colors', alterSql: `ALTER TABLE template_settings ADD COLUMN colors TEXT NOT NULL DEFAULT '{}'` },
    { name: 'fonts', alterSql: `ALTER TABLE template_settings ADD COLUMN fonts TEXT NOT NULL DEFAULT '{}'` },
    { name: 'design', alterSql: `ALTER TABLE template_settings ADD COLUMN design TEXT NOT NULL DEFAULT '{}'` },
    { name: 'layout_order', alterSql: `ALTER TABLE template_settings ADD COLUMN layout_order TEXT NOT NULL DEFAULT '[]'` },
    { name: 'backgrounds', alterSql: `ALTER TABLE template_settings ADD COLUMN backgrounds TEXT NOT NULL DEFAULT '{}'` },
    { name: 'updated_at', alterSql: `ALTER TABLE template_settings ADD COLUMN updated_at TEXT DEFAULT ''` },
  ],
  images: [
    { name: 'menu_id', alterSql: `ALTER TABLE images ADD COLUMN menu_id TEXT NOT NULL DEFAULT ''` },
    { name: 'entity_type', alterSql: `ALTER TABLE images ADD COLUMN entity_type TEXT NOT NULL DEFAULT 'product'` },
    { name: 'entity_id', alterSql: `ALTER TABLE images ADD COLUMN entity_id TEXT DEFAULT ''` },
    { name: 'folder', alterSql: `ALTER TABLE images ADD COLUMN folder TEXT NOT NULL DEFAULT 'products'` },
    { name: 'secure_url', alterSql: `ALTER TABLE images ADD COLUMN secure_url TEXT NOT NULL DEFAULT ''` },
    { name: 'public_id', alterSql: `ALTER TABLE images ADD COLUMN public_id TEXT NOT NULL DEFAULT ''` },
    { name: 'caption', alterSql: `ALTER TABLE images ADD COLUMN caption TEXT DEFAULT ''` },
    { name: 'slot', alterSql: `ALTER TABLE images ADD COLUMN slot INTEGER` },
    { name: 'created_at', alterSql: `ALTER TABLE images ADD COLUMN created_at TEXT DEFAULT ''` },
  ],
  settings: [
    { name: 'value', alterSql: `ALTER TABLE settings ADD COLUMN value TEXT NOT NULL DEFAULT ''` },
    { name: 'updated_at', alterSql: `ALTER TABLE settings ADD COLUMN updated_at TEXT DEFAULT ''` },
  ],
  site_settings: [
    { name: 'value', alterSql: `ALTER TABLE site_settings ADD COLUMN value TEXT NOT NULL DEFAULT ''` },
    { name: 'updated_at', alterSql: `ALTER TABLE site_settings ADD COLUMN updated_at TEXT DEFAULT ''` },
  ],
  admin_credentials: [
    { name: 'value', alterSql: `ALTER TABLE admin_credentials ADD COLUMN value TEXT NOT NULL DEFAULT ''` },
    { name: 'updated_at', alterSql: `ALTER TABLE admin_credentials ADD COLUMN updated_at TEXT DEFAULT ''` },
  ],
  discount_codes: [
    { name: 'code', alterSql: `ALTER TABLE discount_codes ADD COLUMN code TEXT NOT NULL DEFAULT ''` },
    { name: 'discount_type', alterSql: `ALTER TABLE discount_codes ADD COLUMN discount_type TEXT NOT NULL DEFAULT 'percent'` },
    { name: 'discount_value', alterSql: `ALTER TABLE discount_codes ADD COLUMN discount_value REAL NOT NULL DEFAULT 0` },
    { name: 'min_order_amount', alterSql: `ALTER TABLE discount_codes ADD COLUMN min_order_amount REAL` },
    { name: 'max_discount_amount', alterSql: `ALTER TABLE discount_codes ADD COLUMN max_discount_amount REAL` },
    { name: 'usage_limit', alterSql: `ALTER TABLE discount_codes ADD COLUMN usage_limit INTEGER` },
    { name: 'used_count', alterSql: `ALTER TABLE discount_codes ADD COLUMN used_count INTEGER NOT NULL DEFAULT 0` },
    { name: 'starts_at', alterSql: `ALTER TABLE discount_codes ADD COLUMN starts_at TEXT` },
    { name: 'expires_at', alterSql: `ALTER TABLE discount_codes ADD COLUMN expires_at TEXT` },
    { name: 'branch_id', alterSql: `ALTER TABLE discount_codes ADD COLUMN branch_id TEXT` },
    { name: 'is_active', alterSql: `ALTER TABLE discount_codes ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1` },
    { name: 'created_at', alterSql: `ALTER TABLE discount_codes ADD COLUMN created_at TEXT DEFAULT ''` },
    { name: 'updated_at', alterSql: `ALTER TABLE discount_codes ADD COLUMN updated_at TEXT DEFAULT ''` },
  ],
  orders: [
    { name: 'order_number', alterSql: `ALTER TABLE orders ADD COLUMN order_number TEXT NOT NULL DEFAULT ''` },
    { name: 'menu_id', alterSql: `ALTER TABLE orders ADD COLUMN menu_id TEXT NOT NULL DEFAULT ''` },
    { name: 'short_code', alterSql: `ALTER TABLE orders ADD COLUMN short_code TEXT NOT NULL DEFAULT ''` },
    { name: 'restaurant_name', alterSql: `ALTER TABLE orders ADD COLUMN restaurant_name TEXT NOT NULL DEFAULT ''` },
    { name: 'branch_id', alterSql: `ALTER TABLE orders ADD COLUMN branch_id TEXT DEFAULT ''` },
    { name: 'branch_name', alterSql: `ALTER TABLE orders ADD COLUMN branch_name TEXT DEFAULT ''` },
    { name: 'delivery_zone_id', alterSql: `ALTER TABLE orders ADD COLUMN delivery_zone_id TEXT DEFAULT ''` },
    { name: 'delivery_zone_name', alterSql: `ALTER TABLE orders ADD COLUMN delivery_zone_name TEXT DEFAULT ''` },
    { name: 'discount_code_id', alterSql: `ALTER TABLE orders ADD COLUMN discount_code_id TEXT DEFAULT ''` },
    { name: 'discount_code', alterSql: `ALTER TABLE orders ADD COLUMN discount_code TEXT DEFAULT ''` },
    { name: 'discount_amount', alterSql: `ALTER TABLE orders ADD COLUMN discount_amount REAL NOT NULL DEFAULT 0` },
    { name: 'customer_name', alterSql: `ALTER TABLE orders ADD COLUMN customer_name TEXT NOT NULL DEFAULT ''` },
    { name: 'customer_phone', alterSql: `ALTER TABLE orders ADD COLUMN customer_phone TEXT NOT NULL DEFAULT ''` },
    { name: 'secondary_phone', alterSql: `ALTER TABLE orders ADD COLUMN secondary_phone TEXT DEFAULT ''` },
    { name: 'whatsapp_number', alterSql: `ALTER TABLE orders ADD COLUMN whatsapp_number TEXT DEFAULT ''` },
    { name: 'landline', alterSql: `ALTER TABLE orders ADD COLUMN landline TEXT DEFAULT ''` },
    { name: 'customer_address', alterSql: `ALTER TABLE orders ADD COLUMN customer_address TEXT DEFAULT ''` },
    { name: 'customer_latitude', alterSql: `ALTER TABLE orders ADD COLUMN customer_latitude REAL` },
    { name: 'customer_longitude', alterSql: `ALTER TABLE orders ADD COLUMN customer_longitude REAL` },
    { name: 'customer_maps_url', alterSql: `ALTER TABLE orders ADD COLUMN customer_maps_url TEXT DEFAULT ''` },
    { name: 'order_type', alterSql: `ALTER TABLE orders ADD COLUMN order_type TEXT NOT NULL DEFAULT 'delivery'` },
    { name: 'payment_method', alterSql: `ALTER TABLE orders ADD COLUMN payment_method TEXT NOT NULL DEFAULT 'cash'` },
    { name: 'notes', alterSql: `ALTER TABLE orders ADD COLUMN notes TEXT DEFAULT ''` },
    { name: 'subtotal', alterSql: `ALTER TABLE orders ADD COLUMN subtotal REAL NOT NULL DEFAULT 0` },
    { name: 'delivery_fee', alterSql: `ALTER TABLE orders ADD COLUMN delivery_fee REAL NOT NULL DEFAULT 0` },
    { name: 'total', alterSql: `ALTER TABLE orders ADD COLUMN total REAL NOT NULL DEFAULT 0` },
    { name: 'status', alterSql: `ALTER TABLE orders ADD COLUMN status TEXT NOT NULL DEFAULT 'new'` },
    { name: 'items_json', alterSql: `ALTER TABLE orders ADD COLUMN items_json TEXT NOT NULL DEFAULT '[]'` },
    { name: 'whatsapp_url', alterSql: `ALTER TABLE orders ADD COLUMN whatsapp_url TEXT DEFAULT ''` },
    { name: 'created_at', alterSql: `ALTER TABLE orders ADD COLUMN created_at TEXT DEFAULT ''` },
    { name: 'updated_at', alterSql: `ALTER TABLE orders ADD COLUMN updated_at TEXT DEFAULT ''` },
  ],
  order_items: [
    { name: 'order_id', alterSql: `ALTER TABLE order_items ADD COLUMN order_id TEXT NOT NULL DEFAULT ''` },
    { name: 'item_id', alterSql: `ALTER TABLE order_items ADD COLUMN item_id TEXT NOT NULL DEFAULT ''` },
    { name: 'size_id', alterSql: `ALTER TABLE order_items ADD COLUMN size_id TEXT DEFAULT ''` },
    { name: 'size_name', alterSql: `ALTER TABLE order_items ADD COLUMN size_name TEXT DEFAULT ''` },
    { name: 'name_ar', alterSql: `ALTER TABLE order_items ADD COLUMN name_ar TEXT NOT NULL DEFAULT ''` },
    { name: 'name_en', alterSql: `ALTER TABLE order_items ADD COLUMN name_en TEXT NOT NULL DEFAULT ''` },
    { name: 'quantity', alterSql: `ALTER TABLE order_items ADD COLUMN quantity INTEGER NOT NULL DEFAULT 1` },
    { name: 'unit_price', alterSql: `ALTER TABLE order_items ADD COLUMN unit_price REAL NOT NULL DEFAULT 0` },
    { name: 'notes', alterSql: `ALTER TABLE order_items ADD COLUMN notes TEXT DEFAULT ''` },
    { name: 'line_total', alterSql: `ALTER TABLE order_items ADD COLUMN line_total REAL NOT NULL DEFAULT 0` },
  ],
};

async function seedPrimaryOwnerIfNeeded(
  db: D1Database,
  env?: CloudflareEnv
): Promise<void> {
  const cfEnv = getCloudflareEnv(env);
  const globalEnv = getGlobalCloudflareEnv();
  const nodeEnv =
    typeof process !== 'undefined' && process.env ? process.env : undefined;
  const seedEmail = (
    cfEnv?.ADMIN_EMAIL ||
    cfEnv?.OWNER_EMAIL ||
    globalEnv?.ADMIN_EMAIL ||
    globalEnv?.OWNER_EMAIL ||
    nodeEnv?.ADMIN_EMAIL ||
    nodeEnv?.OWNER_EMAIL ||
    ''
  )
    .trim()
    .toLowerCase();
  const seedPassword = (
    cfEnv?.ADMIN_PASSWORD ||
    cfEnv?.OWNER_PASSWORD ||
    globalEnv?.ADMIN_PASSWORD ||
    globalEnv?.OWNER_PASSWORD ||
    nodeEnv?.ADMIN_PASSWORD ||
    nodeEnv?.OWNER_PASSWORD ||
    ''
  ).trim();

  if (!seedEmail || !seedPassword) {
    return;
  }

  const envDigest = crypto
    .createHash('sha256')
    .update(`${seedEmail}\n${seedPassword}`)
    .digest('hex');

  const syncRow = await db
    .prepare(`SELECT value FROM admin_credentials WHERE key = 'env_admin_sync_hash' LIMIT 1`)
    .first<{ value?: string | null }>()
    .catch(() => null);
  const storedSync = syncRow?.value ? String(syncRow.value) : null;

  const existingUser = await db
    .prepare(`SELECT id, email, password_hash FROM users WHERE role = 'owner' LIMIT 1`)
    .first<{ id?: string; email?: string; password_hash?: string }>();
  const existingAdmin = await db
    .prepare(`SELECT id, email, password_hash FROM admins WHERE role = 'owner' LIMIT 1`)
    .first<{ id?: string; email?: string; password_hash?: string }>();

  const existingOwner = existingUser || existingAdmin;

  if (!existingOwner) {
    const passwordHash = hashSeedPassword(seedPassword);
    const ownerId = 'owner-admin';
    await db.batch([
      db
        .prepare(
          `INSERT INTO users (id, email, name, role, password_hash, updated_at)
           VALUES (?, ?, 'Admin', 'owner', ?, CURRENT_TIMESTAMP)
           ON CONFLICT(email) DO UPDATE SET
             name = 'Admin',
             role = 'owner',
             password_hash = excluded.password_hash,
             updated_at = CURRENT_TIMESTAMP`
        )
        .bind(ownerId, seedEmail, passwordHash),
      db
        .prepare(
          `INSERT INTO admins (id, email, name, role, password_hash, updated_at)
           VALUES (?, ?, 'Admin', 'owner', ?, CURRENT_TIMESTAMP)
           ON CONFLICT(email) DO UPDATE SET
             name = 'Admin',
             role = 'owner',
             password_hash = excluded.password_hash,
             updated_at = CURRENT_TIMESTAMP`
        )
        .bind(ownerId, seedEmail, passwordHash),
      db
        .prepare(
          `INSERT INTO admin_credentials (key, value, updated_at) VALUES ('admin_password_hash', ?, CURRENT_TIMESTAMP)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`
        )
        .bind(passwordHash),
      db
        .prepare(
          `INSERT INTO admin_credentials (key, value, updated_at) VALUES ('env_admin_sync_hash', ?, CURRENT_TIMESTAMP)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`
        )
        .bind(envDigest),
    ]);
    return;
  }

  if (storedSync !== envDigest) {
    const passwordHash = hashSeedPassword(seedPassword);
    const stmts: D1PreparedStatement[] = [];
    if (existingUser?.id) {
      stmts.push(
        db
          .prepare(`DELETE FROM users WHERE lower(email) = ? AND id != ?`)
          .bind(seedEmail, existingUser.id),
        db
          .prepare(
            `UPDATE users SET email = ?, name = 'Admin', role = 'owner', password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`
          )
          .bind(seedEmail, passwordHash, existingUser.id)
      );
    } else {
      stmts.push(
        db
          .prepare(
            `INSERT INTO users (id, email, name, role, password_hash, updated_at)
             VALUES ('owner-admin', ?, 'Admin', 'owner', ?, CURRENT_TIMESTAMP)`
          )
          .bind(seedEmail, passwordHash)
      );
    }
    if (existingAdmin?.id) {
      stmts.push(
        db
          .prepare(`DELETE FROM admins WHERE lower(email) = ? AND id != ?`)
          .bind(seedEmail, existingAdmin.id),
        db
          .prepare(
            `UPDATE admins SET email = ?, name = 'Admin', role = 'owner', password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`
          )
          .bind(seedEmail, passwordHash, existingAdmin.id)
      );
    } else {
      stmts.push(
        db
          .prepare(
            `INSERT INTO admins (id, email, name, role, password_hash, updated_at)
             VALUES ('owner-admin', ?, 'Admin', 'owner', ?, CURRENT_TIMESTAMP)`
          )
          .bind(seedEmail, passwordHash)
      );
    }
    stmts.push(
      db
        .prepare(
          `INSERT INTO admin_credentials (key, value, updated_at) VALUES ('admin_password_hash', ?, CURRENT_TIMESTAMP)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`
        )
        .bind(passwordHash),
      db
        .prepare(
          `INSERT INTO admin_credentials (key, value, updated_at) VALUES ('env_admin_sync_hash', ?, CURRENT_TIMESTAMP)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`
        )
        .bind(envDigest)
    );
    await db.batch(stmts);
  }
}

export async function ensureD1Schema(
  forceOrEnv: boolean | CloudflareEnv = false,
  forceArg = false
): Promise<D1Database | null> {
  const env = typeof forceOrEnv === 'object' ? forceOrEnv : undefined;
  if (env) {
    setCloudflareEnv(env);
  }
  const force = typeof forceOrEnv === 'boolean' ? forceOrEnv : forceArg;
  const db = getD1Database(env);
  if (!db) return null;

  if (!d1SchemaReady || d1SchemaReadyFor !== db || force) {
    if (!d1SchemaInitPromise || force) {
      d1SchemaInitPromise = (async () => {
        for (const stmt of D1_SCHEMA_STATEMENTS) {
          await db.prepare(stmt).run();
        }
        const ensureColumns = async (
          tableName: string,
          columns: Array<{ name: string; alterSql: string }>
        ) => {
          try {
            const info = await db
              .prepare(`PRAGMA table_info(${tableName})`)
              .all<{ name?: string }>();
            const existing = new Set(
              (info.results || []).map((r) => String(r.name || '').toLowerCase())
            );
            for (const col of columns) {
              if (!existing.has(col.name.toLowerCase())) {
                await db.prepare(col.alterSql).run();
              }
            }
          } catch {
            // Ignore if already added or unsupported
          }
        };

        for (const [tableName, columns] of Object.entries(D1_COLUMN_MIGRATIONS)) {
          await ensureColumns(tableName, columns);
        }

        for (const idxStmt of D1_INDEX_STATEMENTS) {
          await db.prepare(idxStmt).run();
        }

        await seedPrimaryOwnerIfNeeded(db, env);
        d1SchemaReady = true;
        d1SchemaReadyFor = db;
      })().finally(() => {
        d1SchemaInitPromise = null;
      });
    }
    await d1SchemaInitPromise;
  }

  return db;
}

export async function d1GetSetting(key: string): Promise<string | null> {
  const db = await ensureD1Schema();
  if (!db) return null;
  const row = await db
    .prepare(`SELECT value FROM site_settings WHERE key = ? LIMIT 1`)
    .bind(key)
    .first<{ value?: string | null }>();
  if (row?.value !== undefined && row?.value !== null) {
    return String(row.value);
  }
  const row2 = await db
    .prepare(`SELECT value FROM settings WHERE key = ? LIMIT 1`)
    .bind(key)
    .first<{ value?: string | null }>();
  if (row2?.value !== undefined && row2?.value !== null) {
    return String(row2.value);
  }
  return null;
}

export async function d1SetSetting(key: string, value: string): Promise<void> {
  const db = await ensureD1Schema();
  if (!db) return;
  await db.batch([
    db
      .prepare(
        `INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`
      )
      .bind(key, value),
    db
      .prepare(
        `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`
      )
      .bind(key, value),
  ]);
}

export async function d1GetAdminCredential(key: string): Promise<string | null> {
  const db = await ensureD1Schema();
  if (!db) return null;
  const row = await db
    .prepare(`SELECT value FROM admin_credentials WHERE key = ? LIMIT 1`)
    .bind(key)
    .first<{ value?: string | null }>();
  return row?.value !== undefined && row?.value !== null
    ? String(row.value)
    : null;
}

export async function d1SetAdminCredential(
  key: string,
  value: string
): Promise<void> {
  const db = await ensureD1Schema();
  if (!db) return;
  await db
    .prepare(
      `INSERT INTO admin_credentials (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`
    )
    .bind(key, value)
    .run();
}

export async function d1ListMenus(): Promise<{
  menus: any[];
  trashed: Array<{ menu: any; deletedAt: number }>;
}> {
  const db = await ensureD1Schema();
  if (!db) return { menus: [], trashed: [] };

  const res = await db
    .prepare(`SELECT * FROM menus ORDER BY updated_at DESC`)
    .all<Record<string, unknown>>();
  const menus: any[] = [];
  const trashed: Array<{ menu: any; deletedAt: number }> = [];
  const now = Date.now();
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

  for (const row of res.results || []) {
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

export async function d1GetMenuByShortCode(
  shortCode: string
): Promise<any | null> {
  const db = await ensureD1Schema();
  if (!db) return null;
  const row = await db
    .prepare(
      `SELECT menu_data_json, menu_status, is_active FROM menus WHERE (short_code = ? OR id = ?) AND deleted_at IS NULL LIMIT 1`
    )
    .bind(shortCode, shortCode)
    .first<{
      menu_data_json?: string | null;
      menu_status?: string | null;
      is_active?: number | null;
    }>();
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

export async function d1UpdateMenuStatus(
  idOrCode: string,
  menuStatus: 'active' | 'paused' | 'closed'
): Promise<any | null> {
  const db = await ensureD1Schema();
  if (!db) return null;
  const row = await db
    .prepare(
      `SELECT id, menu_data_json FROM menus WHERE id = ? OR short_code = ? LIMIT 1`
    )
    .bind(idOrCode, idOrCode)
    .first<{ id?: string; menu_data_json?: string | null }>();
  if (!row?.id) return null;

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
  await db
    .prepare(
      `UPDATE menus SET menu_status = ?, is_active = ?, menu_data_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`
    )
    .bind(
      menuStatus,
      menuStatus === 'active' ? 1 : 0,
      JSON.stringify(updated),
      String(row.id)
    )
    .run();
  return updated;
}

export async function d1UpsertMenu(
  normalized: any,
  extractedImages: Array<any>
): Promise<any> {
  const db = await ensureD1Schema();
  if (!db) return normalized;

  const menuId = normalized.id;
  let shortCode = String(normalized.shortCode || menuId).trim() || menuId;
  const conflict = await db
    .prepare(`SELECT id FROM menus WHERE short_code = ? AND id != ? LIMIT 1`)
    .bind(shortCode, menuId)
    .first<{ id?: string }>();
  if (conflict?.id) {
    shortCode = `${shortCode}-${Date.now().toString(36).slice(-4)}`;
    normalized.shortCode = shortCode;
  }
  const statements: D1PreparedStatement[] = [];

  statements.push(
    db
      .prepare(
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
          updated_at = CURRENT_TIMESTAMP`
      )
      .bind(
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
        normalized.templateSettings
          ? JSON.stringify(normalized.templateSettings)
          : null,
        normalized.allowCustomerColorChoice ? 1 : 0,
        normalized.showQrCode ? 1 : 0,
        normalized.customDomain || '',
        normalized.isActive !== false ? 1 : 0,
        normalized.menuStatus ||
          (normalized.isActive !== false ? 'active' : 'closed'),
        JSON.stringify(normalized)
      )
  );

  // Check existing product_sizes so we never delete a size referenced by an order
  const existingSizesRes = await db
    .prepare(
      `SELECT ps.id, ps.product_id, ps.name
       FROM product_sizes ps
       INNER JOIN products p ON p.id = ps.product_id
       WHERE p.menu_id = ?`
    )
    .bind(menuId)
    .all<{ id?: string; product_id?: string; name?: string }>()
    .catch(() => ({ results: [] }));
  const existingSizes = existingSizesRes.results || [];
  const incomingSizeIds = new Set<string>();
  const incomingProductIds = new Set<string>();
  const incomingCategoryIds = new Set<string>();

  for (const cat of normalized.categories || []) {
    incomingCategoryIds.add(`${menuId}::${cat.id}`);
    for (const it of cat.items || []) {
      const prodDbId = `${menuId}::${it.id}`;
      incomingProductIds.add(prodDbId);
      const sizes = Array.isArray(it.sizes) ? it.sizes : [];
      for (const sz of sizes) {
        if (sz?.id) incomingSizeIds.add(String(sz.id));
      }
    }
  }

  // Also check if any size being removed from a product is already referenced in order_items
  const removedSizeIds = existingSizes
    .map((s) => String(s.id || ''))
    .filter((id) => id && !incomingSizeIds.has(id));
  if (removedSizeIds.length > 0) {
    const orderedRes = await db
      .prepare(`SELECT DISTINCT size_id FROM order_items WHERE size_id != ''`)
      .all<{ size_id?: string }>()
      .catch(() => ({ results: [] }));
    const orderedSet = new Set(
      (orderedRes.results || []).map((r) => String(r.size_id || ''))
    );
    const blocked = existingSizes.find(
      (s) =>
        s.id &&
        removedSizeIds.includes(String(s.id)) &&
        orderedSet.has(String(s.id))
    );
    if (blocked) {
      const err = new Error(
        `لا يمكن حذف الحجم "${blocked.name || blocked.id}" لأنه مستخدم في طلبات سابقة — يمكنك إيقافه بدلاً من حذفه`
      );
      (err as Error & { statusCode?: number }).statusCode = 409;
      throw err;
    }
  }

  // Delete only removed sizes, products, and categories (upsert kept ones to avoid FK cascades wiping product_sizes)
  for (const remSizeId of removedSizeIds) {
    statements.push(
      db.prepare(`DELETE FROM product_sizes WHERE id = ?`).bind(remSizeId)
    );
  }

  const existingProdsRes = await db
    .prepare(`SELECT id FROM products WHERE menu_id = ?`)
    .bind(menuId)
    .all<{ id?: string }>()
    .catch(() => ({ results: [] }));
  for (const pRow of existingProdsRes.results || []) {
    const pId = String(pRow.id || '');
    if (pId && !incomingProductIds.has(pId)) {
      statements.push(db.prepare(`DELETE FROM products WHERE id = ?`).bind(pId));
      statements.push(db.prepare(`DELETE FROM menu_items WHERE id = ?`).bind(pId));
    }
  }

  const existingCatsRes = await db
    .prepare(`SELECT id FROM categories WHERE menu_id = ?`)
    .bind(menuId)
    .all<{ id?: string }>()
    .catch(() => ({ results: [] }));
  for (const cRow of existingCatsRes.results || []) {
    const cId = String(cRow.id || '');
    if (cId && !incomingCategoryIds.has(cId)) {
      statements.push(db.prepare(`DELETE FROM categories WHERE id = ?`).bind(cId));
    }
  }

  const categories = normalized.categories || [];
  for (let ci = 0; ci < categories.length; ci++) {
    const cat = categories[ci];
    const catDbId = `${menuId}::${cat.id}`;
    statements.push(
      db
        .prepare(
          `INSERT INTO categories (id, menu_id, name_ar, name_en, sort_order, updated_at)
           VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
           ON CONFLICT(id) DO UPDATE SET
             menu_id = excluded.menu_id,
             name_ar = excluded.name_ar,
             name_en = excluded.name_en,
             sort_order = excluded.sort_order,
             updated_at = CURRENT_TIMESTAMP`
        )
        .bind(catDbId, menuId, cat.nameAr || '', cat.nameEn || '', ci)
    );
    const items = cat.items || [];
    for (let ii = 0; ii < items.length; ii++) {
      const it = items[ii];
      const prodDbId = `${menuId}::${it.id}`;
      const hasSizesFlag = it.hasSizes ? 1 : 0;
      const args = [
        prodDbId,
        menuId,
        catDbId,
        it.nameAr || '',
        it.nameEn || '',
        it.descAr || '',
        it.descEn || '',
        Math.max(0, Number(it.price || 0)),
        it.oldPrice !== undefined ? Number(it.oldPrice) : null,
        it.image || '',
        it.imagePublicId || '',
        it.isBestSeller ? 1 : 0,
        it.isOffer ? 1 : 0,
        it.isAvailable !== false ? 1 : 0,
        it.isEnhanced ? 1 : 0,
        hasSizesFlag,
        ii,
      ];
      statements.push(
        db
          .prepare(
            `INSERT INTO products (id, menu_id, category_id, name_ar, name_en, desc_ar, desc_en, price, old_price, image_url, image_public_id, is_best_seller, is_offer, is_available, is_enhanced, has_sizes, sort_order, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
             ON CONFLICT(id) DO UPDATE SET
               menu_id = excluded.menu_id,
               category_id = excluded.category_id,
               name_ar = excluded.name_ar,
               name_en = excluded.name_en,
               desc_ar = excluded.desc_ar,
               desc_en = excluded.desc_en,
               price = excluded.price,
               old_price = excluded.old_price,
               image_url = excluded.image_url,
               image_public_id = excluded.image_public_id,
               is_best_seller = excluded.is_best_seller,
               is_offer = excluded.is_offer,
               is_available = excluded.is_available,
               is_enhanced = excluded.is_enhanced,
               has_sizes = excluded.has_sizes,
               sort_order = excluded.sort_order,
               updated_at = CURRENT_TIMESTAMP`
          )
          .bind(...args)
      );
      statements.push(
        db
          .prepare(
            `INSERT INTO menu_items (id, menu_id, category_id, name_ar, name_en, desc_ar, desc_en, price, old_price, image_url, image_public_id, is_best_seller, is_offer, is_available, is_enhanced, has_sizes, sort_order, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
             ON CONFLICT(id) DO UPDATE SET
               menu_id = excluded.menu_id,
               category_id = excluded.category_id,
               name_ar = excluded.name_ar,
               name_en = excluded.name_en,
               desc_ar = excluded.desc_ar,
               desc_en = excluded.desc_en,
               price = excluded.price,
               old_price = excluded.old_price,
               image_url = excluded.image_url,
               image_public_id = excluded.image_public_id,
               is_best_seller = excluded.is_best_seller,
               is_offer = excluded.is_offer,
               is_available = excluded.is_available,
               is_enhanced = excluded.is_enhanced,
               has_sizes = excluded.has_sizes,
               sort_order = excluded.sort_order,
               updated_at = CURRENT_TIMESTAMP`
          )
          .bind(...args)
      );

      // Upsert sizes (preserves existing sizes even when hasSizes is toggled OFF)
      const sizes = Array.isArray(it.sizes) ? it.sizes : [];
      for (let si = 0; si < sizes.length; si++) {
        const sz = sizes[si];
        const szId = sz.id || `${prodDbId}::sz::${si}`;
        statements.push(
          db
            .prepare(
              `INSERT INTO product_sizes (id, product_id, name, price, is_active, is_default, sort_order, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
               ON CONFLICT(id) DO UPDATE SET
                 product_id = excluded.product_id,
                 name = excluded.name,
                 price = excluded.price,
                 is_active = excluded.is_active,
                 is_default = excluded.is_default,
                 sort_order = excluded.sort_order,
                 updated_at = CURRENT_TIMESTAMP`
            )
            .bind(
              szId,
              prodDbId,
              String(sz.name || '').trim(),
              Math.max(0, Number(sz.price || 0)),
              sz.isActive !== false ? 1 : 0,
              sz.isDefault ? 1 : 0,
              typeof sz.sortOrder === 'number' ? sz.sortOrder : si
            )
        );
      }
    }
  }

  statements.push(
    db.prepare(`DELETE FROM branches WHERE menu_id = ?`).bind(menuId)
  );
  const branches = normalized.branches || [];
  for (let bi = 0; bi < branches.length; bi++) {
    const b = branches[bi];
    statements.push(
      db
        .prepare(
          `INSERT INTO branches (id, menu_id, name_ar, name_en, address_ar, address_en, phone, whatsapp, working_hours, google_maps_url, google_maps_embed_url, google_reviews_url, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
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
          bi
        )
    );
  }

  const s = normalized.socialLinks || {};
  statements.push(
    db
      .prepare(
        `INSERT INTO social_links (menu_id, phone, show_phone, whatsapp_number, whatsapp_link, show_whatsapp, instagram_link, show_instagram, tiktok_link, show_tiktok, facebook_link, show_facebook, updated_at)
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
           updated_at = CURRENT_TIMESTAMP`
      )
      .bind(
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
        s.showFacebook !== false ? 1 : 0
      )
  );

  statements.push(
    db.prepare(`DELETE FROM images WHERE menu_id = ?`).bind(menuId)
  );
  for (const img of extractedImages) {
    statements.push(
      db
        .prepare(
          `INSERT INTO images (id, menu_id, entity_type, entity_id, folder, secure_url, public_id, caption, slot) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          img.id,
          img.menu_id,
          img.entity_type,
          img.entity_id,
          img.folder,
          img.secure_url,
          img.public_id,
          img.caption,
          img.slot
        )
    );
  }

  await db.batch(statements);
  return normalized;
}

export async function d1TrashMenus(menuIds: string[]): Promise<void> {
  const db = await ensureD1Schema();
  if (!db || menuIds.length === 0) return;
  const now = Date.now();
  await db.batch(
    menuIds.map((id) =>
      db
        .prepare(
          `UPDATE menus SET deleted_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? OR short_code = ?`
        )
        .bind(now, id, id)
    )
  );
}

export async function d1RestoreMenu(menuId: string): Promise<void> {
  const db = await ensureD1Schema();
  if (!db) return;
  await db
    .prepare(
      `UPDATE menus SET deleted_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ? OR short_code = ?`
    )
    .bind(menuId, menuId)
    .run();
}

export async function d1PermanentDeleteMenu(menuId: string): Promise<void> {
  const db = await ensureD1Schema();
  if (!db) return;
  const row = await db
    .prepare(`SELECT id FROM menus WHERE id = ? OR short_code = ? LIMIT 1`)
    .bind(menuId, menuId)
    .first<{ id?: string }>();
  const targetIds = Array.from(
    new Set([String(row?.id || ''), menuId].filter(Boolean))
  );
  const stmts: D1PreparedStatement[] = [];
  for (const tid of targetIds) {
    stmts.push(db.prepare(`DELETE FROM products WHERE menu_id = ?`).bind(tid));
    stmts.push(db.prepare(`DELETE FROM menu_items WHERE menu_id = ?`).bind(tid));
    stmts.push(db.prepare(`DELETE FROM categories WHERE menu_id = ?`).bind(tid));
    stmts.push(db.prepare(`DELETE FROM branches WHERE menu_id = ?`).bind(tid));
    stmts.push(db.prepare(`DELETE FROM social_links WHERE menu_id = ?`).bind(tid));
    stmts.push(db.prepare(`DELETE FROM images WHERE menu_id = ?`).bind(tid));
  }
  stmts.push(
    db.prepare(`DELETE FROM menus WHERE id = ? OR short_code = ?`).bind(menuId, menuId)
  );
  await db.batch(stmts);
}

export async function d1GetAllTemplateSettings(): Promise<Record<string, any>> {
  const db = await ensureD1Schema();
  if (!db) return {};
  const res = await db
    .prepare(`SELECT * FROM template_settings`)
    .all<Record<string, unknown>>();
  const map: Record<string, any> = {};
  for (const row of res.results || []) {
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

export async function d1SaveTemplateSettings(
  templateId: string,
  payload: any
): Promise<any> {
  const db = await ensureD1Schema();
  if (!db) return payload;
  await db
    .prepare(
      `INSERT INTO template_settings (template_id, colors, fonts, design, layout_order, backgrounds, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(template_id) DO UPDATE SET
         colors = excluded.colors,
         fonts = excluded.fonts,
         design = excluded.design,
         layout_order = excluded.layout_order,
         backgrounds = excluded.backgrounds,
         updated_at = CURRENT_TIMESTAMP`
    )
    .bind(
      templateId,
      JSON.stringify(payload.colors),
      JSON.stringify(payload.fonts),
      JSON.stringify(payload.design),
      JSON.stringify(payload.layout_order),
      JSON.stringify(payload.backgrounds)
    )
    .run();
  return payload;
}

export async function d1DeleteImage(publicId: string): Promise<boolean> {
  const db = await ensureD1Schema();
  if (!db) return false;
  const res = await db
    .prepare(`DELETE FROM images WHERE public_id = ?`)
    .bind(publicId)
    .run();
  return Number(res.meta?.changes || 0) > 0;
}

export async function d1GetOwnerAdmin(): Promise<{
  id: string;
  email: string;
  name: string;
  role: 'owner' | 'admin';
  passwordHash: string;
} | null> {
  const db = await ensureD1Schema();
  if (!db) return null;
  const userRow = await db
    .prepare(
      `SELECT id, email, name, role, password_hash FROM users WHERE role = 'owner' LIMIT 1`
    )
    .first<{
      id?: string;
      email?: string;
      name?: string;
      role?: string;
      password_hash?: string;
    }>();
  const row =
    userRow ||
    (await db
      .prepare(
        `SELECT id, email, name, role, password_hash FROM admins WHERE role = 'owner' LIMIT 1`
      )
      .first<{
        id?: string;
        email?: string;
        name?: string;
        role?: string;
        password_hash?: string;
      }>());
  if (!row) return null;
  return {
    id: String(row.id || 'owner'),
    email: String(row.email || ''),
    name: String(row.name || 'Admin'),
    role: row.role === 'admin' ? 'admin' : 'owner',
    passwordHash: String(row.password_hash || ''),
  };
}

export async function d1CountUsers(): Promise<number> {
  const db = await ensureD1Schema();
  if (!db) return 0;
  const row = await db
    .prepare(`SELECT COUNT(*) AS cnt FROM users`)
    .first<{ cnt?: number }>();
  return Number(row?.cnt || 0);
}

export async function d1UpsertOwnerAdmin(params: {
  email: string;
  name: string;
  passwordHash: string;
}): Promise<void> {
  const db = await ensureD1Schema();
  if (!db) return;
  const normalizedEmail = params.email.trim().toLowerCase();
  const safeName = params.name.trim() || 'Admin';

  const existingOwnerUser = await db
    .prepare(`SELECT id, email, password_hash FROM users WHERE role = 'owner' LIMIT 1`)
    .first<{ id?: string; email?: string; password_hash?: string }>();
  const existingOwnerAdmin = await db
    .prepare(`SELECT id, email, password_hash FROM admins WHERE role = 'owner' LIMIT 1`)
    .first<{ id?: string; email?: string; password_hash?: string }>();

  const statements: D1PreparedStatement[] = [];

  if (existingOwnerUser?.id) {
    // Replace owner email in place so the old email stops working immediately
    statements.push(
      db
        .prepare(`DELETE FROM users WHERE lower(email) = ? AND id != ?`)
        .bind(normalizedEmail, existingOwnerUser.id)
    );
    statements.push(
      db
        .prepare(
          `UPDATE users
           SET email = ?,
               name = ?,
               role = 'owner',
               password_hash = CASE WHEN ? != '' THEN ? ELSE password_hash END,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`
        )
        .bind(
          normalizedEmail,
          safeName,
          params.passwordHash,
          params.passwordHash,
          existingOwnerUser.id
        )
    );
  } else {
    statements.push(
      db
        .prepare(`UPDATE users SET role = 'admin', updated_at = CURRENT_TIMESTAMP WHERE lower(email) != ?`)
        .bind(normalizedEmail)
    );
    statements.push(
      db
        .prepare(
          `INSERT INTO users (id, email, name, role, password_hash, updated_at)
           VALUES (?, ?, ?, 'owner', ?, CURRENT_TIMESTAMP)
           ON CONFLICT(email) DO UPDATE SET
             name = excluded.name,
             role = 'owner',
             password_hash = CASE WHEN excluded.password_hash != '' THEN excluded.password_hash ELSE users.password_hash END,
             updated_at = CURRENT_TIMESTAMP`
        )
        .bind('owner-admin', normalizedEmail, safeName, params.passwordHash)
    );
  }

  if (existingOwnerAdmin?.id) {
    statements.push(
      db
        .prepare(`DELETE FROM admins WHERE lower(email) = ? AND id != ?`)
        .bind(normalizedEmail, existingOwnerAdmin.id)
    );
    statements.push(
      db
        .prepare(
          `UPDATE admins
           SET email = ?,
               name = ?,
               role = 'owner',
               password_hash = CASE WHEN ? != '' THEN ? ELSE password_hash END,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`
        )
        .bind(
          normalizedEmail,
          safeName,
          params.passwordHash,
          params.passwordHash,
          existingOwnerAdmin.id
        )
    );
  } else {
    statements.push(
      db
        .prepare(`UPDATE admins SET role = 'admin', updated_at = CURRENT_TIMESTAMP WHERE lower(email) != ?`)
        .bind(normalizedEmail)
    );
    statements.push(
      db
        .prepare(
          `INSERT INTO admins (id, email, name, role, password_hash, updated_at)
           VALUES (?, ?, ?, 'owner', ?, CURRENT_TIMESTAMP)
           ON CONFLICT(email) DO UPDATE SET
             name = excluded.name,
             role = 'owner',
             password_hash = CASE WHEN excluded.password_hash != '' THEN excluded.password_hash ELSE admins.password_hash END,
             updated_at = CURRENT_TIMESTAMP`
        )
        .bind('owner-admin', normalizedEmail, safeName, params.passwordHash)
    );
  }

  await db.batch(statements);
}

export async function d1CreateOrder(order: any): Promise<any> {
  const db = await ensureD1Schema();
  if (!db) return order;
  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO orders (
          id, order_number, menu_id, short_code, restaurant_name,
          branch_id, branch_name, delivery_zone_id, delivery_zone_name,
          discount_code_id, discount_code, discount_amount,
          customer_name, customer_phone, secondary_phone, whatsapp_number, landline,
          customer_address, customer_latitude, customer_longitude, customer_maps_url,
          order_type, payment_method, notes, subtotal, delivery_fee, total,
          status, items_json, whatsapp_url, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        order.id,
        order.orderNumber,
        order.menuId,
        order.shortCode,
        order.restaurantName,
        order.branchId || '',
        order.branchName || '',
        order.deliveryZoneId || '',
        order.deliveryZoneName || '',
        order.discountCodeId || '',
        order.discountCode || '',
        Number(order.discountAmount || 0),
        order.customerName,
        order.customerPhone,
        order.secondaryPhone || '',
        order.whatsappNumber || '',
        order.landline || '',
        order.customerAddress,
        order.customerLatitude ?? null,
        order.customerLongitude ?? null,
        order.customerMapsUrl || '',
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
        order.updatedAt
      ),
  ];
  for (let i = 0; i < (order.items || []).length; i++) {
    const it = order.items[i];
    statements.push(
      db
        .prepare(
          `INSERT INTO order_items (id, order_id, item_id, size_id, size_name, name_ar, name_en, quantity, unit_price, notes, line_total)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          `${order.id}::${i + 1}`,
          order.id,
          it.itemId || '',
          it.sizeId || '',
          it.sizeName || '',
          it.nameAr || '',
          it.nameEn || '',
          Number(it.quantity || 1),
          Number(it.unitPrice || 0),
          it.notes || '',
          Number(it.lineTotal || 0)
        )
    );
  }
  await db.batch(statements);

  if (order.discountCodeId) {
    try {
      const incRes = await db
        .prepare(
          `UPDATE discount_codes
           SET used_count = used_count + 1,
               updated_at = ?
           WHERE id = ?
             AND is_active = 1
             AND (usage_limit IS NULL OR used_count < usage_limit)`
        )
        .bind(new Date().toISOString(), order.discountCodeId)
        .run();

      if (Number(incRes.meta?.changes || 0) === 0) {
        await db.batch([
          db.prepare(`DELETE FROM order_items WHERE order_id = ?`).bind(order.id),
          db.prepare(`DELETE FROM orders WHERE id = ?`).bind(order.id),
        ]);
        const err = new Error('تم استنفاد الحد الأقصى لاستخدام كود الخصم أو لم يعد صالحاً');
        (err as Error & { statusCode?: number }).statusCode = 400;
        throw err;
      }
    } catch (err) {
      if ((err as Error & { statusCode?: number })?.statusCode !== 400) {
        await db
          .batch([
            db.prepare(`DELETE FROM order_items WHERE order_id = ?`).bind(order.id),
            db.prepare(`DELETE FROM orders WHERE id = ?`).bind(order.id),
          ])
          .catch(() => {});
      }
      throw err;
    }
  }

  return order;
}

export async function d1ListOrders(): Promise<any[]> {
  const db = await ensureD1Schema();
  if (!db) return [];
  const res = await db
    .prepare(`SELECT * FROM orders ORDER BY created_at DESC LIMIT 300`)
    .all<Record<string, unknown>>();
  return (res.results || []).map((row) => {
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
      branchId: String(row.branch_id || ''),
      branchName: String(row.branch_name || ''),
      deliveryZoneId: String(row.delivery_zone_id || ''),
      deliveryZoneName: String(row.delivery_zone_name || ''),
      discountCodeId: String(row.discount_code_id || ''),
      discountCode: String(row.discount_code || ''),
      discountAmount: Number(row.discount_amount || 0),
      customerName: String(row.customer_name || ''),
      customerPhone: String(row.customer_phone || ''),
      secondaryPhone: String(row.secondary_phone || ''),
      whatsappNumber: String(row.whatsapp_number || ''),
      landline: String(row.landline || ''),
      customerAddress: String(row.customer_address || ''),
      customerLatitude:
        row.customer_latitude !== null &&
        row.customer_latitude !== undefined &&
        row.customer_latitude !== ''
          ? Number(row.customer_latitude)
          : null,
      customerLongitude:
        row.customer_longitude !== null &&
        row.customer_longitude !== undefined &&
        row.customer_longitude !== ''
          ? Number(row.customer_longitude)
          : null,
      customerMapsUrl: String(row.customer_maps_url || ''),
      orderType: row.order_type === 'pickup' ? 'pickup' : 'delivery',
      paymentMethod:
        row.payment_method === 'vodafone_cash' ||
        row.payment_method === 'instapay'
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

export async function d1UpdateOrderStatus(
  orderId: string,
  status: string
): Promise<boolean> {
  const db = await ensureD1Schema();
  if (!db) return false;
  const res = await db
    .prepare(
      `UPDATE orders SET status = ?, updated_at = ? WHERE id = ? OR order_number = ?`
    )
    .bind(status, new Date().toISOString(), orderId, orderId)
    .run();
  return Number(res.meta?.changes || 0) > 0;
}

function mapD1BranchRow(row: Record<string, unknown>) {
  return {
    id: String(row.id || ''),
    name: String(row.name || row.name_ar || row.name_en || ''),
    address: String(row.address || row.address_ar || row.address_en || ''),
    phone: String(row.phone || ''),
    googleMapsUrl: String(row.google_maps_url || ''),
    latitude:
      row.latitude !== null && row.latitude !== undefined && row.latitude !== ''
        ? Number(row.latitude)
        : null,
    longitude:
      row.longitude !== null && row.longitude !== undefined && row.longitude !== ''
        ? Number(row.longitude)
        : null,
    isActive: Number(row.is_active ?? 1) !== 0,
    sortOrder: Number(row.sort_order || 0),
    zonesCount: row.zones_count !== undefined ? Number(row.zones_count || 0) : undefined,
    ordersCount: row.orders_count !== undefined ? Number(row.orders_count || 0) : undefined,
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

function mapD1ZoneRow(row: Record<string, unknown>) {
  return {
    id: String(row.id || ''),
    branchId: String(row.branch_id || ''),
    name: String(row.name || ''),
    deliveryFee: Math.max(0, Number(row.delivery_fee || 0)),
    estimatedMinutes: Math.max(0, Math.round(Number(row.estimated_minutes || 0))),
    isActive: Number(row.is_active ?? 1) !== 0,
    sortOrder: Number(row.sort_order || 0),
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

export async function d1GetPublicDeliveryOptions(): Promise<{
  branches: ReturnType<typeof mapD1BranchRow>[];
  zones: ReturnType<typeof mapD1ZoneRow>[];
}> {
  const db = await ensureD1Schema();
  if (!db) return { branches: [], zones: [] };
  const [brRes, znRes] = await Promise.all([
    db
      .prepare(
        `SELECT * FROM branches
         WHERE (menu_id IS NULL OR menu_id = '') AND is_active = 1
         ORDER BY sort_order ASC, created_at ASC`
      )
      .all<Record<string, unknown>>(),
    db
      .prepare(
        `SELECT dz.* FROM delivery_zones dz
         INNER JOIN branches b ON b.id = dz.branch_id
         WHERE (b.menu_id IS NULL OR b.menu_id = '')
           AND b.is_active = 1
           AND dz.is_active = 1
         ORDER BY dz.sort_order ASC, dz.created_at ASC`
      )
      .all<Record<string, unknown>>(),
  ]);
  return {
    branches: (brRes.results || []).map(mapD1BranchRow),
    zones: (znRes.results || []).map(mapD1ZoneRow),
  };
}

export async function d1ListBranches(): Promise<ReturnType<typeof mapD1BranchRow>[]> {
  const db = await ensureD1Schema();
  if (!db) return [];
  const res = await db
    .prepare(
      `SELECT b.*,
        (SELECT COUNT(*) FROM delivery_zones dz WHERE dz.branch_id = b.id) AS zones_count,
        (SELECT COUNT(*) FROM orders o WHERE o.branch_id = b.id) AS orders_count
       FROM branches b
       WHERE (b.menu_id IS NULL OR b.menu_id = '')
       ORDER BY b.sort_order ASC, b.created_at ASC`
    )
    .all<Record<string, unknown>>();
  return (res.results || []).map(mapD1BranchRow);
}

export async function d1CreateBranch(input: {
  name: string;
  address: string;
  phone: string;
  googleMapsUrl?: string;
  latitude: number | null;
  longitude: number | null;
  isActive: boolean;
  sortOrder: number;
}) {
  const db = await ensureD1Schema();
  if (!db) throw new Error('Database not configured');
  const now = new Date().toISOString();
  const id = `br-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
  await db
    .prepare(
      `INSERT INTO branches (
        id, menu_id, name, name_ar, name_en, address, address_ar, address_en,
        phone, google_maps_url, latitude, longitude, is_active, sort_order, created_at, updated_at
      ) VALUES (?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      id,
      input.name,
      input.name,
      input.name,
      input.address,
      input.address,
      input.address,
      input.phone,
      input.googleMapsUrl || '',
      input.latitude,
      input.longitude,
      input.isActive ? 1 : 0,
      input.sortOrder,
      now,
      now
    )
    .run();
  const created = await db
    .prepare(`SELECT b.*, 0 AS zones_count, 0 AS orders_count FROM branches b WHERE b.id = ? LIMIT 1`)
    .bind(id)
    .first<Record<string, unknown>>();
  return created ? mapD1BranchRow(created) : null;
}

export async function d1UpdateBranch(
  id: string,
  input: {
    name: string;
    address: string;
    phone: string;
    googleMapsUrl?: string;
    latitude: number | null;
    longitude: number | null;
    isActive: boolean;
    sortOrder: number;
  }
) {
  const db = await ensureD1Schema();
  if (!db) throw new Error('Database not configured');
  const existing = await db
    .prepare(`SELECT id FROM branches WHERE id = ? AND (menu_id IS NULL OR menu_id = '') LIMIT 1`)
    .bind(id)
    .first<{ id?: string }>();
  if (!existing?.id) return null;
  const now = new Date().toISOString();
  await db
    .prepare(
      `UPDATE branches
       SET name = ?, name_ar = ?, name_en = ?, address = ?, address_ar = ?, address_en = ?,
           phone = ?, google_maps_url = ?, latitude = ?, longitude = ?, is_active = ?, sort_order = ?, updated_at = ?
       WHERE id = ?`
    )
    .bind(
      input.name,
      input.name,
      input.name,
      input.address,
      input.address,
      input.address,
      input.phone,
      input.googleMapsUrl || '',
      input.latitude,
      input.longitude,
      input.isActive ? 1 : 0,
      input.sortOrder,
      now,
      id
    )
    .run();
  const updated = await db
    .prepare(
      `SELECT b.*,
        (SELECT COUNT(*) FROM delivery_zones dz WHERE dz.branch_id = b.id) AS zones_count,
        (SELECT COUNT(*) FROM orders o WHERE o.branch_id = b.id) AS orders_count
       FROM branches b WHERE b.id = ? LIMIT 1`
    )
    .bind(id)
    .first<Record<string, unknown>>();
  return updated ? mapD1BranchRow(updated) : null;
}

export async function d1ToggleBranch(id: string, isActive?: boolean) {
  const db = await ensureD1Schema();
  if (!db) throw new Error('Database not configured');
  const existing = await db
    .prepare(`SELECT id, is_active FROM branches WHERE id = ? AND (menu_id IS NULL OR menu_id = '') LIMIT 1`)
    .bind(id)
    .first<{ id?: string; is_active?: number }>();
  if (!existing?.id) return null;
  const nextActive =
    typeof isActive === 'boolean'
      ? isActive
        ? 1
        : 0
      : Number(existing.is_active ?? 1) === 1
      ? 0
      : 1;
  await db
    .prepare(`UPDATE branches SET is_active = ?, updated_at = ? WHERE id = ?`)
    .bind(nextActive, new Date().toISOString(), id)
    .run();
  const updated = await db
    .prepare(
      `SELECT b.*,
        (SELECT COUNT(*) FROM delivery_zones dz WHERE dz.branch_id = b.id) AS zones_count,
        (SELECT COUNT(*) FROM orders o WHERE o.branch_id = b.id) AS orders_count
       FROM branches b WHERE b.id = ? LIMIT 1`
    )
    .bind(id)
    .first<Record<string, unknown>>();
  return updated ? mapD1BranchRow(updated) : null;
}

export async function d1DeleteBranch(id: string): Promise<{
  ok: boolean;
  notFound?: boolean;
  blocked?: boolean;
  zonesCount?: number;
  ordersCount?: number;
}> {
  const db = await ensureD1Schema();
  if (!db) throw new Error('Database not configured');
  const existing = await db
    .prepare(`SELECT id FROM branches WHERE id = ? AND (menu_id IS NULL OR menu_id = '') LIMIT 1`)
    .bind(id)
    .first<{ id?: string }>();
  if (!existing?.id) return { ok: false, notFound: true };
  const zonesRow = await db
    .prepare(`SELECT COUNT(*) AS cnt FROM delivery_zones WHERE branch_id = ?`)
    .bind(id)
    .first<{ cnt?: number }>();
  const ordersRow = await db
    .prepare(`SELECT COUNT(*) AS cnt FROM orders WHERE branch_id = ?`)
    .bind(id)
    .first<{ cnt?: number }>();
  const zonesCount = Number(zonesRow?.cnt || 0);
  const ordersCount = Number(ordersRow?.cnt || 0);
  if (zonesCount > 0 || ordersCount > 0) {
    return { ok: false, blocked: true, zonesCount, ordersCount };
  }
  await db.prepare(`DELETE FROM branches WHERE id = ?`).bind(id).run();
  return { ok: true };
}

export async function d1ListDeliveryZones(branchId?: string) {
  const db = await ensureD1Schema();
  if (!db) return [];
  const res = branchId
    ? await db
        .prepare(`SELECT * FROM delivery_zones WHERE branch_id = ? ORDER BY sort_order ASC, created_at ASC`)
        .bind(branchId)
        .all<Record<string, unknown>>()
    : await db
        .prepare(`SELECT * FROM delivery_zones ORDER BY sort_order ASC, created_at ASC`)
        .all<Record<string, unknown>>();
  return (res.results || []).map(mapD1ZoneRow);
}

export async function d1CreateDeliveryZone(input: {
  branchId: string;
  name: string;
  deliveryFee: number;
  estimatedMinutes: number;
  isActive: boolean;
  sortOrder: number;
}) {
  const db = await ensureD1Schema();
  if (!db) throw new Error('Database not configured');
  const branchExists = await db
    .prepare(`SELECT id FROM branches WHERE id = ? AND (menu_id IS NULL OR menu_id = '') LIMIT 1`)
    .bind(input.branchId)
    .first<{ id?: string }>();
  if (!branchExists?.id) return { error: 'الفرع المختار غير موجود' as const };
  const now = new Date().toISOString();
  const id = `zone-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
  await db
    .prepare(
      `INSERT INTO delivery_zones (
        id, branch_id, name, delivery_fee, estimated_minutes, is_active, sort_order, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      id,
      input.branchId,
      input.name,
      input.deliveryFee,
      input.estimatedMinutes,
      input.isActive ? 1 : 0,
      input.sortOrder,
      now,
      now
    )
    .run();
  const created = await db
    .prepare(`SELECT * FROM delivery_zones WHERE id = ? LIMIT 1`)
    .bind(id)
    .first<Record<string, unknown>>();
  return { zone: created ? mapD1ZoneRow(created) : null };
}

export async function d1UpdateDeliveryZone(
  id: string,
  input: {
    branchId: string;
    name: string;
    deliveryFee: number;
    estimatedMinutes: number;
    isActive: boolean;
    sortOrder: number;
  }
) {
  const db = await ensureD1Schema();
  if (!db) throw new Error('Database not configured');
  const existing = await db
    .prepare(`SELECT id FROM delivery_zones WHERE id = ? LIMIT 1`)
    .bind(id)
    .first<{ id?: string }>();
  if (!existing?.id) return { notFound: true as const };
  const branchExists = await db
    .prepare(`SELECT id FROM branches WHERE id = ? AND (menu_id IS NULL OR menu_id = '') LIMIT 1`)
    .bind(input.branchId)
    .first<{ id?: string }>();
  if (!branchExists?.id) return { error: 'الفرع المختار غير موجود' as const };
  await db
    .prepare(
      `UPDATE delivery_zones
       SET branch_id = ?, name = ?, delivery_fee = ?, estimated_minutes = ?,
           is_active = ?, sort_order = ?, updated_at = ?
       WHERE id = ?`
    )
    .bind(
      input.branchId,
      input.name,
      input.deliveryFee,
      input.estimatedMinutes,
      input.isActive ? 1 : 0,
      input.sortOrder,
      new Date().toISOString(),
      id
    )
    .run();
  const updated = await db
    .prepare(`SELECT * FROM delivery_zones WHERE id = ? LIMIT 1`)
    .bind(id)
    .first<Record<string, unknown>>();
  return { zone: updated ? mapD1ZoneRow(updated) : null };
}

export async function d1ToggleDeliveryZone(id: string, isActive?: boolean) {
  const db = await ensureD1Schema();
  if (!db) throw new Error('Database not configured');
  const existing = await db
    .prepare(`SELECT id, is_active FROM delivery_zones WHERE id = ? LIMIT 1`)
    .bind(id)
    .first<{ id?: string; is_active?: number }>();
  if (!existing?.id) return null;
  const nextActive =
    typeof isActive === 'boolean'
      ? isActive
        ? 1
        : 0
      : Number(existing.is_active ?? 1) === 1
      ? 0
      : 1;
  await db
    .prepare(`UPDATE delivery_zones SET is_active = ?, updated_at = ? WHERE id = ?`)
    .bind(nextActive, new Date().toISOString(), id)
    .run();
  const updated = await db
    .prepare(`SELECT * FROM delivery_zones WHERE id = ? LIMIT 1`)
    .bind(id)
    .first<Record<string, unknown>>();
  return updated ? mapD1ZoneRow(updated) : null;
}

export async function d1DeleteDeliveryZone(id: string): Promise<boolean> {
  const db = await ensureD1Schema();
  if (!db) throw new Error('Database not configured');
  const res = await db
    .prepare(`DELETE FROM delivery_zones WHERE id = ?`)
    .bind(id)
    .run();
  return Number(res.meta?.changes || 0) > 0;
}

export async function d1ResolveOrderDeliverySelection(params: {
  orderType: 'delivery' | 'pickup';
  branchId?: string;
  deliveryZoneId?: string;
}): Promise<
  | {
      ok: true;
      branchId: string;
      branchName: string;
      deliveryZoneId: string;
      deliveryZoneName: string;
      deliveryFee: number;
    }
  | { ok: false; error: string }
> {
  const db = await ensureD1Schema();
  if (!db) throw new Error('Database not configured');
  const branchId = (params.branchId || '').trim();
  const zoneId = (params.deliveryZoneId || '').trim();

  if (params.orderType === 'delivery') {
    if (!branchId || !zoneId) {
      return { ok: false, error: 'يرجى اختيار الفرع ومنطقة التوصيل أولاً' };
    }
    const branchRow = await db
      .prepare(
        `SELECT id, name, name_ar, name_en, is_active
         FROM branches
         WHERE id = ? AND (menu_id IS NULL OR menu_id = '')
         LIMIT 1`
      )
      .bind(branchId)
      .first<Record<string, unknown>>();
    if (!branchRow || Number(branchRow.is_active ?? 1) === 0) {
      return { ok: false, error: 'الفرع المختار غير متاح حالياً' };
    }
    const zoneRow = await db
      .prepare(
        `SELECT id, branch_id, name, delivery_fee, is_active
         FROM delivery_zones
         WHERE id = ?
         LIMIT 1`
      )
      .bind(zoneId)
      .first<Record<string, unknown>>();
    if (!zoneRow || Number(zoneRow.is_active ?? 1) === 0) {
      return { ok: false, error: 'منطقة التوصيل المختارة غير متاحة حالياً' };
    }
    if (String(zoneRow.branch_id || '') !== String(branchRow.id || '')) {
      return { ok: false, error: 'منطقة التوصيل المختارة لا تتبع هذا الفرع' };
    }
    return {
      ok: true,
      branchId: String(branchRow.id || ''),
      branchName: String(branchRow.name || branchRow.name_ar || branchRow.name_en || ''),
      deliveryZoneId: String(zoneRow.id || ''),
      deliveryZoneName: String(zoneRow.name || ''),
      deliveryFee: Math.max(0, Math.round(Number(zoneRow.delivery_fee || 0) * 100) / 100),
    };
  }

  if (branchId) {
    const branchRow = await db
      .prepare(
        `SELECT id, name, name_ar, name_en, is_active
         FROM branches
         WHERE id = ? AND (menu_id IS NULL OR menu_id = '')
         LIMIT 1`
      )
      .bind(branchId)
      .first<Record<string, unknown>>();
    if (branchRow && Number(branchRow.is_active ?? 1) !== 0) {
      return {
        ok: true,
        branchId: String(branchRow.id || ''),
        branchName: String(branchRow.name || branchRow.name_ar || branchRow.name_en || ''),
        deliveryZoneId: '',
        deliveryZoneName: '',
        deliveryFee: 0,
      };
    }
  }
  return {
    ok: true,
    branchId: '',
    branchName: '',
    deliveryZoneId: '',
    deliveryZoneName: '',
    deliveryFee: 0,
  };
}

function mapD1DiscountCodeRow(row: Record<string, unknown>): DiscountCodeRuleRecord & {
  status: ReturnType<typeof computeDiscountCodeStatus>;
  createdAt: string;
  updatedAt: string;
} {
  const mapped: DiscountCodeRuleRecord = {
    id: String(row.id || ''),
    code: normalizeDiscountCode(row.code),
    discountType: row.discount_type === 'fixed' ? 'fixed' : 'percent',
    discountValue: Number(row.discount_value || 0),
    minOrderAmount:
      row.min_order_amount !== null &&
      row.min_order_amount !== undefined &&
      row.min_order_amount !== ''
        ? Number(row.min_order_amount)
        : null,
    maxDiscountAmount:
      row.max_discount_amount !== null &&
      row.max_discount_amount !== undefined &&
      row.max_discount_amount !== ''
        ? Number(row.max_discount_amount)
        : null,
    usageLimit:
      row.usage_limit !== null &&
      row.usage_limit !== undefined &&
      row.usage_limit !== ''
        ? Math.round(Number(row.usage_limit))
        : null,
    usedCount: Math.max(0, Math.round(Number(row.used_count || 0))),
    startsAt:
      row.starts_at !== null && row.starts_at !== undefined && String(row.starts_at).trim() !== ''
        ? String(row.starts_at)
        : null,
    expiresAt:
      row.expires_at !== null && row.expires_at !== undefined && String(row.expires_at).trim() !== ''
        ? String(row.expires_at)
        : null,
    branchId:
      row.branch_id !== null && row.branch_id !== undefined && String(row.branch_id).trim() !== ''
        ? String(row.branch_id)
        : null,
    isActive: Number(row.is_active ?? 1) !== 0,
  };
  return {
    ...mapped,
    status: computeDiscountCodeStatus(mapped),
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

export async function d1ListDiscountCodes() {
  const db = await ensureD1Schema();
  if (!db) return [];
  const res = await db
    .prepare(`SELECT * FROM discount_codes ORDER BY created_at DESC`)
    .all<Record<string, unknown>>();
  return (res.results || []).map(mapD1DiscountCodeRow);
}

export async function d1GetDiscountCodeByCode(rawCode: string) {
  const db = await ensureD1Schema();
  if (!db) return null;
  const code = normalizeDiscountCode(rawCode);
  if (!code) return null;
  const row = await db
    .prepare(`SELECT * FROM discount_codes WHERE upper(code) = ? LIMIT 1`)
    .bind(code)
    .first<Record<string, unknown>>();
  return row ? mapD1DiscountCodeRow(row) : null;
}

export async function d1CreateDiscountCode(input: {
  code: string;
  discountType: 'percent' | 'fixed';
  discountValue: number;
  minOrderAmount: number | null;
  maxDiscountAmount: number | null;
  usageLimit: number | null;
  startsAt: string | null;
  expiresAt: string | null;
  branchId: string | null;
  isActive: boolean;
}) {
  const db = await ensureD1Schema();
  if (!db) throw new Error('Database not configured');

  const cleanCode = normalizeDiscountCode(input.code);
  const duplicate = await db
    .prepare(`SELECT id FROM discount_codes WHERE upper(code) = ? LIMIT 1`)
    .bind(cleanCode)
    .first<{ id?: string }>();
  if (duplicate?.id) {
    return {
      duplicate: true as const,
      error: `كود الخصم "${cleanCode}" موجود بالفعل، يرجى اختيار كود آخر` as const,
    };
  }

  if (input.branchId) {
    const br = await db
      .prepare(`SELECT id FROM branches WHERE id = ? AND (menu_id IS NULL OR menu_id = '') LIMIT 1`)
      .bind(input.branchId)
      .first<{ id?: string }>();
    if (!br?.id) {
      return { error: 'الفرع المختار غير موجود' as const };
    }
  }

  const now = new Date().toISOString();
  const id = `dc-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
  await db
    .prepare(
      `INSERT INTO discount_codes (
        id, code, discount_type, discount_value, min_order_amount,
        max_discount_amount, usage_limit, used_count,
        starts_at, expires_at, branch_id, is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      id,
      cleanCode,
      input.discountType,
      input.discountValue,
      input.minOrderAmount,
      input.maxDiscountAmount,
      input.usageLimit,
      input.startsAt,
      input.expiresAt,
      input.branchId,
      input.isActive ? 1 : 0,
      now,
      now
    )
    .run();

  const created = await db
    .prepare(`SELECT * FROM discount_codes WHERE id = ? LIMIT 1`)
    .bind(id)
    .first<Record<string, unknown>>();
  return { discountCode: created ? mapD1DiscountCodeRow(created) : null };
}

export async function d1UpdateDiscountCode(
  id: string,
  input: {
    code: string;
    discountType: 'percent' | 'fixed';
    discountValue: number;
    minOrderAmount: number | null;
    maxDiscountAmount: number | null;
    usageLimit: number | null;
    startsAt: string | null;
    expiresAt: string | null;
    branchId: string | null;
    isActive: boolean;
  }
) {
  const db = await ensureD1Schema();
  if (!db) throw new Error('Database not configured');

  const existing = await db
    .prepare(`SELECT id FROM discount_codes WHERE id = ? LIMIT 1`)
    .bind(id)
    .first<{ id?: string }>();
  if (!existing?.id) return { notFound: true as const };

  const cleanCode = normalizeDiscountCode(input.code);
  const duplicate = await db
    .prepare(`SELECT id FROM discount_codes WHERE upper(code) = ? AND id != ? LIMIT 1`)
    .bind(cleanCode, id)
    .first<{ id?: string }>();
  if (duplicate?.id) {
    return {
      duplicate: true as const,
      error: `كود الخصم "${cleanCode}" موجود بالفعل لكود آخر` as const,
    };
  }

  if (input.branchId) {
    const br = await db
      .prepare(`SELECT id FROM branches WHERE id = ? AND (menu_id IS NULL OR menu_id = '') LIMIT 1`)
      .bind(input.branchId)
      .first<{ id?: string }>();
    if (!br?.id) {
      return { error: 'الفرع المختار غير موجود' as const };
    }
  }

  await db
    .prepare(
      `UPDATE discount_codes
       SET code = ?, discount_type = ?, discount_value = ?, min_order_amount = ?,
           max_discount_amount = ?, usage_limit = ?, starts_at = ?, expires_at = ?,
           branch_id = ?, is_active = ?, updated_at = ?
       WHERE id = ?`
    )
    .bind(
      cleanCode,
      input.discountType,
      input.discountValue,
      input.minOrderAmount,
      input.maxDiscountAmount,
      input.usageLimit,
      input.startsAt,
      input.expiresAt,
      input.branchId,
      input.isActive ? 1 : 0,
      new Date().toISOString(),
      id
    )
    .run();

  const updated = await db
    .prepare(`SELECT * FROM discount_codes WHERE id = ? LIMIT 1`)
    .bind(id)
    .first<Record<string, unknown>>();
  return { discountCode: updated ? mapD1DiscountCodeRow(updated) : null };
}

export async function d1ToggleDiscountCode(id: string, isActive?: boolean) {
  const db = await ensureD1Schema();
  if (!db) throw new Error('Database not configured');
  const existing = await db
    .prepare(`SELECT id, is_active FROM discount_codes WHERE id = ? LIMIT 1`)
    .bind(id)
    .first<{ id?: string; is_active?: number }>();
  if (!existing?.id) return null;

  const nextActive =
    typeof isActive === 'boolean'
      ? isActive
        ? 1
        : 0
      : Number(existing.is_active ?? 1) === 1
      ? 0
      : 1;

  await db
    .prepare(`UPDATE discount_codes SET is_active = ?, updated_at = ? WHERE id = ?`)
    .bind(nextActive, new Date().toISOString(), id)
    .run();

  const updated = await db
    .prepare(`SELECT * FROM discount_codes WHERE id = ? LIMIT 1`)
    .bind(id)
    .first<Record<string, unknown>>();
  return updated ? mapD1DiscountCodeRow(updated) : null;
}

export async function d1DeleteDiscountCode(id: string): Promise<boolean> {
  const db = await ensureD1Schema();
  if (!db) throw new Error('Database not configured');
  const res = await db
    .prepare(`DELETE FROM discount_codes WHERE id = ?`)
    .bind(id)
    .run();
  return Number(res.meta?.changes || 0) > 0;
}

export async function d1GetOrderedSizeIds(): Promise<string[]> {
  const db = await ensureD1Schema();
  if (!db) return [];
  const res = await db
    .prepare(`SELECT DISTINCT size_id FROM order_items WHERE size_id IS NOT NULL AND size_id != ''`)
    .all<{ size_id?: string }>();
  return (res.results || [])
    .map((r) => String(r.size_id || '').trim())
    .filter(Boolean);
}

export interface AuthoritativeOrderItemInput {
  itemId: string;
  sizeId?: string;
  quantity: number;
  notes?: string;
}

export interface AuthoritativeOrderItemResult {
  itemId: string;
  sizeId: string;
  sizeName: string;
  nameAr: string;
  nameEn: string;
  quantity: number;
  unitPrice: number;
  notes: string;
  lineTotal: number;
}

/**
 * Strictly resolves order item prices, names, and selected sizes from D1 (`products` + `product_sizes`).
 * Never trusts client-supplied unit prices or size names.
 */
export async function d1ResolveOrderItemsPricing(params: {
  menuId: string;
  shortCode: string;
  rawItems: AuthoritativeOrderItemInput[];
}): Promise<
  | { ok: true; items: AuthoritativeOrderItemResult[] }
  | { ok: false; error: string }
> {
  const db = await ensureD1Schema();
  if (!db) {
    return { ok: false, error: 'قاعدة البيانات غير متاحة حالياً' };
  }

  // Resolve real menu ID in DB (supports shortCode or id)
  const menuRow = await db
    .prepare(
      `SELECT id FROM menus WHERE (id = ? OR short_code = ?) AND deleted_at IS NULL LIMIT 1`
    )
    .bind(params.menuId, params.shortCode)
    .first<{ id?: string }>();

  if (!menuRow?.id) {
    return { ok: false, error: 'المنيو غير موجود أو تم إيقافه' };
  }
  const realMenuId = String(menuRow.id);

  const resolved: AuthoritativeOrderItemResult[] = [];

  for (const raw of params.rawItems) {
    const rawItemId = String(raw.itemId || '').trim();
    const rawSizeId = String(raw.sizeId || '').trim();
    const qtyNum = Number(raw.quantity);
    if (!rawItemId) {
      return { ok: false, error: 'يوجد صنف غير معروف في السلة' };
    }
    if (!Number.isFinite(qtyNum) || qtyNum < 1 || qtyNum > 99) {
      return { ok: false, error: 'كمية الصنف يجب أن تكون بين 1 و 99' };
    }
    const qty = Math.round(qtyNum);

    const dbProdId = `${realMenuId}::${rawItemId}`;
    const prod = await db
      .prepare(
        `SELECT id, name_ar, name_en, price, is_available, has_sizes
         FROM products
         WHERE menu_id = ? AND (id = ? OR id = ?)
         LIMIT 1`
      )
      .bind(realMenuId, dbProdId, rawItemId)
      .first<{
        id: string;
        name_ar?: string;
        name_en?: string;
        price?: number;
        is_available?: number;
        has_sizes?: number;
      }>();

    if (!prod?.id) {
      return {
        ok: false,
        error: 'أحد الأصناف في السلة لم يعد متاحاً — يرجى تحديث المنيو والمحاولة مرة أخرى',
      };
    }

    if (Number(prod.is_available ?? 1) === 0) {
      const label = prod.name_ar || prod.name_en || rawItemId;
      return { ok: false, error: `الصنف "${label}" غير متاح حالياً` };
    }

    const nameAr = String(prod.name_ar || '');
    const nameEn = String(prod.name_en || '');
    const displayLabel = nameAr || nameEn || rawItemId;
    const hasSizes = Number(prod.has_sizes ?? 0) === 1;
    const cleanNotes =
      typeof raw.notes === 'string' ? raw.notes.trim().slice(0, 200) : '';

    if (hasSizes) {
      const activeSizesRes = await db
        .prepare(
          `SELECT id, name, price, is_active
           FROM product_sizes
           WHERE product_id = ? AND is_active = 1`
        )
        .bind(prod.id)
        .all<{ id: string; name?: string; price?: number; is_active?: number }>();
      const activeSizes = activeSizesRes.results || [];

      if (activeSizes.length > 0) {
        if (!rawSizeId) {
          return {
            ok: false,
            error: `يرجى اختيار حجم الصنف "${displayLabel}" قبل إتمام الطلب`,
          };
        }
        const matchedSize = activeSizes.find(
          (s) => String(s.id) === rawSizeId
        );
        if (!matchedSize) {
          return {
            ok: false,
            error: `الحجم المختار للصنف "${displayLabel}" غير متاح أو غير صحيح`,
          };
        }
        const unitPrice = Math.round(Math.max(0, Number(matchedSize.price || 0)) * 100) / 100;
        if (unitPrice <= 0) {
          return {
            ok: false,
            error: `سعر الحجم المختار للصنف "${displayLabel}" غير صالح`,
          };
        }
        resolved.push({
          itemId: rawItemId,
          sizeId: String(matchedSize.id),
          sizeName: String(matchedSize.name || '').trim(),
          nameAr,
          nameEn,
          quantity: qty,
          unitPrice,
          notes: cleanNotes,
          lineTotal: Math.round(qty * unitPrice * 100) / 100,
        });
        continue;
      }
    }

    // No active sizes enabled — use base product price strictly from DB
    const basePrice = Math.round(Math.max(0, Number(prod.price || 0)) * 100) / 100;
    resolved.push({
      itemId: rawItemId,
      sizeId: '',
      sizeName: '',
      nameAr,
      nameEn,
      quantity: qty,
      unitPrice: basePrice,
      notes: cleanNotes,
      lineTotal: Math.round(qty * basePrice * 100) / 100,
    });
  }

  return { ok: true, items: resolved };
}




// Native Cloudflare Pages Function for /api/*
// Runs directly on Cloudflare Workers runtime using bindings:
//   - env.DB     (Cloudflare D1 database)
//   - env.BUCKET (Cloudflare R2 bucket)
//   - env.ADMIN_EMAIL / env.ADMIN_PASSWORD (auto-seeds admin if missing & syncs on env change)
//   - env.SESSION_SECRET (optional; falls back to secret stored in D1 `admin_credentials`)

import {
  getD1Database,
  setCloudflareEnv,
  setD1Database,
  type CloudflareEnv as ServerCloudflareEnv,
  type D1Database as ServerD1Database,
} from '../../server/d1';
import {
  getR2Bucket,
  setR2Bucket,
  type R2Bucket as ServerR2Bucket,
} from '../../server/r2';
import {
  buildOrderWhatsAppMessage,
  computeDiscountCodeStatus,
  computeOrderTotals,
  evaluateDiscountCode,
  extractCoordsFromGoogleMapsUrl,
  normalizeDiscountCode,
  roundOrderAmount,
  validateDiscountCodePayload,
  validateEgyptCustomerCoordinates,
  validateEgyptianLandline,
  validateEgyptianMobile,
  validateGoogleMapsUrl,
  validateProductSizesPayload,
  type DiscountCodeRuleRecord,
} from '../../server/validation';

interface D1Meta {
  changes?: number;
  last_row_id?: number;
  duration?: number;
}

interface D1Result<T = Record<string, unknown>> {
  results?: T[];
  success?: boolean;
  meta?: D1Meta;
}

interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  run<T = Record<string, unknown>>(): Promise<D1Result<T>>;
}

interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = Record<string, unknown>>(
    statements: D1PreparedStatement[]
  ): Promise<D1Result<T>[]>;
}

interface R2HTTPMetadata {
  contentType?: string;
  cacheControl?: string;
}

interface R2ObjectBody {
  key: string;
  size: number;
  httpMetadata?: R2HTTPMetadata;
  arrayBuffer(): Promise<ArrayBuffer>;
}

interface R2Bucket {
  put(
    key: string,
    value: ArrayBuffer | ArrayBufferView | Uint8Array | string | ReadableStream | Blob | null,
    options?: { httpMetadata?: R2HTTPMetadata; customMetadata?: Record<string, string> }
  ): Promise<unknown>;
  get(key: string): Promise<R2ObjectBody | null>;
  delete(keys: string | string[]): Promise<void>;
}

interface CloudflareEnv {
  DB?: D1Database;
  BUCKET?: R2Bucket;
  ADMIN_EMAIL?: string;
  ADMIN_PASSWORD?: string;
  OWNER_EMAIL?: string;
  OWNER_PASSWORD?: string;
  SESSION_SECRET?: string;
}

interface PagesEventContext {
  request: Request;
  env: CloudflareEnv;
  params: { path?: string | string[] };
}

const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SESSION_COOKIE_NAME = 'mm_admin_session';
const PBKDF2_ITERATIONS = 100_000;
const ALLOWED_FOLDERS = new Set(['uploads', 'avatars', 'products']);
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_VIDEO_BYTES = 25 * 1024 * 1024;

const ALLOWED_MIME_EXT = new Map<string, string>([
  ['image/jpeg', 'jpg'],
  ['image/jpg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
  ['image/gif', 'gif'],
  ['image/avif', 'avif'],
  ['video/mp4', 'mp4'],
  ['video/webm', 'webm'],
  ['video/quicktime', 'mov'],
]);

const EXT_TO_MIME = new Map<string, string>([
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['png', 'image/png'],
  ['webp', 'image/webp'],
  ['gif', 'image/gif'],
  ['avif', 'image/avif'],
  ['mp4', 'video/mp4'],
  ['webm', 'video/webm'],
  ['mov', 'video/quicktime'],
]);

const D1_SCHEMA_STATEMENTS = [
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
    name TEXT NOT NULL,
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

const D1_INDEX_STATEMENTS = [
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

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
  Pragma: 'no-cache',
  Expires: '0',
};

function jsonResponse(
  data: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...extraHeaders,
    },
  });
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const clean = hex.trim();
  const len = Math.floor(clean.length / 2);
  const buffer = new ArrayBuffer(len);
  const out = new Uint8Array(buffer);
  for (let i = 0; i < len; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlDecode(input: string): Uint8Array {
  const pad = input.length % 4 === 0 ? '' : '='.repeat(4 - (input.length % 4));
  const b64 = input.replace(/-/g, '+').replace(/_/g, '/') + pad;
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    key,
    256
  );
  return `pbkdf2$${bytesToHex(salt)}$${bytesToHex(new Uint8Array(bits))}`;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  if (!stored) return false;
  if (!stored.startsWith('pbkdf2$')) return false;
  const parts = stored.split('$');
  if (parts.length !== 3) return false;
  const [, saltHex, hashHex] = parts;
  if (!saltHex || !hashHex) return false;
  try {
    const salt = hexToBytes(saltHex);
    const expected = hexToBytes(hashHex);
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, [
      'deriveBits',
    ]);
    const bits = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt,
        iterations: PBKDF2_ITERATIONS,
        hash: 'SHA-256',
      },
      key,
      expected.length * 8
    );
    return timingSafeEqualBytes(new Uint8Array(bits), expected);
  } catch {
    return false;
  }
}

async function hmacSha256Base64Url(secret: string, data: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(data));
  return base64UrlEncode(new Uint8Array(sig));
}

function getCookieValue(request: Request, name: string): string {
  const header = request.headers.get('Cookie') || '';
  if (!header) return '';
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return '';
}

function buildSessionCookie(request: Request, token: string, maxAgeSec: number): string {
  const isHttps = new URL(request.url).protocol === 'https:';
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSec}`,
    'SameSite=Lax',
  ];
  if (isHttps) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

function getEnvSeedCredentials(env: CloudflareEnv): { email: string; password: string } {
  return {
    email: String(env.ADMIN_EMAIL || env.OWNER_EMAIL || '').trim().toLowerCase(),
    password: String(env.ADMIN_PASSWORD || env.OWNER_PASSWORD || '').trim(),
  };
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return bytesToHex(new Uint8Array(digest));
}

let schemaReadyFor: D1Database | null = null;
let schemaInitPromise: Promise<void> | null = null;

async function ensureSchemaAndSeed(env: CloudflareEnv): Promise<D1Database> {
  const db =
    env.DB ||
    (getD1Database(env as unknown as ServerCloudflareEnv) as unknown as D1Database | null);
  if (!db) {
    throw new Error('قاعدة البيانات Cloudflare D1 (الربط: DB) غير مربوطة في إعدادات Pages.');
  }

  if (schemaReadyFor !== db) {
    if (!schemaInitPromise) {
      schemaInitPromise = (async () => {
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

        const seed = getEnvSeedCredentials(env);
        if (seed.email && seed.password) {
          const existingOwner = await getOwnerAdmin(db);
          const envDigest = await sha256Hex(`${seed.email}\n${seed.password}`);
          const storedSync = await getAdminCred(db, 'env_admin_sync_hash');

          if (!existingOwner) {
            const hash = await hashPassword(seed.password);
            await db.batch([
              db
                .prepare(
                  `INSERT INTO users (id, email, name, role, password_hash, updated_at)
                   VALUES ('owner-admin', ?, 'Admin', 'owner', ?, CURRENT_TIMESTAMP)
                   ON CONFLICT(email) DO UPDATE SET
                     name = 'Admin',
                     role = 'owner',
                     password_hash = excluded.password_hash,
                     updated_at = CURRENT_TIMESTAMP`
                )
                .bind(seed.email, hash),
              db
                .prepare(
                  `INSERT INTO admins (id, email, name, role, password_hash, updated_at)
                   VALUES ('owner-admin', ?, 'Admin', 'owner', ?, CURRENT_TIMESTAMP)
                   ON CONFLICT(email) DO UPDATE SET
                     name = 'Admin',
                     role = 'owner',
                     password_hash = excluded.password_hash,
                     updated_at = CURRENT_TIMESTAMP`
                )
                .bind(seed.email, hash),
            ]);
            await setAdminCred(db, 'admin_password_hash', hash);
            await setAdminCred(db, 'env_admin_sync_hash', envDigest);
          } else if (storedSync !== envDigest) {
            const alreadyMatches =
              existingOwner.email === seed.email &&
              Boolean(existingOwner.passwordHash) &&
              (await verifyPassword(seed.password, existingOwner.passwordHash));

            if (alreadyMatches) {
              await setAdminCred(db, 'env_admin_sync_hash', envDigest);
            } else {
              const hash = await hashPassword(seed.password);
              await updateOwnerAdminInPlace(db, {
                email: seed.email,
                name: existingOwner.name || 'Admin',
                passwordHash: hash,
              });
              await setAdminCred(db, 'admin_password_hash', hash);
              await setAdminCred(db, 'env_admin_sync_hash', envDigest);
              if (storedSync) {
                await bumpSessionVersion(db);
              }
            }
          }
        }

        schemaReadyFor = db;
      })().finally(() => {
        schemaInitPromise = null;
      });
    }
    await schemaInitPromise;
  }

  return db;
}

async function getAdminCred(db: D1Database, key: string): Promise<string | null> {
  const row = await db
    .prepare(`SELECT value FROM admin_credentials WHERE key = ? LIMIT 1`)
    .bind(key)
    .first<{ value?: string | null }>();
  return row?.value !== undefined && row?.value !== null ? String(row.value) : null;
}

async function setAdminCred(db: D1Database, key: string, value: string): Promise<void> {
  await db
    .prepare(
      `INSERT INTO admin_credentials (key, value, updated_at)
       VALUES (?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`
    )
    .bind(key, value)
    .run();
}

async function getSigningSecret(db: D1Database, env: CloudflareEnv): Promise<string> {
  const envSecret = String(env.SESSION_SECRET || '').trim();
  if (envSecret) return envSecret;
  const existing = await getAdminCred(db, 'session_signing_secret');
  if (existing && existing.length >= 32) return existing;
  const generated = bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
  await setAdminCred(db, 'session_signing_secret', generated);
  return generated;
}

async function getSessionVersion(db: D1Database): Promise<number> {
  const raw = await getAdminCred(db, 'session_version');
  const parsed = Number(raw || '1');
  return Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : 1;
}

async function bumpSessionVersion(db: D1Database): Promise<number> {
  const next = (await getSessionVersion(db)) + 1;
  await setAdminCred(db, 'session_version', String(next));
  return next;
}

async function getOwnerAdmin(db: D1Database): Promise<{
  id: string;
  email: string;
  name: string;
  role: 'owner' | 'admin';
  passwordHash: string;
} | null> {
  const row =
    (await db
      .prepare(`SELECT id, email, name, role, password_hash FROM users WHERE role = 'owner' LIMIT 1`)
      .first<{
        id?: string;
        email?: string;
        name?: string;
        role?: string;
        password_hash?: string;
      }>()) ||
    (await db
      .prepare(`SELECT id, email, name, role, password_hash FROM admins WHERE role = 'owner' LIMIT 1`)
      .first<{
        id?: string;
        email?: string;
        name?: string;
        role?: string;
        password_hash?: string;
      }>());
  if (!row) return null;
  return {
    id: String(row.id || 'owner-admin'),
    email: String(row.email || '').trim().toLowerCase(),
    name: String(row.name || 'Admin'),
    role: row.role === 'admin' ? 'admin' : 'owner',
    passwordHash: String(row.password_hash || ''),
  };
}

async function updateOwnerAdminInPlace(
  db: D1Database,
  params: { email: string; name: string; passwordHash: string }
): Promise<void> {
  const normalizedEmail = params.email.trim().toLowerCase();
  const safeName = params.name.trim() || 'Admin';

  const existingUser = await db
    .prepare(`SELECT id FROM users WHERE role = 'owner' LIMIT 1`)
    .first<{ id?: string }>();
  const existingAdmin = await db
    .prepare(`SELECT id FROM admins WHERE role = 'owner' LIMIT 1`)
    .first<{ id?: string }>();

  const stmts: D1PreparedStatement[] = [];

  if (existingUser?.id) {
    stmts.push(
      db
        .prepare(`DELETE FROM users WHERE lower(email) = ? AND id != ?`)
        .bind(normalizedEmail, existingUser.id)
    );
    stmts.push(
      db
        .prepare(
          `UPDATE users
           SET email = ?, name = ?, role = 'owner',
               password_hash = CASE WHEN ? != '' THEN ? ELSE password_hash END,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`
        )
        .bind(normalizedEmail, safeName, params.passwordHash, params.passwordHash, existingUser.id)
    );
  } else {
    stmts.push(
      db
        .prepare(`INSERT INTO users (id, email, name, role, password_hash, updated_at) VALUES ('owner-admin', ?, ?, 'owner', ?, CURRENT_TIMESTAMP)`)
        .bind(normalizedEmail, safeName, params.passwordHash)
    );
  }

  if (existingAdmin?.id) {
    stmts.push(
      db
        .prepare(`DELETE FROM admins WHERE lower(email) = ? AND id != ?`)
        .bind(normalizedEmail, existingAdmin.id)
    );
    stmts.push(
      db
        .prepare(
          `UPDATE admins
           SET email = ?, name = ?, role = 'owner',
               password_hash = CASE WHEN ? != '' THEN ? ELSE password_hash END,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`
        )
        .bind(normalizedEmail, safeName, params.passwordHash, params.passwordHash, existingAdmin.id)
    );
  } else {
    stmts.push(
      db
        .prepare(`INSERT INTO admins (id, email, name, role, password_hash, updated_at) VALUES ('owner-admin', ?, ?, 'owner', ?, CURRENT_TIMESTAMP)`)
        .bind(normalizedEmail, safeName, params.passwordHash)
    );
  }

  await db.batch(stmts);
}

async function createSessionToken(
  db: D1Database,
  env: CloudflareEnv,
  owner: { email: string; name: string }
): Promise<{ token: string; expiresAt: number }> {
  const secret = await getSigningSecret(db, env);
  const sv = await getSessionVersion(db);
  const expiresAt = Date.now() + TOKEN_TTL_MS;
  const nonce = bytesToHex(crypto.getRandomValues(new Uint8Array(8)));
  const payloadJson = JSON.stringify({
    role: 'owner',
    name: owner.name || 'Admin',
    email: owner.email.toLowerCase(),
    sv,
    exp: expiresAt,
    nonce,
  });
  const payload = base64UrlEncode(new TextEncoder().encode(payloadJson));
  const sig = await hmacSha256Base64Url(secret, payload);
  return { token: `${payload}.${sig}`, expiresAt };
}

async function verifySessionToken(
  db: D1Database,
  env: CloudflareEnv,
  token: string
): Promise<{ valid: boolean; email?: string; name?: string }> {
  if (!token || !token.includes('.')) return { valid: false };
  const parts = token.split('.');
  if (parts.length !== 2) return { valid: false };
  const [payload, sig] = parts;
  if (!payload || !sig) return { valid: false };
  try {
    const secret = await getSigningSecret(db, env);
    const expectedSig = await hmacSha256Base64Url(secret, payload);
    const enc = new TextEncoder();
    if (!timingSafeEqualBytes(enc.encode(sig), enc.encode(expectedSig))) {
      return { valid: false };
    }
    const decoded = JSON.parse(new TextDecoder().decode(base64UrlDecode(payload))) as {
      role?: string;
      exp?: number;
      email?: string;
      name?: string;
      sv?: number;
    };
    if (decoded.role !== 'owner' && decoded.role !== 'admin') return { valid: false };
    if (!decoded.exp || decoded.exp < Date.now()) return { valid: false };
    const currentVersion = await getSessionVersion(db);
    if (Number(decoded.sv || 1) !== currentVersion) return { valid: false };
    const owner = await getOwnerAdmin(db);
    if (owner?.email && decoded.email && owner.email !== decoded.email.toLowerCase()) {
      return { valid: false };
    }
    return {
      valid: true,
      email: owner?.email || decoded.email || '',
      name: owner?.name || decoded.name || 'Admin',
    };
  } catch {
    return { valid: false };
  }
}

async function getBearerOrCookieToken(request: Request): Promise<{
  bearer: string;
  cookie: string;
  candidate: string;
}> {
  const authHeader = request.headers.get('Authorization') || '';
  const m = authHeader.match(/^Bearer\s+(.+)$/i);
  const bearer = m?.[1]?.trim() || '';
  const cookie = getCookieValue(request, SESSION_COOKIE_NAME);
  return { bearer, cookie, candidate: bearer || cookie };
}

function verifyMutationOrigin(request: Request): boolean {
  if (request.method === 'GET' || request.method === 'HEAD' || request.method === 'OPTIONS') {
    return true;
  }
  if (request.headers.get('X-Requested-With')) return true;
  const origin = request.headers.get('Origin') || '';
  if (!origin) return true;
  try {
    return new URL(origin).host.toLowerCase() === new URL(request.url).host.toLowerCase();
  } catch {
    return false;
  }
}

async function requireAuth(
  request: Request,
  db: D1Database,
  env: CloudflareEnv
): Promise<Response | null> {
  const { bearer, cookie } = await getBearerOrCookieToken(request);
  if (bearer) {
    const check = await verifySessionToken(db, env, bearer);
    if (check.valid) return null;
  }
  if (cookie) {
    if (!verifyMutationOrigin(request)) {
      return jsonResponse({ error: 'Cross-site request rejected' }, 403);
    }
    const check = await verifySessionToken(db, env, cookie);
    if (check.valid) return null;
  }
  return jsonResponse({ error: 'Unauthorized: owner access required' }, 401);
}

async function readJsonBody<T = Record<string, any>>(request: Request): Promise<T> {
  try {
    return (await request.json()) as T;
  } catch {
    return {} as T;
  }
}

async function getSiteSetting(db: D1Database, key: string): Promise<string | null> {
  const r1 = await db
    .prepare(`SELECT value FROM site_settings WHERE key = ? LIMIT 1`)
    .bind(key)
    .first<{ value?: string | null }>();
  if (r1?.value !== undefined && r1?.value !== null) return String(r1.value);
  const r2 = await db
    .prepare(`SELECT value FROM settings WHERE key = ? LIMIT 1`)
    .bind(key)
    .first<{ value?: string | null }>();
  if (r2?.value !== undefined && r2?.value !== null) return String(r2.value);
  return null;
}

async function setSiteSetting(db: D1Database, key: string, value: string): Promise<void> {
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

function resolveMenuStatus(menu: any): 'active' | 'paused' | 'closed' {
  if (menu?.menuStatus === 'active' || menu?.menuStatus === 'paused' || menu?.menuStatus === 'closed') {
    return menu.menuStatus;
  }
  return menu?.isActive === false ? 'closed' : 'active';
}

function extractImagesFromMenu(menu: any): Array<Record<string, any>> {
  const menuId = menu.id || menu.shortCode || 'client-1';
  const list: Array<Record<string, any>> = [];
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

function sanitizeFilename(raw: string): string | null {
  const parts = String(raw || '').split(/[\\/]/);
  const base = (parts[parts.length - 1] || '').trim();
  if (!base || base.length > 160 || base.includes('..')) return null;
  if (!/^[a-zA-Z0-9._-]+$/.test(base)) return null;
  const ext = base.split('.').pop()?.toLowerCase() || '';
  if (!EXT_TO_MIME.has(ext)) return null;
  return base;
}

function escapeSqlValue(val: unknown): string {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'number') return Number.isFinite(val) ? String(val) : 'NULL';
  if (typeof val === 'boolean') return val ? '1' : '0';
  const str = typeof val === 'object' ? JSON.stringify(val) : String(val);
  return `'${str.replace(/'/g, "''")}'`;
}

function splitSqlStatements(sqlText: string): string[] {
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

export async function onRequest(context: PagesEventContext): Promise<Response> {
  const { request } = context;
  const env: CloudflareEnv = context.env || {};
  setCloudflareEnv(env as unknown as ServerCloudflareEnv);
  setD1Database((env.DB as unknown as ServerD1Database) ?? null);
  setR2Bucket((env.BUCKET as unknown as ServerR2Bucket) ?? null);

  const d1Binding =
    env.DB ||
    (getD1Database(env as unknown as ServerCloudflareEnv) as unknown as D1Database | null);
  const r2Binding =
    env.BUCKET ||
    (getR2Bucket(env as unknown as { BUCKET?: ServerR2Bucket }) as unknown as R2Bucket | null);

  const url = new URL(request.url);
  const method = request.method.toUpperCase();
  const segments = url.pathname
    .replace(/^\/api\/?/, '')
    .split('/')
    .filter(Boolean)
    .map((s) => decodeURIComponent(s));

  const p0 = segments[0] || '';
  const p1 = segments[1] || '';
  const p2 = segments[2] || '';

  // Health check (works even before DB is bound so diagnostics are crystal clear)
  if (method === 'GET' && p0 === 'health' && !p1) {
    if (!d1Binding) {
      return jsonResponse({
        ok: false,
        dbMode: 'd1',
        d1Configured: false,
        r2Configured: Boolean(r2Binding),
        error: 'Cloudflare D1 binding (DB) is missing',
      });
    }
    try {
      const db = await ensureSchemaAndSeed(env);
      await db.prepare('SELECT 1 AS ok').first();
      return jsonResponse({
        ok: true,
        dbMode: 'd1',
        d1Configured: true,
        r2Configured: Boolean(r2Binding),
      });
    } catch (err: any) {
      return jsonResponse(
        {
          ok: false,
          dbMode: 'd1',
          d1Configured: true,
          r2Configured: Boolean(r2Binding),
          error: err?.message || 'Cloudflare D1 error',
        },
        500
      );
    }
  }

  // Serve R2 media objects publicly (only needs env.BUCKET)
  if (method === 'GET' && p0 === 'media' && p1 && p2) {
    const folder = p1.toLowerCase();
    const filename = sanitizeFilename(p2);
    if (!ALLOWED_FOLDERS.has(folder) || !filename) {
      return jsonResponse({ error: 'Invalid media path' }, 400);
    }
    if (!r2Binding) {
      return jsonResponse({ error: 'Cloudflare R2 binding (BUCKET) is not configured' }, 503);
    }
    const key = `${folder}/${filename}`;
    const obj = await r2Binding.get(key);
    if (!obj) {
      return jsonResponse({ error: 'Media not found' }, 404);
    }
    const ext = filename.split('.').pop()?.toLowerCase() || '';
    const contentType =
      obj.httpMetadata?.contentType || EXT_TO_MIME.get(ext) || 'application/octet-stream';
    const data = await obj.arrayBuffer();
    return new Response(data, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  // Ensure D1 is bound for all database-backed routes
  let db: D1Database;
  try {
    db = await ensureSchemaAndSeed(env);
  } catch (err: any) {
    return jsonResponse(
      {
        ok: false,
        error: err?.message || 'قاعدة البيانات Cloudflare D1 (DB) غير مربوطة.',
      },
      503,
      NO_STORE_HEADERS
    );
  }

  try {
    // ── ADMIN AUTH ─────────────────────────────────────────────
    if (p0 === 'admin') {
      if (method === 'GET' && p1 === 'status') {
        const owner = await getOwnerAdmin(db);
        const { candidate } = await getBearerOrCookieToken(request);
        const verified = candidate
          ? await verifySessionToken(db, env, candidate)
          : { valid: false };
        return jsonResponse(
          {
            configured: Boolean(owner?.passwordHash),
            envPasswordSet: false,
            envEmailSet: false,
            ownerEmailConfigured: Boolean(owner?.email),
            authenticated: verified.valid,
            sessionToken: verified.valid ? candidate : undefined,
            owner: {
              name: owner?.name || 'Admin',
              email: owner?.email || '',
              role: 'owner',
            },
          },
          200,
          NO_STORE_HEADERS
        );
      }

      if (method === 'POST' && p1 === 'setup') {
        const body = await readJsonBody(request);
        const emailInput = String(body.email || getEnvSeedCredentials(env).email || '')
          .trim()
          .toLowerCase();
        const password = String(body.password || '').trim();
        const name = String(body.name || 'Admin').trim() || 'Admin';
        if (!emailInput || !emailInput.includes('@')) {
          return jsonResponse({ ok: false, error: 'أدخل البريد الإلكتروني بشكل صحيح' }, 400);
        }
        if (password.length < 6) {
          return jsonResponse({ ok: false, error: 'كلمة المرور يجب أن تكون 6 أحرف على الأقل' }, 400);
        }
        const countRow = await db
          .prepare(`SELECT COUNT(*) AS cnt FROM users`)
          .first<{ cnt?: number }>();
        const existingOwner = await getOwnerAdmin(db);
        if (Number(countRow?.cnt || 0) > 0 || existingOwner?.passwordHash) {
          return jsonResponse({ ok: false, error: 'حساب الأدمن مُعد بالفعل' }, 400);
        }
        const hash = await hashPassword(password);
        await updateOwnerAdminInPlace(db, { email: emailInput, name, passwordHash: hash });
        await setAdminCred(db, 'admin_password_hash', hash);
        const ownerProfile = { name, email: emailInput, role: 'owner' as const };
        const session = await createSessionToken(db, env, ownerProfile);
        return jsonResponse(
          { ok: true, ...session, owner: ownerProfile },
          200,
          {
            'Set-Cookie': buildSessionCookie(request, session.token, Math.floor(TOKEN_TTL_MS / 1000)),
          }
        );
      }

      if (method === 'POST' && p1 === 'login') {
        const body = await readJsonBody(request);
        const emailInput = String(body.email || '').trim().toLowerCase();
        const password = String(body.password || '').trim();
        if (!password) {
          return jsonResponse({ ok: false, error: 'الإيميل أو الباسورد غلط' }, 400);
        }
        const owner = await getOwnerAdmin(db);
        if (!owner?.email) {
          return jsonResponse(
            {
              ok: false,
              error: 'لم يتم إعداد حساب الأدمن بعد — تأكد من إضافة ADMIN_EMAIL و ADMIN_PASSWORD في متغيرات Cloudflare',
            },
            401
          );
        }
        if (!emailInput || emailInput !== owner.email) {
          return jsonResponse({ ok: false, error: 'ليس لديك صلاحية مالك الأداة' }, 403);
        }
        if (!owner.passwordHash || !(await verifyPassword(password, owner.passwordHash))) {
          return jsonResponse({ ok: false, error: 'الإيميل أو الباسورد غلط' }, 401);
        }
        const ownerProfile = {
          name: owner.name || 'Admin',
          email: owner.email,
          role: 'owner' as const,
        };
        const session = await createSessionToken(db, env, ownerProfile);
        return jsonResponse(
          { ok: true, ...session, owner: ownerProfile },
          200,
          {
            'Set-Cookie': buildSessionCookie(request, session.token, Math.floor(TOKEN_TTL_MS / 1000)),
          }
        );
      }

      if (method === 'POST' && p1 === 'logout') {
        return jsonResponse({ ok: true }, 200, {
          'Set-Cookie': buildSessionCookie(request, '', 0),
        });
      }

      if (method === 'POST' && p1 === 'password') {
        const denied = await requireAuth(request, db, env);
        if (denied) return denied;
        const body = await readJsonBody(request);
        const nextPw = String(body.password || '').trim();
        if (nextPw.length < 6) {
          return jsonResponse({ ok: false, error: 'كلمة المرور يجب أن تكون 6 أحرف على الأقل' }, 400);
        }
        const owner = await getOwnerAdmin(db);
        const hash = await hashPassword(nextPw);
        if (owner?.email) {
          await updateOwnerAdminInPlace(db, {
            email: owner.email,
            name: owner.name || 'Admin',
            passwordHash: hash,
          });
        }
        await setAdminCred(db, 'admin_password_hash', hash);
        await bumpSessionVersion(db);
        return jsonResponse({ ok: true, loggedOut: true }, 200, {
          'Set-Cookie': buildSessionCookie(request, '', 0),
        });
      }

      if (method === 'POST' && p1 === 'account') {
        const denied = await requireAuth(request, db, env);
        if (denied) return denied;
        const body = await readJsonBody(request);
        const currentPassword = String(body.currentPassword || '').trim();
        const newEmailRaw = String(body.newEmail || '').trim().toLowerCase();
        const newPassword = String(body.newPassword || '').trim();
        const confirmPassword = String(body.confirmPassword || '').trim();

        if (!currentPassword) {
          return jsonResponse({ ok: false, error: 'لازم تكتب الباسورد الحالي للتأكيد' }, 400);
        }
        const owner = await getOwnerAdmin(db);
        if (!owner?.email || !owner.passwordHash) {
          return jsonResponse({ ok: false, error: 'تعذر العثور على حساب الأدمن الحالي' }, 400);
        }
        if (!(await verifyPassword(currentPassword, owner.passwordHash))) {
          return jsonResponse({ ok: false, error: 'الباسورد الحالي غلط' }, 400);
        }
        const emailChanged = Boolean(newEmailRaw) && newEmailRaw !== owner.email;
        if (newEmailRaw && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmailRaw)) {
          return jsonResponse({ ok: false, error: 'الإيميل الجديد غير صالح' }, 400);
        }
        if (newPassword) {
          if (newPassword.length < 6) {
            return jsonResponse({ ok: false, error: 'الباسورد الجديد لازم يكون 6 أحرف على الأقل' }, 400);
          }
          if (confirmPassword !== newPassword) {
            return jsonResponse({ ok: false, error: 'تأكيد الباسورد الجديد مش مطابق' }, 400);
          }
        }
        if (!emailChanged && !newPassword) {
          return jsonResponse({ ok: false, error: 'اكتب إيميل جديد أو باسورد جديد للتعديل' }, 400);
        }

        const nextEmail = emailChanged ? newEmailRaw : owner.email;
        const nextHash = newPassword ? await hashPassword(newPassword) : owner.passwordHash;
        await updateOwnerAdminInPlace(db, {
          email: nextEmail,
          name: owner.name || 'Admin',
          passwordHash: nextHash,
        });
        await setAdminCred(db, 'admin_password_hash', nextHash);
        await bumpSessionVersion(db);
        return jsonResponse({ ok: true, email: nextEmail, loggedOut: true }, 200, {
          'Set-Cookie': buildSessionCookie(request, '', 0),
        });
      }
    }

    // ── R2 MEDIA UPLOAD / DELETE ───────────────────────────────
    if (method === 'POST' && p0 === 'media' && p1 === 'upload') {
      const denied = await requireAuth(request, db, env);
      if (denied) return denied;
      if (!r2Binding) {
        return jsonResponse(
          { ok: false, error: 'حاوية Cloudflare R2 (الربط: BUCKET) غير مربوطة في إعدادات Pages.' },
          503
        );
      }
      const body = await readJsonBody(request);
      const dataUrl = String(body.dataUrl || '').trim();
      const folder = String(body.folder || 'uploads').trim().toLowerCase();
      const filenameHint = String(body.filename || 'media').trim();
      const explicitMime = String(body.contentType || '').trim().toLowerCase();

      if (!ALLOWED_FOLDERS.has(folder)) {
        return jsonResponse({ ok: false, error: 'Invalid media folder' }, 400);
      }
      const match = dataUrl.match(/^data:([a-zA-Z0-9/+.-]+);base64,(.+)$/s);
      if (!match) {
        return jsonResponse({ ok: false, error: 'Invalid base64 data URL' }, 400);
      }
      const mimeType = explicitMime || match[1].toLowerCase();
      const ext = ALLOWED_MIME_EXT.get(mimeType);
      if (!ext) {
        return jsonResponse({ ok: false, error: `Unsupported file type: ${mimeType}` }, 400);
      }
      let bytes: Uint8Array;
      try {
        bytes = base64ToBytes(match[2]);
      } catch {
        return jsonResponse({ ok: false, error: 'Invalid base64 image/video payload' }, 400);
      }
      const isVideo = mimeType.startsWith('video/');
      const maxBytes = isVideo ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
      if (bytes.byteLength === 0 || bytes.byteLength > maxBytes) {
        return jsonResponse(
          {
            ok: false,
            error: isVideo
              ? 'Video exceeds maximum allowed size (25MB)'
              : 'Image exceeds maximum allowed size (10MB)',
          },
          400
        );
      }
      const stem = filenameHint
        .replace(/\.[^.]+$/, '')
        .replace(/[^a-zA-Z0-9_-]/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 40) || 'media';
      const randHex = bytesToHex(crypto.getRandomValues(new Uint8Array(6)));
      const key = `${folder}/${stem}-${Date.now()}-${randHex}.${ext}`;
      const contentType = mimeType === 'image/jpg' ? 'image/jpeg' : mimeType;

      await r2Binding.put(key, bytes, {
        httpMetadata: {
          contentType,
          cacheControl: 'public, max-age=31536000, immutable',
        },
      });
      const mediaUrl = `/api/media/${key}`;
      return jsonResponse({
        ok: true,
        secure_url: mediaUrl,
        optimized_url: mediaUrl,
        public_id: key,
        folder,
        bytes: bytes.byteLength,
        contentType,
        storage: 'r2',
      });
    }

    if (method === 'POST' && p0 === 'images' && p1 === 'delete') {
      const denied = await requireAuth(request, db, env);
      if (denied) return denied;
      const body = await readJsonBody(request);
      const publicId = String(body.public_id || body.publicId || '').trim();
      if (!publicId) return jsonResponse({ error: 'public_id is required' }, 400);
      const res = await db.prepare(`DELETE FROM images WHERE public_id = ?`).bind(publicId).run();
      let r2Deleted = false;
      if (r2Binding) {
        const cleanKey = publicId.replace(/^\/api\/files\//, '');
        const parts = cleanKey.split('/');
        if (parts.length === 2 && ALLOWED_FOLDERS.has(parts[0]) && sanitizeFilename(parts[1])) {
          await r2Binding.delete(`${parts[0]}/${sanitizeFilename(parts[1])}`);
          r2Deleted = true;
        } else if (/^[a-zA-Z0-9._-]+$/.test(cleanKey) && !cleanKey.includes('..')) {
          await r2Binding.delete(cleanKey);
          r2Deleted = true;
        }
      }
      return jsonResponse({
        ok: true,
        dbDeleted: Number(res.meta?.changes || 0) > 0,
        r2Deleted,
      });
    }

    // ── PRODUCT SIZES ──────────────────────────────────────────
    if (method === 'GET' && p0 === 'product-sizes' && p1 === 'ordered') {
      const denied = await requireAuth(request, db, env);
      if (denied) return denied;
      const res = await db
        .prepare(
          `SELECT DISTINCT size_id FROM order_items WHERE size_id IS NOT NULL AND size_id != ''`
        )
        .all<{ size_id?: string }>();
      const sizeIds = (res.results || [])
        .map((r) => String(r.size_id || '').trim())
        .filter(Boolean);
      return jsonResponse({ ok: true, sizeIds }, 200, NO_STORE_HEADERS);
    }

    // ── MENUS ──────────────────────────────────────────────────
    if (p0 === 'menus') {
      // GET /api/menus (admin list)
      if (method === 'GET' && !p1) {
        const denied = await requireAuth(request, db, env);
        if (denied) return denied;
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
          const resolvedStatus =
            parsed?.menuStatus ||
            row.menu_status ||
            (Number(row.is_active ?? 1) === 0 ? 'closed' : 'active');
          const hydrated = parsed
            ? { ...parsed, menuStatus: resolvedStatus, isActive: resolvedStatus === 'active' }
            : {
                id: String(row.id),
                shortCode: String(row.short_code),
                restaurantNameAr: String(row.restaurant_name_ar || ''),
                restaurantNameEn: String(row.restaurant_name_en || ''),
                phone: String(row.phone || ''),
                whatsappPhone: String(row.whatsapp_phone || ''),
                logo: String(row.logo_url || ''),
                theme: String(row.theme || 'black-gold'),
                menuStatus: resolvedStatus,
                isActive: resolvedStatus === 'active',
                categories: [],
              };
          const deletedAt = row.deleted_at ? Number(row.deleted_at) : null;
          if (deletedAt) {
            if (now - deletedAt < sevenDaysMs) trashed.push({ menu: hydrated, deletedAt });
          } else {
            menus.push(hydrated);
          }
        }
        return jsonResponse({ menus, trashed }, 200, NO_STORE_HEADERS);
      }

      // POST /api/menus/trash
      if (method === 'POST' && p1 === 'trash') {
        const denied = await requireAuth(request, db, env);
        if (denied) return denied;
        const body = await readJsonBody(request);
        const ids = Array.isArray(body.ids) ? body.ids.map(String) : [];
        if (ids.length > 0) {
          const now = Date.now();
          await db.batch(
            ids.map((id) =>
              db
                .prepare(
                  `UPDATE menus SET deleted_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? OR short_code = ?`
                )
                .bind(now, id, id)
            )
          );
        }
        return jsonResponse({ ok: true });
      }

      // GET /api/menus/:code (public customer view)
      if (method === 'GET' && p1 && !p2) {
        const row = await db
          .prepare(
            `SELECT menu_data_json, menu_status, is_active FROM menus WHERE (short_code = ? OR id = ?) AND deleted_at IS NULL LIMIT 1`
          )
          .bind(p1, p1)
          .first<{ menu_data_json?: string | null; menu_status?: string | null; is_active?: number | null }>();
        if (!row?.menu_data_json) {
          return jsonResponse({ error: 'Menu not found' }, 404, NO_STORE_HEADERS);
        }
        let parsed: Record<string, any> | null = null;
        try {
          parsed = JSON.parse(String(row.menu_data_json));
        } catch {
          parsed = null;
        }
        if (!parsed) {
          return jsonResponse({ error: 'Menu data invalid or unavailable' }, 404, NO_STORE_HEADERS);
        }
        const resolvedStatus =
          row.menu_status === 'active' || row.menu_status === 'paused' || row.menu_status === 'closed'
            ? row.menu_status
            : resolveMenuStatus({ ...parsed, isActive: Number(row.is_active ?? 1) === 1 });
        return jsonResponse(
          { menu: { ...parsed, menuStatus: resolvedStatus, isActive: resolvedStatus === 'active' } },
          200,
          NO_STORE_HEADERS
        );
      }

      // PATCH /api/menus/:id/status
      if (method === 'PATCH' && p1 && p2 === 'status') {
        const denied = await requireAuth(request, db, env);
        if (denied) return denied;
        const body = await readJsonBody(request);
        const statusRaw = String(body.menuStatus || '').trim();
        if (statusRaw !== 'active' && statusRaw !== 'paused' && statusRaw !== 'closed') {
          return jsonResponse({ error: 'Invalid menuStatus' }, 400);
        }
        const row = await db
          .prepare(`SELECT id, menu_data_json FROM menus WHERE id = ? OR short_code = ? LIMIT 1`)
          .bind(p1, p1)
          .first<{ id?: string; menu_data_json?: string | null }>();
        if (!row?.id) {
          if (body.menu && typeof body.menu === 'object') {
            const fallbackId = String(body.menu.id || p1);
            const fallbackCode = String(body.menu.shortCode || fallbackId);
            const inserted = {
              ...body.menu,
              id: fallbackId,
              shortCode: fallbackCode,
              menuStatus: statusRaw,
              isActive: statusRaw === 'active',
            };
            await db
              .prepare(
                `INSERT INTO menus (
                  id, short_code, restaurant_name_ar, restaurant_name_en, phone, whatsapp_phone,
                  is_active, menu_status, deleted_at, menu_data_json, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, CURRENT_TIMESTAMP)
                ON CONFLICT(id) DO UPDATE SET
                  is_active = excluded.is_active,
                  menu_status = excluded.menu_status,
                  menu_data_json = excluded.menu_data_json,
                  updated_at = CURRENT_TIMESTAMP`
              )
              .bind(
                fallbackId,
                fallbackCode,
                inserted.restaurantNameAr || '',
                inserted.restaurantNameEn || '',
                inserted.phone || '',
                inserted.whatsappPhone || '',
                statusRaw === 'active' ? 1 : 0,
                statusRaw,
                JSON.stringify(inserted)
              )
              .run();
            return jsonResponse(
              { ok: true, menuStatus: statusRaw, isActive: statusRaw === 'active', menu: inserted },
              200,
              NO_STORE_HEADERS
            );
          }
          return jsonResponse({ error: 'Menu not found' }, 404);
        }
        let parsed: Record<string, any> = {};
        if (row.menu_data_json) {
          try {
            parsed = JSON.parse(String(row.menu_data_json));
          } catch {
            parsed = {};
          }
        }
        const updated = { ...parsed, id: String(row.id), menuStatus: statusRaw, isActive: statusRaw === 'active' };
        await db
          .prepare(
            `UPDATE menus SET menu_status = ?, is_active = ?, menu_data_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`
          )
          .bind(statusRaw, statusRaw === 'active' ? 1 : 0, JSON.stringify(updated), String(row.id))
          .run();
        return jsonResponse(
          { ok: true, menuStatus: statusRaw, isActive: statusRaw === 'active', menu: updated },
          200,
          NO_STORE_HEADERS
        );
      }

      // POST /api/menus/:id/restore
      if (method === 'POST' && p1 && p2 === 'restore') {
        const denied = await requireAuth(request, db, env);
        if (denied) return denied;
        await db
          .prepare(`UPDATE menus SET deleted_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ? OR short_code = ?`)
          .bind(p1, p1)
          .run();
        return jsonResponse({ ok: true });
      }

      // DELETE /api/menus/:id
      if (method === 'DELETE' && p1 && !p2) {
        const denied = await requireAuth(request, db, env);
        if (denied) return denied;
        const found = await db
          .prepare(`SELECT id FROM menus WHERE id = ? OR short_code = ? LIMIT 1`)
          .bind(p1, p1)
          .first<{ id?: string }>();
        const targetIds = Array.from(new Set([String(found?.id || ''), p1].filter(Boolean)));
        const deleteStmts: D1PreparedStatement[] = [];
        for (const tid of targetIds) {
          deleteStmts.push(db.prepare(`DELETE FROM products WHERE menu_id = ?`).bind(tid));
          deleteStmts.push(db.prepare(`DELETE FROM menu_items WHERE menu_id = ?`).bind(tid));
          deleteStmts.push(db.prepare(`DELETE FROM categories WHERE menu_id = ?`).bind(tid));
          deleteStmts.push(db.prepare(`DELETE FROM branches WHERE menu_id = ?`).bind(tid));
          deleteStmts.push(db.prepare(`DELETE FROM social_links WHERE menu_id = ?`).bind(tid));
          deleteStmts.push(db.prepare(`DELETE FROM images WHERE menu_id = ?`).bind(tid));
        }
        deleteStmts.push(db.prepare(`DELETE FROM menus WHERE id = ? OR short_code = ?`).bind(p1, p1));
        await db.batch(deleteStmts);
        return jsonResponse({ ok: true });
      }

      // POST /api/menus or PUT /api/menus/:id
      if ((method === 'POST' && !p1) || (method === 'PUT' && p1 && !p2)) {
        const denied = await requireAuth(request, db, env);
        if (denied) return denied;
        const body = await readJsonBody(request);
        const rawCats = Array.isArray(body.categories) ? body.categories : [];
        for (const cat of rawCats) {
          const catItems = Array.isArray(cat?.items) ? cat.items : [];
          for (const it of catItems) {
            if (it?.hasSizes) {
              const sizeCheck = validateProductSizesPayload(true, it.sizes);
              if (!sizeCheck.ok) {
                const label = String(it?.nameAr || it?.nameEn || '').trim();
                return jsonResponse(
                  {
                    ok: false,
                    error: label ? `الصنف "${label}": ${sizeCheck.error}` : sizeCheck.error,
                  },
                  400
                );
              }
            }
          }
        }
        const menuId = p1 || body.id || body.shortCode || `client-${Date.now()}`;
        let shortCode = String(body.shortCode || menuId).trim() || menuId;
        const conflict = await db
          .prepare(`SELECT id FROM menus WHERE short_code = ? AND id != ? LIMIT 1`)
          .bind(shortCode, menuId)
          .first<{ id?: string }>();
        if (conflict?.id) {
          shortCode = `${shortCode}-${Date.now().toString(36).slice(-4)}`;
        }
        const status = resolveMenuStatus(body);
        const normalized: Record<string, any> = {
          ...body,
          id: menuId,
          shortCode,
          menuStatus: status,
          isActive: status === 'active',
        };
        const stmts: D1PreparedStatement[] = [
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
              normalized.templateSettings ? JSON.stringify(normalized.templateSettings) : null,
              normalized.allowCustomerColorChoice ? 1 : 0,
              normalized.showQrCode ? 1 : 0,
              normalized.customDomain || '',
              normalized.isActive ? 1 : 0,
              status,
              JSON.stringify(normalized)
            ),
          db.prepare(`DELETE FROM branches WHERE menu_id = ?`).bind(menuId),
          db.prepare(`DELETE FROM images WHERE menu_id = ?`).bind(menuId),
        ];

        const categories = Array.isArray(normalized.categories) ? normalized.categories : [];
        const incomingCategoryIds = new Set<string>();
        const incomingProductIds = new Set<string>();
        const incomingSizeIds = new Set<string>();
        for (let ci = 0; ci < categories.length; ci++) {
          const cat = categories[ci];
          const catDbId = `${menuId}::${cat.id}`;
          incomingCategoryIds.add(catDbId);
          const items = Array.isArray(cat.items) ? cat.items : [];
          for (let ii = 0; ii < items.length; ii++) {
            const it = items[ii];
            const prodDbId = `${menuId}::${it.id}`;
            incomingProductIds.add(prodDbId);
            const sizes = Array.isArray(it.sizes) ? it.sizes : [];
            for (let si = 0; si < sizes.length; si++) {
              const szId = sizes[si]?.id || `${prodDbId}::sz::${si}`;
              incomingSizeIds.add(String(szId));
            }
          }
        }

        // Prevent deleting any product_size referenced in order_items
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
        const removedSizeIds = existingSizes
          .filter((r) => {
            const sid = String(r.id || '');
            const pid = String(r.product_id || '');
            return sid && (!incomingSizeIds.has(sid) || !incomingProductIds.has(pid));
          })
          .map((r) => ({ id: String(r.id || ''), name: String(r.name || '') }));

        if (removedSizeIds.length > 0) {
          const orderedRes = await db
            .prepare(
              `SELECT DISTINCT size_id FROM order_items WHERE size_id IS NOT NULL AND size_id != ''`
            )
            .all<{ size_id?: string }>()
            .catch(() => ({ results: [] }));
          const orderedSet = new Set(
            (orderedRes.results || []).map((r) => String(r.size_id || ''))
          );
          const blocked = removedSizeIds.find((s) => orderedSet.has(s.id));
          if (blocked) {
            return jsonResponse(
              {
                ok: false,
                error: `لا يمكن حذف الحجم "${blocked.name || blocked.id}" لأنه مستخدم في طلبات سابقة — يمكنك إيقافه بدلاً من حذفه`,
              },
              409
            );
          }
        }

        for (const rem of removedSizeIds) {
          stmts.push(db.prepare(`DELETE FROM product_sizes WHERE id = ?`).bind(rem.id));
        }

        const existingProdsRes = await db
          .prepare(`SELECT id FROM products WHERE menu_id = ?`)
          .bind(menuId)
          .all<{ id?: string }>()
          .catch(() => ({ results: [] }));
        for (const pRow of existingProdsRes.results || []) {
          const pId = String(pRow.id || '');
          if (pId && !incomingProductIds.has(pId)) {
            stmts.push(db.prepare(`DELETE FROM products WHERE id = ?`).bind(pId));
            stmts.push(db.prepare(`DELETE FROM menu_items WHERE id = ?`).bind(pId));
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
            stmts.push(db.prepare(`DELETE FROM categories WHERE id = ?`).bind(cId));
          }
        }

        for (let ci = 0; ci < categories.length; ci++) {
          const cat = categories[ci];
          const catDbId = `${menuId}::${cat.id}`;
          stmts.push(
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
          const items = Array.isArray(cat.items) ? cat.items : [];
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
            stmts.push(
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
            stmts.push(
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

            const sizes = Array.isArray(it.sizes) ? it.sizes : [];
            for (let si = 0; si < sizes.length; si++) {
              const sz = sizes[si];
              const szId = sz.id || `${prodDbId}::sz::${si}`;
              stmts.push(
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

        const branches = normalized.branches || [];
        for (let bi = 0; bi < branches.length; bi++) {
          const b = branches[bi];
          stmts.push(
            db
              .prepare(`INSERT INTO branches (id, menu_id, name_ar, name_en, address_ar, address_en, phone, whatsapp, working_hours, google_maps_url, google_maps_embed_url, google_reviews_url, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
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
        stmts.push(
          db
            .prepare(
              `INSERT INTO social_links (menu_id, phone, show_phone, whatsapp_number, whatsapp_link, show_whatsapp, instagram_link, show_instagram, tiktok_link, show_tiktok, facebook_link, show_facebook, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
               ON CONFLICT(menu_id) DO UPDATE SET
                 phone = excluded.phone, show_phone = excluded.show_phone,
                 whatsapp_number = excluded.whatsapp_number, whatsapp_link = excluded.whatsapp_link,
                 show_whatsapp = excluded.show_whatsapp, instagram_link = excluded.instagram_link,
                 show_instagram = excluded.show_instagram, tiktok_link = excluded.tiktok_link,
                 show_tiktok = excluded.show_tiktok, facebook_link = excluded.facebook_link,
                 show_facebook = excluded.show_facebook, updated_at = CURRENT_TIMESTAMP`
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

        for (const img of extractImagesFromMenu(normalized)) {
          stmts.push(
            db
              .prepare(`INSERT INTO images (id, menu_id, entity_type, entity_id, folder, secure_url, public_id, caption, slot) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
              .bind(img.id, img.menu_id, img.entity_type, img.entity_id, img.folder, img.secure_url, img.public_id, img.caption, img.slot)
          );
        }

        await db.batch(stmts);
        return jsonResponse({ ok: true, menu: normalized });
      }
    }

    // ── TEMPLATE SETTINGS ──────────────────────────────────────
    if (p0 === 'templates') {
      if (method === 'GET' && p1 === 'settings') {
        const res = await db.prepare(`SELECT * FROM template_settings`).all<Record<string, unknown>>();
        const settings: Record<string, any> = {};
        for (const row of res.results || []) {
          settings[String(row.template_id)] = {
            template_id: String(row.template_id),
            colors: JSON.parse(String(row.colors || '{}')),
            fonts: JSON.parse(String(row.fonts || '{}')),
            design: JSON.parse(String(row.design || '{}')),
            layout_order: JSON.parse(String(row.layout_order || '[]')),
            backgrounds: JSON.parse(String(row.backgrounds || '{}')),
            updated_at: row.updated_at ? String(row.updated_at) : undefined,
          };
        }
        return jsonResponse({ settings });
      }
      if (method === 'PUT' && p1 && p2 === 'settings') {
        const denied = await requireAuth(request, db, env);
        if (denied) return denied;
        const body = await readJsonBody(request);
        const payload = {
          template_id: p1,
          colors: body.colors || {},
          fonts: body.fonts || {},
          design: body.design || {},
          layout_order: body.layout_order || [],
          backgrounds: body.backgrounds || {},
          updated_at: new Date().toISOString(),
        };
        await db
          .prepare(
            `INSERT INTO template_settings (template_id, colors, fonts, design, layout_order, backgrounds, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
             ON CONFLICT(template_id) DO UPDATE SET
               colors = excluded.colors, fonts = excluded.fonts, design = excluded.design,
               layout_order = excluded.layout_order, backgrounds = excluded.backgrounds,
               updated_at = CURRENT_TIMESTAMP`
          )
          .bind(
            p1,
            JSON.stringify(payload.colors),
            JSON.stringify(payload.fonts),
            JSON.stringify(payload.design),
            JSON.stringify(payload.layout_order),
            JSON.stringify(payload.backgrounds)
          )
          .run();
        return jsonResponse({ ok: true, settings: payload });
      }
    }

    // ── ANALYTICS ──────────────────────────────────────────────
    if (p0 === 'analytics' && p1) {
      const safeKey = p1.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
      const loadSummary = async () => {
        const raw = await getSiteSetting(db, `analytics:${safeKey}`);
        if (!raw) {
          return {
            menuKey: p1,
            totalViews: 0,
            totalItemClicks: 0,
            itemClicks: {} as Record<string, any>,
            dailyViews: {} as Record<string, number>,
            updatedAt: new Date().toISOString(),
          };
        }
        try {
          const parsed = JSON.parse(raw);
          return {
            menuKey: p1,
            totalViews: Number(parsed.totalViews || 0),
            totalItemClicks: Number(parsed.totalItemClicks || 0),
            itemClicks: parsed.itemClicks || {},
            dailyViews: parsed.dailyViews || {},
            updatedAt: parsed.updatedAt || new Date().toISOString(),
          };
        } catch {
          return {
            menuKey: p1,
            totalViews: 0,
            totalItemClicks: 0,
            itemClicks: {},
            dailyViews: {},
            updatedAt: new Date().toISOString(),
          };
        }
      };

      if (method === 'POST' && p2 === 'view') {
        const current = await loadSummary();
        const today = new Date().toISOString().slice(0, 10);
        current.totalViews += 1;
        current.dailyViews[today] = Number(current.dailyViews[today] || 0) + 1;
        current.updatedAt = new Date().toISOString();
        await setSiteSetting(db, `analytics:${safeKey}`, JSON.stringify(current));
        return jsonResponse({ ok: true, summary: current });
      }

      if (method === 'POST' && p2 === 'item-click') {
        const body = await readJsonBody(request);
        const itemId = String(body.itemId || '').trim();
        if (!itemId) return jsonResponse({ error: 'itemId is required' }, 400);
        const current = await loadSummary();
        const existing = current.itemClicks[itemId] || {
          itemId,
          nameAr: String(body.nameAr || ''),
          nameEn: String(body.nameEn || ''),
          clicks: 0,
        };
        existing.clicks += 1;
        if (body.nameAr) existing.nameAr = String(body.nameAr);
        if (body.nameEn) existing.nameEn = String(body.nameEn);
        current.itemClicks[itemId] = existing;
        current.totalItemClicks += 1;
        current.updatedAt = new Date().toISOString();
        await setSiteSetting(db, `analytics:${safeKey}`, JSON.stringify(current));
        return jsonResponse({ ok: true, summary: current });
      }

      if (method === 'GET' && !p2) {
        const denied = await requireAuth(request, db, env);
        if (denied) return denied;
        const summary = await loadSummary();
        return jsonResponse({ ok: true, summary }, 200, NO_STORE_HEADERS);
      }
    }

    // ── BRANCHES & DELIVERY ZONES ──────────────────────────────
    const parseCoord = (raw: unknown, min: number, max: number): number | null | 'invalid' => {
      if (raw === null || raw === undefined || String(raw).trim() === '') return null;
      const num = Number(raw);
      if (!Number.isFinite(num) || num < min || num > max) return 'invalid';
      return num;
    };

    const mapBranchRow = (row: Record<string, unknown>) => ({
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
    });

    const mapZoneRow = (row: Record<string, unknown>) => ({
      id: String(row.id || ''),
      branchId: String(row.branch_id || ''),
      name: String(row.name || ''),
      deliveryFee: Math.max(0, Number(row.delivery_fee || 0)),
      estimatedMinutes: Math.max(0, Math.round(Number(row.estimated_minutes || 0))),
      isActive: Number(row.is_active ?? 1) !== 0,
      sortOrder: Number(row.sort_order || 0),
      createdAt: String(row.created_at || ''),
      updatedAt: String(row.updated_at || ''),
    });

    const mapDiscountCodeRow = (row: Record<string, unknown>) => {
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
          row.starts_at !== null &&
          row.starts_at !== undefined &&
          String(row.starts_at).trim() !== ''
            ? String(row.starts_at)
            : null,
        expiresAt:
          row.expires_at !== null &&
          row.expires_at !== undefined &&
          String(row.expires_at).trim() !== ''
            ? String(row.expires_at)
            : null,
        branchId:
          row.branch_id !== null &&
          row.branch_id !== undefined &&
          String(row.branch_id).trim() !== ''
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
    };

    if (p0 === 'delivery-options' && method === 'GET' && !p1) {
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
      return jsonResponse(
        {
          ok: true,
          branches: (brRes.results || []).map(mapBranchRow),
          zones: (znRes.results || []).map(mapZoneRow),
        },
        200,
        NO_STORE_HEADERS
      );
    }

    if (p0 === 'branches') {
      const denied = await requireAuth(request, db, env);
      if (denied) return denied;

      if (method === 'GET' && !p1) {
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
        return jsonResponse(
          { ok: true, branches: (res.results || []).map(mapBranchRow) },
          200,
          NO_STORE_HEADERS
        );
      }

      if (method === 'POST' && !p1) {
        const body = await readJsonBody(request);
        const name = String(body.name || '').trim();
        const address = String(body.address || '').trim();
        const phone = String(body.phone || '').trim();
        const mapsCheck = validateGoogleMapsUrl(body.googleMapsUrl);
        if (!mapsCheck.ok) {
          return jsonResponse({ ok: false, error: mapsCheck.error }, 400);
        }
        let lat = parseCoord(body.latitude, -90, 90);
        let lng = parseCoord(body.longitude, -180, 180);
        if (!name) {
          return jsonResponse({ ok: false, error: 'اسم الفرع مطلوب' }, 400);
        }
        if (lat === 'invalid' || lng === 'invalid') {
          return jsonResponse({ ok: false, error: 'إحداثيات خط العرض أو الطول غير صالحة' }, 400);
        }
        if ((lat === null) !== (lng === null)) {
          return jsonResponse(
            { ok: false, error: 'يرجى إدخال خط العرض وخط الطول معاً أو تركهما فارغين' },
            400
          );
        }
        if (lat === null && lng === null && mapsCheck.url) {
          const extracted = extractCoordsFromGoogleMapsUrl(mapsCheck.url);
          if (extracted) {
            lat = extracted.latitude;
            lng = extracted.longitude;
          }
        }
        const now = new Date().toISOString();
        const id = `br-${Date.now()}-${bytesToHex(crypto.getRandomValues(new Uint8Array(2)))}`;
        const isActive = body.isActive === false ? 0 : 1;
        const sortOrder = Number.isFinite(Number(body.sortOrder))
          ? Math.round(Number(body.sortOrder))
          : 0;

        await db
          .prepare(
            `INSERT INTO branches (
              id, menu_id, name, name_ar, name_en, address, address_ar, address_en,
              phone, google_maps_url, latitude, longitude, is_active, sort_order, created_at, updated_at
            ) VALUES (?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            id,
            name,
            name,
            name,
            address,
            address,
            address,
            phone,
            mapsCheck.url,
            lat,
            lng,
            isActive,
            sortOrder,
            now,
            now
          )
          .run();

        const created = await db
          .prepare(
            `SELECT b.*, 0 AS zones_count, 0 AS orders_count FROM branches b WHERE b.id = ? LIMIT 1`
          )
          .bind(id)
          .first<Record<string, unknown>>();
        return jsonResponse(
          { ok: true, branch: created ? mapBranchRow(created) : null },
          200,
          NO_STORE_HEADERS
        );
      }

      if (method === 'PUT' && p1 && !p2) {
        const existing = await db
          .prepare(
            `SELECT id FROM branches WHERE id = ? AND (menu_id IS NULL OR menu_id = '') LIMIT 1`
          )
          .bind(p1)
          .first<{ id?: string }>();
        if (!existing?.id) {
          return jsonResponse({ ok: false, error: 'الفرع غير موجود' }, 404);
        }
        const body = await readJsonBody(request);
        const name = String(body.name || '').trim();
        const address = String(body.address || '').trim();
        const phone = String(body.phone || '').trim();
        const mapsCheck = validateGoogleMapsUrl(body.googleMapsUrl);
        if (!mapsCheck.ok) {
          return jsonResponse({ ok: false, error: mapsCheck.error }, 400);
        }
        let lat = parseCoord(body.latitude, -90, 90);
        let lng = parseCoord(body.longitude, -180, 180);
        if (!name) {
          return jsonResponse({ ok: false, error: 'اسم الفرع مطلوب' }, 400);
        }
        if (lat === 'invalid' || lng === 'invalid') {
          return jsonResponse({ ok: false, error: 'إحداثيات خط العرض أو الطول غير صالحة' }, 400);
        }
        if ((lat === null) !== (lng === null)) {
          return jsonResponse(
            { ok: false, error: 'يرجى إدخال خط العرض وخط الطول معاً أو تركهما فارغين' },
            400
          );
        }
        if (lat === null && lng === null && mapsCheck.url) {
          const extracted = extractCoordsFromGoogleMapsUrl(mapsCheck.url);
          if (extracted) {
            lat = extracted.latitude;
            lng = extracted.longitude;
          }
        }
        const isActive = body.isActive === false ? 0 : 1;
        const sortOrder = Number.isFinite(Number(body.sortOrder))
          ? Math.round(Number(body.sortOrder))
          : 0;
        const now = new Date().toISOString();

        await db
          .prepare(
            `UPDATE branches
             SET name = ?, name_ar = ?, name_en = ?, address = ?, address_ar = ?, address_en = ?,
                 phone = ?, google_maps_url = ?, latitude = ?, longitude = ?, is_active = ?, sort_order = ?, updated_at = ?
             WHERE id = ?`
          )
          .bind(
            name,
            name,
            name,
            address,
            address,
            address,
            phone,
            mapsCheck.url,
            lat,
            lng,
            isActive,
            sortOrder,
            now,
            p1
          )
          .run();

        const updated = await db
          .prepare(
            `SELECT b.*,
              (SELECT COUNT(*) FROM delivery_zones dz WHERE dz.branch_id = b.id) AS zones_count,
              (SELECT COUNT(*) FROM orders o WHERE o.branch_id = b.id) AS orders_count
             FROM branches b WHERE b.id = ? LIMIT 1`
          )
          .bind(p1)
          .first<Record<string, unknown>>();
        return jsonResponse(
          { ok: true, branch: updated ? mapBranchRow(updated) : null },
          200,
          NO_STORE_HEADERS
        );
      }

      if (method === 'PATCH' && p1 && p2 === 'toggle') {
        const existing = await db
          .prepare(
            `SELECT id, is_active FROM branches WHERE id = ? AND (menu_id IS NULL OR menu_id = '') LIMIT 1`
          )
          .bind(p1)
          .first<{ id?: string; is_active?: number }>();
        if (!existing?.id) {
          return jsonResponse({ ok: false, error: 'الفرع غير موجود' }, 404);
        }
        const body = await readJsonBody(request);
        const nextActive =
          typeof body.isActive === 'boolean'
            ? body.isActive
              ? 1
              : 0
            : Number(existing.is_active ?? 1) === 1
            ? 0
            : 1;
        await db
          .prepare(`UPDATE branches SET is_active = ?, updated_at = ? WHERE id = ?`)
          .bind(nextActive, new Date().toISOString(), p1)
          .run();

        const updated = await db
          .prepare(
            `SELECT b.*,
              (SELECT COUNT(*) FROM delivery_zones dz WHERE dz.branch_id = b.id) AS zones_count,
              (SELECT COUNT(*) FROM orders o WHERE o.branch_id = b.id) AS orders_count
             FROM branches b WHERE b.id = ? LIMIT 1`
          )
          .bind(p1)
          .first<Record<string, unknown>>();
        return jsonResponse(
          { ok: true, branch: updated ? mapBranchRow(updated) : null },
          200,
          NO_STORE_HEADERS
        );
      }

      if (method === 'DELETE' && p1 && !p2) {
        const existing = await db
          .prepare(
            `SELECT id FROM branches WHERE id = ? AND (menu_id IS NULL OR menu_id = '') LIMIT 1`
          )
          .bind(p1)
          .first<{ id?: string }>();
        if (!existing?.id) {
          return jsonResponse({ ok: false, error: 'الفرع غير موجود' }, 404);
        }
        const zonesRow = await db
          .prepare(`SELECT COUNT(*) AS cnt FROM delivery_zones WHERE branch_id = ?`)
          .bind(p1)
          .first<{ cnt?: number }>();
        const ordersRow = await db
          .prepare(`SELECT COUNT(*) AS cnt FROM orders WHERE branch_id = ?`)
          .bind(p1)
          .first<{ cnt?: number }>();
        const zonesCount = Number(zonesRow?.cnt || 0);
        const ordersCount = Number(ordersRow?.cnt || 0);
        if (zonesCount > 0 || ordersCount > 0) {
          return jsonResponse(
            {
              ok: false,
              blocked: true,
              zonesCount,
              ordersCount,
              error:
                'لا يمكن حذف هذا الفرع لوجود مناطق توصيل أو طلبات مرتبطة به. يمكنك إيقاف الفرع بدلاً من حذفه.',
            },
            409
          );
        }
        await db.prepare(`DELETE FROM branches WHERE id = ?`).bind(p1).run();
        return jsonResponse({ ok: true }, 200, NO_STORE_HEADERS);
      }
    }

    if (p0 === 'delivery-zones') {
      const denied = await requireAuth(request, db, env);
      if (denied) return denied;

      if (method === 'GET' && !p1) {
        const branchFilter = url.searchParams.get('branchId')?.trim() || '';
        const res = branchFilter
          ? await db
              .prepare(
                `SELECT * FROM delivery_zones WHERE branch_id = ? ORDER BY sort_order ASC, created_at ASC`
              )
              .bind(branchFilter)
              .all<Record<string, unknown>>()
          : await db
              .prepare(`SELECT * FROM delivery_zones ORDER BY sort_order ASC, created_at ASC`)
              .all<Record<string, unknown>>();
        return jsonResponse(
          { ok: true, zones: (res.results || []).map(mapZoneRow) },
          200,
          NO_STORE_HEADERS
        );
      }

      if (method === 'POST' && !p1) {
        const body = await readJsonBody(request);
        const branchId = String(body.branchId || '').trim();
        const name = String(body.name || '').trim();
        const deliveryFeeNum = Number(body.deliveryFee ?? 0);
        const estMinutesNum = Number(body.estimatedMinutes ?? 30);

        if (!branchId) {
          return jsonResponse({ ok: false, error: 'يرجى اختيار الفرع التابع له المنطقة' }, 400);
        }
        const branchExists = await db
          .prepare(
            `SELECT id FROM branches WHERE id = ? AND (menu_id IS NULL OR menu_id = '') LIMIT 1`
          )
          .bind(branchId)
          .first<{ id?: string }>();
        if (!branchExists?.id) {
          return jsonResponse({ ok: false, error: 'الفرع المختار غير موجود' }, 400);
        }
        if (!name) {
          return jsonResponse({ ok: false, error: 'اسم منطقة التوصيل مطلوب' }, 400);
        }
        if (!Number.isFinite(deliveryFeeNum) || deliveryFeeNum < 0) {
          return jsonResponse({ ok: false, error: 'سعر التوصيل غير صالح' }, 400);
        }
        if (!Number.isFinite(estMinutesNum) || estMinutesNum < 0) {
          return jsonResponse({ ok: false, error: 'وقت التوصيل المتوقع غير صالح' }, 400);
        }

        const now = new Date().toISOString();
        const id = `zone-${Date.now()}-${bytesToHex(crypto.getRandomValues(new Uint8Array(2)))}`;
        const deliveryFee = Math.round(deliveryFeeNum * 100) / 100;
        const estimatedMinutes = Math.round(estMinutesNum);
        const isActive = body.isActive === false ? 0 : 1;
        const sortOrder = Number.isFinite(Number(body.sortOrder))
          ? Math.round(Number(body.sortOrder))
          : 0;

        await db
          .prepare(
            `INSERT INTO delivery_zones (
              id, branch_id, name, delivery_fee, estimated_minutes, is_active, sort_order, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(id, branchId, name, deliveryFee, estimatedMinutes, isActive, sortOrder, now, now)
          .run();

        const created = await db
          .prepare(`SELECT * FROM delivery_zones WHERE id = ? LIMIT 1`)
          .bind(id)
          .first<Record<string, unknown>>();
        return jsonResponse(
          { ok: true, zone: created ? mapZoneRow(created) : null },
          200,
          NO_STORE_HEADERS
        );
      }

      if (method === 'PUT' && p1 && !p2) {
        const existing = await db
          .prepare(`SELECT id FROM delivery_zones WHERE id = ? LIMIT 1`)
          .bind(p1)
          .first<{ id?: string }>();
        if (!existing?.id) {
          return jsonResponse({ ok: false, error: 'منطقة التوصيل غير موجودة' }, 404);
        }
        const body = await readJsonBody(request);
        const branchId = String(body.branchId || '').trim();
        const name = String(body.name || '').trim();
        const deliveryFeeNum = Number(body.deliveryFee ?? 0);
        const estMinutesNum = Number(body.estimatedMinutes ?? 30);

        const branchExists = await db
          .prepare(
            `SELECT id FROM branches WHERE id = ? AND (menu_id IS NULL OR menu_id = '') LIMIT 1`
          )
          .bind(branchId)
          .first<{ id?: string }>();
        if (!branchExists?.id) {
          return jsonResponse({ ok: false, error: 'الفرع المختار غير موجود' }, 400);
        }
        if (!name) {
          return jsonResponse({ ok: false, error: 'اسم منطقة التوصيل مطلوب' }, 400);
        }
        if (!Number.isFinite(deliveryFeeNum) || deliveryFeeNum < 0) {
          return jsonResponse({ ok: false, error: 'سعر التوصيل غير صالح' }, 400);
        }
        if (!Number.isFinite(estMinutesNum) || estMinutesNum < 0) {
          return jsonResponse({ ok: false, error: 'وقت التوصيل المتوقع غير صالح' }, 400);
        }

        const deliveryFee = Math.round(deliveryFeeNum * 100) / 100;
        const estimatedMinutes = Math.round(estMinutesNum);
        const isActive = body.isActive === false ? 0 : 1;
        const sortOrder = Number.isFinite(Number(body.sortOrder))
          ? Math.round(Number(body.sortOrder))
          : 0;
        const now = new Date().toISOString();

        await db
          .prepare(
            `UPDATE delivery_zones
             SET branch_id = ?, name = ?, delivery_fee = ?, estimated_minutes = ?,
                 is_active = ?, sort_order = ?, updated_at = ?
             WHERE id = ?`
          )
          .bind(branchId, name, deliveryFee, estimatedMinutes, isActive, sortOrder, now, p1)
          .run();

        const updated = await db
          .prepare(`SELECT * FROM delivery_zones WHERE id = ? LIMIT 1`)
          .bind(p1)
          .first<Record<string, unknown>>();
        return jsonResponse(
          { ok: true, zone: updated ? mapZoneRow(updated) : null },
          200,
          NO_STORE_HEADERS
        );
      }

      if (method === 'PATCH' && p1 && p2 === 'toggle') {
        const existing = await db
          .prepare(`SELECT id, is_active FROM delivery_zones WHERE id = ? LIMIT 1`)
          .bind(p1)
          .first<{ id?: string; is_active?: number }>();
        if (!existing?.id) {
          return jsonResponse({ ok: false, error: 'منطقة التوصيل غير موجودة' }, 404);
        }
        const body = await readJsonBody(request);
        const nextActive =
          typeof body.isActive === 'boolean'
            ? body.isActive
              ? 1
              : 0
            : Number(existing.is_active ?? 1) === 1
            ? 0
            : 1;
        await db
          .prepare(`UPDATE delivery_zones SET is_active = ?, updated_at = ? WHERE id = ?`)
          .bind(nextActive, new Date().toISOString(), p1)
          .run();

        const updated = await db
          .prepare(`SELECT * FROM delivery_zones WHERE id = ? LIMIT 1`)
          .bind(p1)
          .first<Record<string, unknown>>();
        return jsonResponse(
          { ok: true, zone: updated ? mapZoneRow(updated) : null },
          200,
          NO_STORE_HEADERS
        );
      }

      if (method === 'DELETE' && p1 && !p2) {
        const res = await db
          .prepare(`DELETE FROM delivery_zones WHERE id = ?`)
          .bind(p1)
          .run();
        if (Number(res.meta?.changes || 0) === 0) {
          return jsonResponse({ ok: false, error: 'منطقة التوصيل غير موجودة' }, 404);
        }
        return jsonResponse({ ok: true }, 200, NO_STORE_HEADERS);
      }
    }

    // ── DISCOUNT CODES ─────────────────────────────────────────
    if (p0 === 'discount-codes') {
      if (method === 'POST' && p1 === 'validate' && !p2) {
        const body = await readJsonBody(request);
        const code = normalizeDiscountCode(body.code);
        if (!code) {
          return jsonResponse({ ok: false, error: 'يرجى إدخال كود الخصم' }, 400);
        }
        const subtotalNum = Number(body.subtotal ?? 0);
        if (!Number.isFinite(subtotalNum) || subtotalNum < 0) {
          return jsonResponse({ ok: false, error: 'مجموع الطلب غير صالح' }, 400);
        }
        const branchId = String(body.branchId || '').trim();
        const row = await db
          .prepare(`SELECT * FROM discount_codes WHERE upper(code) = ? LIMIT 1`)
          .bind(code)
          .first<Record<string, unknown>>();
        if (!row) {
          return jsonResponse(
            {
              ok: false,
              reason: 'not_found',
              error: 'كود الخصم غير صحيح أو غير موجود',
            },
            400,
            NO_STORE_HEADERS
          );
        }
        const dc = mapDiscountCodeRow(row);
        const evalRes = evaluateDiscountCode(dc, {
          subtotal: subtotalNum,
          branchId,
        });
        if (!evalRes.ok) {
          return jsonResponse(
            {
              ok: false,
              reason: evalRes.reason,
              error: evalRes.error,
            },
            400,
            NO_STORE_HEADERS
          );
        }
        const cleanSubtotal = Math.max(0, Math.round(subtotalNum * 100) / 100);
        return jsonResponse(
          {
            ok: true,
            discountCode: {
              id: dc.id,
              code: dc.code,
              discountType: dc.discountType,
              discountValue: dc.discountValue,
              minOrderAmount: dc.minOrderAmount,
              maxDiscountAmount: dc.maxDiscountAmount,
              branchId: dc.branchId,
            },
            discountAmount: evalRes.discountAmount,
            subtotal: cleanSubtotal,
            totalAfterDiscount: Math.max(
              0,
              Math.round((cleanSubtotal - evalRes.discountAmount) * 100) / 100
            ),
          },
          200,
          NO_STORE_HEADERS
        );
      }

      const denied = await requireAuth(request, db, env);
      if (denied) return denied;

      if (method === 'GET' && !p1) {
        const res = await db
          .prepare(`SELECT * FROM discount_codes ORDER BY created_at DESC`)
          .all<Record<string, unknown>>();
        return jsonResponse(
          {
            ok: true,
            discountCodes: (res.results || []).map(mapDiscountCodeRow),
          },
          200,
          NO_STORE_HEADERS
        );
      }

      if (method === 'POST' && !p1) {
        const body = await readJsonBody(request);
        const check = validateDiscountCodePayload({
          code: body.code,
          discountType: body.discountType,
          discountValue: body.discountValue,
          minOrderAmount: body.minOrderAmount,
          maxDiscountAmount: body.maxDiscountAmount,
          usageLimit: body.usageLimit,
          startsAt: body.startsAt,
          expiresAt: body.expiresAt,
          branchId: body.branchId,
          isActive: body.isActive,
        });
        if (!check.ok) {
          return jsonResponse({ ok: false, error: check.error }, 400);
        }
        const data = check.data;
        const dup = await db
          .prepare(`SELECT id FROM discount_codes WHERE upper(code) = ? LIMIT 1`)
          .bind(data.code)
          .first<{ id?: string }>();
        if (dup?.id) {
          return jsonResponse(
            {
              ok: false,
              error: `كود الخصم "${data.code}" موجود بالفعل، يرجى اختيار كود آخر`,
            },
            409
          );
        }
        if (data.branchId) {
          const br = await db
            .prepare(
              `SELECT id FROM branches WHERE id = ? AND (menu_id IS NULL OR menu_id = '') LIMIT 1`
            )
            .bind(data.branchId)
            .first<{ id?: string }>();
          if (!br?.id) {
            return jsonResponse({ ok: false, error: 'الفرع المختار غير موجود' }, 400);
          }
        }
        const now = new Date().toISOString();
        const id = `dc-${Date.now()}-${bytesToHex(crypto.getRandomValues(new Uint8Array(2)))}`;
        try {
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
              data.code,
              data.discountType,
              data.discountValue,
              data.minOrderAmount,
              data.maxDiscountAmount,
              data.usageLimit,
              data.startsAt,
              data.expiresAt,
              data.branchId,
              data.isActive ? 1 : 0,
              now,
              now
            )
            .run();
        } catch (err: any) {
          if (String(err?.message || '').toLowerCase().includes('unique')) {
            return jsonResponse(
              {
                ok: false,
                error: `كود الخصم "${data.code}" موجود بالفعل، يرجى اختيار كود آخر`,
              },
              409
            );
          }
          throw err;
        }
        const created = await db
          .prepare(`SELECT * FROM discount_codes WHERE id = ? LIMIT 1`)
          .bind(id)
          .first<Record<string, unknown>>();
        return jsonResponse(
          { ok: true, discountCode: created ? mapDiscountCodeRow(created) : null },
          200,
          NO_STORE_HEADERS
        );
      }

      if (method === 'PUT' && p1 && !p2) {
        const existing = await db
          .prepare(`SELECT id FROM discount_codes WHERE id = ? LIMIT 1`)
          .bind(p1)
          .first<{ id?: string }>();
        if (!existing?.id) {
          return jsonResponse({ ok: false, error: 'كود الخصم غير موجود' }, 404);
        }
        const body = await readJsonBody(request);
        const check = validateDiscountCodePayload({
          code: body.code,
          discountType: body.discountType,
          discountValue: body.discountValue,
          minOrderAmount: body.minOrderAmount,
          maxDiscountAmount: body.maxDiscountAmount,
          usageLimit: body.usageLimit,
          startsAt: body.startsAt,
          expiresAt: body.expiresAt,
          branchId: body.branchId,
          isActive: body.isActive,
        });
        if (!check.ok) {
          return jsonResponse({ ok: false, error: check.error }, 400);
        }
        const data = check.data;
        const dup = await db
          .prepare(`SELECT id FROM discount_codes WHERE upper(code) = ? AND id != ? LIMIT 1`)
          .bind(data.code, p1)
          .first<{ id?: string }>();
        if (dup?.id) {
          return jsonResponse(
            {
              ok: false,
              error: `كود الخصم "${data.code}" موجود بالفعل لكود آخر`,
            },
            409
          );
        }
        if (data.branchId) {
          const br = await db
            .prepare(
              `SELECT id FROM branches WHERE id = ? AND (menu_id IS NULL OR menu_id = '') LIMIT 1`
            )
            .bind(data.branchId)
            .first<{ id?: string }>();
          if (!br?.id) {
            return jsonResponse({ ok: false, error: 'الفرع المختار غير موجود' }, 400);
          }
        }
        try {
          await db
            .prepare(
              `UPDATE discount_codes
               SET code = ?, discount_type = ?, discount_value = ?, min_order_amount = ?,
                   max_discount_amount = ?, usage_limit = ?, starts_at = ?, expires_at = ?,
                   branch_id = ?, is_active = ?, updated_at = ?
               WHERE id = ?`
            )
            .bind(
              data.code,
              data.discountType,
              data.discountValue,
              data.minOrderAmount,
              data.maxDiscountAmount,
              data.usageLimit,
              data.startsAt,
              data.expiresAt,
              data.branchId,
              data.isActive ? 1 : 0,
              new Date().toISOString(),
              p1
            )
            .run();
        } catch (err: any) {
          if (String(err?.message || '').toLowerCase().includes('unique')) {
            return jsonResponse(
              {
                ok: false,
                error: `كود الخصم "${data.code}" موجود بالفعل لكود آخر`,
              },
              409
            );
          }
          throw err;
        }
        const updated = await db
          .prepare(`SELECT * FROM discount_codes WHERE id = ? LIMIT 1`)
          .bind(p1)
          .first<Record<string, unknown>>();
        return jsonResponse(
          { ok: true, discountCode: updated ? mapDiscountCodeRow(updated) : null },
          200,
          NO_STORE_HEADERS
        );
      }

      if (method === 'PATCH' && p1 && p2 === 'toggle') {
        const existing = await db
          .prepare(`SELECT id, is_active FROM discount_codes WHERE id = ? LIMIT 1`)
          .bind(p1)
          .first<{ id?: string; is_active?: number }>();
        if (!existing?.id) {
          return jsonResponse({ ok: false, error: 'كود الخصم غير موجود' }, 404);
        }
        const body = await readJsonBody(request);
        const nextActive =
          typeof body.isActive === 'boolean'
            ? body.isActive
              ? 1
              : 0
            : Number(existing.is_active ?? 1) === 1
            ? 0
            : 1;
        await db
          .prepare(`UPDATE discount_codes SET is_active = ?, updated_at = ? WHERE id = ?`)
          .bind(nextActive, new Date().toISOString(), p1)
          .run();
        const updated = await db
          .prepare(`SELECT * FROM discount_codes WHERE id = ? LIMIT 1`)
          .bind(p1)
          .first<Record<string, unknown>>();
        return jsonResponse(
          { ok: true, discountCode: updated ? mapDiscountCodeRow(updated) : null },
          200,
          NO_STORE_HEADERS
        );
      }

      if (method === 'DELETE' && p1 && !p2) {
        const res = await db
          .prepare(`DELETE FROM discount_codes WHERE id = ?`)
          .bind(p1)
          .run();
        if (Number(res.meta?.changes || 0) === 0) {
          return jsonResponse({ ok: false, error: 'كود الخصم غير موجود' }, 404);
        }
        return jsonResponse({ ok: true }, 200, NO_STORE_HEADERS);
      }
    }

    // ── ORDERS ─────────────────────────────────────────────────
    if (p0 === 'orders') {
      if (method === 'POST' && !p1) {
        const body = await readJsonBody(request);
        const customerName = String(body.customerName || '').trim();
        const customerAddress = String(body.customerAddress || '').trim();
        const orderType = body.orderType === 'pickup' ? 'pickup' : 'delivery';
        const requestedBranchId = String(body.branchId || '').trim();
        const requestedZoneId = String(body.deliveryZoneId || '').trim();
        const requestedDiscountCode = normalizeDiscountCode(body.discountCode);
        const paymentMethod =
          body.paymentMethod === 'vodafone_cash' || body.paymentMethod === 'instapay'
            ? body.paymentMethod
            : 'cash';
        const rawItems = Array.isArray(body.items) ? body.items : [];

        if (!customerName) {
          return jsonResponse({ ok: false, error: 'يرجى إدخال اسم العميل' }, 400);
        }

        const primaryPhoneCheck = validateEgyptianMobile(
          String(body.customerPhone || ''),
          { required: true, labelAr: 'رقم الموبايل الأساسي' }
        );
        if (!primaryPhoneCheck.ok) {
          return jsonResponse({ ok: false, error: primaryPhoneCheck.error }, 400);
        }

        const secondaryPhoneCheck = validateEgyptianMobile(
          String(body.secondaryPhone || ''),
          { required: false, labelAr: 'رقم الهاتف الإضافي' }
        );
        if (!secondaryPhoneCheck.ok) {
          return jsonResponse({ ok: false, error: secondaryPhoneCheck.error }, 400);
        }

        const whatsappCheck = validateEgyptianMobile(
          String(body.whatsappNumber || ''),
          { required: false, labelAr: 'رقم الواتساب' }
        );
        if (!whatsappCheck.ok) {
          return jsonResponse({ ok: false, error: whatsappCheck.error }, 400);
        }

        const landlineCheck = validateEgyptianLandline(
          String(body.landline || '')
        );
        if (!landlineCheck.ok) {
          return jsonResponse({ ok: false, error: landlineCheck.error }, 400);
        }

        const coordsCheck = validateEgyptCustomerCoordinates(
          body.customerLatitude,
          body.customerLongitude
        );
        if (!coordsCheck.ok) {
          return jsonResponse({ ok: false, error: coordsCheck.error }, 400);
        }

        if (orderType === 'delivery' && !customerAddress) {
          return jsonResponse({ ok: false, error: 'يرجى كتابة عنوان التوصيل بالتفصيل' }, 400);
        }
        if (rawItems.length === 0) {
          return jsonResponse({ ok: false, error: 'السلة فارغة' }, 400);
        }

        let resolvedBranchId = '';
        let resolvedBranchName = '';
        let resolvedZoneId = '';
        let resolvedZoneName = '';
        let serverDeliveryFee = 0;

        if (orderType === 'delivery') {
          if (!requestedBranchId || !requestedZoneId) {
            return jsonResponse(
              { ok: false, error: 'يرجى اختيار الفرع ومنطقة التوصيل أولاً' },
              400
            );
          }
          const branchRow = await db
            .prepare(
              `SELECT id, name, name_ar, name_en, is_active
               FROM branches
               WHERE id = ? AND (menu_id IS NULL OR menu_id = '')
               LIMIT 1`
            )
            .bind(requestedBranchId)
            .first<Record<string, unknown>>();
          if (!branchRow || Number(branchRow.is_active ?? 1) === 0) {
            return jsonResponse(
              { ok: false, error: 'الفرع المختار غير متاح حالياً' },
              400
            );
          }

          const zoneRow = await db
            .prepare(
              `SELECT id, branch_id, name, delivery_fee, is_active
               FROM delivery_zones
               WHERE id = ?
               LIMIT 1`
            )
            .bind(requestedZoneId)
            .first<Record<string, unknown>>();
          if (!zoneRow || Number(zoneRow.is_active ?? 1) === 0) {
            return jsonResponse(
              { ok: false, error: 'منطقة التوصيل المختارة غير متاحة حالياً' },
              400
            );
          }
          if (String(zoneRow.branch_id || '') !== String(branchRow.id || '')) {
            return jsonResponse(
              { ok: false, error: 'منطقة التوصيل المختارة لا تتبع هذا الفرع' },
              400
            );
          }

          resolvedBranchId = String(branchRow.id || '');
          resolvedBranchName = String(
            branchRow.name || branchRow.name_ar || branchRow.name_en || ''
          );
          resolvedZoneId = String(zoneRow.id || '');
          resolvedZoneName = String(zoneRow.name || '');
          serverDeliveryFee = Math.max(
            0,
            Math.round(Number(zoneRow.delivery_fee || 0) * 100) / 100
          );
        } else if (requestedBranchId) {
          const branchRow = await db
            .prepare(
              `SELECT id, name, name_ar, name_en, is_active
               FROM branches
               WHERE id = ? AND (menu_id IS NULL OR menu_id = '')
               LIMIT 1`
            )
            .bind(requestedBranchId)
            .first<Record<string, unknown>>();
          if (branchRow && Number(branchRow.is_active ?? 1) !== 0) {
            resolvedBranchId = String(branchRow.id || '');
            resolvedBranchName = String(
              branchRow.name || branchRow.name_ar || branchRow.name_en || ''
            );
          }
        }

        // Never trust browser prices or size names: resolve strictly from D1 products & product_sizes
        const reqMenuId = String(body.menuId || body.shortCode || '').trim();
        const reqShortCode = String(body.shortCode || body.menuId || '').trim();
        const menuRow = await db
          .prepare(
            `SELECT id FROM menus WHERE (id = ? OR short_code = ?) AND deleted_at IS NULL LIMIT 1`
          )
          .bind(reqMenuId, reqShortCode)
          .first<{ id?: string }>();
        if (!menuRow?.id) {
          return jsonResponse({ ok: false, error: 'المنيو غير موجود أو تم إيقافه' }, 400);
        }
        const realMenuId = String(menuRow.id);

        const items: Array<{
          itemId: string;
          sizeId: string;
          sizeName: string;
          nameAr: string;
          nameEn: string;
          quantity: number;
          unitPrice: number;
          notes: string;
          lineTotal: number;
        }> = [];

        for (const raw of rawItems) {
          const rawItemId = String(raw?.itemId || '').trim();
          const rawSizeId = String(raw?.sizeId || '').trim();
          const qtyNum = Number(raw?.quantity);
          if (!rawItemId) {
            return jsonResponse({ ok: false, error: 'يوجد صنف غير معروف في السلة' }, 400);
          }
          if (!Number.isFinite(qtyNum) || qtyNum < 1 || qtyNum > 99) {
            return jsonResponse({ ok: false, error: 'كمية الصنف يجب أن تكون بين 1 و 99' }, 400);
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
            return jsonResponse(
              {
                ok: false,
                error: 'أحد الأصناف في السلة لم يعد متاحاً — يرجى تحديث المنيو والمحاولة مرة أخرى',
              },
              400
            );
          }
          if (Number(prod.is_available ?? 1) === 0) {
            const label = prod.name_ar || prod.name_en || rawItemId;
            return jsonResponse({ ok: false, error: `الصنف "${label}" غير متاح حالياً` }, 400);
          }

          const nameAr = String(prod.name_ar || '');
          const nameEn = String(prod.name_en || '');
          const displayLabel = nameAr || nameEn || rawItemId;
          const hasSizes = Number(prod.has_sizes ?? 0) === 1;
          const cleanNotes =
            typeof raw?.notes === 'string' ? raw.notes.trim().slice(0, 200) : '';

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
                return jsonResponse(
                  { ok: false, error: `يرجى اختيار حجم الصنف "${displayLabel}" قبل إتمام الطلب` },
                  400
                );
              }
              const matchedSize = activeSizes.find((s) => String(s.id) === rawSizeId);
              if (!matchedSize) {
                return jsonResponse(
                  { ok: false, error: `الحجم المختار للصنف "${displayLabel}" غير متاح أو غير صحيح` },
                  400
                );
              }
              const unitPrice = roundOrderAmount(Math.max(0, Number(matchedSize.price || 0)));
              if (unitPrice <= 0) {
                return jsonResponse(
                  { ok: false, error: `سعر الحجم المختار للصنف "${displayLabel}" غير صالح` },
                  400
                );
              }
              items.push({
                itemId: rawItemId,
                sizeId: String(matchedSize.id),
                sizeName: String(matchedSize.name || '').trim(),
                nameAr,
                nameEn,
                quantity: qty,
                unitPrice,
                notes: cleanNotes,
                lineTotal: roundOrderAmount(qty * unitPrice),
              });
              continue;
            }
          }

          const basePrice = roundOrderAmount(Math.max(0, Number(prod.price || 0)));
          items.push({
            itemId: rawItemId,
            sizeId: '',
            sizeName: '',
            nameAr,
            nameEn,
            quantity: qty,
            unitPrice: basePrice,
            notes: cleanNotes,
            lineTotal: roundOrderAmount(qty * basePrice),
          });
        }

        const subtotal = roundOrderAmount(
          items.reduce((sum, it) => sum + it.lineTotal, 0)
        );

        let resolvedDiscountCodeId = '';
        let resolvedDiscountCode = '';
        let resolvedDiscountAmount = 0;

        if (requestedDiscountCode) {
          const dcRow = await db
            .prepare(`SELECT * FROM discount_codes WHERE upper(code) = ? LIMIT 1`)
            .bind(requestedDiscountCode)
            .first<Record<string, unknown>>();
          if (!dcRow) {
            return jsonResponse(
              {
                ok: false,
                error:
                  'كود الخصم المستخدم غير صحيح أو تم حذفه — يرجى إزالة الكود وإعادة المحاولة',
              },
              400
            );
          }
          const dcRecord = mapDiscountCodeRow(dcRow);
          const dcCheck = evaluateDiscountCode(dcRecord, {
            subtotal,
            branchId: resolvedBranchId,
          });
          if (!dcCheck.ok) {
            return jsonResponse(
              {
                ok: false,
                error: `تعذر إتمام الطلب: ${dcCheck.error}`,
              },
              400
            );
          }
          resolvedDiscountCodeId = dcRecord.id;
          resolvedDiscountCode = dcRecord.code;
          resolvedDiscountAmount = dcCheck.discountAmount;
        }

        const totals = computeOrderTotals({
          subtotal,
          discountAmount: resolvedDiscountAmount,
          deliveryFee: serverDeliveryFee,
          orderType,
        });
        const now = new Date().toISOString();
        const orderId = `ord-${Date.now()}-${bytesToHex(crypto.getRandomValues(new Uint8Array(2)))}`;
        const orderNumber = `ORD-${Date.now().toString().slice(-6)}`;
        const waUrl = String(body.whatsappUrl || '').trim();
        const waTargetMatch = waUrl.match(/^https:\/\/wa\.me\/(\d+)/i);
        const safeRestName = String(body.restaurantName || 'Restaurant');
        const safeCustName = customerName.slice(0, 120);
        const safeAddress = customerAddress.slice(0, 300);
        const safeNotes = String(body.notes || '').trim().slice(0, 400);
        let safeWaUrl = '';
        if (waTargetMatch?.[1]) {
          const authoritativeMsg = buildOrderWhatsAppMessage({
            orderId,
            restaurantName: safeRestName,
            customerName: safeCustName,
            customerPhone: primaryPhoneCheck.value,
            secondaryPhone: secondaryPhoneCheck.value,
            whatsappNumber: whatsappCheck.value,
            landline: landlineCheck.value,
            orderType,
            branchName: resolvedBranchName,
            deliveryZoneName: resolvedZoneName,
            customerAddress: safeAddress,
            customerMapsUrl: coordsCheck.mapsUrl,
            paymentMethod,
            items,
            subtotal: totals.subtotal,
            discountCode: resolvedDiscountCode,
            discountAmount: totals.discountAmount,
            deliveryFee: totals.deliveryFee,
            total: totals.total,
            orderNotes: safeNotes,
            lang: 'ar',
          });
          safeWaUrl = `https://wa.me/${waTargetMatch[1]}?text=${encodeURIComponent(authoritativeMsg)}`;
        }

        const order = {
          id: orderId,
          orderNumber,
          menuId: realMenuId,
          shortCode: reqShortCode || realMenuId,
          restaurantName: safeRestName,
          branchId: resolvedBranchId,
          branchName: resolvedBranchName,
          deliveryZoneId: resolvedZoneId,
          deliveryZoneName: resolvedZoneName,
          discountCodeId: resolvedDiscountCodeId,
          discountCode: resolvedDiscountCode,
          discountAmount: totals.discountAmount,
          customerName: safeCustName,
          customerPhone: primaryPhoneCheck.value,
          secondaryPhone: secondaryPhoneCheck.value,
          whatsappNumber: whatsappCheck.value,
          landline: landlineCheck.value,
          customerAddress: safeAddress,
          customerLatitude: coordsCheck.latitude,
          customerLongitude: coordsCheck.longitude,
          customerMapsUrl: coordsCheck.mapsUrl,
          orderType,
          paymentMethod,
          notes: safeNotes,
          subtotal: totals.subtotal,
          deliveryFee: totals.deliveryFee,
          total: totals.total,
          status: 'new',
          items,
          whatsappUrl: safeWaUrl,
          createdAt: now,
          updatedAt: now,
        };

        const stmts: D1PreparedStatement[] = [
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
              order.branchId,
              order.branchName,
              order.deliveryZoneId,
              order.deliveryZoneName,
              order.discountCodeId,
              order.discountCode,
              order.discountAmount,
              order.customerName,
              order.customerPhone,
              order.secondaryPhone,
              order.whatsappNumber,
              order.landline,
              order.customerAddress,
              order.customerLatitude,
              order.customerLongitude,
              order.customerMapsUrl,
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
              order.updatedAt
            ),
        ];
        items.forEach((it, i) => {
          stmts.push(
            db
              .prepare(
                `INSERT INTO order_items (id, order_id, item_id, size_id, size_name, name_ar, name_en, quantity, unit_price, notes, line_total)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
              )
              .bind(
                `${order.id}::${i + 1}`,
                order.id,
                it.itemId,
                it.sizeId,
                it.sizeName,
                it.nameAr,
                it.nameEn,
                it.quantity,
                it.unitPrice,
                it.notes,
                it.lineTotal
              )
          );
        });
        await db.batch(stmts);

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
              return jsonResponse(
                {
                  ok: false,
                  error: 'تم استنفاد الحد الأقصى لاستخدام كود الخصم أو لم يعد صالحاً',
                },
                400
              );
            }
          } catch (incErr) {
            await db
              .batch([
                db.prepare(`DELETE FROM order_items WHERE order_id = ?`).bind(order.id),
                db.prepare(`DELETE FROM orders WHERE id = ?`).bind(order.id),
              ])
              .catch(() => {});
            throw incErr;
          }
        }

        return jsonResponse({ ok: true, order });
      }

      if (method === 'GET' && !p1) {
        const denied = await requireAuth(request, db, env);
        if (denied) return denied;
        const res = await db
          .prepare(`SELECT * FROM orders ORDER BY created_at DESC LIMIT 300`)
          .all<Record<string, unknown>>();
        const orders = (res.results || []).map((row) => {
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
        return jsonResponse({ ok: true, orders }, 200, NO_STORE_HEADERS);
      }

      if (method === 'PATCH' && p1 && p2 === 'status') {
        const denied = await requireAuth(request, db, env);
        if (denied) return denied;
        const body = await readJsonBody(request);
        const status = String(body.status || '').trim();
        if (!['new', 'confirmed', 'preparing', 'delivered', 'cancelled'].includes(status)) {
          return jsonResponse({ ok: false, error: 'Invalid order status' }, 400);
        }
        const res = await db
          .prepare(`UPDATE orders SET status = ?, updated_at = ? WHERE id = ? OR order_number = ?`)
          .bind(status, new Date().toISOString(), p1, p1)
          .run();
        if (Number(res.meta?.changes || 0) === 0) {
          return jsonResponse({ ok: false, error: 'Order not found' }, 404);
        }
        return jsonResponse({ ok: true, status }, 200, NO_STORE_HEADERS);
      }
    }

    // ── BACKUP & MIGRATE ───────────────────────────────────────
    if (method === 'POST' && p0 === 'migrate') {
      const denied = await requireAuth(request, db, env);
      if (denied) return denied;
      return jsonResponse({ ok: true, mode: 'd1', connected: true });
    }

    if (p0 === 'backup') {
      const denied = await requireAuth(request, db, env);
      if (denied) return denied;
      if (method === 'GET' && p1 === 'status') {
        const DAY_MS = 24 * 60 * 60 * 1000;
        const THIRTY_DAYS_MS = 30 * DAY_MS;
        const now = Date.now();
        const lastBackupAt = await getSiteSetting(db, 'last_backup_at');
        const dismissedUntil = await getSiteSetting(db, 'backup_reminder_dismissed_until');

        let firstSeenAt = await getSiteSetting(db, 'first_seen_at');
        if (!firstSeenAt) {
          firstSeenAt = new Date(now).toISOString();
          await setSiteSetting(db, 'first_seen_at', firstSeenAt);
        }

        let referenceMs: number | null = null;
        if (lastBackupAt) {
          const parsed = Date.parse(lastBackupAt);
          if (!Number.isNaN(parsed)) referenceMs = parsed;
        } else {
          let oldestMs = Date.parse(firstSeenAt);
          const oldestMenuRow = await db
            .prepare(`SELECT MIN(created_at) AS oldest FROM menus WHERE deleted_at IS NULL`)
            .first<{ oldest?: string | null }>();
          if (oldestMenuRow?.oldest) {
            const ms = Date.parse(String(oldestMenuRow.oldest));
            if (!Number.isNaN(ms) && (Number.isNaN(oldestMs) || ms < oldestMs)) {
              oldestMs = ms;
            }
          }
          if (!Number.isNaN(oldestMs)) referenceMs = oldestMs;
        }

        const elapsedMs = referenceMs !== null ? Math.max(0, now - referenceMs) : 0;
        const daysSinceLastBackup =
          lastBackupAt || elapsedMs >= THIRTY_DAYS_MS ? Math.floor(elapsedMs / DAY_MS) : null;
        const dismissedMs = dismissedUntil ? Date.parse(dismissedUntil) : 0;
        const isDismissed = !Number.isNaN(dismissedMs) && dismissedMs > now;
        const shouldRemind = elapsedMs >= THIRTY_DAYS_MS && !isDismissed;

        return jsonResponse({
          lastBackupAt: lastBackupAt || null,
          dismissedUntil: dismissedUntil || null,
          daysSinceLastBackup,
          shouldRemind,
        });
      }
      if (method === 'POST' && p1 === 'dismiss-reminder') {
        const dismissedUntil = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
        await setSiteSetting(db, 'backup_reminder_dismissed_until', dismissedUntil);
        return jsonResponse({ ok: true, dismissedUntil });
      }
      if (method === 'GET' && p1 === 'download') {
        const now = new Date();
        const dateStr = now.toISOString().slice(0, 10);
        const filename = `backup-${dateStr}.sql`;
        const tablesRes = await db
          .prepare(`SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY rowid ASC`)
          .all<{ name?: string; sql?: string }>();
        const lines = [
          `-- Menu Maker Cloudflare D1 SQL Backup`,
          `-- Generated at: ${now.toISOString()}`,
          `PRAGMA foreign_keys=OFF;`,
          '',
        ];
        for (const t of tablesRes.results || []) {
          const tableName = String(t.name || '');
          if (!tableName || tableName === 'admin_credentials') continue;
          const qName = `"${tableName.replace(/"/g, '""')}"`;
          lines.push(`DROP TABLE IF EXISTS ${qName};`);
          if (t.sql) lines.push(`${String(t.sql).replace(/;+\s*$/, '')};`);
          const dataRes = await db.prepare(`SELECT * FROM ${qName}`).all<Record<string, unknown>>();
          const rows = dataRes.results || [];
          if (rows.length > 0) {
            const cols = Object.keys(rows[0]);
            const colsSql = cols.map((c) => `"${c.replace(/"/g, '""')}"`).join(', ');
            for (const row of rows) {
              const valsSql = cols.map((c) => escapeSqlValue(row[c])).join(', ');
              lines.push(`INSERT INTO ${qName} (${colsSql}) VALUES (${valsSql});`);
            }
          }
          lines.push('');
        }
        lines.push(`PRAGMA foreign_keys=ON;`);
        await setSiteSetting(db, 'last_backup_at', now.toISOString());
        return new Response(lines.join('\n'), {
          status: 200,
          headers: {
            'Content-Type': 'application/sql; charset=utf-8',
            'Content-Disposition': `attachment; filename="${filename}"`,
            'X-Backup-Filename': filename,
            'Cache-Control': 'no-store',
          },
        });
      }
      if (method === 'POST' && p1 === 'restore') {
        const body = await readJsonBody(request);
        const sqlText = typeof body.sql === 'string' ? body.sql : '';
        if (!sqlText.trim()) {
          return jsonResponse({ ok: false, error: 'Empty SQL backup content' }, 400);
        }
        if (sqlText.length > 25 * 1024 * 1024) {
          return jsonResponse({ ok: false, error: 'SQL backup file exceeds 25MB limit' }, 400);
        }
        const rawStatements = splitSqlStatements(sqlText);
        if (rawStatements.length === 0) {
          return jsonResponse({ ok: false, error: 'No SQL statements found in backup file' }, 400);
        }
        const forbiddenPatterns = [
          /\bATTACH\b/i,
          /\bDETACH\b/i,
          /\bLOAD_EXTENSION\b/i,
          /\bADMIN_CREDENTIALS\b/i,
          /\bVACUUM\s+INTO\b/i,
        ];
        const allowedStart =
          /^(BEGIN|COMMIT|ROLLBACK|PRAGMA|DROP\s+TABLE|CREATE\s+TABLE|CREATE\s+(UNIQUE\s+)?INDEX|ALTER\s+TABLE|INSERT\s+(OR\s+REPLACE\s+|OR\s+IGNORE\s+)?INTO|DELETE\s+FROM|UPDATE\s+)/i;
        for (const stmt of rawStatements) {
          for (const pat of forbiddenPatterns) {
            if (pat.test(stmt)) {
              return jsonResponse({ ok: false, error: 'Unsafe SQL statement rejected during restore' }, 400);
            }
          }
          if (!allowedStart.test(stmt.trim())) {
            return jsonResponse({ ok: false, error: 'Unsupported SQL statement type in backup file' }, 400);
          }
        }
        const tablesSet = new Set<string>();
        for (const stmt of rawStatements) {
          const m = stmt.match(
            /^(?:CREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?|INSERT\s+(?:OR\s+(?:REPLACE|IGNORE)\s+)?INTO)\s+"?([a-zA-Z0-9_]+)"?/i
          );
          if (m?.[1] && m[1] !== 'admin_credentials') {
            tablesSet.add(m[1]);
          }
        }
        if (tablesSet.size === 0) {
          return jsonResponse(
            { ok: false, error: 'Backup file does not contain valid table definitions or rows' },
            400
          );
        }
        const executable = rawStatements.filter(
          (s) =>
            !/^(BEGIN(\s+TRANSACTION)?|COMMIT|ROLLBACK|PRAGMA\s+foreign_keys)/i.test(s.trim())
        );
        await db.prepare('PRAGMA foreign_keys=OFF').run();
        try {
          await db.batch(executable.map((sql) => db.prepare(sql)));
        } finally {
          await db.prepare('PRAGMA foreign_keys=ON').run();
          schemaReadyFor = null;
          await ensureSchemaAndSeed(env);
        }
        return jsonResponse({
          ok: true,
          statementsExecuted: executable.length,
          tablesRestored: Array.from(tablesSet),
        });
      }
    }

    return jsonResponse({ error: `API route not found: ${method} ${url.pathname}` }, 404);
  } catch (err: any) {
    return jsonResponse(
      { ok: false, error: err?.message || 'Internal Cloudflare Function error' },
      500,
      NO_STORE_HEADERS
    );
  }
}

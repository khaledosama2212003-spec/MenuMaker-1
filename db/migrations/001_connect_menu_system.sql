-- Menu Maker Full-Stack Connection Migration
-- Safe idempotent migration for Cloudflare D1 (SQLite) — binding name: DB

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL DEFAULT 'Admin',
  role TEXT NOT NULL DEFAULT 'owner',
  password_hash TEXT NOT NULL DEFAULT '',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS admins (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL DEFAULT 'Admin',
  role TEXT NOT NULL DEFAULT 'owner',
  password_hash TEXT NOT NULL DEFAULT '',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS menus (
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
);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  menu_id TEXT NOT NULL,
  name_ar TEXT NOT NULL DEFAULT '',
  name_en TEXT NOT NULL DEFAULT '',
  sort_order INTEGER DEFAULT 0,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS products (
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
);

CREATE TABLE IF NOT EXISTS menu_items (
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
);

CREATE TABLE IF NOT EXISTS images (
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
);

CREATE INDEX IF NOT EXISTS idx_images_public_id ON images(public_id);
CREATE INDEX IF NOT EXISTS idx_images_menu_id ON images(menu_id);

CREATE TABLE IF NOT EXISTS branches (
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
);

CREATE TABLE IF NOT EXISTS social_links (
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
);

CREATE TABLE IF NOT EXISTS template_settings (
  template_id TEXT PRIMARY KEY,
  colors TEXT NOT NULL DEFAULT '{}',
  fonts TEXT NOT NULL DEFAULT '{}',
  design TEXT NOT NULL DEFAULT '{}',
  layout_order TEXT NOT NULL DEFAULT '[]',
  backgrounds TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT '',
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS site_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT '',
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS admin_credentials (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT '',
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS orders (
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
);

CREATE TABLE IF NOT EXISTS order_items (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  item_id TEXT NOT NULL DEFAULT '',
  name_ar TEXT NOT NULL DEFAULT '',
  name_en TEXT NOT NULL DEFAULT '',
  quantity INTEGER NOT NULL DEFAULT 1,
  unit_price REAL NOT NULL DEFAULT 0,
  notes TEXT DEFAULT '',
  line_total REAL NOT NULL DEFAULT 0
);

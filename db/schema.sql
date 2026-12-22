-- Menu Maker Cloudflare D1 Reference Schema (menumaker-db)
-- All tables, foreign keys, and indexes below are also automatically created
-- and migrated safely at runtime before any query runs.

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

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  token_hash TEXT UNIQUE NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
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
  name TEXT NOT NULL DEFAULT '',
  name_ar TEXT NOT NULL DEFAULT '',
  name_en TEXT NOT NULL DEFAULT '',
  description TEXT DEFAULT '',
  image_url TEXT DEFAULT '',
  sort_order INTEGER DEFAULT 0,
  is_active INTEGER DEFAULT 1,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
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
  has_sizes INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER DEFAULT 0,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE CASCADE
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
  has_sizes INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER DEFAULT 0,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS product_sizes (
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
);

CREATE TABLE IF NOT EXISTS branches (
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
);

CREATE TABLE IF NOT EXISTS delivery_zones (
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

CREATE TABLE IF NOT EXISTS discount_codes (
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
);

CREATE TABLE IF NOT EXISTS orders (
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
);

CREATE TABLE IF NOT EXISTS order_items (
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
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
CREATE INDEX IF NOT EXISTS idx_admins_email ON admins(email);
CREATE INDEX IF NOT EXISTS idx_admins_role ON admins(role);
CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_token_hash ON sessions(token_hash);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_menus_short_code ON menus(short_code);
CREATE INDEX IF NOT EXISTS idx_menus_status ON menus(menu_status);
CREATE INDEX IF NOT EXISTS idx_menus_deleted_at ON menus(deleted_at);
CREATE INDEX IF NOT EXISTS idx_categories_menu_id ON categories(menu_id);
CREATE INDEX IF NOT EXISTS idx_categories_sort_order ON categories(menu_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_products_menu_id ON products(menu_id);
CREATE INDEX IF NOT EXISTS idx_products_category_id ON products(category_id);
CREATE INDEX IF NOT EXISTS idx_products_available ON products(is_available);
CREATE INDEX IF NOT EXISTS idx_menu_items_menu_id ON menu_items(menu_id);
CREATE INDEX IF NOT EXISTS idx_menu_items_category_id ON menu_items(category_id);
CREATE INDEX IF NOT EXISTS idx_menu_items_available ON menu_items(is_available);
CREATE INDEX IF NOT EXISTS idx_branches_menu_id ON branches(menu_id);
CREATE INDEX IF NOT EXISTS idx_branches_active ON branches(is_active);
CREATE INDEX IF NOT EXISTS idx_delivery_zones_branch_id ON delivery_zones(branch_id);
CREATE INDEX IF NOT EXISTS idx_delivery_zones_active ON delivery_zones(is_active);
CREATE UNIQUE INDEX IF NOT EXISTS idx_discount_codes_code ON discount_codes(code);
CREATE INDEX IF NOT EXISTS idx_discount_codes_branch_id ON discount_codes(branch_id);
CREATE INDEX IF NOT EXISTS idx_discount_codes_active ON discount_codes(is_active);
CREATE INDEX IF NOT EXISTS idx_images_menu_id ON images(menu_id);
CREATE INDEX IF NOT EXISTS idx_images_public_id ON images(public_id);
CREATE INDEX IF NOT EXISTS idx_orders_menu_id ON orders(menu_id);
CREATE INDEX IF NOT EXISTS idx_orders_branch_id ON orders(branch_id);
CREATE INDEX IF NOT EXISTS idx_orders_delivery_zone_id ON orders(delivery_zone_id);
CREATE INDEX IF NOT EXISTS idx_orders_discount_code_id ON orders(discount_code_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders(created_at);
CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_order_items_item_id ON order_items(item_id);
CREATE INDEX IF NOT EXISTS idx_order_items_size_id ON order_items(size_id);
CREATE INDEX IF NOT EXISTS idx_product_sizes_product_id ON product_sizes(product_id);
CREATE INDEX IF NOT EXISTS idx_product_sizes_active ON product_sizes(is_active);

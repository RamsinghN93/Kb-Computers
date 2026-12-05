-- KB Computers D1 Schema (hardened)

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  price INTEGER NOT NULL CHECK (price >= 0),
  icon TEXT DEFAULT '🖥️',
  tag TEXT DEFAULT '',
  stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0)
);

CREATE TABLE IF NOT EXISTS repairs (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  device TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'Normal',
  problem TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Awaiting Accessories',
  created TEXT NOT NULL,
  updated_by TEXT DEFAULT '',
  updated_at TEXT DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_repairs_phone ON repairs(phone);
CREATE INDEX IF NOT EXISTS idx_repairs_id_phone ON repairs(id, phone);
CREATE INDEX IF NOT EXISTS idx_repairs_status ON repairs(status);

-- Demo products (safe to re-run)
INSERT OR IGNORE INTO products (id, name, price, icon, tag, stock) VALUES
  ('p1', '16GB DDR4 RAM', 2999, '🧠', 'Popular', 5),
  ('p2', '1TB NVMe SSD', 5499, '💾', 'Fast', 3),
  ('p3', 'Wireless Keyboard & Mouse', 899, '⌨️', 'Value', 8),
  ('p4', '650W Power Supply', 3499, '⚡', 'Build', 2);

-- Orders (cash and online). Safe to re-run.
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  rzp_order_id TEXT DEFAULT '',
  items TEXT NOT NULL,
  subtotal INTEGER NOT NULL,
  delivery_fee INTEGER NOT NULL DEFAULT 0,
  amount INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'INR',
  payment_method TEXT NOT NULL,
  delivery_type TEXT NOT NULL DEFAULT 'pickup',
  address TEXT DEFAULT '',
  city TEXT DEFAULT '',
  pin TEXT DEFAULT '',
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  customer_email TEXT DEFAULT '',
  status TEXT NOT NULL,
  created TEXT NOT NULL,
  payment_id TEXT DEFAULT '',
  paid_at TEXT DEFAULT '',
  courier TEXT DEFAULT '',
  consignment_no TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_orders_rzp ON orders(rzp_order_id);
CREATE INDEX IF NOT EXISTS idx_orders_id_phone ON orders(id, customer_phone);

-- Per-IP request counters for rate limiting (keys are hashed; no raw IPs stored).
CREATE TABLE IF NOT EXISTS rate_limits (
  k TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_rate_limits_window ON rate_limits(window_start);

-- Product photos (resized on the uploader's phone; stored as base64). Safe to re-run.
CREATE TABLE IF NOT EXISTS product_images (
  product_id TEXT PRIMARY KEY,
  mime TEXT NOT NULL,
  data TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL DEFAULT ''
);

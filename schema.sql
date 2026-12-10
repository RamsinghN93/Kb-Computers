-- KB Computers D1 Schema (hardened)

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  price INTEGER NOT NULL CHECK (price >= 0),
  icon TEXT DEFAULT '🖥️',
  tag TEXT DEFAULT '',
  stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
  category TEXT DEFAULT '',
  brand TEXT DEFAULT '',
  mrp INTEGER DEFAULT 0,
  description TEXT DEFAULT '',
  specs TEXT DEFAULT '',          -- one "Name: value" per line
  warranty TEXT DEFAULT ''
);

-- Customers asking to be told when an item is back in stock.
-- (Created automatically by the Worker too; listed here for new installs.)
CREATE TABLE IF NOT EXISTS stock_alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  created TEXT NOT NULL,
  informed_at TEXT NOT NULL DEFAULT '',
  UNIQUE (product_id, phone)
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

-- ===== GST billing (admin) =====
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT ''
);

-- Last invoice number used in each financial year ("26-27").
CREATE TABLE IF NOT EXISTS invoice_counter (
  fy TEXT PRIMARY KEY,
  last INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS invoices (
  id TEXT PRIMARY KEY,                -- e.g. KB/26-27/0001
  fy TEXT NOT NULL,
  seq INTEGER NOT NULL,
  type TEXT NOT NULL,                 -- counter | order | repair
  ref_id TEXT NOT NULL DEFAULT '',    -- order or repair ID
  created TEXT NOT NULL,
  customer TEXT NOT NULL,             -- JSON
  seller TEXT NOT NULL,               -- JSON snapshot of shop details at billing time
  lines TEXT NOT NULL,                -- JSON
  totals TEXT NOT NULL,               -- JSON (paise)
  inter_state INTEGER NOT NULL DEFAULT 0,
  prices_include_gst INTEGER NOT NULL DEFAULT 1,
  payment_mode TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'issued',  -- issued | cancelled
  cancel_reason TEXT NOT NULL DEFAULT '',
  cancelled_at TEXT NOT NULL DEFAULT '',
  stock_deducted INTEGER NOT NULL DEFAULT 0,
  token TEXT NOT NULL UNIQUE,
  UNIQUE (fy, seq)
);
CREATE INDEX IF NOT EXISTS idx_invoices_created ON invoices(created);
-- One live invoice per order / repair.
CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_ref ON invoices(type, ref_id) WHERE ref_id != '' AND status = 'issued';

-- HSN code and GST rate remembered per product.
CREATE TABLE IF NOT EXISTS product_tax (
  product_id TEXT PRIMARY KEY,
  hsn TEXT NOT NULL,
  gst_rate REAL NOT NULL
);

-- Credit bills paid later (one row per settled bill).
CREATE TABLE IF NOT EXISTS invoice_payments (
  invoice_id TEXT PRIMARY KEY,
  mode TEXT NOT NULL,
  paid_at TEXT NOT NULL
);

-- Extra product photos (slots 2–4; slot 1 is product_images). Created automatically by the Worker too.
CREATE TABLE IF NOT EXISTS product_photos (
  product_id TEXT NOT NULL,
  slot INTEGER NOT NULL CHECK (slot BETWEEN 2 AND 4),
  mime TEXT NOT NULL,
  data TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (product_id, slot)
);

-- Offer codes typed at checkout. Created automatically by the Worker too
-- (it also adds orders.coupon_code and orders.discount).
CREATE TABLE IF NOT EXISTS offers (
  code TEXT PRIMARY KEY,
  percent INTEGER NOT NULL CHECK (percent BETWEEN 1 AND 90),
  max_off INTEGER NOT NULL DEFAULT 0,
  min_order INTEGER NOT NULL DEFAULT 0,
  max_uses INTEGER NOT NULL DEFAULT 0,
  used INTEGER NOT NULL DEFAULT 0,
  expires TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  created TEXT NOT NULL
);

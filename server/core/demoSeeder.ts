import fs from 'fs';
import path from 'path';
import { getDemoDatabasesDir } from '../store/appData';
import {
  createConnection,
  hasConnectionsFile,
  listSavedQueries,
  saveSavedQuery,
} from '../store/connectionStore';

async function executeSqliteScript(filePath: string, sqlScript: string): Promise<void> {
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const nodeSqlite = require('node:sqlite') as {
      DatabaseSync: new (p: string) => {
        exec: (sql: string) => void;
        close: () => void;
      };
    };
    const db = new nodeSqlite.DatabaseSync(filePath);
    try {
      db.exec(sqlScript);
    } finally {
      db.close();
    }
    return;
  } catch {
    // Fallback to pure-JS sql.js when node:sqlite isn't available in runtime
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const initSqlJs = require('sql.js') as () => Promise<{
      Database: new () => {
        run: (sql: string) => void;
        export: () => Uint8Array;
        close: () => void;
      };
    }>;
    const SQL = await initSqlJs();
    const db = new SQL.Database();
    try {
      db.run(sqlScript);
      const data = db.export();
      fs.writeFileSync(filePath, Buffer.from(data));
    } finally {
      db.close();
    }
  }
}

const PROD_SQL = `
PRAGMA foreign_keys = ON;

CREATE TABLE categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  parent_id INTEGER,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  full_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  vip_level INTEGER NOT NULL DEFAULT 1,
  balance REAL NOT NULL DEFAULT 0,
  city TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sku TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category_id INTEGER NOT NULL,
  price REAL NOT NULL,
  stock INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  description TEXT,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE RESTRICT
);

CREATE TABLE orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_no TEXT NOT NULL UNIQUE,
  user_id INTEGER NOT NULL,
  status TEXT NOT NULL,
  total_amount REAL NOT NULL,
  payment_method TEXT NOT NULL,
  shipping_city TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  quantity INTEGER NOT NULL,
  unit_price REAL NOT NULL,
  subtotal REAL NOT NULL,
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT
);

CREATE TABLE audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type TEXT NOT NULL,
  entity_id INTEGER NOT NULL,
  action TEXT NOT NULL,
  payload TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_users_status ON users(status);
CREATE INDEX idx_products_category ON products(category_id);
CREATE INDEX idx_orders_user_status ON orders(user_id, status);
CREATE INDEX idx_order_items_order ON order_items(order_id);

CREATE VIEW v_order_summary AS
SELECT
  o.id,
  o.order_no,
  u.username,
  u.email,
  o.status,
  o.total_amount,
  o.payment_method,
  o.created_at
FROM orders o
JOIN users u ON u.id = o.user_id;

CREATE TRIGGER trg_order_audit AFTER INSERT ON orders
BEGIN
  INSERT INTO audit_logs(entity_type, entity_id, action, payload, created_at)
  VALUES ('order', NEW.id, 'CREATED', NEW.order_no, NEW.created_at);
END;

INSERT INTO categories (id, name, slug, parent_id, sort_order, created_at) VALUES
(1, 'Electronics', 'electronics', NULL, 1, '2026-01-05 09:00:00'),
(2, 'Audio & Acoustics', 'audio', 1, 2, '2026-01-05 09:05:00'),
(3, 'Computers & Displays', 'computers', 1, 3, '2026-01-05 09:10:00'),
(4, 'Smart Home', 'smart-home', NULL, 4, '2026-01-05 09:15:00'),
(5, 'Office Accessories', 'accessories', NULL, 5, '2026-01-05 09:20:00'),
(6, 'Networking', 'networking', 1, 6, '2026-01-05 09:25:00');

INSERT INTO users (id, username, email, full_name, status, vip_level, balance, city, created_at) VALUES
(1, 'alice_chen', 'alice@example.com', 'Alice Chen', 'active', 3, 1280.50, 'Shanghai', '2026-02-01 10:00:00'),
(2, 'bob_wang', 'bob@example.com', 'Bob Wang', 'active', 2, 420.00, 'Beijing', '2026-02-03 11:20:00'),
(3, 'carol_li', 'carol@example.com', 'Carol Li', 'active', 4, 3950.80, 'Shenzhen', '2026-02-06 14:15:00'),
(4, 'david_zhou', 'david@example.com', 'David Zhou', 'suspended', 1, 15.00, 'Hangzhou', '2026-02-10 08:40:00'),
(5, 'emma_wu', 'emma@example.com', 'Emma Wu', 'active', 3, 860.25, 'Chengdu', '2026-02-12 16:30:00'),
(6, 'frank_liu', 'frank@example.com', 'Frank Liu', 'active', 1, 210.00, 'Nanjing', '2026-02-15 19:00:00'),
(7, 'grace_sun', 'grace@example.com', 'Grace Sun', 'pending', 1, 0.00, 'Wuhan', '2026-02-18 09:45:00'),
(8, 'henry_zhao', 'henry@example.com', 'Henry Zhao', 'active', 5, 8420.00, 'Shanghai', '2026-02-20 12:10:00'),
(9, 'iris_xu', 'iris@example.com', 'Iris Xu', 'active', 2, 640.40, 'Guangzhou', '2026-02-22 15:25:00'),
(10, 'jack_ma_dev', 'jack@example.com', 'Jack Ma', 'active', 3, 1530.00, 'Hangzhou', '2026-02-25 17:50:00');

INSERT INTO products (id, sku, name, category_id, price, stock, is_active, description, updated_at) VALUES
(1, 'SKU-1001', 'Studio Monitor Headphones Pro', 2, 249.00, 42, 1, 'Closed-back reference studio headphones with planar driver', '2026-03-01 10:00:00'),
(2, 'SKU-1002', 'Mechanical Keyboard 75% Gasket', 5, 159.00, 85, 1, 'Hot-swappable aluminum wireless mechanical keyboard', '2026-03-01 10:05:00'),
(3, 'SKU-1003', '4K IPS USB-C 27" Monitor', 3, 499.00, 19, 1, 'Factory calibrated 99% DCI-P3 creator monitor with 90W PD', '2026-03-02 11:00:00'),
(4, 'SKU-1004', 'Thunderbolt 4 NVMe Dock', 5, 229.00, 31, 1, '12-in-1 aluminum docking station with M.2 enclosure', '2026-03-02 11:30:00'),
(5, 'SKU-1005', 'Wi-Fi 7 Tri-Band Mesh Router', 6, 329.00, 27, 1, '10GbE WAN/LAN enterprise grade home mesh system', '2026-03-03 09:20:00'),
(6, 'SKU-1006', 'Smart Ambient Desk Lamp', 4, 89.00, 110, 1, 'Radar auto-dimming CRI97 desk bar with wireless dial', '2026-03-03 14:10:00'),
(7, 'SKU-1007', 'Ergonomic Vertical Mouse', 5, 69.00, 64, 1, 'Silent magnetic scroll wheel dual-mode mouse', '2026-03-04 10:00:00'),
(8, 'SKU-1008', 'DAC & Headphone Amplifier Mini', 2, 189.00, 22, 1, 'Balanced 4.4mm desktop DAC with OLED volume readout', '2026-03-04 16:40:00'),
(9, 'SKU-1009', 'Mini PC Workstation i9', 3, 899.00, 9, 1, '64GB DDR5 2TB NVMe compact developer desktop', '2026-03-05 08:15:00'),
(10, 'SKU-1010', 'Cat8 Shielded Patch Cable 3m', 6, 19.50, 300, 1, 'Braided 40Gbps gold-plated RJ45 ethernet cable', '2026-03-05 09:00:00'),
(11, 'SKU-1011', 'Smart Air Quality Sensor', 4, 79.00, 0, 0, 'CO2, PM2.5, VOC and humidity Matter sensor', '2026-03-05 13:20:00'),
(12, 'SKU-1012', 'Dual Monitor Gas Spring Arm', 5, 119.00, 48, 1, 'Heavy duty VESA mount supporting up to 34-inch ultrawides', '2026-03-06 10:30:00');

INSERT INTO orders (id, order_no, user_id, status, total_amount, payment_method, shipping_city, created_at) VALUES
(1, 'ORD-20260301-001', 1, 'completed', 408.00, 'alipay', 'Shanghai', '2026-03-01 12:10:00'),
(2, 'ORD-20260301-002', 3, 'completed', 1398.00, 'wechat', 'Shenzhen', '2026-03-01 15:45:00'),
(3, 'ORD-20260302-003', 2, 'shipped', 229.00, 'credit_card', 'Beijing', '2026-03-02 09:30:00'),
(4, 'ORD-20260302-004', 5, 'paid', 329.00, 'alipay', 'Chengdu', '2026-03-02 18:20:00'),
(5, 'ORD-20260303-005', 8, 'completed', 728.00, 'bank_transfer', 'Shanghai', '2026-03-03 10:05:00'),
(6, 'ORD-20260304-006', 6, 'cancelled', 89.00, 'wechat', 'Nanjing', '2026-03-04 14:50:00'),
(7, 'ORD-20260305-007', 9, 'paid', 258.00, 'alipay', 'Guangzhou', '2026-03-05 11:15:00'),
(8, 'ORD-20260306-008', 10, 'pending', 499.00, 'credit_card', 'Hangzhou', '2026-03-06 16:40:00');

INSERT INTO order_items (id, order_id, product_id, quantity, unit_price, subtotal) VALUES
(1, 1, 1, 1, 249.00, 249.00),
(2, 1, 2, 1, 159.00, 159.00),
(3, 2, 3, 1, 499.00, 499.00),
(4, 2, 9, 1, 899.00, 899.00),
(5, 3, 4, 1, 229.00, 229.00),
(6, 4, 5, 1, 329.00, 329.00),
(7, 5, 3, 1, 499.00, 499.00),
(8, 5, 4, 1, 229.00, 229.00),
(9, 6, 6, 1, 89.00, 89.00),
(10, 7, 1, 1, 249.00, 249.00),
(11, 7, 10, 1, 19.50, 19.50),
(12, 8, 3, 1, 499.00, 499.00);
`;

const STAGING_SQL = `
PRAGMA foreign_keys = ON;

CREATE TABLE categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  parent_id INTEGER,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  full_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  balance REAL NOT NULL DEFAULT 0,
  city TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sku TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category_id INTEGER NOT NULL,
  price REAL NOT NULL,
  stock INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  discount_rate REAL NOT NULL DEFAULT 0,
  description TEXT,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE RESTRICT
);

CREATE TABLE orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_no TEXT NOT NULL UNIQUE,
  user_id INTEGER NOT NULL,
  status TEXT NOT NULL,
  total_amount REAL NOT NULL,
  payment_method TEXT NOT NULL,
  shipping_city TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  quantity INTEGER NOT NULL,
  unit_price REAL NOT NULL,
  subtotal REAL NOT NULL,
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT
);

CREATE TABLE feature_flags (
  flag_key TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 0,
  rollout_pct INTEGER NOT NULL DEFAULT 0,
  owner TEXT,
  updated_at TEXT NOT NULL
);

CREATE INDEX idx_users_status ON users(status);
CREATE INDEX idx_products_category ON products(category_id);
CREATE INDEX idx_products_discount ON products(discount_rate);
CREATE INDEX idx_orders_user_status ON orders(user_id, status);

CREATE VIEW v_order_summary AS
SELECT
  o.id,
  o.order_no,
  u.username,
  o.status,
  o.total_amount,
  o.shipping_city,
  o.created_at
FROM orders o
JOIN users u ON u.id = o.user_id;

INSERT INTO categories (id, name, slug, parent_id, sort_order, created_at) VALUES
(1, 'Electronics', 'electronics', NULL, 1, '2026-01-05 09:00:00'),
(2, 'Audio & Acoustics', 'audio', 1, 2, '2026-01-05 09:05:00'),
(3, 'Computers & Displays', 'computers', 1, 3, '2026-01-05 09:10:00'),
(4, 'Smart Home', 'smart-home', NULL, 4, '2026-01-05 09:15:00'),
(5, 'Office Accessories', 'accessories', NULL, 5, '2026-01-05 09:20:00'),
(6, 'Networking', 'networking', 1, 6, '2026-01-05 09:25:00');

INSERT INTO users (id, username, email, full_name, status, balance, city, created_at) VALUES
(1, 'alice_chen', 'alice.chen@staging.local', 'Alice Chen', 'active', 1500.00, 'Shanghai', '2026-02-01 10:00:00'),
(2, 'bob_wang', 'bob@example.com', 'Bob Wang', 'active', 420.00, 'Beijing', '2026-02-03 11:20:00'),
(3, 'carol_li', 'carol@example.com', 'Carol Li', 'active', 3950.80, 'Shenzhen', '2026-02-06 14:15:00'),
(4, 'david_zhou', 'david@example.com', 'David Zhou', 'active', 150.00, 'Hangzhou', '2026-02-10 08:40:00'),
(5, 'emma_wu', 'emma@example.com', 'Emma Wu', 'active', 860.25, 'Chengdu', '2026-02-12 16:30:00'),
(6, 'frank_liu', 'frank@example.com', 'Frank Liu', 'active', 210.00, 'Nanjing', '2026-02-15 19:00:00'),
(8, 'henry_zhao', 'henry@example.com', 'Henry Zhao', 'active', 8420.00, 'Shanghai', '2026-02-20 12:10:00'),
(9, 'iris_xu', 'iris@example.com', 'Iris Xu', 'active', 640.40, 'Guangzhou', '2026-02-22 15:25:00'),
(10, 'jack_ma_dev', 'jack@example.com', 'Jack Ma', 'active', 1530.00, 'Hangzhou', '2026-02-25 17:50:00'),
(11, 'kevin_yang', 'kevin@staging.local', 'Kevin Yang', 'active', 500.00, 'Suzhou', '2026-03-06 10:00:00');

INSERT INTO products (id, sku, name, category_id, price, stock, is_active, discount_rate, description, updated_at) VALUES
(1, 'SKU-1001', 'Studio Monitor Headphones Pro', 2, 229.00, 50, 1, 0.08, 'Closed-back reference studio headphones with planar driver', '2026-03-07 10:00:00'),
(2, 'SKU-1002', 'Mechanical Keyboard 75% Gasket', 5, 159.00, 85, 1, 0, 'Hot-swappable aluminum wireless mechanical keyboard', '2026-03-01 10:05:00'),
(3, 'SKU-1003', '4K IPS USB-C 27" Monitor', 3, 479.00, 25, 1, 0.05, 'Factory calibrated 99% DCI-P3 creator monitor with 90W PD', '2026-03-07 11:00:00'),
(4, 'SKU-1004', 'Thunderbolt 4 NVMe Dock', 5, 229.00, 31, 1, 0, '12-in-1 aluminum docking station with M.2 enclosure', '2026-03-02 11:30:00'),
(5, 'SKU-1005', 'Wi-Fi 7 Tri-Band Mesh Router', 6, 299.00, 18, 1, 0.10, '10GbE WAN/LAN enterprise grade home mesh system', '2026-03-07 09:20:00'),
(6, 'SKU-1006', 'Smart Ambient Desk Lamp', 4, 89.00, 110, 1, 0, 'Radar auto-dimming CRI97 desk bar with wireless dial', '2026-03-03 14:10:00'),
(7, 'SKU-1007', 'Ergonomic Vertical Mouse', 5, 69.00, 64, 1, 0, 'Silent magnetic scroll wheel dual-mode mouse', '2026-03-04 10:00:00'),
(8, 'SKU-1008', 'DAC & Headphone Amplifier Mini', 2, 189.00, 22, 1, 0, 'Balanced 4.4mm desktop DAC with OLED volume readout', '2026-03-04 16:40:00'),
(10, 'SKU-1010', 'Cat8 Shielded Patch Cable 3m', 6, 17.50, 280, 1, 0.10, 'Braided 40Gbps gold-plated RJ45 ethernet cable', '2026-03-07 09:00:00'),
(12, 'SKU-1012', 'Dual Monitor Gas Spring Arm', 5, 119.00, 48, 1, 0, 'Heavy duty VESA mount supporting up to 34-inch ultrawides', '2026-03-06 10:30:00'),
(13, 'SKU-1013', 'Portable 16" OLED Dev Display', 3, 359.00, 14, 1, 0.05, '120Hz portable 2.8K OLED external coding screen', '2026-03-07 15:00:00'),
(14, 'SKU-1014', '65W GaN 4-Port Travel Charger', 5, 49.00, 160, 1, 0, 'Compact foldable GaN fast charger', '2026-03-07 15:10:00');

INSERT INTO orders (id, order_no, user_id, status, total_amount, payment_method, shipping_city, created_at) VALUES
(1, 'ORD-20260301-001', 1, 'completed', 408.00, 'alipay', 'Shanghai', '2026-03-01 12:10:00'),
(2, 'ORD-20260301-002', 3, 'completed', 1398.00, 'wechat', 'Shenzhen', '2026-03-01 15:45:00'),
(3, 'ORD-20260302-003', 2, 'completed', 229.00, 'credit_card', 'Beijing', '2026-03-02 09:30:00'),
(4, 'ORD-20260302-004', 5, 'shipped', 329.00, 'alipay', 'Chengdu', '2026-03-02 18:20:00'),
(5, 'ORD-20260303-005', 8, 'completed', 728.00, 'bank_transfer', 'Shanghai', '2026-03-03 10:05:00'),
(6, 'ORD-20260304-006', 6, 'cancelled', 89.00, 'wechat', 'Nanjing', '2026-03-04 14:50:00'),
(8, 'ORD-20260306-008', 10, 'paid', 499.00, 'credit_card', 'Hangzhou', '2026-03-06 16:40:00'),
(9, 'ORD-20260307-009', 11, 'pending', 359.00, 'alipay', 'Suzhou', '2026-03-07 16:00:00');

INSERT INTO order_items (id, order_id, product_id, quantity, unit_price, subtotal) VALUES
(1, 1, 1, 1, 249.00, 249.00),
(2, 1, 2, 1, 159.00, 159.00),
(3, 2, 3, 1, 499.00, 499.00),
(5, 3, 4, 1, 229.00, 229.00),
(6, 4, 5, 1, 329.00, 329.00),
(7, 5, 3, 1, 499.00, 499.00),
(8, 5, 4, 1, 229.00, 229.00),
(9, 6, 6, 1, 89.00, 89.00),
(12, 8, 3, 1, 499.00, 499.00);

INSERT INTO feature_flags (flag_key, enabled, rollout_pct, owner, updated_at) VALUES
('enable_new_checkout', 1, 100, 'alice_chen', '2026-03-07 09:00:00'),
('ai_product_search', 1, 35, 'henry_zhao', '2026-03-07 11:30:00'),
('instant_refund_v2', 0, 0, 'bob_wang', '2026-03-07 14:15:00');
`;

export async function ensureDemoDatabasesSeeded(): Promise<void> {
  if (hasConnectionsFile()) return;

  const demoDir = getDemoDatabasesDir();
  const prodPath = path.join(demoDir, 'ecommerce_prod.sqlite');
  const stagingPath = path.join(demoDir, 'ecommerce_staging.sqlite');

  await executeSqliteScript(prodPath, PROD_SQL);
  await executeSqliteScript(stagingPath, STAGING_SQL);

  const prodConn = createConnection({
    id: 'demo-shop-prod',
    name: 'Shop_Prod (SQLite)',
    engine: 'sqlite',
    group: 'Demo Workspace',
    color: 'green',
    filePath: prodPath,
    database: 'main',
  });

  createConnection({
    id: 'demo-shop-staging',
    name: 'Shop_Staging (SQLite)',
    engine: 'sqlite',
    group: 'Demo Workspace',
    color: 'blue',
    filePath: stagingPath,
    database: 'main',
  });

  if (listSavedQueries().length === 0) {
    saveSavedQuery({
      name: 'Top VIP Users & Spend',
      connectionId: prodConn.id,
      database: 'main',
      sql: `-- Top VIP customers with order summary
SELECT
  u.id,
  u.username,
  u.vip_level,
  u.city,
  COUNT(o.id) AS order_count,
  ROUND(COALESCE(SUM(o.total_amount), 0), 2) AS total_spent
FROM users u
LEFT JOIN orders o ON o.user_id = u.id
GROUP BY u.id, u.username, u.vip_level, u.city
ORDER BY total_spent DESC, u.vip_level DESC;`,
    });

    saveSavedQuery({
      name: 'Low Stock Active Products',
      connectionId: prodConn.id,
      database: 'main',
      sql: `SELECT
  p.sku,
  p.name,
  c.name AS category,
  p.price,
  p.stock
FROM products p
JOIN categories c ON c.id = p.category_id
WHERE p.is_active = 1 AND p.stock < 35
ORDER BY p.stock ASC;`,
    });
  }
}

export async function seedTempDemoFilesForTest(dir: string): Promise<{
  prodPath: string;
  stagingPath: string;
}> {
  const prodPath = path.join(dir, 'ecommerce_prod.sqlite');
  const stagingPath = path.join(dir, 'ecommerce_staging.sqlite');
  await executeSqliteScript(prodPath, PROD_SQL);
  await executeSqliteScript(stagingPath, STAGING_SQL);
  return { prodPath, stagingPath };
}

-- =============================================================================
-- Brew House Cafe System — Initial Sample MySQL Seed Data
-- Seeds 12 tables (Table 5 uses key a8f3c2 -> /t/5?k=a8f3c2), sample customers,
-- and sample historical paid orders for instant CRM & Analytics demos.
-- Staff users (with bcrypt hashes) are seeded by backend/src/services/seed.js.
-- =============================================================================

USE brew_house_system;

-- 12 Cafe Tables with unique NFC secret keys
INSERT IGNORE INTO cafe_tables (table_number, nfc_key, seats, area, active) VALUES
  (1,  'k1a9f2', 2, 'window',  1),
  (2,  'k2b4e8', 2, 'window',  1),
  (3,  'k3c7d5', 4, 'window',  1),
  (4,  'k4d2c9', 4, 'indoor',  1),
  (5,  'a8f3c2', 4, 'indoor',  1),
  (6,  'k6f3b4', 6, 'indoor',  1),
  (7,  'k7g6a7', 4, 'outdoor', 1),
  (8,  'k8h1f2', 4, 'outdoor', 1),
  (9,  'k9j5e6', 6, 'outdoor', 1),
  (10, 'k0m8d3', 2, 'indoor',  1),
  (11, 'k1n2c9', 4, 'indoor',  1),
  (12, 'k2p6b1', 6, 'window',  1);

-- Sample CRM Customers (canonical Pakistan phone format)
INSERT IGNORE INTO customers (name, phone, email, visits, lifetime_spend, last_visit_at, favorite_items_json, tags_json, notes) VALUES
  ('Ayesha Siddiqui', '+923004128901', 'ayesha@example.com', 5, 6840.00, NOW() - INTERVAL 1 DAY, '["Flat White","Iced Latte","Butter Croissant"]', '["VIP","Window Seat"]', 'Prefers oat milk and sunlit window tables.'),
  ('Hamza Tariq',     '+923214455667', 'hamza@example.com',  3, 4120.00, NOW() - INTERVAL 2 DAY, '["Latte","Brew House Smash Burger"]',          '["Regular","Evening"]', 'Visits with studio team after 6 PM.'),
  ('Zainab Ali',      '+923331122334', 'zainab@example.com', 2, 2980.00, NOW() - INTERVAL 3 DAY, '["Vienna Coffee","Irish Coffee"]',             '["Sweet Coffee"]',      'Loves extra whipped cream.');

-- Sample historical paid orders (so Reports & CRM have realistic baseline data on day 1)
INSERT IGNORE INTO orders
  (order_number, table_id, table_number, customer_id, customer_name, phone, subtotal, tax, total, payment_method, payment_status, status, order_note, source, paid_at, created_at)
SELECT
  'BH-SEED-1001',
  (SELECT id FROM cafe_tables WHERE table_number = 1 LIMIT 1),
  1,
  (SELECT id FROM customers WHERE phone = '+923004128901' LIMIT 1),
  'Ayesha Siddiqui',
  '+923004128901',
  1220.00,
  61.00,
  fn_calculate_order_total_with_tax(1220.00, 0.05),
  'card',
  'paid',
  'served',
  'Oat milk please',
  'customer',
  NOW() - INTERVAL 1 DAY,
  NOW() - INTERVAL 1 DAY;

INSERT IGNORE INTO order_items (order_id, menu_item_id, item_name, category_name, quantity, unit_price, size_option, milk_option, extra_shot, syrup_option, addon_option, item_note)
SELECT id, '000000000000000000000001', 'Flat White', 'Milk based coffee', 1, 600.00, 'Regular', 'Oat', 0, '', '', ''
FROM orders WHERE order_number = 'BH-SEED-1001'
  AND NOT EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id = orders.id AND oi.item_name = 'Flat White');

INSERT IGNORE INTO order_items (order_id, menu_item_id, item_name, category_name, quantity, unit_price, size_option, milk_option, extra_shot, syrup_option, addon_option, item_note)
SELECT id, '000000000000000000000002', 'Latte', 'Milk based coffee', 1, 620.00, 'Regular', 'Oat', 0, '', '', ''
FROM orders WHERE order_number = 'BH-SEED-1001'
  AND NOT EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id = orders.id AND oi.item_name = 'Latte');

INSERT IGNORE INTO orders
  (order_number, table_id, table_number, customer_id, customer_name, phone, subtotal, tax, total, payment_method, payment_status, status, order_note, source, paid_at, created_at)
SELECT
  'BH-SEED-1002',
  (SELECT id FROM cafe_tables WHERE table_number = 5 LIMIT 1),
  5,
  (SELECT id FROM customers WHERE phone = '+923214455667' LIMIT 1),
  'Hamza Tariq',
  '+923214455667',
  1320.00,
  66.00,
  fn_calculate_order_total_with_tax(1320.00, 0.05),
  'cash',
  'paid',
  'served',
  'Extra hot',
  'customer',
  NOW() - INTERVAL 2 HOUR,
  NOW() - INTERVAL 2 HOUR;

INSERT IGNORE INTO order_items (order_id, menu_item_id, item_name, category_name, quantity, unit_price, size_option, milk_option, extra_shot, syrup_option, addon_option, item_note)
SELECT id, '000000000000000000000003', 'Iced Latte', 'Iced coffee', 1, 600.00, 'Regular', 'Regular', 0, 'Vanilla', '', 'less ice'
FROM orders WHERE order_number = 'BH-SEED-1002'
  AND NOT EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id = orders.id AND oi.item_name = 'Iced Latte');

INSERT IGNORE INTO order_items (order_id, menu_item_id, item_name, category_name, quantity, unit_price, size_option, milk_option, extra_shot, syrup_option, addon_option, item_note)
SELECT id, '000000000000000000000004', 'Vienna Coffee', 'Specialty coffee', 1, 720.00, 'Regular', 'Regular', 0, '', '', ''
FROM orders WHERE order_number = 'BH-SEED-1002'
  AND NOT EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id = orders.id AND oi.item_name = 'Vienna Coffee');

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  group_id TEXT NOT NULL,
  price INTEGER NOT NULL CHECK (price > 0),
  sort_order INTEGER NOT NULL DEFAULT 100,
  active INTEGER NOT NULL DEFAULT 1,
  stock_photo TEXT,
  photo TEXT,
  revision INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS products_order ON products(active, sort_order, id);
--> statement-breakpoint
INSERT INTO products (id, name, notes, group_id, price, sort_order, stock_photo) VALUES
  ('pink', 'Розовое утро', 'Розы, гвоздики и свежая зелень', 'soft', 20000, 10, 'pink.jpg'),
  ('tulips', 'Коралловые тюльпаны', 'Тюльпаны, герберы и ранункулюсы', 'bright', 20000, 20, 'tulips.jpg'),
  ('sun', 'Солнечный день', 'Ромашки, мимоза и кремовые акценты', 'bright', 20000, 30, 'sun.jpg'),
  ('lilac', 'Сиреневый сад', 'Эустомы, белые ромашки и зелень', 'soft', 20000, 40, 'lilac.jpg'),
  ('peach', 'Тёплый персик', 'Кустовые розы, тюльпаны и эвкалипт', 'soft', 20000, 50, 'peach.jpg'),
  ('seasonal', 'Выбор флориста', 'Сезонный букет по вашим предпочтениям', 'seasonal', 20000, 60, 'seasonal.jpg')
ON CONFLICT(id) DO NOTHING;

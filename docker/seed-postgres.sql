CREATE TABLE users (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT,
  rank INTEGER,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE accounts (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  money NUMERIC NOT NULL DEFAULT 0,
  iban TEXT
);

CREATE TABLE products (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  price NUMERIC NOT NULL
);

CREATE TABLE orders (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  total NUMERIC NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE order_items (
  id SERIAL PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  product_id INTEGER NOT NULL REFERENCES products(id),
  quantity INTEGER NOT NULL
);

INSERT INTO users (name, email, rank) VALUES
  ('john', 'john@example.com', 20),
  ('alice', 'alice@example.com', 10),
  ('bob', NULL, 20),
  ('carol', 'carol@gmail.com', 5);

INSERT INTO accounts (user_id, money, iban) VALUES
  (1, 150.00, 'TR000001'),
  (2, 12.50, 'TR000002'),
  (3, 0.00, NULL),
  (4, 1200.00, 'TR000004');

INSERT INTO products (name, price) VALUES
  ('keyboard', 49.90),
  ('mouse', 19.90),
  ('monitor', 199.00);

INSERT INTO orders (user_id, total, status) VALUES
  (1, 69.80, 'paid'),
  (2, 199.00, 'pending'),
  (4, 49.90, 'shipped');

INSERT INTO order_items (order_id, product_id, quantity) VALUES
  (1, 1, 1),
  (1, 2, 1),
  (2, 3, 1),
  (3, 1, 1);

CREATE TABLE users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT,
  `rank` INT,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE accounts (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  money DECIMAL(12,2) NOT NULL DEFAULT 0,
  iban TEXT,
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE products (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name TEXT NOT NULL,
  price DECIMAL(12,2) NOT NULL
);

CREATE TABLE orders (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  total DECIMAL(12,2) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'pending',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE order_items (
  id INT AUTO_INCREMENT PRIMARY KEY,
  order_id INT NOT NULL,
  product_id INT NOT NULL,
  quantity INT NOT NULL,
  FOREIGN KEY (order_id) REFERENCES orders(id),
  FOREIGN KEY (product_id) REFERENCES products(id)
);

INSERT INTO users (name, email, `rank`) VALUES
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

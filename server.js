import 'dotenv/config';
import express from 'express';
import Database from 'better-sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const db = new Database('shop.db');

app.use(express.json({limit: '2mb'}));
app.use(express.urlencoded({extended: true}));
app.use(express.static(path.join(__dirname, 'public')));

db.exec(`
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT DEFAULT '',
  price REAL NOT NULL,
  unit TEXT NOT NULL DEFAULT 'кг',
  image TEXT DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  telegram_id TEXT DEFAULT '',
  customer_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  city TEXT NOT NULL,
  address TEXT NOT NULL,
  delivery_date TEXT NOT NULL,
  delivery_time TEXT NOT NULL,
  comment TEXT DEFAULT '',
  total REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  items_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
`);

const count = db.prepare('SELECT COUNT(*) AS c FROM products').get().c;
if (!count) {
  const insert = db.prepare(`
    INSERT INTO products (name, category, description, price, unit, image)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const seed = [
    ['Манго премиум', 'Экзотика', 'Отборные спелые плоды. Фото партии перед отправкой.', 1290, 'шт', ''],
    ['Виноград премиум', 'Фрукты', 'Крупная ягода, отборная партия.', 890, 'кг', ''],
    ['Клубника отборная', 'Ягоды', 'Отбираем плотную и красивую ягоду перед сборкой заказа.', 2490, 'кг', ''],
    ['Голубика премиум', 'Ягоды', 'Крупная сладкая ягода.', 2390, 'кг', ''],
    ['Мандарины премиум', 'Фрукты', 'Сладкие, отборные, без повреждений.', 590, 'кг', ''],
    ['Гранат премиум', 'Фрукты', 'Крупные плоды, отборная партия.', 790, 'кг', ''],
    ['Ананас премиум', 'Экзотика', 'Отборные плоды.', 1490, 'шт', ''],
    ['Новогодний набор Premium', 'Наборы', 'Собранный набор премиальных фруктов и ягод.', 7990, 'набор', '']
  ];
  for (const p of seed) insert.run(...p);
}

function sendTelegram(text) {
  const token = process.env.BOT_TOKEN;
  const chatId = process.env.ADMIN_CHAT_ID;
  if (!token || !chatId || token.includes('PASTE_') || chatId.includes('PASTE_')) return;
  fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({chat_id: chatId, text})
  }).catch(console.error);
}

app.get('/api/products', (req, res) => {
  const rows = db.prepare('SELECT * FROM products WHERE active=1 ORDER BY category, id DESC').all();
  res.json(rows);
});

app.post('/api/orders', (req, res) => {
  const {
    telegram_id='', customer_name, phone, city, address,
    delivery_date, delivery_time, comment='', items
  } = req.body;

  if (!customer_name || !phone || !city || !address || !delivery_date || !delivery_time || !Array.isArray(items) || !items.length) {
    return res.status(400).json({error: 'Заполните все обязательные поля.'});
  }

  const ids = items.map(x => Number(x.product_id)).filter(Boolean);
  const products = db.prepare(
    `SELECT * FROM products WHERE active=1 AND id IN (${ids.map(()=>'?').join(',')})`
  ).all(...ids);

  const map = new Map(products.map(p => [p.id, p]));
  let total = 0;
  const normalized = [];

  for (const item of items) {
    const p = map.get(Number(item.product_id));
    const qty = Number(item.qty);
    if (!p || !Number.isFinite(qty) || qty <= 0) continue;
    const sum = p.price * qty;
    total += sum;
    normalized.push({
      product_id: p.id,
      name: p.name,
      qty,
      unit: p.unit,
      price: p.price,
      sum
    });
  }

  if (!normalized.length) return res.status(400).json({error:'Корзина пуста.'});

  const info = db.prepare(`
    INSERT INTO orders
    (telegram_id, customer_name, phone, city, address, delivery_date, delivery_time, comment, total, items_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    String(telegram_id || ''),
    customer_name.trim(),
    phone.trim(),
    city.trim(),
    address.trim(),
    delivery_date,
    delivery_time,
    comment.trim(),
    total,
    JSON.stringify(normalized)
  );

  const orderId = info.lastInsertRowid;
  const lines = normalized.map(i => `• ${i.name}: ${i.qty} ${i.unit} × ${i.price} ₽ = ${i.sum} ₽`).join('\n');

  sendTelegram(
`🆕 НОВЫЙ ЗАКАЗ #${orderId}

👤 ${customer_name}
📞 ${phone}
📍 ${city}, ${address}
📅 ${delivery_date}
⏰ ${delivery_time}

${lines}

💰 ИТОГО: ${total} ₽
💳 Оплата: при получении
📝 ${comment || 'Без комментария'}`
  );

  res.json({ok:true, order_id: orderId, total});
});

function auth(req, res, next) {
  const header = req.headers.authorization || '';
  const expected = 'Basic ' + Buffer.from(
    `${process.env.ADMIN_LOGIN || 'admin'}:${process.env.ADMIN_PASSWORD || 'change-me'}`
  ).toString('base64');
  if (header !== expected) {
    res.setHeader('WWW-Authenticate', 'Basic realm="Fruit Premium Admin"');
    return res.status(401).send('Требуется вход.');
  }
  next();
}

app.get('/api/admin/orders', auth, (req,res) => {
  const orders = db.prepare('SELECT * FROM orders ORDER BY id DESC LIMIT 200').all();
  res.json(orders.map(o => ({...o, items: JSON.parse(o.items_json)})));
});

app.post('/api/admin/products', auth, (req,res) => {
  const {name, category, description='', price, unit='кг', image='', active=1} = req.body;
  if (!name || !category || !price) return res.status(400).json({error:'name/category/price обязательны'});
  const info = db.prepare(`
    INSERT INTO products (name, category, description, price, unit, image, active)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(name, category, description, Number(price), unit, image, active ? 1 : 0);
  res.json({ok:true,id:info.lastInsertRowid});
});

app.put('/api/admin/products/:id', auth, (req,res) => {
  const {name, category, description='', price, unit='кг', image='', active=1} = req.body;
  db.prepare(`
    UPDATE products SET name=?, category=?, description=?, price=?, unit=?, image=?, active=?
    WHERE id=?
  `).run(name, category, description, Number(price), unit, image, active ? 1 : 0, Number(req.params.id));
  res.json({ok:true});
});

app.patch('/api/admin/orders/:id', auth, (req,res) => {
  const allowed = ['new','confirmed','buying','delivering','completed','cancelled'];
  if (!allowed.includes(req.body.status)) return res.status(400).json({error:'Недопустимый статус'});
  db.prepare('UPDATE orders SET status=? WHERE id=?').run(req.body.status, Number(req.params.id));
  res.json({ok:true});
});

app.get('/admin', auth, (req,res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

app.listen(process.env.PORT || 3000, () => {
  console.log(`Fruit Premium running on port ${process.env.PORT || 3000}`);
});

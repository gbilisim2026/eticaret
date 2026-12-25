require('dotenv').config();
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const path = require('path');
const crypto = require('crypto');
const fs = require('fs');
const db = require('./database/db');

const app = express();
const PORT = process.env.PORT || 3000;
app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false }));
app.use(session({
  secret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
  resave: false, saveUninitialized: true,
  cookie: { httpOnly: true, sameSite: 'strict', secure: false, maxAge: 1000 * 60 * 60 * 24 * 30 }
}));

const isDevelopment = process.env.NODE_ENV !== 'production';
const apiLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: isDevelopment ? 5000 : 300, standardHeaders: true, legacyHeaders: false });
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: isDevelopment ? 500 : 20, skipSuccessfulRequests: true });
app.use('/api/', apiLimiter);

const uploadDir = path.join(__dirname, 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });
const storage = multer.diskStorage({ destination: uploadDir, filename: (req, file, cb) => cb(null, crypto.randomBytes(12).toString('hex') + path.extname(file.originalname).toLowerCase(),) });
const upload = multer({ storage, limits: { fileSize: 5 * 1024 * 1024 }, fileFilter: (req, file, cb) => cb(null, ['image/jpeg','image/png','image/webp'].includes(file.mimetype)) });

function csrf(req, res, next) {
  if (!['GET','HEAD','OPTIONS'].includes(req.method)) {
    const token = req.headers['x-csrf-token'];
    if (!req.session.csrfToken || token !== req.session.csrfToken) return res.status(403).json({ error: 'CSRF doğrulaması başarısız.' });
  }
  next();
}
app.use(csrf);

function sessionId(req) {
  if (!req.session.guestId) req.session.guestId = crypto.randomUUID();
  return req.session.guestId;
}
function requireAuth(req, res, next) {
  if (!req.session.user) return res.status(401).json({ error: 'Giriş yapmalısınız.' });
  next();
}
function requireAdmin(req, res, next) {
  if (!req.session.user || req.session.user.role !== 'admin') return res.status(403).json({ error: 'Yönetici yetkisi gerekli.' });
  next();
}
function getCart(req) {
  const key = req.session.user ? 'user' : 'session';
  const value = req.session.user ? req.session.user.id : sessionId(req);
  let cart = key === 'user'
    ? db.prepare('SELECT * FROM cart WHERE user_id = ?').get(value)
    : db.prepare('SELECT * FROM cart WHERE session_id = ?').get(value);
  if (!cart) {
    if (key === 'user') db.prepare('INSERT INTO cart(user_id) VALUES (?)').run(value);
    else db.prepare('INSERT INTO cart(session_id) VALUES (?)').run(value);
    cart = key === 'user' ? db.prepare('SELECT * FROM cart WHERE user_id = ?').get(value) : db.prepare('SELECT * FROM cart WHERE session_id = ?').get(value);
  }
  return cart;
}
function cartResponse(req) {
  const cart = getCart(req);
  const items = db.prepare(`SELECT ci.id, ci.product_id, ci.quantity, p.name, p.price, p.sale_price, p.stock,
    (SELECT url FROM product_images WHERE product_id=p.id ORDER BY sort_order LIMIT 1) image
    FROM cart_items ci JOIN products p ON p.id=ci.product_id WHERE ci.cart_id=?`).all(cart.id);
  const normalized = items.map(i => ({...i, effective_price: i.sale_price || i.price, line_total: (i.sale_price || i.price) * i.quantity}));
  const subtotal = normalized.reduce((sum,i) => sum + i.line_total, 0);
  const shipping = subtotal === 0 || subtotal >= 1500 ? 0 : 79;
  return { items: normalized, subtotal, shipping, total: subtotal + shipping, count: normalized.reduce((sum,i)=>sum+i.quantity,0) };
}
function logAdmin(userId, action, details) {
  db.prepare('INSERT INTO admin_logs(user_id,action,details) VALUES (?,?,?)').run(userId, action, JSON.stringify(details));
}

// Seed demo data
if (!db.prepare('SELECT id FROM categories LIMIT 1').get()) {
  const addCat = db.prepare('INSERT INTO categories(name,slug,description,image,sort_order) VALUES (?,?,?,?,?)');
  const cats = [
    ['Elektronik','elektronik','Akıllı cihazlar ve teknoloji','https://images.unsplash.com/photo-1498049794561-7780e7231661?w=800',1],
    ['Moda','moda','Günlük ve özel stil','https://images.unsplash.com/photo-1445205170230-053b83016050?w=800',2],
    ['Ev & Yaşam','ev-yasam','Eviniz için seçkin ürünler','https://images.unsplash.com/photo-1484101403633-562f891dc117?w=800',3],
    ['Spor','spor','Aktif yaşam ekipmanları','https://images.unsplash.com/photo-1461896836934-ffe607ba8211?w=800',4]
  ]; cats.forEach(c => addCat.run(...c));
}
if (!db.prepare('SELECT id FROM products LIMIT 1').get()) {
  const ins = db.prepare('INSERT INTO products(name,slug,description,price,sale_price,stock,category_id,brand,sku,average_rating,review_count,sales_count,features) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)');
  const img = db.prepare('INSERT INTO product_images(product_id,url,sort_order) VALUES (?,?,?)');
  const demo = [
    ['Aura Kablosuz Kulaklık','aura-kablosuz-kulaklik','Aktif gürültü engelleme, 30 saat pil ve şeffaf ses teknolojisi.',4799,3999,32,1,'Nova Audio','NOVA-AUD-001',4.8,124,860,'Aktif Gürültü Engelleme|30 Saat Pil|USB-C'],
    ['Nova Akıllı Saat','nova-akilli-saat','Şık tasarım, uyku ve kalp ritmi takibi ile günlük sağlık desteği.',6499,5499,18,1,'Nova','NOVA-WATCH-002',4.7,89,640,'AMOLED Ekran|Suya Dayanıklı|GPS'],
    ['Studio Bluetooth Hoparlör','studio-bluetooth-hoparlor','Odayı dolduran net ses ve taşınabilir premium gövde.',2499,1999,45,1,'Echo Studio','NOVA-SPK-003',4.6,71,430,'360° Ses|18 Saat Pil|IPX5'],
    ['Luna Saten Gömlek','luna-saten-gomlek','Yumuşak dokulu, modern kesim günlük gömlek.',1299,899,27,2,'Luna','NOVA-FASH-004',4.5,55,510,'Saten Dokulu|Kolsuz|Kolay Bakım'],
    ['Aria Mini Çanta','aria-mini-canta','Günlük kullanım için hafif ve çok bölmeli çanta.',1899,1499,22,2,'Aria','NOVA-FASH-005',4.9,96,720,'Deri Görünümlü|Ayarlanabilir Askı|Mıknatıs Kapanış'],
    ['Terra Seramik Set','terra-seramik-set','El yapımı görünümlü 12 parçalık seramik sofra seti.',2299,1799,16,3,'Terra','NOVA-HOME-006',4.4,38,290,'12 Parça|Bulaşık Makinesi|Yüksek Dayanım'],
    ['Nordic Masa Lambası','nordic-masa-lambasi','Çalışma alanına sıcak ışık ve minimalist tasarım.',1599,null,24,3,'Nordic','NOVA-HOME-007',4.7,42,310,'Dokunmatik|3 Işık Tonu|LED'],
    ['Move Spor Ayakkabı','move-spor-ayakkabi','Hafif taban, nefes alan üst yüzey ve günlük konfor.',2799,2199,38,4,'Move','NOVA-SPORT-008',4.8,103,790,'Nefes Alan Dokuma|Amorti Taban|Erkek/Kadın'],
    ['Flow Yoga Matı','flow-yoga-mati','Kaymaz yüzey ve yüksek yoğunluklu destek.',899,699,50,4,'Flow','NOVA-SPORT-009',4.6,63,460,'Doğal Kauçuk|Kaymaz|Taşıma Askısı']
  ];
  demo.forEach((p,i) => {
    const r = ins.run(...p);
    const id = Number(r.lastInsertRowid);
    const color = ['electronics','fashion','home','sport'][Math.floor(i/3)];
    const urls = [
      `https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=900`,
      `https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=900`,
      `https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?w=900`
    ];
    urls.forEach((u,j)=>img.run(id,u,j));
  });
}

const suitableImages = {
  1: ['/uploads/product-1.svg'],
  2: ['/uploads/product-2.svg'],
  3: ['/uploads/product-3.svg'],
  4: ['/uploads/product-4.svg'],
  5: ['/uploads/product-5.svg'],
  6: ['/uploads/product-6.svg'],
  7: ['/uploads/product-7.svg'],
  8: ['/uploads/product-8.svg'],
  9: ['/uploads/product-9.svg']
};
for (const [productId, urls] of Object.entries(suitableImages)) {
  db.prepare('DELETE FROM product_images WHERE product_id=?').run(Number(productId));
  urls.forEach((url, index) => db.prepare('INSERT INTO product_images(product_id,url,sort_order) VALUES (?,?,?)').run(Number(productId), url, index));
}

async function seedUsers() {
  const email = (process.env.ADMIN_EMAIL || 'admin@nova.local').toLowerCase();
  if (!db.prepare('SELECT id FROM users WHERE email=?').get(email)) {
    let password = process.env.ADMIN_PASSWORD;
    if (!password) { password = crypto.randomBytes(8).toString('hex'); console.log(`İLK ADMIN ŞİFRESİ: ${password}`); }
    const hash = await bcrypt.hash(password, 12);
    db.prepare('INSERT INTO users(email,password_hash,first_name,last_name,role) VALUES (?,?,?,?,\'admin\')').run(email,hash,'Nova','Yönetici');
  }

  const demoEmail = 'demo@nova.local';
  if (!db.prepare('SELECT id FROM users WHERE email=?').get(demoEmail)) {
    const hash = await bcrypt.hash('Demo12345', 12);
    db.prepare('INSERT INTO users(email,password_hash,first_name,last_name,phone,role) VALUES (?,?,?,?,?,\'customer\')').run(demoEmail,hash,'Demo','Kullanici','5550000000');
  }
}
seedUsers().catch(console.error);

app.get('/api/csrf', (req,res) => { if (!req.session.csrfToken) req.session.csrfToken = crypto.randomBytes(32).toString('hex'); res.json({csrfToken:req.session.csrfToken}); });
app.get('/api/me', (req,res) => res.json({ user:req.session.user || null, csrfToken:req.session.csrfToken || null }));
app.post('/api/auth/register', loginLimiter, async (req,res) => {
  const {firstName,lastName,email,phone,password,passwordRepeat} = req.body;
  if (!firstName||!lastName||!email||!password||password.length<8||password!==passwordRepeat) return res.status(400).json({error:'Kayıt bilgilerini kontrol edin.'});
  if (db.prepare('SELECT id FROM users WHERE email=?').get(email.toLowerCase())) return res.status(409).json({error:'Bu e-posta zaten kayıtlı.'});
  const hash = await bcrypt.hash(password,12);
  const r = db.prepare('INSERT INTO users(email,password_hash,first_name,last_name,phone) VALUES (?,?,?,?,?)').run(email.toLowerCase().trim(),hash,firstName.trim(),lastName.trim(),phone||'');
  const user={id:Number(r.lastInsertRowid),email:email.toLowerCase().trim(),first_name:firstName.trim(),last_name:lastName.trim(),role:'customer'};
  req.session.user=user;
  res.status(201).json({user});
});
app.post('/api/auth/login', loginLimiter, async (req,res) => {
  const {email,password} = req.body;
  const u=db.prepare('SELECT * FROM users WHERE email=? AND active=1').get((email||'').toLowerCase());
  if(!u||!(await bcrypt.compare(password||'',u.password_hash))) return res.status(401).json({error:'E-posta veya şifre hatalı.'});
  req.session.user={id:u.id,email:u.email,first_name:u.first_name,last_name:u.last_name,role:u.role};
  res.json({user:req.session.user});
});
app.post('/api/auth/logout', (req,res) => req.session.destroy(()=>res.json({ok:true})));
app.put('/api/profile', requireAuth, (req,res) => {
  const {firstName,lastName,phone}=req.body;
  db.prepare('UPDATE users SET first_name=?,last_name=?,phone=? WHERE id=?').run(firstName,lastName,phone,req.session.user.id);
  req.session.user={...req.session.user,first_name:firstName,last_name:lastName};
  res.json({user:req.session.user});
});
app.put('/api/profile/password', requireAuth, async (req,res) => {
  const {currentPassword,newPassword}=req.body;
  const u=db.prepare('SELECT password_hash FROM users WHERE id=?').get(req.session.user.id);
  if(!await bcrypt.compare(currentPassword||'',u.password_hash)||!newPassword||newPassword.length<8) return res.status(400).json({error:'Şifre bilgileri geçersiz.'});
  db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(await bcrypt.hash(newPassword,12),req.session.user.id);
  res.json({ok:true});
});
app.get('/api/addresses',requireAuth,(req,res)=>res.json(db.prepare('SELECT * FROM user_addresses WHERE user_id=? ORDER BY is_default DESC').all(req.session.user.id)));
app.post('/api/addresses',requireAuth,(req,res)=>{const a=req.body;if(!a.fullName||!a.address||!a.city) return res.status(400).json({error:'Adres bilgileri eksik.'});if(a.isDefault)db.prepare('UPDATE user_addresses SET is_default=0 WHERE user_id=?').run(req.session.user.id);const r=db.prepare('INSERT INTO user_addresses(user_id,title,full_name,phone,address,city,district,postal_code,is_default) VALUES (?,?,?,?,?,?,?,?,?)').run(req.session.user.id,a.title||'Adres',a.fullName,a.phone||'',a.address,a.city,a.district||'',a.postalCode||'',a.isDefault?1:0);res.status(201).json({id:Number(r.lastInsertRowid)})});
app.delete('/api/addresses/:id',requireAuth,(req,res)=>{const r=db.prepare('DELETE FROM user_addresses WHERE id=? AND user_id=?').run(req.params.id,req.session.user.id);if(!r.changes)return res.status(404).json({error:'Adres bulunamadı.'});res.json({ok:true});});

app.get('/api/categories',(req,res)=>res.json(db.prepare('SELECT * FROM categories WHERE active=1 ORDER BY sort_order,name').all()));
app.get('/api/products',(req,res)=>{
  const {search='',category,brand,min,max,sort='newest',page='1',discount,stock}=req.query;
  const conditions=['p.active=1'],params=[];
  if(search){conditions.push('(p.name LIKE ? OR p.description LIKE ? OR p.brand LIKE ?)');params.push(`%${search}%`,`%${search}%`,`%${search}%`)}
  if(category){conditions.push('p.category_id=?');params.push(category)} if(brand){conditions.push('p.brand=?');params.push(brand)}
  if(min){conditions.push('COALESCE(p.sale_price,p.price)>=?');params.push(Number(min))} if(max){conditions.push('COALESCE(p.sale_price,p.price)<=?');params.push(Number(max))}
  if(discount==='1')conditions.push('p.sale_price IS NOT NULL'); if(stock==='1')conditions.push('p.stock>0');
  let order='p.created_at DESC'; if(sort==='price-low')order='COALESCE(p.sale_price,p.price) ASC'; if(sort==='price-high')order='COALESCE(p.sale_price,p.price) DESC'; if(sort==='best')order='p.sales_count DESC'; if(sort==='rating')order='p.average_rating DESC';
  const size=12,offset=(Math.max(1,Number(page))-1)*size;
  const sql=`SELECT p.*,c.name category_name,(SELECT url FROM product_images pi WHERE pi.product_id=p.id ORDER BY sort_order LIMIT 1) image FROM products p LEFT JOIN categories c ON c.id=p.category_id WHERE ${conditions.join(' AND ')} ORDER BY ${order} LIMIT 12 OFFSET ${offset}`;
  const rows=db.prepare(sql).all(...params); const total=db.prepare(`SELECT COUNT(*) count FROM products p WHERE ${conditions.join(' AND ')}`).get(...params).count;
  res.json({items:rows,total,pages:Math.ceil(total/size),page:Number(page)});
});
app.get('/api/products/:id',(req,res)=>{
  const p=db.prepare(`SELECT p.*,c.name category_name FROM products p LEFT JOIN categories c ON c.id=p.category_id WHERE p.id=? AND p.active=1`).get(req.params.id);
  if(!p)return res.status(404).json({error:'Ürün bulunamadı.'});
  p.images=db.prepare('SELECT * FROM product_images WHERE product_id=? ORDER BY sort_order').all(p.id);
  p.variants=db.prepare('SELECT * FROM product_variants WHERE product_id=?').all(p.id);
  p.reviews=db.prepare(`SELECT r.*,u.first_name,u.last_name FROM reviews r JOIN users u ON u.id=r.user_id WHERE r.product_id=? ORDER BY r.created_at DESC`).all(p.id);
  res.json(p);
});

app.get('/api/cart', (req,res)=>res.json(cartResponse(req)));
app.post('/api/cart/items',(req,res)=>{const {productId,quantity=1}=req.body,p=db.prepare('SELECT * FROM products WHERE id=? AND active=1').get(productId);if(!p)return res.status(404).json({error:'Ürün bulunamadı.'});const qty=Math.max(1,Math.min(Number(quantity),p.stock));const cart=getCart(req);const existing=db.prepare('SELECT * FROM cart_items WHERE cart_id=? AND product_id=?').get(cart.id,p.id);if(existing){const next=Math.min(p.stock,existing.quantity+qty);db.prepare('UPDATE cart_items SET quantity=? WHERE id=?').run(next,existing.id)}else db.prepare('INSERT INTO cart_items(cart_id,product_id,quantity) VALUES (?,?,?)').run(cart.id,p.id,qty);res.json(cartResponse(req))});
app.put('/api/cart/items/:id',(req,res)=>{const item=db.prepare('SELECT ci.*,p.stock FROM cart_items ci JOIN products p ON p.id=ci.product_id WHERE ci.id=?').get(req.params.id);if(!item)return res.status(404).json({error:'Sepet kalemi bulunamadı.'});const qty=Math.max(1,Math.min(Number(req.body.quantity),item.stock));db.prepare('UPDATE cart_items SET quantity=? WHERE id=?').run(qty,item.id);res.json(cartResponse(req))});
app.delete('/api/cart/items/:id',(req,res)=>{db.prepare('DELETE FROM cart_items WHERE id=?').run(req.params.id);res.json(cartResponse(req))});
app.delete('/api/cart',(req,res)=>{const cart=getCart(req);db.prepare('DELETE FROM cart_items WHERE cart_id=?').run(cart.id);res.json(cartResponse(req))});

app.get('/api/favorites',requireAuth,(req,res)=>res.json(db.prepare(`SELECT p.*,(SELECT url FROM product_images pi WHERE pi.product_id=p.id LIMIT 1) image FROM favorites f JOIN products p ON p.id=f.product_id WHERE f.user_id=?`).all(req.session.user.id)));
app.post('/api/favorites/:productId',requireAuth,(req,res)=>{db.prepare('INSERT OR IGNORE INTO favorites(user_id,product_id) VALUES (?,?)').run(req.session.user.id,req.params.productId);res.json({ok:true})});
app.delete('/api/favorites/:productId',requireAuth,(req,res)=>{db.prepare('DELETE FROM favorites WHERE user_id=? AND product_id=?').run(req.session.user.id,req.params.productId);res.json({ok:true})});

app.post('/api/checkout',requireAuth,(req,res)=>{
  const cart=cartResponse(req); if(!cart.items.length)return res.status(400).json({error:'Sepetiniz boş.'});
  const {address,couponCode}=req.body;
  let discount=0;if(couponCode){const c=db.prepare('SELECT * FROM coupons WHERE code=? AND active=1').get(String(couponCode).toUpperCase());if(c&&cart.subtotal>=c.min_amount)discount=c.discount_amount||cart.subtotal*c.discount_percent/100;}
  const total=cart.subtotal-discount+cart.shipping;
  try {
    db.exec('BEGIN');
    for(const item of cart.items){const p=db.prepare('SELECT stock FROM products WHERE id=?').get(item.product_id);if(!p||p.stock<item.quantity)throw new Error('Bazı ürünler için stok yetersiz.');}
    const orderNo='NM-'+Date.now().toString().slice(-8);
    const r=db.prepare('INSERT INTO orders(user_id,order_number,subtotal,discount,shipping,total,shipping_address,payment_status) VALUES (?,?,?,?,?,?,?,\'Test ödendi\')').run(req.session.user.id,orderNo,cart.subtotal,discount,cart.shipping,total,JSON.stringify(address||{}));
    const orderId=Number(r.lastInsertRowid);
    const itemInsert=db.prepare('INSERT INTO order_items(order_id,product_id,product_name,quantity,unit_price) VALUES (?,?,?,?,?)');
    for(const item of cart.items){itemInsert.run(orderId,item.product_id,item.name,item.quantity,item.effective_price);db.prepare('UPDATE products SET stock=stock-?,sales_count=sales_count+? WHERE id=?').run(item.quantity,item.quantity,item.product_id)}
    db.prepare('INSERT INTO payments(order_id,provider,status,amount) VALUES (?,\'test-simulation\',\'paid\',?)').run(orderId,total);
    db.prepare('DELETE FROM cart_items WHERE cart_id=?').run(getCart(req).id);
    db.exec('COMMIT');
    res.status(201).json({orderId,orderNumber:db.prepare('SELECT order_number FROM orders WHERE id=?').get(orderId).order_number});
  } catch(e) { db.exec('ROLLBACK'); res.status(409).json({error:e.message}); }
});
app.get('/api/orders',requireAuth,(req,res)=>res.json(db.prepare('SELECT * FROM orders WHERE user_id=? ORDER BY created_at DESC').all(req.session.user.id)));
app.get('/api/orders/:id',requireAuth,(req,res)=>{const o=db.prepare('SELECT * FROM orders WHERE id=? AND user_id=?').get(req.params.id,req.session.user.id);if(!o)return res.status(404).json({error:'Sipariş bulunamadı.'});o.items=db.prepare('SELECT * FROM order_items WHERE order_id=?').all(o.id);res.json(o)});
app.get('/api/orders/:id/invoice',requireAuth,(req,res)=>{const o=db.prepare('SELECT * FROM orders WHERE id=? AND user_id=?').get(req.params.id,req.session.user.id);if(!o)return res.status(404).send('Fatura bulunamadı.');const u=db.prepare('SELECT first_name,last_name,email,phone FROM users WHERE id=?').get(req.session.user.id);const items=db.prepare('SELECT * FROM order_items WHERE order_id=?').all(o.id);const address=JSON.parse(o.shipping_address||'{}');const rows=items.map(i=>`<tr><td>${i.product_name}</td><td>${i.quantity}</td><td>${i.unit_price.toLocaleString('tr-TR',{style:'currency',currency:'TRY'})}</td><td>${(i.quantity*i.unit_price).toLocaleString('tr-TR',{style:'currency',currency:'TRY'})}</td></tr>`).join('');res.type('html').send(`<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>Fatura ${o.order_number}</title><style>body{font-family:Arial,sans-serif;color:#173022;margin:40px}header{display:flex;justify-contentspace-between;border-bottom:2px solid #1f6a4a;padding-bottom:20px}.brand{font-size:24px;font-weight:800}.grid{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin:30px 0}table{width:100%;border-collapse:collapse}th,td{padding:12px;border-bottom:1px solid #ddd;text-align:left}tfoot td{font-weight:bold}@media print{button{display:none}}</style></head><body><button onclick="window.print()">Yazdır / PDF Kaydet</button><header><div class="brand">NOVA MARKET</div><div><b>${o.order_number}</b><br>${new Date(o.created_at).toLocaleDateString('tr-TR')}</div></header><div class="grid"><div><b>Fatura sahibi</b><p>${u.first_name} ${u.last_name}<br>${u.email}<br>${u.phone||''}</p></div><div><b>Teslimat adresi</b><p>${address.fullName||u.first_name+' '+u.last_name}<br>${address.address||''}<br>${address.city||''} ${address.postalCode||''}</p></div></div><table><thead><tr><th>Ürün</th><th>Adet</th><th>Birim fiyat</th><th>Tutar</th></tr></thead><tbody>${rows}</tbody><tfoot><tr><td colspan="3">Ara toplam</td><td>${o.subtotal.toLocaleString('tr-TR',{style:'currency',currency:'TRY'})}</td></tr><tr><td colspan="3">İndirim</td><td>${o.discount.toLocaleString('tr-TR',{style:'currency',currency:'TRY'})}</td></tr><tr><td colspan="3">Kargo</td><td>${o.shipping.toLocaleString('tr-TR',{style:'currency',currency:'TRY'})}</td></tr><tr><td colspan="3">Genel toplam</td><td>${o.total.toLocaleString('tr-TR',{style:'currency',currency:'TRY'})}</td></tr></tfoot></table></body></html>`)});
app.get('/api/reviews/eligibility/:productId',requireAuth,(req,res)=>{
  const productId=Number(req.params.productId);
  const purchase=db.prepare(`SELECT oi.order_id FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.product_id=? AND o.user_id=? LIMIT 1`).get(productId,req.session.user.id);
  const existing=purchase?db.prepare('SELECT id FROM reviews WHERE user_id=? AND product_id=?').get(req.session.user.id,productId):null;
  res.json({eligible:Boolean(purchase)&&!Boolean(existing),purchased:Boolean(purchase),reviewed:Boolean(existing)});
});
app.post('/api/reviews',requireAuth,(req,res)=>{
  const {productId,rating,comment}=req.body;
  if(!Number.isInteger(Number(rating))||rating<1||rating>5)return res.status(400).json({error:'Puan 1-5 arasında olmalı.'});
  const purchase=db.prepare(`SELECT oi.order_id FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.product_id=? AND o.user_id=? LIMIT 1`).get(productId,req.session.user.id);
  if(!purchase)return res.status(403).json({error:'Bu ürünü satın alan kullanıcılar değerlendirme yapabilir.'});
  if(db.prepare('SELECT id FROM reviews WHERE user_id=? AND product_id=?').get(req.session.user.id,productId))return res.status(409).json({error:'Bu ürüne daha önce değerlendirme yaptınız.'});
  db.prepare('INSERT INTO reviews(product_id,user_id,order_id,rating,comment) VALUES (?,?,?,?,?)').run(productId,req.session.user.id,purchase.order_id,rating,comment||'');
  db.prepare('UPDATE products SET average_rating=(SELECT AVG(rating) FROM reviews WHERE product_id=?),review_count=(SELECT COUNT(*) FROM reviews WHERE product_id=?) WHERE id=?').run(productId,productId,productId);
  res.status(201).json({ok:true});
});

app.post('/api/admin/login',loginLimiter,(req,res)=>{return res.status(400).json({error:'Admin giriş için standart kullanıcı girişini kullanın. Oturumdaki rol admin olmalı.'})});
app.get('/api/admin/stats',requireAdmin,(req,res)=>{
  const active=db.prepare("SELECT COALESCE(SUM(total),0) revenue FROM orders WHERE status!='İptal edildi'").get().revenue;
  res.json({revenue:active,totalOrders:db.prepare('SELECT COUNT(*) count FROM orders').get().count,pendingOrders:db.prepare("SELECT COUNT(*) count FROM orders WHERE status='Sipariş alındı'").get().count,totalUsers:db.prepare("SELECT COUNT(*) count FROM users WHERE role='customer'").get().count,totalProducts:db.prepare('SELECT COUNT(*) count FROM products').get().count,lowStock:db.prepare('SELECT COUNT(*) count FROM products WHERE stock<=5').get().count,bestSellers:db.prepare('SELECT name,sales_count FROM products ORDER BY sales_count DESC LIMIT 5').all(),recentOrders:db.prepare('SELECT * FROM orders ORDER BY created_at DESC LIMIT 8').all()});
});
app.get('/api/admin/products',requireAdmin,(req,res)=>{const products=db.prepare('SELECT p.*,c.name category_name FROM products p LEFT JOIN categories c ON c.id=p.category_id ORDER BY p.id DESC').all();res.json(products.map(p=>({...p,images:db.prepare('SELECT id,url,sort_order FROM product_images WHERE product_id=? ORDER BY sort_order').all(p.id)})));});
app.post('/api/admin/products',requireAdmin,(req,res)=>{const p=req.body;const r=db.prepare('INSERT INTO products(name,slug,description,price,sale_price,stock,category_id,brand,sku,features,active) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(p.name,p.slug||p.name.toLowerCase().replace(/[^a-z0-9]+/g,'-'),p.description||'',p.price,p.salePrice||null,p.stock,p.categoryId||null,p.brand||'',p.sku||null,p.features||'',p.active??1);const productId=Number(r.lastInsertRowid);const urls=Array.isArray(p.imageUrls)?p.imageUrls:(typeof p.imageUrls==='string'?p.imageUrls.split(/\n|,/):[]);urls.map(v=>v.trim()).filter(Boolean).forEach((url,index)=>db.prepare('INSERT INTO product_images(product_id,url,sort_order) VALUES (?,?,?)').run(productId,url,index));logAdmin(req.session.user.id,'Ürün oluşturuldu',{id:productId});res.status(201).json({id:productId})});
app.put('/api/admin/products/:id',requireAdmin,(req,res)=>{const p=req.body;db.prepare('UPDATE products SET name=?,description=?,price=?,sale_price=?,stock=?,category_id=?,brand=?,sku=?,features=?,active=? WHERE id=?').run(p.name,p.description||'',p.price,p.salePrice||null,p.stock,p.categoryId||null,p.brand||'',p.sku||null,p.features||'',p.active??1,req.params.id);if(p.imageUrls!==undefined){const urls=Array.isArray(p.imageUrls)?p.imageUrls:(typeof p.imageUrls==='string'?p.imageUrls.split(/\n|,/):[]);db.prepare('DELETE FROM product_images WHERE product_id=?').run(req.params.id);urls.map(v=>v.trim()).filter(Boolean).forEach((url,index)=>db.prepare('INSERT INTO product_images(product_id,url,sort_order) VALUES (?,?,?)').run(req.params.id,url,index));}logAdmin(req.session.user.id,'Ürün güncellendi',{id:req.params.id});res.json({ok:true})});
app.delete('/api/admin/products/:id',requireAdmin,(req,res)=>{db.prepare('DELETE FROM products WHERE id=?').run(req.params.id);logAdmin(req.session.user.id,'Ürün silindi',{id:req.params.id});res.json({ok:true})});
app.post('/api/admin/products/:id/images',requireAdmin,upload.array('images',6),(req,res)=>{const rows=req.files.map((f,i)=>db.prepare('INSERT INTO product_images(product_id,url,sort_order) VALUES (?,?,?)').run(req.params.id,'/uploads/'+f.filename,i));res.status(201).json({count:rows.length,urls:req.files.map(f=>'/uploads/'+f.filename)})});
app.get('/api/admin/categories',requireAdmin,(req,res)=>res.json(db.prepare('SELECT * FROM categories ORDER BY sort_order').all()));
app.post('/api/admin/categories',requireAdmin,(req,res)=>{const c=req.body,r=db.prepare('INSERT INTO categories(name,slug,description,sort_order,active) VALUES (?,?,?,?,?)').run(c.name,c.slug||c.name.toLowerCase().replace(/[^a-z0-9]+/g,'-'),c.description||'',c.sortOrder||0,c.active??1);res.status(201).json({id:Number(r.lastInsertRowid)})});
app.put('/api/admin/categories/:id',requireAdmin,(req,res)=>{const c=req.body;db.prepare('UPDATE categories SET name=?,slug=?,description=?,sort_order=?,active=? WHERE id=?').run(c.name,c.slug,c.description||'',c.sortOrder||0,c.active??1,req.params.id);res.json({ok:true})});
app.delete('/api/admin/categories/:id',requireAdmin,(req,res)=>{db.prepare('DELETE FROM categories WHERE id=?').run(req.params.id);res.json({ok:true})});
app.get('/api/admin/orders',requireAdmin,(req,res)=>res.json(db.prepare(`SELECT o.*,u.email,u.first_name,u.last_name FROM orders o JOIN users u ON u.id=o.user_id ORDER BY o.created_at DESC`).all()));
app.put('/api/admin/orders/:id',requireAdmin,(req,res)=>{const {status,paymentStatus,trackingNumber}=req.body;db.prepare('UPDATE orders SET status=?,payment_status=?,tracking_number=? WHERE id=?').run(status,paymentStatus,trackingNumber||null,req.params.id);logAdmin(req.session.user.id,'Sipariş güncellendi',{id:req.params.id,status});res.json({ok:true})});
app.get('/api/admin/invoices',requireAdmin,(req,res)=>res.json(db.prepare(`SELECT o.id,o.order_number,o.created_at,o.status,o.payment_status,o.total,u.first_name,u.last_name,u.email FROM orders o JOIN users u ON u.id=o.user_id ORDER BY o.created_at DESC`).all()));
app.get('/api/admin/invoices/:id',requireAdmin,(req,res)=>{const o=db.prepare(`SELECT o.*,u.first_name,u.last_name,u.email,u.phone FROM orders o JOIN users u ON u.id=o.user_id WHERE o.id=?`).get(req.params.id);if(!o)return res.status(404).send('Fatura bulunamadı.');const items=db.prepare('SELECT * FROM order_items WHERE order_id=?').all(o.id);const address=JSON.parse(o.shipping_address||'{}');const rows=items.map(i=>`<tr><td>${i.product_name}</td><td>${i.quantity}</td><td>${i.unit_price.toLocaleString('tr-TR',{style:'currency',currency:'TRY'})}</td><td>${(i.quantity*i.unit_price).toLocaleString('tr-TR',{style:'currency',currency:'TRY'})}</td></tr>`).join('');res.type('html').send(`<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>Fatura ${o.order_number}</title><style>body{font-family:Arial,sans-serif;color:#173022;margin:40px}header{display:flex;justify-content:space-between;border-bottom:2px solid #1f6a4a;padding-bottom:20px}.brand{font-size:24px;font-weight:800}.grid{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin:30px 0}table{width:100%;border-collapse:collapse}th,td{padding:12px;border-bottom:1px solid #ddd;text-align:left}tfoot td{font-weight:bold}@media print{button{display:none}}</style></head><body><button onclick="window.print()">Yazdır / PDF Kaydet</button><header><div class="brand">NOVA MARKET</div><div><b>${o.order_number}</b><br>${new Date(o.created_at).toLocaleDateString('tr-TR')}</div></header><div class="grid"><div><b>Müşteri</b><p>${o.first_name} ${o.last_name}<br>${o.email}<br>${o.phone||''}</p></div><div><b>Teslimat adresi</b><p>${address.fullName||o.first_name+' '+o.last_name}<br>${address.address||''}<br>${address.city||''} ${address.postalCode||''}</p></div></div><table><thead><tr><th>Ürün</th><th>Adet</th><th>Birim fiyat</th><th>Tutar</th></tr></thead><tbody>${rows}</tbody><tfoot><tr><td colspan="3">Ara toplam</td><td>${o.subtotal.toLocaleString('tr-TR',{style:'currency',currency:'TRY'})}</td></tr><tr><td colspan="3">İndirim</td><td>${o.discount.toLocaleString('tr-TR',{style:'currency',currency:'TRY'})}</td></tr><tr><td colspan="3">Kargo</td><td>${o.shipping.toLocaleString('tr-TR',{style:'currency',currency:'TRY'})}</td></tr><tr><td colspan="3">Genel toplam</td><td>${o.total.toLocaleString('tr-TR',{style:'currency',currency:'TRY'})}</td></tr></tfoot></table></body></html>`);});
app.get('/api/admin/users',requireAdmin,(req,res)=>res.json(db.prepare('SELECT id,email,first_name,last_name,phone,role,active,created_at FROM users ORDER BY created_at DESC').all()));
app.put('/api/admin/users/:id',requireAdmin,(req,res)=>{const u=req.body;db.prepare('UPDATE users SET first_name=?,last_name=?,phone=?,role=?,active=? WHERE id=?').run(u.firstName,u.lastName,u.phone||'',u.role,u.active,req.params.id);logAdmin(req.session.user.id,'Kullanıcı güncellendi',{id:req.params.id});res.json({ok:true})});
app.get('/api/admin/reviews',requireAdmin,(req,res)=>res.json(db.prepare(`SELECT r.*,p.name product_name,u.first_name,u.last_name FROM reviews r JOIN products p ON p.id=r.product_id JOIN users u ON u.id=r.user_id ORDER BY r.created_at DESC`).all()));
app.delete('/api/admin/reviews/:id',requireAdmin,(req,res)=>{db.prepare('DELETE FROM reviews WHERE id=?').run(req.params.id);res.json({ok:true})});
app.get('/api/admin/reports',requireAdmin,(req,res)=>res.json({daily:db.prepare("SELECT DATE(created_at) day,SUM(total) revenue,COUNT(*) orders FROM orders WHERE status!='İptal edildi' GROUP BY DATE(created_at) ORDER BY day DESC LIMIT 30").all(),categorySales:db.prepare(`SELECT c.name,SUM(oi.quantity) quantity,SUM(oi.quantity*oi.unit_price) revenue FROM order_items oi JOIN products p ON p.id=oi.product_id JOIN categories c ON c.id=p.category_id JOIN orders o ON o.id=oi.order_id WHERE o.status!='İptal edildi' GROUP BY c.id`).all()}));

app.use('/uploads',express.static(uploadDir));
app.use('/admin',express.static(path.join(__dirname,'../admin')));
app.use(express.static(path.join(__dirname,'../frontend')));
app.get('/api/health',(req,res)=>res.json({ok:true}));
app.use((req,res)=>{if(req.path.startsWith('/api/'))return res.status(404).json({error:'API uç noktası bulunamadı.'});res.status(404).sendFile(path.join(__dirname,'../frontend/404.html'))});

app.listen(PORT,()=>console.log(`Nova Market: http://localhost:${PORT}`));

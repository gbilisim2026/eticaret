# Nova Market

Vanilla HTML/CSS/JavaScript, Express.js ve Node.js 24 yerleşik SQLite modülüyle geliştirilmiş tam işlevli demo e-ticaret sistemi.

## Kurulum

```bash
npm install
npm run dev
```

Uygulama varsayılan olarak `http://localhost:3000` adresinde açılır.

`.env.example` dosyasını `.env` olarak kopyalayın ve oturum ile admin bilgilerini tanımlayın:

```env
PORT=3000
SESSION_SECRET=uzun-rastgele-bir-deger
ADMIN_EMAIL=admin@example.com
ADMIN_PASSWORD=GucluVeBenzersizBirSifre123!
```

`ADMIN_PASSWORD` tanımlı değilse ilk çalıştırmada rastgele admin şifresi terminale yazdırılır. Her çalıştırmada sabit demo admin şifresi kullanılmaz.

## Temel adresler

- Mağaza: `http://localhost:3000/`
- Kayıt: `http://localhost:3000/register.html`
- Giriş: `http://localhost:3000/login.html`
- Admin giriş: `http://localhost:3000/admin/login.html`

## Önemli güvenlik notları

- Gerçek kart bilgileri sunucuya gönderilmez veya saklanmaz.
- Checkout yalnızca test ödeme simülasyonudur.
- Canlı satış için Stripe veya iyzico benzeri PCI uyumlu ödeme sağlayıcısı eklenmelidir.
- Oturum çerezleri HTTP-only ve sameSite=strict ayarlıdır.
- API işlemlerinde CSRF token, rate limit, prepared statement ve bcrypt kullanılır.
- Ürün görselleri yalnızca JPEG, PNG ve WebP olarak kabul edilir; dosya boyutu 5 MB ile sınırlandırılır.

## Teknik yapı

- SQLite dosyası: `backend/database/ecommerce.db`
- Veritabanı WAL modunda çalışır.
- İlk çalıştırmada tablolar ve demo ürünler otomatik oluşturulur.
- Sepet oturuma veya kullanıcıya göre SQLite içinde saklanır.
- Sipariş oluşturma stok kontrolü ve stok güncellemesi SQLite transaction içinde yapılır.

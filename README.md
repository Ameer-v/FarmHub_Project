# Farm Hub (Node.js + MySQL)

Project ini sudah di-upgrade dari static HTML menjadi full-stack dengan JWT authentication:
- Frontend: `index.html`, `styles.css`, `script.js`
- Backend API: `server.js` (Express + MySQL + JWT)
- Skema database: `schema.sql`

## 1. Prasyarat
- Node.js 18+ (disarankan)
- MySQL 8+ aktif

## 2. Install dependency
```bash
npm install
```

## 3. Konfigurasi environment
1. Copy file `.env.example` menjadi `.env`
2. Sesuaikan kredensial MySQL dan JWT secret:
```env
PORT=3000
DB_HOST=localhost
DB_PORT=3306
DB_USER=root
DB_PASSWORD=
DB_NAME=farm_hub
SEED_EGG_DATA=false
JWT_SECRET=your-very-secure-secret-key-change-this-in-production
JWT_EXPIRES_IN=24h
```

> **⚠️ PENTING**: Ganti `JWT_SECRET` dengan string random yang aman untuk production!

## 4. Siapkan database (opsional manual)
Server akan otomatis membuat database + tabel saat startup.

Kalau ingin import manual, gunakan:
```bash
mysql -u root -p < schema.sql
```

Catatan:
- Server melakukan `CREATE DATABASE IF NOT EXISTS` dan `CREATE TABLE IF NOT EXISTS` saat startup.
- Data awal user dan kandang akan otomatis di-seed saat tabel kosong.
- Rekap telur default tidak di-seed (`SEED_EGG_DATA=false`). Ubah ke `true` jika ingin generate data contoh otomatis.

## 5. Jalankan aplikasi
```bash
npm start
```

Buka di browser:
`http://localhost:3000`

## 6. Login default
- Username: `admin`
- Password: `admin123`

## 7. Authentication Flow
- Setelah login berhasil, JWT token akan disimpan di `localStorage`
- Token berlaku selama 24 jam (configurable)
- Token otomatis dikirim di setiap API request via `Authorization` header
- Jika token expired, user akan auto-logout dan diminta login ulang

## Endpoint API utama
- `POST /api/auth/login` - Login dan dapatkan JWT token
- `POST /api/auth/forgot-password` - Reset password
- `GET /api/dashboard` - Dashboard data (protected)
- `GET/POST/PUT/DELETE /api/kandang` - CRUD kandang (protected)
- `GET/POST/PUT/DELETE /api/telur` - CRUD rekap telur (protected)
- `GET/POST/PUT/DELETE /api/users` - CRUD users (protected)

Lihat [API_DOCUMENTATION.md](./API_DOCUMENTATION.md) untuk detail lengkap.

## Troubleshooting

### 1. Error "Token tidak ditemukan"
- Pastikan sudah login terlebih dahulu
- Cek localStorage browser apakah ada `farmhub.auth_token`
- Jika tidak ada, logout dan login ulang

### 2. Error "Token expired"
- Token berlaku 24 jam
- Logout dan login ulang untuk mendapatkan token baru

### 3. Error koneksi database
- Pastikan MySQL sudah running
- Verifikasi kredensial DB di file `.env`
- Cek apakah database `farm_hub` sudah ter-create

### 4. Chart tidak muncul
- Pastikan Chart.js CDN sudah loaded (cek Network tab di DevTools)
- Refresh browser
- Clear cache browser

### 5. Error "Cannot find module 'jsonwebtoken'"
- Jalankan `npm install` untuk install dependencies

## Security Best Practices

1. **Production JWT Secret**: Gunakan string random minimal 256-bit untuk production
   ```bash
   # Generate random secret (Linux/Mac)
   openssl rand -base64 32
   ```

2. **HTTPS Required**: Untuk production, gunakan HTTPS agar token tidak bisa disadap
3. **Environment Variables**: Jangan commit file `.env` ke repository
4. **Password Policy**: Implementasikan password complexity requirements untuk production
5. **Rate Limiting**: Pertimbangkan add rate limiting untuk endpoint login

## Development

- Development mode: `npm start`
- Port default: 3000
- Hot reload: Restart server manual saat ada perubahan

---

**License**: MIT

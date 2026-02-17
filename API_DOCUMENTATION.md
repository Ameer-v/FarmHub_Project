# Farm Hub API Documentation

## Authentication

All API endpoints (kecuali login dan forgot password) memerlukan JWT authentication token.

### Headers
```http
Authorization: Bearer <JWT_TOKEN>
Content-Type: application/json
```

### Token Expiration
Token berlaku selama 24 jam (configurable via `JWT_EXPIRES_IN` env variable).

---

## Authentication Endpoints

### Login
```http
POST /api/auth/login
```

**Request Body:**
```json
{
  "username": "admin",
  "password": "admin123"
}
```

**Response (200 OK):**
```json
{
  "success": true,
  "data": {
    "user": {
      "id": 1,
      "nama_lengkap": "Administrator",
      "username": "admin",
      "role": "admin"
    },
    "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
  }
}
```

**Error Responses:**
- `400` - Username atau password tidak lengkap
- `401` - Username atau password salah
- `403` - Akun tidak  aktif

---

### Forgot Password
```http
POST /api/auth/forgot-password
```

**Request Body:**
```json
{
  "username": "admin"
}
```

**Response (200 OK):**
```json
{
  "success": true,
  "data": {
    "message": "Permintaan reset password untuk user 'admin' sudah dicatat."
  }
}
```

---

## Dashboard Endpoint

### Get Dashboard Data
```http
GET /api/dashboard
```

**Headers Required:** Authorization Bearer Token

**Response (200 OK):**
```json
{
  "success": true,
  "data": {
    "stats": {
      "totalKandang": 12,
      "totalAyam": 3450,
      "produksiHariIni": 2890,
      "totalPakanHarian": 145.5,
      "deltaProduksiPersen": 2.5,
      "referenceDate": "2026-02-17"
    },
    "analisis": {
      "rataRataProduksi": 2750,
      "efisiensiProduksi": 82.5,
      "totalProduksiBulan": 41250,
      "prediksiAkhirBulan": 82500
    },
    "charts": {
      "produksi7Hari": [...],
      "topKandang": [...],
      "trend30Hari": [...]
    }
  }
}
```

---

## Kandang Endpoints

### Get All Kandang
```http
GET /api/kandang
```

**Response:**
```json
{
  "success": true,
  "data": [
    {
      "id": 1,
      "nama_kandang": "Kandang A1",
      "jumlah_ayam": 350,
      "pakan_per_hari": "15.00",
      "status": "aktif"
    }
  ]
}
```

### Create Kandang
```http
POST /api/kandang
```

**Request Body:**
```json
{
  "nama_kandang": "Kandang D4",
  "jumlah_ayam": 300,
  "pakan_per_hari": 13.5,
  "status": "aktif"
}
```

**Valid Status:** `aktif`, `maintenance`, `nonaktif`

### Update Kandang
```http
PUT /api/kandang/:id
```

**Request Body:** Same as create

### Delete Kandang
```http
DELETE /api/kandang/:id
```

---

## Rekap Telur Endpoints

### Get Rekap Telur
```http
GET /api/telur?limit=100
```

**Query Parameters:**
- `limit` (optional): Integer 1-500, default 100

**Response:**
```json
{
  "success": true,
  "data": [
    {
      "id": 1,
      "tanggal": "2026-02-17",
      "kandang_id": 1,
      "nama_kandang": "Kandang A1",
      "jumlah_telur": 315,
      "kualitas": "baik",
      "keterangan": "Normal",
      "user_id": 1,
      "petugas": "Administrator"
    }
  ]
}
```

### Create Rekap Telur
```http
POST /api/telur
```

**Request Body:**
```json
{
  "tanggal": "2026-02-17",
  "kandang_id": 1,
  "jumlah_telur": 315,
  "kualitas": "baik",
  "keterangan": "Normal",
  "user_id": 1
}
```

**Valid Kualitas:** `baik`, `sedang`, `buruk`

### Update Rekap Telur
```http
PUT /api/telur/:id
```

**Request Body:** Same as create

### Delete Rekap Telur
```http
DELETE /api/telur/:id
```

---

## Users Endpoints

### Get All Users
```http
GET /api/users
```

**Response:**
```json
{
  "success": true,
  "data": [
    {
      "id": 1,
      "nama_lengkap": "Administrator",
      "username": "admin",
      "role": "admin",
      "status": "aktif",
      "created_at": "2026-02-01T10:30:00.000Z"
    }
  ]
}
```

### Create User
```http
POST /api/users
```

**Request Body:**
```json
{
  "nama_lengkap": "John Doe",
  "username": "johndoe",
  "password": "password123",
  "role": "petugas",
  "status": "aktif"
}
```

**Valid Role:** `admin`, `petugas`
**Valid Status:** `aktif`, `nonaktif`
**Password:** Minimum 6 characters

### Update User
```http
PUT /api/users/:id
```

**Request Body:**
```json
{
  "nama_lengkap": "John Doe Updated",
  "role": "admin",
  "status": "aktif",
  "password": "newpassword123"
}
```

**Note:** Password is optional. If provided, must be minimum 6 characters.

### Delete User
```http
DELETE /api/users/:id
```

**Note:** Cannot delete default admin user (username: "admin")

---

## Error Codes

| Code | Description |
|------|-------------|
| 400 | Bad Request - Invalid input data |
| 401 | Unauthorized - Missing or invalid token |
| 403 | Forbidden - Valid token but insufficient permissions |
| 404 | Not Found - Resource tidak ditemukan |
| 409 | Conflict - Duplicate entry (e.g., username already exists) |
| 500 | Internal Server Error |

**Error Response Format:**
```json
{
  "success": false,
  "message": "Error description in Indonesian"
}
```

---

## Testing with cURL

### Login Example
```bash
curl -X POST http://localhost:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"admin","password":"admin123"}'
```

### Get Dashboard with Token
```bash
curl -X GET http://localhost:3000/api/dashboard \
  -H "Authorization: Bearer YOUR_JWT_TOKEN_HERE"
```

---

## Notes

1. **Base URL**: `http://localhost:3000/api` (development)
2. **All dates** use ISO 8601 format: `YYYY-MM-DD`
3. **All timestamps** use ISO 8601 format with timezone
4. **Decimal numbers** use string representation in JSON to preserve precision
5. **Authentication** is required for all endpoints except `/api/auth/login` and `/api/auth/forgot-password`

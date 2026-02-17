require("dotenv").config();

const bcrypt = require("bcryptjs");
const cookieParser = require("cookie-parser");
const cors = require("cors");
const express = require("express");
const mysql = require("mysql2/promise");
const path = require("path");
const { authenticateToken, generateToken } = require("./middleware/auth");

const app = express();
const PORT = Number.parseInt(process.env.PORT || "3000", 10);
const DB_HOST = process.env.DB_HOST || "localhost";
const DB_PORT = Number.parseInt(process.env.DB_PORT || "3306", 10);
const DB_USER = process.env.DB_USER || "root";
const DB_PASSWORD = process.env.DB_PASSWORD || "";
const DB_NAME = process.env.DB_NAME || "farm_hub";
const SEED_EGG_DATA = String(process.env.SEED_EGG_DATA || "false").toLowerCase() === "true";

const pool = mysql.createPool({
    host: DB_HOST,
    port: DB_PORT,
    user: DB_USER,
    password: DB_PASSWORD,
    database: DB_NAME,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
});

app.use(cors());
app.use(cookieParser());
app.use(express.json());
app.use(express.urlencoded({ extended: false }));
app.use(express.static(path.join(__dirname)));

function createHttpError(status, message) {
    const error = new Error(message);
    error.status = status;
    return error;
}

function asyncRoute(handler) {
    return async (req, res) => {
        try {
            await handler(req, res);
        } catch (error) {
            console.error(error);
            res.status(error.status || 500).json({
                success: false,
                message: error.message || "Terjadi kesalahan pada server."
            });
        }
    };
}

async function ensureDatabaseExists() {
    if (!/^[a-zA-Z0-9_]+$/.test(DB_NAME)) {
        throw new Error("Nama database tidak valid. Gunakan karakter alfanumerik dan underscore.");
    }

    const connection = await mysql.createConnection({
        host: DB_HOST,
        port: DB_PORT,
        user: DB_USER,
        password: DB_PASSWORD
    });
    try {
        await connection.query(`CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\``);
    } finally {
        await connection.end();
    }
}

function toISODate(dateLike) {
    const date = new Date(dateLike);
    if (Number.isNaN(date.getTime())) {
        return null;
    }
    const yyyy = date.getFullYear();
    const mm = String(date.getMonth() + 1).padStart(2, "0");
    const dd = String(date.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
}

function asInteger(value, fieldName) {
    const parsed = Number.parseInt(value, 10);
    if (!Number.isFinite(parsed)) {
        throw createHttpError(400, `${fieldName} harus berupa angka.`);
    }
    return parsed;
}

function asNumber(value, fieldName) {
    const parsed = Number.parseFloat(value);
    if (!Number.isFinite(parsed)) {
        throw createHttpError(400, `${fieldName} harus berupa angka.`);
    }
    return parsed;
}

function buildDailySeries(days, rows, anchorDate) {
    const mapped = new Map();
    rows.forEach((row) => {
        const key = toISODate(row.tanggal);
        mapped.set(key, Number(row.total) || 0);
    });

    const anchor = anchorDate
        ? new Date(`${anchorDate}T00:00:00`)
        : new Date();
    anchor.setHours(0, 0, 0, 0);

    const series = [];
    for (let i = days - 1; i >= 0; i -= 1) {
        const pointDate = new Date(anchor);
        pointDate.setDate(anchor.getDate() - i);
        const key = toISODate(pointDate);
        series.push({
            tanggal: key,
            total: mapped.get(key) || 0
        });
    }
    return series;
}

async function initDatabase() {
    const connection = await pool.getConnection();
    try {
        await connection.query(`
            CREATE TABLE IF NOT EXISTS users (
                id INT AUTO_INCREMENT PRIMARY KEY,
                nama_lengkap VARCHAR(100) NOT NULL,
                username VARCHAR(50) NOT NULL UNIQUE,
                password_hash VARCHAR(255) NOT NULL,
                role ENUM('admin', 'petugas') NOT NULL DEFAULT 'petugas',
                status ENUM('aktif', 'nonaktif') NOT NULL DEFAULT 'aktif',
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            ) ENGINE=InnoDB
        `);

        await connection.query(`
            CREATE TABLE IF NOT EXISTS kandang (
                id INT AUTO_INCREMENT PRIMARY KEY,
                nama_kandang VARCHAR(100) NOT NULL UNIQUE,
                jumlah_ayam INT NOT NULL DEFAULT 0,
                pakan_per_hari DECIMAL(10,2) NOT NULL DEFAULT 0,
                status ENUM('aktif', 'maintenance', 'nonaktif') NOT NULL DEFAULT 'aktif',
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            ) ENGINE=InnoDB
        `);

        await connection.query(`
            CREATE TABLE IF NOT EXISTS rekap_telur (
                id INT AUTO_INCREMENT PRIMARY KEY,
                tanggal DATE NOT NULL,
                kandang_id INT NOT NULL,
                jumlah_telur INT NOT NULL DEFAULT 0,
                kualitas ENUM('baik', 'sedang', 'buruk') NOT NULL DEFAULT 'baik',
                keterangan TEXT NULL,
                user_id INT NULL,
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                CONSTRAINT fk_rekap_kandang
                    FOREIGN KEY (kandang_id) REFERENCES kandang(id)
                    ON DELETE CASCADE
                    ON UPDATE CASCADE,
                CONSTRAINT fk_rekap_user
                    FOREIGN KEY (user_id) REFERENCES users(id)
                    ON DELETE SET NULL
                    ON UPDATE CASCADE
            ) ENGINE=InnoDB
        `);

        try {
            await connection.query("CREATE INDEX idx_rekap_tanggal ON rekap_telur(tanggal)");
        } catch (error) {
            if (error.code !== "ER_DUP_KEYNAME") {
                throw error;
            }
        }
        try {
            await connection.query("CREATE INDEX idx_rekap_kandang ON rekap_telur(kandang_id)");
        } catch (error) {
            if (error.code !== "ER_DUP_KEYNAME") {
                throw error;
            }
        }

        const [[userCount]] = await connection.query("SELECT COUNT(*) AS total FROM users");
        if (Number(userCount.total) === 0) {
            const adminHash = await bcrypt.hash("admin123", 10);
            const petugasHash = await bcrypt.hash("petugas123", 10);
            await connection.query(
                `
                    INSERT INTO users (nama_lengkap, username, password_hash, role, status)
                    VALUES
                        ('Administrator', 'admin', ?, 'admin', 'aktif'),
                        ('Budi Santoso', 'petugas1', ?, 'petugas', 'aktif')
                `,
                [adminHash, petugasHash]
            );
        }

        const [[kandangCount]] = await connection.query("SELECT COUNT(*) AS total FROM kandang");
        if (Number(kandangCount.total) === 0) {
            await connection.query(`
                INSERT INTO kandang (nama_kandang, jumlah_ayam, pakan_per_hari, status)
                VALUES
                    ('Kandang A1', 350, 15, 'aktif'),
                    ('Kandang B2', 280, 12, 'aktif'),
                    ('Kandang C3', 300, 13, 'maintenance')
            `);
        }

        if (SEED_EGG_DATA) {
            const [[rekapCount]] = await connection.query("SELECT COUNT(*) AS total FROM rekap_telur");
            if (Number(rekapCount.total) === 0) {
                const [kandangRows] = await connection.query(
                    "SELECT id, jumlah_ayam FROM kandang ORDER BY id ASC"
                );
                const [adminRows] = await connection.query(
                    "SELECT id FROM users WHERE role = 'admin' ORDER BY id ASC LIMIT 1"
                );
                const adminId = adminRows.length > 0 ? adminRows[0].id : null;

                await connection.beginTransaction();
                try {
                    for (let offset = 0; offset < 35; offset += 1) {
                        const date = new Date();
                        date.setHours(0, 0, 0, 0);
                        date.setDate(date.getDate() - offset);
                        const tanggal = toISODate(date);

                        for (const kandang of kandangRows) {
                            const base = Math.round(Number(kandang.jumlah_ayam) * 0.82);
                            const wave = Math.round(Math.sin((offset + kandang.id) / 2.5) * 14);
                            const jumlahTelur = Math.max(0, base + wave);

                            let kualitas = "baik";
                            if (jumlahTelur < base - 18) {
                                kualitas = "sedang";
                            }
                            if (jumlahTelur < base - 30) {
                                kualitas = "buruk";
                            }

                            await connection.query(
                                `
                                    INSERT INTO rekap_telur (
                                        tanggal,
                                        kandang_id,
                                        jumlah_telur,
                                        kualitas,
                                        keterangan,
                                        user_id
                                    ) VALUES (?, ?, ?, ?, ?, ?)
                                `,
                                [tanggal, kandang.id, jumlahTelur, kualitas, "Data awal sistem", adminId]
                            );
                        }
                    }
                    await connection.commit();
                } catch (error) {
                    await connection.rollback();
                    throw error;
                }
            }
        }
    } finally {
        connection.release();
    }
}

app.get(
    "/api/health",
    asyncRoute(async (_req, res) => {
        res.json({
            success: true,
            data: {
                message: "OK"
            }
        });
    })
);

app.post(
    "/api/auth/login",
    asyncRoute(async (req, res) => {
        const username = String(req.body.username || "").trim();
        const password = String(req.body.password || "").trim();

        if (!username || !password) {
            throw createHttpError(400, "Username dan password wajib diisi.");
        }

        const [rows] = await pool.query(
            `
                SELECT id, nama_lengkap, username, password_hash, role, status
                FROM users
                WHERE username = ?
                LIMIT 1
            `,
            [username]
        );

        if (rows.length === 0) {
            throw createHttpError(401, "Username atau password salah.");
        }

        const user = rows[0];
        if (user.status !== "aktif") {
            throw createHttpError(403, "Akun tidak aktif.");
        }

        const isValid = await bcrypt.compare(password, user.password_hash);
        if (!isValid) {
            throw createHttpError(401, "Username atau password salah.");
        }

        // Generate JWT token
        const token = generateToken({
            id: user.id,
            username: user.username,
            role: user.role
        });

        res.json({
            success: true,
            data: {
                user: {
                    id: user.id,
                    nama_lengkap: user.nama_lengkap,
                    username: user.username,
                    role: user.role
                },
                token
            }
        });
    })
);

app.post(
    "/api/auth/forgot-password",
    asyncRoute(async (req, res) => {
        const username = String(req.body.username || "").trim();
        if (!username) {
            throw createHttpError(400, "Username wajib diisi.");
        }

        const [rows] = await pool.query(
            "SELECT id FROM users WHERE username = ? LIMIT 1",
            [username]
        );

        if (rows.length === 0) {
            throw createHttpError(404, "Username tidak ditemukan.");
        }

        res.json({
            success: true,
            data: {
                message: `Permintaan reset password untuk user '${username}' sudah dicatat.`
            }
        });
    })
);

app.get(
    "/api/dashboard",
    authenticateToken,
    asyncRoute(async (_req, res) => {
        const [[referenceDateRow]] = await pool.query(`
            SELECT COALESCE(MAX(tanggal), CURDATE()) AS referenceDate
            FROM rekap_telur
        `);
        const referenceDate = toISODate(referenceDateRow.referenceDate) || toISODate(new Date());

        const [[baseStats]] = await pool.query(`
            SELECT
                COUNT(*) AS totalKandang,
                COALESCE(SUM(jumlah_ayam), 0) AS totalAyam,
                COALESCE(SUM(pakan_per_hari), 0) AS totalPakanHarian
            FROM kandang
            WHERE status <> 'nonaktif'
        `);

        const [[todayStats]] = await pool.query(
            `
            SELECT COALESCE(SUM(jumlah_telur), 0) AS produksiHariIni
            FROM rekap_telur
            WHERE tanggal = ?
        `,
            [referenceDate]
        );

        const [[yesterdayStats]] = await pool.query(
            `
            SELECT COALESCE(SUM(jumlah_telur), 0) AS produksiKemarin
            FROM rekap_telur
            WHERE tanggal = DATE_SUB(?, INTERVAL 1 DAY)
        `,
            [referenceDate]
        );

        const [[monthlyStats]] = await pool.query(
            `
            SELECT COALESCE(SUM(jumlah_telur), 0) AS totalProduksiBulan
            FROM rekap_telur
            WHERE tanggal BETWEEN DATE_FORMAT(?, '%Y-%m-01') AND ?
        `,
            [referenceDate, referenceDate]
        );

        const [[avgStats]] = await pool.query(
            `
            SELECT COALESCE(AVG(total_harian), 0) AS rataRataProduksi
            FROM (
                SELECT SUM(jumlah_telur) AS total_harian
                FROM rekap_telur
                WHERE tanggal BETWEEN DATE_SUB(?, INTERVAL 29 DAY) AND ?
                GROUP BY tanggal
            ) AS rekap_harian
        `,
            [referenceDate, referenceDate]
        );

        const [produksi7HariRows] = await pool.query(
            `
            SELECT DATE(tanggal) AS tanggal, SUM(jumlah_telur) AS total
            FROM rekap_telur
            WHERE tanggal BETWEEN DATE_SUB(?, INTERVAL 6 DAY) AND ?
            GROUP BY DATE(tanggal)
            ORDER BY DATE(tanggal) ASC
        `,
            [referenceDate, referenceDate]
        );

        const [trend30HariRows] = await pool.query(
            `
            SELECT DATE(tanggal) AS tanggal, SUM(jumlah_telur) AS total
            FROM rekap_telur
            WHERE tanggal BETWEEN DATE_SUB(?, INTERVAL 29 DAY) AND ?
            GROUP BY DATE(tanggal)
            ORDER BY DATE(tanggal) ASC
        `,
            [referenceDate, referenceDate]
        );

        const [topKandangRows] = await pool.query(
            `
            SELECT
                k.id,
                k.nama_kandang,
                COALESCE(SUM(r.jumlah_telur), 0) AS total
            FROM kandang k
            LEFT JOIN rekap_telur r
                ON r.kandang_id = k.id
                AND r.tanggal BETWEEN DATE_SUB(?, INTERVAL 6 DAY) AND ?
            WHERE k.status <> 'nonaktif'
            GROUP BY k.id, k.nama_kandang
            ORDER BY total DESC, k.id ASC
            LIMIT 5
        `,
            [referenceDate, referenceDate]
        );

        const totalAyam = Number(baseStats.totalAyam) || 0;
        const produksiHariIni = Number(todayStats.produksiHariIni) || 0;
        const produksiKemarin = Number(yesterdayStats.produksiKemarin) || 0;
        const efisiensiProduksi = totalAyam > 0 ? (produksiHariIni / totalAyam) * 100 : 0;

        const deltaProduksiPersen = produksiKemarin > 0
            ? ((produksiHariIni - produksiKemarin) / produksiKemarin) * 100
            : 0;

        const now = new Date(`${referenceDate}T00:00:00`);
        const hariBerjalan = now.getDate();
        const hariDiBulan = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
        const totalProduksiBulan = Number(monthlyStats.totalProduksiBulan) || 0;
        const prediksiAkhirBulan = hariBerjalan > 0
            ? Math.round((totalProduksiBulan / hariBerjalan) * hariDiBulan)
            : totalProduksiBulan;

        res.json({
            success: true,
            data: {
                stats: {
                    totalKandang: Number(baseStats.totalKandang) || 0,
                    totalAyam,
                    produksiHariIni,
                    totalPakanHarian: Number(baseStats.totalPakanHarian) || 0,
                    deltaProduksiPersen: Number(deltaProduksiPersen.toFixed(1)),
                    referenceDate
                },
                analisis: {
                    rataRataProduksi: Math.round(Number(avgStats.rataRataProduksi) || 0),
                    efisiensiProduksi: Number(efisiensiProduksi.toFixed(1)),
                    totalProduksiBulan,
                    prediksiAkhirBulan
                },
                charts: {
                    produksi7Hari: buildDailySeries(7, produksi7HariRows, referenceDate),
                    topKandang: topKandangRows.map((item) => ({
                        id: item.id,
                        nama_kandang: item.nama_kandang,
                        total: Number(item.total) || 0
                    })),
                    trend30Hari: buildDailySeries(30, trend30HariRows, referenceDate)
                }
            }
        });
    })
);

app.get(
    "/api/kandang",
    authenticateToken,
    asyncRoute(async (_req, res) => {
        const [rows] = await pool.query(`
            SELECT id, nama_kandang, jumlah_ayam, pakan_per_hari, status
            FROM kandang
            ORDER BY id ASC
        `);
        res.json({ success: true, data: rows });
    })
);

app.post(
    "/api/kandang",
    authenticateToken,
    asyncRoute(async (req, res) => {
        const namaKandang = String(req.body.nama_kandang || "").trim();
        const jumlahAyam = asInteger(req.body.jumlah_ayam, "Jumlah ayam");
        const pakanPerHari = asNumber(req.body.pakan_per_hari, "Pakan per hari");
        const status = String(req.body.status || "aktif").toLowerCase();

        if (!namaKandang) {
            throw createHttpError(400, "Nama kandang wajib diisi.");
        }
        if (!["aktif", "maintenance", "nonaktif"].includes(status)) {
            throw createHttpError(400, "Status kandang tidak valid.");
        }

        await pool.query(
            `
                INSERT INTO kandang (nama_kandang, jumlah_ayam, pakan_per_hari, status)
                VALUES (?, ?, ?, ?)
            `,
            [namaKandang, jumlahAyam, pakanPerHari, status]
        );

        res.json({ success: true, data: { message: "Kandang berhasil ditambahkan." } });
    })
);

app.put(
    "/api/kandang/:id",
    authenticateToken,
    asyncRoute(async (req, res) => {
        const kandangId = asInteger(req.params.id, "ID kandang");
        const namaKandang = String(req.body.nama_kandang || "").trim();
        const jumlahAyam = asInteger(req.body.jumlah_ayam, "Jumlah ayam");
        const pakanPerHari = asNumber(req.body.pakan_per_hari, "Pakan per hari");
        const status = String(req.body.status || "aktif").toLowerCase();

        if (!namaKandang) {
            throw createHttpError(400, "Nama kandang wajib diisi.");
        }
        if (!["aktif", "maintenance", "nonaktif"].includes(status)) {
            throw createHttpError(400, "Status kandang tidak valid.");
        }

        const [result] = await pool.query(
            `
                UPDATE kandang
                SET nama_kandang = ?, jumlah_ayam = ?, pakan_per_hari = ?, status = ?
                WHERE id = ?
            `,
            [namaKandang, jumlahAyam, pakanPerHari, status, kandangId]
        );

        if (result.affectedRows === 0) {
            throw createHttpError(404, "Kandang tidak ditemukan.");
        }

        res.json({ success: true, data: { message: "Kandang berhasil diperbarui." } });
    })
);

app.delete(
    "/api/kandang/:id",
    authenticateToken,
    asyncRoute(async (req, res) => {
        const kandangId = asInteger(req.params.id, "ID kandang");

        const [result] = await pool.query("DELETE FROM kandang WHERE id = ?", [kandangId]);
        if (result.affectedRows === 0) {
            throw createHttpError(404, "Kandang tidak ditemukan.");
        }

        res.json({ success: true, data: { message: "Kandang berhasil dihapus." } });
    })
);

app.get(
    "/api/telur",
    authenticateToken,
    asyncRoute(async (req, res) => {
        const limitValue = Number.parseInt(req.query.limit || "100", 10);
        const limit = Number.isFinite(limitValue) ? Math.min(Math.max(limitValue, 1), 500) : 100;

        const [rows] = await pool.query(
            `
                SELECT
                    r.id,
                    DATE(r.tanggal) AS tanggal,
                    r.kandang_id,
                    k.nama_kandang,
                    r.jumlah_telur,
                    r.kualitas,
                    COALESCE(r.keterangan, '') AS keterangan,
                    r.user_id,
                    COALESCE(u.nama_lengkap, '-') AS petugas
                FROM rekap_telur r
                INNER JOIN kandang k ON k.id = r.kandang_id
                LEFT JOIN users u ON u.id = r.user_id
                ORDER BY r.tanggal DESC, r.id DESC
                LIMIT ?
            `,
            [limit]
        );

        res.json({ success: true, data: rows });
    })
);

app.post(
    "/api/telur",
    authenticateToken,
    asyncRoute(async (req, res) => {
        const tanggal = toISODate(req.body.tanggal);
        const kandangId = asInteger(req.body.kandang_id, "Kandang");
        const jumlahTelur = asInteger(req.body.jumlah_telur, "Jumlah telur");
        const kualitas = String(req.body.kualitas || "baik").toLowerCase();
        const keterangan = String(req.body.keterangan || "").trim();
        const userIdRaw = req.body.user_id;
        const userId = userIdRaw ? asInteger(userIdRaw, "User") : null;

        if (!tanggal) {
            throw createHttpError(400, "Tanggal tidak valid.");
        }
        if (!["baik", "sedang", "buruk"].includes(kualitas)) {
            throw createHttpError(400, "Kualitas telur tidak valid.");
        }

        const [kandangRows] = await pool.query("SELECT id FROM kandang WHERE id = ? LIMIT 1", [kandangId]);
        if (kandangRows.length === 0) {
            throw createHttpError(404, "Kandang tidak ditemukan.");
        }

        if (userId) {
            const [userRows] = await pool.query("SELECT id FROM users WHERE id = ? LIMIT 1", [userId]);
            if (userRows.length === 0) {
                throw createHttpError(404, "User tidak ditemukan.");
            }
        }

        await pool.query(
            `
                INSERT INTO rekap_telur (
                    tanggal,
                    kandang_id,
                    jumlah_telur,
                    kualitas,
                    keterangan,
                    user_id
                ) VALUES (?, ?, ?, ?, ?, ?)
            `,
            [tanggal, kandangId, jumlahTelur, kualitas, keterangan || null, userId]
        );

        res.json({ success: true, data: { message: "Rekap telur berhasil ditambahkan." } });
    })
);

app.put(
    "/api/telur/:id",
    authenticateToken,
    asyncRoute(async (req, res) => {
        const telurId = asInteger(req.params.id, "ID rekap");
        const tanggal = toISODate(req.body.tanggal);
        const kandangId = asInteger(req.body.kandang_id, "Kandang");
        const jumlahTelur = asInteger(req.body.jumlah_telur, "Jumlah telur");
        const kualitas = String(req.body.kualitas || "baik").toLowerCase();
        const keterangan = String(req.body.keterangan || "").trim();
        const userIdRaw = req.body.user_id;
        const userId = userIdRaw ? asInteger(userIdRaw, "User") : null;

        if (!tanggal) {
            throw createHttpError(400, "Tanggal tidak valid.");
        }
        if (!["baik", "sedang", "buruk"].includes(kualitas)) {
            throw createHttpError(400, "Kualitas telur tidak valid.");
        }

        const [result] = await pool.query(
            `
                UPDATE rekap_telur
                SET tanggal = ?, kandang_id = ?, jumlah_telur = ?, kualitas = ?, keterangan = ?, user_id = ?
                WHERE id = ?
            `,
            [tanggal, kandangId, jumlahTelur, kualitas, keterangan || null, userId, telurId]
        );

        if (result.affectedRows === 0) {
            throw createHttpError(404, "Rekap telur tidak ditemukan.");
        }

        res.json({ success: true, data: { message: "Rekap telur berhasil diperbarui." } });
    })
);

app.delete(
    "/api/telur/:id",
    authenticateToken,
    asyncRoute(async (req, res) => {
        const telurId = asInteger(req.params.id, "ID rekap");
        const [result] = await pool.query("DELETE FROM rekap_telur WHERE id = ?", [telurId]);

        if (result.affectedRows === 0) {
            throw createHttpError(404, "Rekap telur tidak ditemukan.");
        }

        res.json({ success: true, data: { message: "Rekap telur berhasil dihapus." } });
    })
);

app.get(
    "/api/users",
    authenticateToken,
    asyncRoute(async (_req, res) => {
        const [rows] = await pool.query(`
            SELECT id, nama_lengkap, username, role, status, created_at
            FROM users
            ORDER BY id ASC
        `);
        res.json({ success: true, data: rows });
    })
);

app.post(
    "/api/users",
    authenticateToken,
    asyncRoute(async (req, res) => {
        const namaLengkap = String(req.body.nama_lengkap || "").trim();
        const username = String(req.body.username || "").trim();
        const password = String(req.body.password || "");
        const role = String(req.body.role || "petugas").toLowerCase();
        const status = String(req.body.status || "aktif").toLowerCase();

        if (!namaLengkap || !username || !password) {
            throw createHttpError(400, "Nama, username, dan password wajib diisi.");
        }
        if (password.length < 6) {
            throw createHttpError(400, "Password minimal 6 karakter.");
        }
        if (!["admin", "petugas"].includes(role)) {
            throw createHttpError(400, "Role tidak valid.");
        }
        if (!["aktif", "nonaktif"].includes(status)) {
            throw createHttpError(400, "Status tidak valid.");
        }

        const [existingRows] = await pool.query(
            "SELECT id FROM users WHERE username = ? LIMIT 1",
            [username]
        );
        if (existingRows.length > 0) {
            throw createHttpError(409, "Username sudah digunakan.");
        }

        const passwordHash = await bcrypt.hash(password, 10);
        await pool.query(
            `
                INSERT INTO users (nama_lengkap, username, password_hash, role, status)
                VALUES (?, ?, ?, ?, ?)
            `,
            [namaLengkap, username, passwordHash, role, status]
        );

        res.json({ success: true, data: { message: "User berhasil ditambahkan." } });
    })
);

app.put(
    "/api/users/:id",
    authenticateToken,
    asyncRoute(async (req, res) => {
        const userId = asInteger(req.params.id, "ID user");
        const namaLengkap = String(req.body.nama_lengkap || "").trim();
        const role = String(req.body.role || "petugas").toLowerCase();
        const status = String(req.body.status || "aktif").toLowerCase();
        const password = String(req.body.password || "").trim();

        if (!namaLengkap) {
            throw createHttpError(400, "Nama lengkap wajib diisi.");
        }
        if (!["admin", "petugas"].includes(role)) {
            throw createHttpError(400, "Role tidak valid.");
        }
        if (!["aktif", "nonaktif"].includes(status)) {
            throw createHttpError(400, "Status tidak valid.");
        }

        const [rows] = await pool.query("SELECT id, username FROM users WHERE id = ? LIMIT 1", [userId]);
        if (rows.length === 0) {
            throw createHttpError(404, "User tidak ditemukan.");
        }
        const currentUser = rows[0];

        if (currentUser.username === "admin" && status === "nonaktif") {
            throw createHttpError(400, "Akun admin utama tidak boleh dinonaktifkan.");
        }

        if (password) {
            if (password.length < 6) {
                throw createHttpError(400, "Password minimal 6 karakter.");
            }
            const passwordHash = await bcrypt.hash(password, 10);
            await pool.query(
                `
                    UPDATE users
                    SET nama_lengkap = ?, role = ?, status = ?, password_hash = ?
                    WHERE id = ?
                `,
                [namaLengkap, role, status, passwordHash, userId]
            );
        } else {
            await pool.query(
                `
                    UPDATE users
                    SET nama_lengkap = ?, role = ?, status = ?
                    WHERE id = ?
                `,
                [namaLengkap, role, status, userId]
            );
        }

        res.json({ success: true, data: { message: "User berhasil diperbarui." } });
    })
);

app.delete(
    "/api/users/:id",
    authenticateToken,
    asyncRoute(async (req, res) => {
        const userId = asInteger(req.params.id, "ID user");
        const [rows] = await pool.query("SELECT id, username FROM users WHERE id = ? LIMIT 1", [userId]);

        if (rows.length === 0) {
            throw createHttpError(404, "User tidak ditemukan.");
        }
        if (rows[0].username === "admin") {
            throw createHttpError(400, "Akun admin utama tidak boleh dihapus.");
        }

        await pool.query("DELETE FROM users WHERE id = ?", [userId]);
        res.json({ success: true, data: { message: "User berhasil dihapus." } });
    })
);

app.use("/api", (_req, res) => {
    res.status(404).json({
        success: false,
        message: "Endpoint API tidak ditemukan."
    });
});

app.get("*", (_req, res) => {
    res.sendFile(path.join(__dirname, "index.html"));
});

async function start() {
    try {
        await ensureDatabaseExists();
        await initDatabase();
        app.listen(PORT, () => {
            console.log(`Farm Hub server berjalan di http://localhost:${PORT}`);
        });
    } catch (error) {
        console.error("Gagal menjalankan server:", error.message);
        process.exit(1);
    }
}

start();

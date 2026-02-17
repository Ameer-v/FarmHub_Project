const jwt = require("jsonwebtoken");

const JWT_SECRET = process.env.JWT_SECRET || "fallback-secret-key-change-in-production";

/**
 * Authentication middleware untuk verify JWT token
 * Token harus dikirim via Authorization header: "Bearer <token>"
 */
function authenticateToken(req, res, next) {
    const authHeader = req.headers.authorization;
    const token = authHeader && authHeader.split(" ")[1]; // Format: "Bearer TOKEN"

    if (!token) {
        return res.status(401).json({
            success: false,
            message: "Token tidak ditemukan. Silakan login terlebih dahulu."
        });
    }

    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        req.user = decoded; // Attach user info ke request
        next();
    } catch (error) {
        if (error.name === "TokenExpiredError") {
            return res.status(401).json({
                success: false,
                message: "Token sudah expired. Silakan login ulang."
            });
        }
        return res.status(403).json({
            success: false,
            message: "Token tidak valid."
        });
    }
}

/**
 * Generate JWT token untuk user
 */
function generateToken(user) {
    const payload = {
        id: user.id,
        username: user.username,
        role: user.role
    };

    const expiresIn = process.env.JWT_EXPIRES_IN || "24h";

    return jwt.sign(payload, JWT_SECRET, { expiresIn });
}

module.exports = {
    authenticateToken,
    generateToken,
    JWT_SECRET
};

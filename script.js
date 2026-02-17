const API_BASE = "/api";

let currentUser = null;
let kandangCache = [];
let telurCache = [];
let userCache = [];

const charts = {
    production: null,
    kandang: null,
    trend: null
};

const REMEMBER_STORAGE_KEY = "farmhub.remembered_login";
const AUTH_TOKEN_KEY = "farmhub.auth_token";
let confirmDialogResolver = null;

/**
 * Get authentication token from localStorage
 */
function getAuthToken() {
    try {
        return localStorage.getItem(AUTH_TOKEN_KEY);
    } catch (error) {
        return null;
    }
}

/**
 * Save authentication token to localStorage
 */
function setAuthToken(token) {
    try {
        if (token) {
            localStorage.setItem(AUTH_TOKEN_KEY, token);
        } else {
            localStorage.removeItem(AUTH_TOKEN_KEY);
        }
    } catch (error) {
        console.error("Failed to save token:", error);
    }
}

/**
 * Check if user is authenticated
 */
function isAuthenticated() {
    return !!getAuthToken();
}

function getTodayISO() {
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const dd = String(now.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
}

function parseISODate(value) {
    const [year, month, day] = String(value).split("-").map((part) => Number.parseInt(part, 10));
    if (!year || !month || !day) {
        return new Date(value);
    }
    return new Date(year, month - 1, day);
}

function formatNumber(value, maximumFractionDigits = 0) {
    const numberValue = Number(value);
    if (!Number.isFinite(numberValue)) {
        return "0";
    }
    return numberValue.toLocaleString("id-ID", { maximumFractionDigits });
}

function formatDate(value) {
    const date = parseISODate(value);
    if (Number.isNaN(date.getTime())) {
        return "-";
    }
    return date.toLocaleDateString("id-ID", {
        day: "2-digit",
        month: "short",
        year: "numeric"
    });
}

function formatShortDate(value) {
    const date = parseISODate(value);
    if (Number.isNaN(date.getTime())) {
        return "-";
    }
    return date.toLocaleDateString("id-ID", { day: "numeric", month: "short" });
}

function toDateKey(value) {
    const date = parseISODate(value);
    if (Number.isNaN(date.getTime())) {
        return "";
    }
    const yyyy = date.getFullYear();
    const mm = String(date.getMonth() + 1).padStart(2, "0");
    const dd = String(date.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
}

function toTitleCase(value) {
    const text = String(value || "");
    if (!text) {
        return "-";
    }
    return text.charAt(0).toUpperCase() + text.slice(1);
}

function escapeHtml(value) {
    return String(value ?? "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll("\"", "&quot;")
        .replaceAll("'", "&#39;");
}

function showToast(message, type = "info") {
    const container = document.getElementById("toastContainer");
    if (!container) {
        return;
    }

    const iconMap = {
        success: "fa-circle-check",
        error: "fa-circle-exclamation",
        info: "fa-circle-info"
    };

    const toast = document.createElement("div");
    toast.className = `toast toast-${type}`;
    toast.innerHTML = `
        <i class="fas ${iconMap[type] || iconMap.info}"></i>
        <span>${escapeHtml(message)}</span>
    `;
    container.appendChild(toast);

    requestAnimationFrame(() => {
        toast.classList.add("show");
    });

    setTimeout(() => {
        toast.classList.remove("show");
        setTimeout(() => {
            toast.remove();
        }, 250);
    }, 2600);
}

function statusBadgeClass(status) {
    const normalized = String(status || "").toLowerCase();
    if (normalized === "aktif") {
        return "badge-success";
    }
    if (normalized === "maintenance") {
        return "badge-warning";
    }
    return "badge-danger";
}

function qualityBadgeClass(quality) {
    const normalized = String(quality || "").toLowerCase();
    if (normalized === "baik") {
        return "badge-success";
    }
    if (normalized === "sedang") {
        return "badge-warning";
    }
    return "badge-danger";
}

function roleBadgeClass(role) {
    return String(role || "").toLowerCase() === "admin" ? "badge-danger" : "badge-warning";
}

/**
 * API request wrapper with JWT authentication and improved error handling
 */
async function apiRequest(path, options = {}) {
    const token = getAuthToken();
    const config = {
        method: "GET",
        ...options,
        headers: {
            "Content-Type": "application/json",
            ...(token ? { "Authorization": `Bearer ${token}` } : {}),
            ...(options.headers || {})
        }
    };

    try {
        const response = await fetch(`${API_BASE}${path}`, config);
        const payload = await response.json().catch(() => ({}));

        // Handle 401 Unauthorized - token expired or invalid
        if (response.status === 401) {
            setAuthToken(null);
            currentUser = null;

            // Only show error and redirect if not already on login page
            if (document.getElementById("dashboard")?.classList.contains("active")) {
                showToast("Sesi Anda telah berakhir. Silakan login kembali.", "error");
                document.getElementById("dashboard").classList.remove("active");
                document.getElementById("loginPage").style.display = "flex";
            }
            throw new Error("Token expired or invalid");
        }

        if (!response.ok || payload.success === false) {
            throw new Error(payload.message || `Request gagal (${response.status})`);
        }

        return payload.data;
    } catch (error) {
        // Network error or other fetch failures
        if (error.message === "Failed to fetch") {
            showToast("Tidak dapat terhubung ke server. Periksa koneksi internet Anda.", "error");
        }
        throw error;
    }
}

function saveRememberPreference(username, isChecked) {
    try {
        if (!isChecked) {
            localStorage.removeItem(REMEMBER_STORAGE_KEY);
            return;
        }
        localStorage.setItem(
            REMEMBER_STORAGE_KEY,
            JSON.stringify({
                username: String(username || "").trim()
            })
        );
    } catch (_error) {
        // Ignore localStorage failures (private mode, disabled storage, etc.)
    }
}

function applyRememberPreference() {
    try {
        const raw = localStorage.getItem(REMEMBER_STORAGE_KEY);
        if (!raw) {
            return;
        }
        const parsed = JSON.parse(raw);
        const username = String(parsed?.username || "").trim();
        if (!username) {
            return;
        }
        const usernameInput = document.getElementById("username");
        const rememberInput = document.getElementById("remember");
        if (usernameInput) {
            usernameInput.value = username;
        }
        if (rememberInput) {
            rememberInput.checked = true;
        }
    } catch (_error) {
        // Ignore localStorage parse failures.
    }
}

function updateCurrentUserDisplay() {
    if (!currentUser) {
        return;
    }
    const initials = currentUser.nama_lengkap
        .split(" ")
        .filter((part) => part.length > 0)
        .map((part) => part.charAt(0).toUpperCase())
        .slice(0, 2)
        .join("");

    const roleLabel = currentUser.role === "admin" ? "Administrator" : "Petugas";

    document.querySelectorAll(".user-avatar").forEach((element) => {
        element.textContent = initials || "U";
    });
    document.querySelectorAll(".user-name").forEach((element) => {
        element.textContent = currentUser.nama_lengkap;
    });
    document.querySelectorAll(".user-role").forEach((element) => {
        element.textContent = roleLabel;
    });
}

function setTrendText(elementId, text, direction = "neutral") {
    const element = document.getElementById(elementId);
    if (!element) {
        return;
    }

    element.classList.toggle("down", direction === "down");
    if (direction === "up" || direction === "down") {
        const icon = direction === "up" ? "fa-arrow-up" : "fa-arrow-down";
        element.innerHTML = `<i class="fas ${icon}"></i> ${escapeHtml(text)}`;
        return;
    }

    element.textContent = text;
}

function updateOverviewCards(stats, kandangRows) {
    document.getElementById("overviewTotalKandang").textContent = formatNumber(stats.totalKandang);
    document.getElementById("overviewTotalAyam").textContent = formatNumber(stats.totalAyam);
    document.getElementById("overviewProduksiHariIni").textContent = formatNumber(stats.produksiHariIni);
    document.getElementById("overviewPakanHarian").textContent = `${formatNumber(stats.totalPakanHarian, 1)} kg`;

    const referenceDate = String(stats.referenceDate || "").trim();
    const produksiLabel = document.getElementById("overviewProduksiLabel");
    if (produksiLabel) {
        produksiLabel.textContent = referenceDate
            ? `Produksi Tanggal ${formatDate(referenceDate)}`
            : "Produksi Telur Hari Ini";
    }

    const totalAktif = kandangRows.filter((row) => row.status === "aktif").length;
    const totalMaintenance = kandangRows.filter((row) => row.status === "maintenance").length;
    const rataAyamPerKandang = stats.totalKandang > 0 ? stats.totalAyam / stats.totalKandang : 0;
    const gramPakanPerAyam = stats.totalAyam > 0 ? (stats.totalPakanHarian * 1000) / stats.totalAyam : 0;

    document.getElementById("overviewTotalKandangTrend").textContent = `${totalAktif} aktif, ${totalMaintenance} maintenance`;
    document.getElementById("overviewTotalAyamTrend").textContent = `Rata-rata ${formatNumber(rataAyamPerKandang)} ayam per kandang`;
    document.getElementById("overviewPakanTrend").textContent = `${formatNumber(gramPakanPerAyam, 1)} gram pakan per ayam per hari`;

    const deltaProduksi = Number(stats.deltaProduksiPersen) || 0;
    if (deltaProduksi > 0) {
        setTrendText("overviewProduksiTrend", `+${formatNumber(deltaProduksi, 1)}% dari kemarin`, "up");
    } else if (deltaProduksi < 0) {
        setTrendText("overviewProduksiTrend", `${formatNumber(deltaProduksi, 1)}% dari kemarin`, "down");
    } else {
        setTrendText("overviewProduksiTrend", "Tidak berubah dari kemarin");
    }
}

function updateAnalisisCards(analisis, stats) {
    document.getElementById("analisisRataRata").textContent = formatNumber(analisis.rataRataProduksi);
    document.getElementById("analisisEfisiensi").textContent = `${formatNumber(analisis.efisiensiProduksi, 1)}%`;
    document.getElementById("analisisTotalBulan").textContent = formatNumber(analisis.totalProduksiBulan);
    document.getElementById("analisisPrediksi").textContent = formatNumber(analisis.prediksiAkhirBulan);

    document.getElementById("analisisRataRataTrend").textContent = "Rata-rata 30 hari terakhir";

    const targetEfisiensi = 80;
    const selisihEfisiensi = analisis.efisiensiProduksi - targetEfisiensi;
    if (selisihEfisiensi > 0) {
        setTrendText("analisisEfisiensiTrend", `+${formatNumber(selisihEfisiensi, 1)}% di atas target ${targetEfisiensi}%`, "up");
    } else if (selisihEfisiensi < 0) {
        setTrendText("analisisEfisiensiTrend", `${formatNumber(selisihEfisiensi, 1)}% di bawah target ${targetEfisiensi}%`, "down");
    } else {
        setTrendText("analisisEfisiensiTrend", `Sesuai target ${targetEfisiensi}%`);
    }

    const now = new Date();
    const hariBerjalan = now.getDate();
    const hariDiBulan = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    document.getElementById("analisisTotalBulanTrend").textContent = `${hariBerjalan} hari berjalan`;

    const targetAkhirBulan = Math.round((Number(stats.totalAyam) || 0) * 0.8 * hariDiBulan);
    if (targetAkhirBulan > 0) {
        const selisihPrediksi = analisis.prediksiAkhirBulan - targetAkhirBulan;
        if (selisihPrediksi >= 0) {
            setTrendText(
                "analisisPrediksiTrend",
                `+${formatNumber(selisihPrediksi)} dari target ${formatNumber(targetAkhirBulan)}`,
                "up"
            );
        } else {
            setTrendText(
                "analisisPrediksiTrend",
                `${formatNumber(selisihPrediksi)} dari target ${formatNumber(targetAkhirBulan)}`,
                "down"
            );
        }
    } else {
        setTrendText("analisisPrediksiTrend", "Prediksi berdasarkan tren berjalan");
    }
}

function renderKandangSelect(rows) {
    const renderSelect = (selectId, includeNonaktif) => {
        const select = document.getElementById(selectId);
        if (!select) {
            return;
        }

        const options = rows
            .filter((row) => includeNonaktif || row.status !== "nonaktif")
            .map((row) => `<option value="${row.id}">${escapeHtml(row.nama_kandang)}</option>`)
            .join("");

        const selectedValue = select.value;
        select.innerHTML = `<option value="">-- Pilih Kandang --</option>${options}`;

        if (selectedValue && rows.some((row) => String(row.id) === selectedValue)) {
            select.value = selectedValue;
        }
    };

    renderSelect("addTelurKandang", false);
    renderSelect("editTelurKandang", true);
}

function renderOverviewTopKandang(kandangRows, telurRows) {
    const tbody = document.getElementById("overviewTopKandangBody");
    if (!tbody) {
        return;
    }

    const todayKey = getTodayISO();
    const produksiHariIniMap = new Map();

    telurRows.forEach((row) => {
        if (toDateKey(row.tanggal) !== todayKey) {
            return;
        }
        const key = Number(row.kandang_id);
        const current = produksiHariIniMap.get(key) || 0;
        produksiHariIniMap.set(key, current + (Number(row.jumlah_telur) || 0));
    });

    const ranking = kandangRows
        .filter((row) => row.status !== "nonaktif")
        .map((row) => {
            const produksiHariIni = produksiHariIniMap.get(Number(row.id)) || 0;
            const jumlahAyam = Number(row.jumlah_ayam) || 0;
            const efisiensi = jumlahAyam > 0 ? (produksiHariIni / jumlahAyam) * 100 : 0;
            return {
                id: row.id,
                nama_kandang: row.nama_kandang,
                jumlah_ayam: jumlahAyam,
                produksi_hari_ini: produksiHariIni,
                efisiensi
            };
        })
        .sort((a, b) => b.produksi_hari_ini - a.produksi_hari_ini)
        .slice(0, 5);

    if (ranking.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="4" style="text-align:center;">Belum ada data produksi hari ini.</td>
            </tr>
        `;
        return;
    }

    tbody.innerHTML = ranking
        .map((row) => {
            let badgeClass = "badge-danger";
            if (row.efisiensi >= 85) {
                badgeClass = "badge-success";
            } else if (row.efisiensi >= 75) {
                badgeClass = "badge-warning";
            }
            return `
                <tr>
                    <td><strong>${escapeHtml(row.nama_kandang)}</strong></td>
                    <td>${formatNumber(row.jumlah_ayam)} ekor</td>
                    <td>${formatNumber(row.produksi_hari_ini)} butir</td>
                    <td><span class="badge ${badgeClass}">${formatNumber(row.efisiensi, 1)}%</span></td>
                </tr>
            `;
        })
        .join("");
}

function renderKandangTable(rows) {
    const tbody = document.getElementById("kandangTableBody");
    if (!tbody) {
        return;
    }

    if (rows.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="6" style="text-align:center;">Belum ada data kandang.</td>
            </tr>
        `;
        return;
    }

    tbody.innerHTML = rows
        .map((row, index) => `
            <tr>
                <td>${index + 1}</td>
                <td><strong>${escapeHtml(row.nama_kandang)}</strong></td>
                <td>${formatNumber(row.jumlah_ayam)} ekor</td>
                <td>${formatNumber(row.pakan_per_hari, 1)} kg</td>
                <td><span class="badge ${statusBadgeClass(row.status)}">${toTitleCase(row.status)}</span></td>
                <td>
                    <div class="action-buttons">
                        <button class="btn-icon btn-edit" onclick="editKandang(${row.id})">
                            <i class="fas fa-edit"></i>
                        </button>
                        <button class="btn-icon btn-delete" onclick="deleteKandang(${row.id})">
                            <i class="fas fa-trash"></i>
                        </button>
                    </div>
                </td>
            </tr>
        `)
        .join("");
}

function renderTelurTable(rows) {
    const tbody = document.getElementById("telurTableBody");
    if (!tbody) {
        return;
    }

    const latestRows = rows.slice(0, 20);
    if (latestRows.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="6" style="text-align:center;">Belum ada rekap telur.</td>
            </tr>
        `;
        return;
    }

    tbody.innerHTML = latestRows
        .map((row) => `
            <tr>
                <td>${formatDate(row.tanggal)}</td>
                <td><strong>${escapeHtml(row.nama_kandang)}</strong></td>
                <td>${formatNumber(row.jumlah_telur)} butir</td>
                <td><span class="badge ${qualityBadgeClass(row.kualitas)}">${toTitleCase(row.kualitas)}</span></td>
                <td>${escapeHtml(row.keterangan || "Normal")}</td>
                <td>
                    <div class="action-buttons">
                        <button class="btn-icon btn-edit" onclick="editTelur(${row.id})">
                            <i class="fas fa-edit"></i>
                        </button>
                        <button class="btn-icon btn-delete" onclick="deleteTelur(${row.id})">
                            <i class="fas fa-trash"></i>
                        </button>
                    </div>
                </td>
            </tr>
        `)
        .join("");
}

function renderHistoryTable(rows) {
    const tbody = document.getElementById("historyTableBody");
    if (!tbody) {
        return;
    }

    const latestRows = rows.slice(0, 50);
    if (latestRows.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="5" style="text-align:center;">Belum ada histori produksi.</td>
            </tr>
        `;
        return;
    }

    tbody.innerHTML = latestRows
        .map((row) => `
            <tr>
                <td>${formatDate(row.tanggal)}</td>
                <td><strong>${escapeHtml(row.nama_kandang)}</strong></td>
                <td>${formatNumber(row.jumlah_telur)} butir</td>
                <td><span class="badge ${qualityBadgeClass(row.kualitas)}">${toTitleCase(row.kualitas)}</span></td>
                <td>${escapeHtml(row.petugas || "-")}</td>
            </tr>
        `)
        .join("");

    applyHistoryFilter();
}

function renderUsersTable(rows) {
    const tbody = document.getElementById("userTableBody");
    if (!tbody) {
        return;
    }

    if (rows.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="6" style="text-align:center;">Belum ada data user.</td>
            </tr>
        `;
        return;
    }

    tbody.innerHTML = rows
        .map((row, index) => `
            <tr>
                <td>${index + 1}</td>
                <td><strong>${escapeHtml(row.username)}</strong></td>
                <td>${escapeHtml(row.nama_lengkap)}</td>
                <td><span class="badge ${roleBadgeClass(row.role)}">${toTitleCase(row.role)}</span></td>
                <td><span class="badge ${statusBadgeClass(row.status)}">${toTitleCase(row.status)}</span></td>
                <td>
                    <div class="action-buttons">
                        <button class="btn-icon btn-edit" onclick="editUser(${row.id})">
                            <i class="fas fa-edit"></i>
                        </button>
                        <button class="btn-icon btn-delete" onclick="deleteUser(${row.id})" ${row.username === "admin" ? "disabled" : ""}>
                            <i class="fas fa-trash"></i>
                        </button>
                    </div>
                </td>
            </tr>
        `)
        .join("");
}

function applyHistoryFilter() {
    const searchInput = document.getElementById("searchHistory");
    const searchTerm = String(searchInput?.value || "").toLowerCase().trim();
    const rows = document.querySelectorAll("#historyTableBody tr");
    rows.forEach((row) => {
        const text = row.textContent.toLowerCase();
        row.style.display = text.includes(searchTerm) ? "" : "none";
    });
}

function destroyChart(chartInstance) {
    if (chartInstance) {
        chartInstance.destroy();
    }
}

function initCharts(chartData) {
    if (typeof Chart === "undefined") {
        return;
    }

    destroyChart(charts.production);
    destroyChart(charts.kandang);
    destroyChart(charts.trend);

    const productionCtx = document.getElementById("productionChart");
    if (productionCtx) {
        charts.production = new Chart(productionCtx, {
            type: "line",
            data: {
                labels: chartData.produksi7Hari.map((item) => formatShortDate(item.tanggal)),
                datasets: [
                    {
                        label: "Produksi Telur",
                        data: chartData.produksi7Hari.map((item) => item.total),
                        borderColor: "#1e3a5f",
                        backgroundColor: "rgba(30, 58, 95, 0.1)",
                        tension: 0.35,
                        fill: true,
                        pointRadius: 4,
                        pointBackgroundColor: "#f5a623"
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false }
                }
            }
        });
    }

    const kandangCtx = document.getElementById("kandangChart");
    if (kandangCtx) {
        charts.kandang = new Chart(kandangCtx, {
            type: "bar",
            data: {
                labels: chartData.topKandang.map((item) => item.nama_kandang),
                datasets: [
                    {
                        label: "Produksi 7 Hari",
                        data: chartData.topKandang.map((item) => item.total),
                        backgroundColor: [
                            "rgba(30, 58, 95, 0.9)",
                            "rgba(45, 90, 143, 0.9)",
                            "rgba(245, 166, 35, 0.9)",
                            "rgba(255, 140, 66, 0.9)",
                            "rgba(30, 58, 95, 0.7)"
                        ],
                        borderRadius: 8
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false }
                }
            }
        });
    }

    const trendCtx = document.getElementById("trendChart");
    if (trendCtx) {
        charts.trend = new Chart(trendCtx, {
            type: "line",
            data: {
                labels: chartData.trend30Hari.map((item) => formatShortDate(item.tanggal)),
                datasets: [
                    {
                        label: "Trend Produksi",
                        data: chartData.trend30Hari.map((item) => item.total),
                        borderColor: "#1e3a5f",
                        backgroundColor: "rgba(30, 58, 95, 0.05)",
                        tension: 0.35,
                        fill: true,
                        pointRadius: 2,
                        pointBackgroundColor: "#f5a623"
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false }
                }
            }
        });
    }
}

/**
 * Load all dashboard data with improved error handling
 */
async function loadAllData() {
    try {
        const [dashboard, kandangRows, telurRows, userRows] = await Promise.all([
            apiRequest("/dashboard"),
            apiRequest("/kandang"),
            apiRequest("/telur?limit=300"),
            apiRequest("/users")
        ]);

        kandangCache = kandangRows;
        telurCache = telurRows;
        userCache = userRows;

        updateOverviewCards(dashboard.stats, kandangRows);
        updateAnalisisCards(dashboard.analisis, dashboard.stats);
        renderOverviewTopKandang(kandangRows, telurRows);
        renderKandangTable(kandangRows);
        renderKandangSelect(kandangRows);
        renderTelurTable(telurRows);
        renderHistoryTable(telurRows);
        renderUsersTable(userRows);
        initCharts(dashboard.charts);
    } catch (error) {
        console.error("Failed to load dashboard data:", error);
        showToast("Gagal memuat data dashboard. Silakan refresh halaman.", "error");
    }
}

function closeModal(modalId) {
    if (modalId === "confirmActionModal") {
        closeConfirmDialog(false);
        return;
    }
    document.getElementById(modalId)?.classList.remove("active");
}

function syncHamburgerButtons(active) {
    document.querySelectorAll(".hamburger-btn").forEach((button) => {
        button.classList.toggle("active", active);
    });
}

function toggleSidebar(clickEvent) {
    const sidebar = document.getElementById("sidebar");
    const backdrop = document.getElementById("sidebarBackdrop");
    if (!sidebar || !backdrop) {
        return;
    }

    const isOpening = !sidebar.classList.contains("active");
    sidebar.classList.toggle("active");
    backdrop.classList.toggle("active");
    syncHamburgerButtons(isOpening);

    if (clickEvent?.currentTarget) {
        clickEvent.currentTarget.blur();
    }
}

function closeSidebar() {
    document.getElementById("sidebar")?.classList.remove("active");
    document.getElementById("sidebarBackdrop")?.classList.remove("active");
    syncHamburgerButtons(false);
}

function openConfirmDialog({
    title = "Konfirmasi",
    message = "Apakah Anda yakin?",
    confirmLabel = "Ya, Lanjutkan",
    danger = false
} = {}) {
    const modal = document.getElementById("confirmActionModal");
    const titleEl = document.getElementById("confirmActionTitle");
    const messageEl = document.getElementById("confirmActionMessage");
    const buttonEl = document.getElementById("confirmActionButton");
    if (!modal || !titleEl || !messageEl || !buttonEl) {
        return Promise.resolve(false);
    }

    titleEl.textContent = title;
    messageEl.textContent = message;
    buttonEl.querySelector("span").textContent = confirmLabel;
    buttonEl.classList.remove("btn-danger", "btn-primary");
    buttonEl.classList.add(danger ? "btn-danger" : "btn-primary");

    if (confirmDialogResolver) {
        confirmDialogResolver(false);
        confirmDialogResolver = null;
    }
    modal.classList.add("active");

    return new Promise((resolve) => {
        confirmDialogResolver = resolve;
    });
}

function closeConfirmDialog(isConfirmed) {
    const modal = document.getElementById("confirmActionModal");
    modal?.classList.remove("active");

    if (confirmDialogResolver) {
        const resolver = confirmDialogResolver;
        confirmDialogResolver = null;
        resolver(Boolean(isConfirmed));
    }
}

function openAddKandangModal() {
    document.getElementById("addKandangModal")?.classList.add("active");
}

function openAddTelurModal() {
    const dateInput = document.getElementById("addTelurTanggal");
    if (dateInput && !dateInput.value) {
        dateInput.value = getTodayISO();
    }
    renderKandangSelect(kandangCache);
    document.getElementById("addTelurModal")?.classList.add("active");
}

function openAddUserModal() {
    document.getElementById("addUserModal")?.classList.add("active");
}

function showForgotPassword() {
    document.getElementById("forgotPasswordModal")?.classList.add("active");
}

function showPage(pageName, clickEvent) {
    document.querySelectorAll(".page-content").forEach((page) => {
        page.classList.remove("active");
    });

    document.querySelectorAll(".nav-link").forEach((link) => {
        link.classList.remove("active");
    });

    document.getElementById(`${pageName}Page`)?.classList.add("active");

    const activeFromEvent = clickEvent?.target?.closest(".nav-link");
    if (activeFromEvent) {
        activeFromEvent.classList.add("active");
    } else {
        const link = Array.from(document.querySelectorAll(".nav-link")).find((item) => {
            const onclickValue = item.getAttribute("onclick") || "";
            return onclickValue.includes(`showPage('${pageName}'`);
        });
        link?.classList.add("active");
    }

    if (window.innerWidth <= 1024) {
        closeSidebar();
    }
}

async function logout() {
    const isConfirmed = await openConfirmDialog({
        title: "Keluar dari Aplikasi",
        message: "Sesi login saat ini akan diakhiri. Lanjutkan logout?",
        confirmLabel: "Ya, Keluar",
        danger: true
    });
    if (!isConfirmed) {
        return;
    }

    closeSidebar();
    // Clear authentication token
    setAuthToken(null);
    currentUser = null;
    document.getElementById("dashboard").classList.remove("active");
    document.getElementById("loginPage").style.display = "flex";
    document.getElementById("loginForm").reset();
    applyRememberPreference();
}

async function editKandang(id) {
    const item = kandangCache.find((row) => Number(row.id) === Number(id));
    if (!item) {
        showToast("Data kandang tidak ditemukan.", "error");
        return;
    }
    document.getElementById("editKandangId").value = item.id;
    document.getElementById("editKandangNama").value = item.nama_kandang;
    document.getElementById("editKandangJumlahAyam").value = item.jumlah_ayam;
    document.getElementById("editKandangPakan").value = item.pakan_per_hari;
    document.getElementById("editKandangStatus").value = item.status;
    document.getElementById("editKandangModal").classList.add("active");
}

async function deleteKandang(id) {
    const isConfirmed = await openConfirmDialog({
        title: "Hapus Data Kandang",
        message: "Data kandang yang dihapus tidak bisa dikembalikan.",
        confirmLabel: "Ya, Hapus",
        danger: true
    });
    if (!isConfirmed) {
        return;
    }
    try {
        await apiRequest(`/kandang/${id}`, { method: "DELETE" });
        await loadAllData();
        showToast("Kandang berhasil dihapus.", "success");
    } catch (error) {
        showToast(error.message, "error");
    }
}

async function editTelur(id) {
    const item = telurCache.find((row) => Number(row.id) === Number(id));
    if (!item) {
        showToast("Data rekap tidak ditemukan.", "error");
        return;
    }
    renderKandangSelect(kandangCache);
    document.getElementById("editTelurId").value = item.id;
    document.getElementById("editTelurTanggal").value = toDateKey(item.tanggal);
    document.getElementById("editTelurKandang").value = String(item.kandang_id);
    document.getElementById("editTelurJumlah").value = item.jumlah_telur;
    document.getElementById("editTelurKualitas").value = item.kualitas;
    document.getElementById("editTelurKeterangan").value = item.keterangan || "";
    document.getElementById("editTelurModal").classList.add("active");
}

async function deleteTelur(id) {
    const isConfirmed = await openConfirmDialog({
        title: "Hapus Rekap Telur",
        message: "Data rekap telur yang dihapus tidak bisa dikembalikan.",
        confirmLabel: "Ya, Hapus",
        danger: true
    });
    if (!isConfirmed) {
        return;
    }
    try {
        await apiRequest(`/telur/${id}`, { method: "DELETE" });
        await loadAllData();
        showToast("Rekap telur berhasil dihapus.", "success");
    } catch (error) {
        showToast(error.message, "error");
    }
}

async function editUser(id) {
    const item = userCache.find((row) => Number(row.id) === Number(id));
    if (!item) {
        showToast("Data user tidak ditemukan.", "error");
        return;
    }
    document.getElementById("editUserId").value = item.id;
    document.getElementById("editUserUsername").value = item.username;
    document.getElementById("editUserNama").value = item.nama_lengkap;
    document.getElementById("editUserRole").value = item.role;
    document.getElementById("editUserStatus").value = item.status;
    document.getElementById("editUserPassword").value = "";
    document.getElementById("editUserModal").classList.add("active");
}

async function deleteUser(id) {
    const isConfirmed = await openConfirmDialog({
        title: "Hapus User",
        message: "User yang dihapus akan kehilangan akses ke sistem.",
        confirmLabel: "Ya, Hapus",
        danger: true
    });
    if (!isConfirmed) {
        return;
    }
    try {
        await apiRequest(`/users/${id}`, { method: "DELETE" });
        await loadAllData();
        showToast("User berhasil dihapus.", "success");
    } catch (error) {
        showToast(error.message, "error");
    }
}

document.querySelectorAll(".modal").forEach((modal) => {
    modal.addEventListener("click", (event) => {
        if (event.target === modal) {
            if (modal.id === "confirmActionModal") {
                closeConfirmDialog(false);
            } else {
                modal.classList.remove("active");
            }
        }
    });
});

document.getElementById("confirmActionButton")?.addEventListener("click", () => {
    closeConfirmDialog(true);
});

window.addEventListener("resize", () => {
    if (window.innerWidth > 1024) {
        closeSidebar();
    }
});

document.getElementById("addKandangForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const payload = {
        nama_kandang: document.getElementById("addKandangNama").value.trim(),
        jumlah_ayam: Number(document.getElementById("addKandangJumlahAyam").value),
        pakan_per_hari: Number(document.getElementById("addKandangPakan").value),
        status: "aktif"
    };

    try {
        await apiRequest("/kandang", {
            method: "POST",
            body: JSON.stringify(payload)
        });
        event.target.reset();
        closeModal("addKandangModal");
        await loadAllData();
        showToast("Kandang berhasil ditambahkan.", "success");
    } catch (error) {
        showToast(error.message, "error");
    }
});

document.getElementById("addTelurForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const payload = {
        tanggal: document.getElementById("addTelurTanggal").value,
        kandang_id: Number(document.getElementById("addTelurKandang").value),
        jumlah_telur: Number(document.getElementById("addTelurJumlah").value),
        kualitas: document.getElementById("addTelurKualitas").value,
        keterangan: document.getElementById("addTelurKeterangan").value.trim(),
        user_id: currentUser?.id || null
    };

    try {
        await apiRequest("/telur", {
            method: "POST",
            body: JSON.stringify(payload)
        });
        event.target.reset();
        document.getElementById("addTelurTanggal").value = getTodayISO();
        closeModal("addTelurModal");
        await loadAllData();
        showToast("Rekap telur berhasil ditambahkan.", "success");
    } catch (error) {
        showToast(error.message, "error");
    }
});

document.getElementById("addUserForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const payload = {
        nama_lengkap: document.getElementById("addUserNama").value.trim(),
        username: document.getElementById("addUserUsername").value.trim(),
        password: document.getElementById("addUserPassword").value,
        role: document.getElementById("addUserRole").value,
        status: "aktif"
    };

    try {
        await apiRequest("/users", {
            method: "POST",
            body: JSON.stringify(payload)
        });
        event.target.reset();
        closeModal("addUserModal");
        await loadAllData();
        showToast("User berhasil ditambahkan.", "success");
    } catch (error) {
        showToast(error.message, "error");
    }
});

document.getElementById("editKandangForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const kandangId = Number(document.getElementById("editKandangId").value);
    const payload = {
        nama_kandang: document.getElementById("editKandangNama").value.trim(),
        jumlah_ayam: Number(document.getElementById("editKandangJumlahAyam").value),
        pakan_per_hari: Number(document.getElementById("editKandangPakan").value),
        status: document.getElementById("editKandangStatus").value
    };

    try {
        await apiRequest(`/kandang/${kandangId}`, {
            method: "PUT",
            body: JSON.stringify(payload)
        });
        closeModal("editKandangModal");
        await loadAllData();
        showToast("Kandang berhasil diperbarui.", "success");
    } catch (error) {
        showToast(error.message, "error");
    }
});

document.getElementById("editTelurForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const telurId = Number(document.getElementById("editTelurId").value);
    const payload = {
        tanggal: document.getElementById("editTelurTanggal").value,
        kandang_id: Number(document.getElementById("editTelurKandang").value),
        jumlah_telur: Number(document.getElementById("editTelurJumlah").value),
        kualitas: document.getElementById("editTelurKualitas").value,
        keterangan: document.getElementById("editTelurKeterangan").value.trim(),
        user_id: currentUser?.id || null
    };

    try {
        await apiRequest(`/telur/${telurId}`, {
            method: "PUT",
            body: JSON.stringify(payload)
        });
        closeModal("editTelurModal");
        await loadAllData();
        showToast("Rekap telur berhasil diperbarui.", "success");
    } catch (error) {
        showToast(error.message, "error");
    }
});

document.getElementById("editUserForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const userId = Number(document.getElementById("editUserId").value);
    const payload = {
        nama_lengkap: document.getElementById("editUserNama").value.trim(),
        role: document.getElementById("editUserRole").value,
        status: document.getElementById("editUserStatus").value,
        password: document.getElementById("editUserPassword").value.trim()
    };

    try {
        await apiRequest(`/users/${userId}`, {
            method: "PUT",
            body: JSON.stringify(payload)
        });
        closeModal("editUserModal");
        await loadAllData();
        showToast("User berhasil diperbarui.", "success");
    } catch (error) {
        showToast(error.message, "error");
    }
});

document.getElementById("forgotPasswordForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const username = document.getElementById("forgotUsername").value.trim();
    try {
        const result = await apiRequest("/auth/forgot-password", {
            method: "POST",
            body: JSON.stringify({ username })
        });
        showToast(result.message || "Permintaan reset password berhasil dikirim.", "success");
        event.target.reset();
        closeModal("forgotPasswordModal");
    } catch (error) {
        showToast(error.message, "error");
    }
});

// Login Form Handler
document.getElementById("loginForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const username = document.getElementById("username").value.trim();
    const password = document.getElementById("password").value.trim();
    const rememberChecked = document.getElementById("remember").checked;

    if (!username || !password) {
        showToast("Username dan password wajib diisi.", "error");
        return;
    }

    try {
        const response = await apiRequest("/auth/login", {
            method: "POST",
            body: JSON.stringify({ username, password })
        });

        // Save JWT token
        setAuthToken(response.token);
        currentUser = response.user;

        // Save "remember me" preference
        saveRememberPreference(username, rememberChecked);

        // Show dashboard
        document.getElementById("loginPage").style.display = "none";
        document.getElementById("dashboard").classList.add("active");

        // Update user display
        updateCurrentUserDisplay();

        // Load dashboard data
        await loadAllData();

        showToast(`Selamat datang, ${response.user.nama_lengkap}!`, "success");
    } catch (error) {
        showToast(error.message || "Login gagal. Periksa username dan password Anda.", "error");
    }
});

document.getElementById("searchKandang")?.addEventListener("input", (event) => {
    const searchTerm = event.target.value.toLowerCase();
    const rows = document.querySelectorAll("#kandangTableBody tr");
    rows.forEach((row) => {
        const text = row.textContent.toLowerCase();
        row.style.display = text.includes(searchTerm) ? "" : "none";
    });
});

document.getElementById("searchHistory")?.addEventListener("input", () => {
    applyHistoryFilter();
});

document.getElementById("addTelurTanggal").value = getTodayISO();
applyRememberPreference();

// Initialization: Ensure proper page state on load
// Only show dashboard if we have a valid token
if (!getAuthToken()) {
    // No token, ensure login page is visible
    document.getElementById("dashboard")?.classList.remove("active");
    document.getElementById("loginPage").style.display = "flex";
}

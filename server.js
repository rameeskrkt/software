import "dotenv/config";
import crypto from "crypto";
import express from "express";
import fs from "fs";
import path from "path";
import pg from "pg";
import { fileURLToPath } from "url";
import {
  INITIAL_DRAFT_ITEMS,
  INITIAL_INVOICES,
  INITIAL_PRODUCTS
} from "./src/data/seedData.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.BACKEND_PORT || process.env.PORT || 3000);
const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, "data");
const DB_PATH = path.join(DATA_DIR, "db.json");
const DIST_DIR = path.join(__dirname, "dist");
const PUBLIC_ONLY = process.env.PUBLIC_ONLY === "true";
const ADMIN_API_KEY = String(process.env.ADMIN_API_KEY || "").trim();
const DATABASE_URL = String(process.env.DATABASE_URL || "").trim();
const GOOGLE_CLIENT_ID = String(
  process.env.GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID || ""
).trim();
const ALLOWED_ORIGINS = (process.env.CORS_ORIGIN || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const ADMIN_COOKIE_NAME = "folio_admin_session";
const SHOP_COOKIE_NAME = "folio_shop_session";
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const MAX_FAILED_ATTEMPTS = 5;
const LOCK_WINDOW_MS = 15 * 60 * 1000; // 15 minutes

const SESSION_SECRET =
  process.env.SESSION_SECRET ||
  (() => {
    console.warn("WARNING: SESSION_SECRET not set in .env; generating ephemeral runtime secret.");
    return crypto.randomBytes(32).toString("hex");
  })();

const ADMIN_PASSWORD_RAW =
  process.env.ADMIN_PASSWORD ||
  (() => {
    const tmp = crypto.randomBytes(12).toString("base64url");
    console.warn(`WARNING: ADMIN_PASSWORD not set in .env; temporary runtime password: ${tmp}`);
    return tmp;
  })();

export const DEFAULT_BRAND = {
  name: "ZUVKO",
  icon: "inventory_2",
  logoImage: "",
  logoBg: "#A04533",
  tagline: "Product Catalog & Billing",
  customized: false
};

export const DEFAULT_GST = {
  gstNumber: "",
  gstRate: 8
};

export const DEFAULT_UI_CONFIG = {
  theme: {
    primaryColor: "#972B16",
    surfacePreset: "warm",
    borderRadius: "balanced",
    compactMode: false
  },
  navigation: {
    visibleTabs: {
      catalog: true,
      inventory: true,
      pricing: true,
      billing: true
    },
    defaultTab: "catalog",
    showPrimaryAction: true,
    showBrandCustomizer: true,
    showBackendLink: false
  },
  banner: {
    enabled: false,
    text: "",
    tone: "info"
  },
  maintenance: {
    enabled: false,
    title: "Storefront Paused",
    message: "This interface is currently under maintenance."
  },
  storefront: {
    currencySymbol: "₹",
    lowStockThreshold: 10,
    readOnlyMode: false,
    catalogTitle: "Product Catalog",
    catalogSubtitle:
      "Manage SKUs, unit costs, retail pricing, and stock levels across your categories.",
    primaryActionLabel: ""
  },
  remoteCommand: null
};

const SCRYPT_OPTS = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

// Cryptographic password hashing & generation
function hashPassword(plainPassword) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(String(plainPassword), salt, 64, SCRYPT_OPTS).toString("hex");
  return `scrypt32k$${salt}$${derived}`;
}

const DUMMY_HASH = hashPassword("Dummy-Timing-Guard-99!aZ");

function verifyPassword(plainPassword, storedHash) {
  if (!plainPassword || !storedHash) return false;
  const raw = String(storedHash);
  try {
    if (raw.startsWith("scrypt32k$")) {
      const [, salt, expectedHex] = raw.split("$");
      if (!salt || !expectedHex) return false;
      const derived = crypto.scryptSync(String(plainPassword), salt, 64, SCRYPT_OPTS);
      const expected = Buffer.from(expectedHex, "hex");
      return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
    }
    if (raw.includes(":")) {
      const [salt, expectedHex] = raw.split(":");
      if (!salt || !expectedHex) return false;
      const derived = crypto.scryptSync(String(plainPassword), salt, 64);
      const expected = Buffer.from(expectedHex, "hex");
      return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
    }
    return false;
  } catch {
    return false;
  }
}

function validateStrongPassword(pw, shopName = "") {
  const str = String(pw || "");
  if (str.length < 12) return "Password must be at least 12 characters long.";
  if (/\s/.test(str)) return "Password cannot contain spaces.";
  if (!/[A-Z]/.test(str)) return "Password must include at least 1 uppercase letter.";
  if (!/[a-z]/.test(str)) return "Password must include at least 1 lowercase letter.";
  if (!/[0-9]/.test(str)) return "Password must include at least 1 number.";
  if (!/[^A-Za-z0-9]/.test(str)) return "Password must include at least 1 special symbol (e.g. !@#$%).";
  const lower = str.toLowerCase();
  const cleanShop = String(shopName || "").trim().toLowerCase();
  if (cleanShop.length >= 3 && lower.includes(cleanShop)) {
    return "Password cannot contain the shop name.";
  }
  if (/^(password|admin|qwerty|123456)/i.test(lower) || /(.)\1{3,}/.test(str)) {
    return "Password is too predictable. Avoid common words or repeated characters.";
  }
  return null;
}

const ENC_KEY = crypto.createHash("sha256").update(`enc:${SESSION_SECRET}`).digest();

function encryptSecret(plainText) {
  if (!plainText) return "";
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", ENC_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(String(plainText), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

function decryptSecret(payload) {
  if (!payload || typeof payload !== "string") return "";
  const parts = payload.split(":");
  if (parts.length !== 3) return "";
  try {
    const [ivHex, tagHex, dataHex] = parts;
    const decipher = crypto.createDecipheriv("aes-256-gcm", ENC_KEY, Buffer.from(ivHex, "hex"));
    decipher.setAuthTag(Buffer.from(tagHex, "hex"));
    const dec = Buffer.concat([decipher.update(Buffer.from(dataHex, "hex")), decipher.final()]);
    return dec.toString("utf8");
  } catch {
    return "";
  }
}

function verifyAdminPassword(candidate) {
  if (!candidate) return false;
  const a = Buffer.from(crypto.createHash("sha256").update(String(candidate)).digest());
  const b = Buffer.from(crypto.createHash("sha256").update(String(ADMIN_PASSWORD_RAW)).digest());
  return crypto.timingSafeEqual(a, b);
}

function generateStrongPassword(length = 16) {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const symbols = "!@#$%&*-_+=";
  const all = upper + lower + digits + symbols;

  const chars = [
    upper[crypto.randomInt(upper.length)],
    lower[crypto.randomInt(lower.length)],
    digits[crypto.randomInt(digits.length)],
    symbols[crypto.randomInt(symbols.length)]
  ];
  while (chars.length < length) {
    chars.push(all[crypto.randomInt(all.length)]);
  }
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

// Signed HttpOnly Session Cookies
function parseCookies(req) {
  const header = req.headers.cookie || "";
  const out = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

function signSessionToken(payload) {
  const body = Buffer.from(
    JSON.stringify({ ...payload, exp: Date.now() + SESSION_TTL_MS })
  ).toString("base64url");
  const sig = crypto.createHmac("sha256", SESSION_SECRET).update(body).digest("base64url");
  return `${body}.${sig}`;
}

function verifySessionToken(token) {
  if (!token || typeof token !== "string" || !token.includes(".")) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expectedSig = crypto.createHmac("sha256", SESSION_SECRET).update(body).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (!parsed?.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function isHttpsRequest(req) {
  return Boolean(req.secure || req.headers["x-forwarded-proto"] === "https");
}

function getCookieSameSite(req) {
  return ALLOWED_ORIGINS.length > 0 && isHttpsRequest(req) ? "SameSite=None" : "SameSite=Lax";
}

function setSessionCookie(res, req, name, token) {
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  const parts = [
    `${name}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    getCookieSameSite(req),
    `Max-Age=${maxAge}`
  ];
  if (isHttpsRequest(req)) {
    parts.push("Secure");
  }
  res.append("Set-Cookie", parts.join("; "));
}

function clearSessionCookie(res, req, name) {
  const parts = [`${name}=`, "Path=/", "HttpOnly", getCookieSameSite(req), "Max-Age=0"];
  if (isHttpsRequest(req)) {
    parts.push("Secure");
  }
  res.append("Set-Cookie", parts.join("; "));
}

// Brute-Force Rate Limiting
const failedAttempts = new Map(); // key -> { count, firstAt, lockedUntil }

setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of failedAttempts.entries()) {
    if (now - entry.firstAt > LOCK_WINDOW_MS && (!entry.lockedUntil || now > entry.lockedUntil)) {
      failedAttempts.delete(key);
    }
  }
}, 5 * 60 * 1000).unref();

function isPrivateIpv4(ip) {
  return (
    ip.startsWith("10.") ||
    ip.startsWith("192.168.") ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(ip) ||
    ip === "127.0.0.1"
  );
}

function getClientIp(req) {
  const cfIp = String(req.headers["cf-connecting-ip"] || "").trim();
  if (cfIp) return cfIp;
  const trueClientIp = String(req.headers["true-client-ip"] || "").trim();
  if (trueClientIp) return trueClientIp;
  const xff = String(req.headers["x-forwarded-for"] || "");
  if (xff) {
    const parts = xff
      .split(",")
      .map((s) => s.trim().replace(/^::ffff:/, ""))
      .filter(Boolean);
    const publicIp = parts.find((p) => !isPrivateIpv4(p));
    if (publicIp) return publicIp;
    if (parts.length > 0) return parts[0];
  }
  return req.ip || req.socket?.remoteAddress || "unknown";
}

function checkRateLimit(bucketKey) {
  const now = Date.now();
  const entry = failedAttempts.get(bucketKey);
  if (!entry) return { allowed: true };
  if (entry.lockedUntil && now < entry.lockedUntil) {
    const retrySeconds = Math.ceil((entry.lockedUntil - now) / 1000);
    return { allowed: false, retrySeconds };
  }
  if (now - entry.firstAt > LOCK_WINDOW_MS) {
    failedAttempts.delete(bucketKey);
    return { allowed: true };
  }
  return { allowed: true };
}

function recordFailedAttempt(bucketKey) {
  const now = Date.now();
  const prev = failedAttempts.get(bucketKey);
  if (!prev || now - prev.firstAt > LOCK_WINDOW_MS) {
    failedAttempts.set(bucketKey, { count: 1, firstAt: now, lockedUntil: null });
    return;
  }
  const count = prev.count + 1;
  const lockedUntil = count >= MAX_FAILED_ATTEMPTS ? now + LOCK_WINDOW_MS : null;
  failedAttempts.set(bucketKey, { count, firstAt: prev.firstAt, lockedUntil });
}

function clearFailedAttempts(bucketKey) {
  failedAttempts.delete(bucketKey);
}

// Database load / save
function createDefaultState() {
  return {
    version: 2,
    updatedAt: new Date().toISOString(),
    products: structuredClone(INITIAL_PRODUCTS),
    invoices: structuredClone(INITIAL_INVOICES),
    draftItems: structuredClone(INITIAL_DRAFT_ITEMS),
    brand: structuredClone(DEFAULT_BRAND),
    gstSettings: structuredClone(DEFAULT_GST),
    uiConfig: structuredClone(DEFAULT_UI_CONFIG),
    shops: [],
    loginRequests: [],
    revokedAdminSids: [],
    migrations: { clearedInitialCatalogV1: true },
    activityLog: [
      {
        id: Date.now(),
        time: new Date().toISOString(),
        source: "system",
        action: "Database initialized"
      }
    ]
  };
}

function deepMergeUiConfig(saved = {}) {
  return {
    theme: { ...DEFAULT_UI_CONFIG.theme, ...(saved.theme || {}) },
    navigation: {
      ...DEFAULT_UI_CONFIG.navigation,
      ...(saved.navigation || {}),
      visibleTabs: {
        ...DEFAULT_UI_CONFIG.navigation.visibleTabs,
        ...(saved.navigation?.visibleTabs || {})
      }
    },
    banner: { ...DEFAULT_UI_CONFIG.banner, ...(saved.banner || {}) },
    maintenance: { ...DEFAULT_UI_CONFIG.maintenance, ...(saved.maintenance || {}) },
    storefront: { ...DEFAULT_UI_CONFIG.storefront, ...(saved.storefront || {}) },
    remoteCommand: saved.remoteCommand || null
  };
}

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function sanitizeLoadedShops(rawShops) {
  if (!Array.isArray(rawShops)) return { clean: [], migrated: false };
  let migrated = false;
  const clean = rawShops.map((s) => {
    let passwordHash = s.passwordHash;
    let passwordEnc = s.passwordEnc || "";
    if (!passwordHash && s.password) {
      passwordHash = hashPassword(s.password);
      migrated = true;
    }
    if (!passwordEnc && s.password) {
      passwordEnc = encryptSecret(s.password);
      migrated = true;
    }
    if (s.password !== undefined) migrated = true;
    return {
      id: s.id,
      shopName: s.shopName,
      email: s.email || "",
      passwordHash,
      passwordEnc,
      passwordVersion: s.passwordVersion || 1,
      createdAt: s.createdAt || new Date().toISOString(),
      lastLoginAt: s.lastLoginAt || null,
      loginCount: s.loginCount || 0,
      failedLoginCount: s.failedLoginCount || 0,
      uiMessage: s.uiMessage || "",
      blocked: Boolean(s.blocked),
      paymentBlockAt: s.paymentBlockAt || null,
      blockedReason: s.blockedReason || "",
      brand:
        s.brand && typeof s.brand === "object"
          ? {
              ...DEFAULT_BRAND,
              ...s.brand,
              name:
                s.brand.name === undefined
                  ? s.shopName || "ZUVKO"
                  : s.brand.name === "Barkuva"
                    ? s.brand.customized
                      ? "ZUVKO"
                      : s.shopName || "ZUVKO"
                    : String(s.brand.name)
            }
          : null,
      products: Array.isArray(s.products) ? s.products : [],
      invoices: Array.isArray(s.invoices) ? s.invoices : [],
      draftItems: Array.isArray(s.draftItems) ? s.draftItems : [],
      gstSettings:
        s.gstSettings && typeof s.gstSettings === "object"
          ? { ...DEFAULT_GST, ...s.gstSettings }
          : { ...DEFAULT_GST }
    };
  });
  return { clean, migrated };
}

function hydrateParsedDb(parsed) {
  const { clean: shops, migrated: shopsMigrated } = sanitizeLoadedShops(parsed?.shops);
  const brand = { ...DEFAULT_BRAND, ...(parsed?.brand || {}) };
  let brandMigrated = false;
  if (brand.name === "Folio" || brand.name === "Kevantra" || brand.name === "Barkuva") {
    brand.name = "ZUVKO";
    brandMigrated = true;
  }
  if (brand.logoImage || brand.customized) {
    brand.logoImage = "";
    brand.customized = false;
    brand.name = "ZUVKO";
    brandMigrated = true;
  }
  const catalogAlreadyCleared = Boolean(parsed?.migrations?.clearedInitialCatalogV1);
  const products = catalogAlreadyCleared && Array.isArray(parsed?.products) ? parsed.products : [];
  const draftItems =
    catalogAlreadyCleared && Array.isArray(parsed?.draftItems) ? parsed.draftItems : [];
  const catalogMigrated = !catalogAlreadyCleared;

  const loaded = {
    version: 2,
    updatedAt: parsed?.updatedAt || new Date().toISOString(),
    products,
    invoices: Array.isArray(parsed?.invoices) ? parsed.invoices : structuredClone(INITIAL_INVOICES),
    draftItems,
    brand,
    gstSettings: { ...DEFAULT_GST, ...(parsed?.gstSettings || {}) },
    uiConfig: deepMergeUiConfig(parsed?.uiConfig),
    shops,
    loginRequests: Array.isArray(parsed?.loginRequests) ? parsed.loginRequests : [],
    revokedAdminSids: Array.isArray(parsed?.revokedAdminSids)
      ? parsed.revokedAdminSids.slice(-300)
      : [],
    migrations: { ...(parsed?.migrations || {}), clearedInitialCatalogV1: true },
    activityLog: Array.isArray(parsed?.activityLog) ? parsed.activityLog.slice(0, 100) : []
  };
  return { loaded, migrated: shopsMigrated || brandMigrated || catalogMigrated };
}

let pgPool = null;
let saveQueue = Promise.resolve();

function saveDatabase(nextState) {
  try {
    ensureDataDir();
    const tmpPath = `${DB_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(nextState, null, 2), "utf-8");
    fs.renameSync(tmpPath, DB_PATH);
  } catch (err) {
    console.error("Local file save warning:", err.message);
  }

  if (pgPool) {
    const snapshot = JSON.stringify(nextState);
    saveQueue = saveQueue
      .then(() =>
        pgPool.query(
          "INSERT INTO folio_state (id, data, updated_at) VALUES ('main', $1::jsonb, NOW()) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()",
          [snapshot]
        )
      )
      .catch((err) => {
        console.error("PostgreSQL save error:", err);
      });
  }
}

function loadLocalDatabase() {
  ensureDataDir();
  if (!fs.existsSync(DB_PATH)) {
    const initial = createDefaultState();
    saveDatabase(initial);
    return initial;
  }
  try {
    const raw = fs.readFileSync(DB_PATH, "utf-8");
    const parsed = JSON.parse(raw);
    const { loaded, migrated } = hydrateParsedDb(parsed);
    if (migrated) saveDatabase(loaded);
    return loaded;
  } catch (err) {
    console.error("Failed to load db.json, resetting to defaults:", err);
    const initial = createDefaultState();
    saveDatabase(initial);
    return initial;
  }
}

let db = createDefaultState();

async function initDatabase() {
  if (DATABASE_URL) {
    pgPool = new pg.Pool({
      connectionString: DATABASE_URL,
      ssl:
        DATABASE_URL.includes("localhost") || DATABASE_URL.includes("127.0.0.1")
          ? false
          : { rejectUnauthorized: false }
    });
    await pgPool.query(
      "CREATE TABLE IF NOT EXISTS folio_state (id TEXT PRIMARY KEY, data JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())"
    );
    const res = await pgPool.query("SELECT data FROM folio_state WHERE id = 'main'");
    if (res.rows.length > 0 && res.rows[0].data) {
      const { loaded, migrated } = hydrateParsedDb(res.rows[0].data);
      db = loaded;
      if (migrated) saveDatabase(db);
      console.log("Loaded persistent state from PostgreSQL (DATABASE_URL).");
    } else {
      db = loadLocalDatabase();
      await pgPool.query(
        "INSERT INTO folio_state (id, data, updated_at) VALUES ('main', $1::jsonb, NOW()) ON CONFLICT (id) DO NOTHING",
        [JSON.stringify(db)]
      );
      console.log("Initialized PostgreSQL folio_state with default seed data.");
    }
  } else {
    db = loadLocalDatabase();
  }
}

const sseClients = new Map(); // res -> { role: "admin" | "shop", shopId: string | null, pv: number | null }

function formatDisplayIp(rawIp) {
  let ip = String(rawIp || "").trim();
  if (ip.includes(",")) ip = ip.split(",")[0].trim();
  if (ip.startsWith("::ffff:")) ip = ip.slice(7);
  if (ip === "::1" || ip === "127.0.0.1") return "127.0.0.1 (Local)";
  return ip || "Unknown";
}

function parseDeviceInfo(req) {
  const ua = String(req.headers["user-agent"] || "");
  const model = String(req.headers["sec-ch-ua-model"] || "")
    .replace(/^"|"$/g, "")
    .trim();

  let deviceType = "desktop";
  let os = "Unknown Device";

  if (/iPad/i.test(ua)) {
    deviceType = "tablet";
    os = "iPad";
  } else if (/iPhone/i.test(ua)) {
    deviceType = "mobile";
    os = "iPhone";
  } else if (/Android/i.test(ua)) {
    deviceType = /Mobile/i.test(ua) ? "mobile" : "tablet";
    os = deviceType === "mobile" ? "Android Phone" : "Android Tablet";
  } else if (/Windows NT 10\.0/i.test(ua)) {
    os = "Windows PC";
  } else if (/Windows/i.test(ua)) {
    os = "Windows PC";
  } else if (/CrOS/i.test(ua)) {
    os = "Chromebook";
  } else if (/Macintosh|Mac OS X/i.test(ua)) {
    os = "Mac";
  } else if (/Linux/i.test(ua)) {
    os = "Linux PC";
  }

  let browser = "Browser";
  if (/Edg\//i.test(ua)) browser = "Edge";
  else if (/OPR\/|Opera/i.test(ua)) browser = "Opera";
  else if (/SamsungBrowser\//i.test(ua)) browser = "Samsung Internet";
  else if (/Firefox\//i.test(ua)) browser = "Firefox";
  else if (/Chrome\/|CriOS\//i.test(ua)) browser = "Chrome";
  else if (/Safari\//i.test(ua)) browser = "Safari";

  const osLabel = model ? `${os} (${model})` : os;
  return {
    deviceType,
    os: osLabel,
    browser,
    deviceName: `${osLabel} · ${browser}`
  };
}

function getOnlineShopIds() {
  const online = new Set();
  for (const meta of sseClients.values()) {
    if (meta?.role === "shop" && meta?.shopId) online.add(meta.shopId);
  }
  return online;
}

function pruneDeadSseClients() {
  for (const [res] of sseClients.entries()) {
    if (res.writableEnded || res.destroyed) {
      sseClients.delete(res);
    }
  }
}

function getAdminSessionsList() {
  pruneDeadSseClients();
  const grouped = new Map();
  for (const meta of sseClients.values()) {
    if (meta?.role !== "admin") continue;
    const ip = meta.ip || "Unknown";
    const deviceName = meta.deviceName || "Unknown Device";
    const key = `${ip}::${deviceName}`;
    const existing = grouped.get(key);
    if (!existing) {
      grouped.set(key, {
        id: meta.id,
        sessionIds: [meta.id],
        ip,
        deviceName,
        deviceType: meta.deviceType || "desktop",
        os: meta.os || "Unknown",
        browser: meta.browser || "Browser",
        connectedAt: meta.connectedAt || null
      });
    } else {
      existing.sessionIds.push(meta.id);
      if (Date.parse(meta.connectedAt || 0) >= Date.parse(existing.connectedAt || 0)) {
        existing.id = meta.id;
        existing.connectedAt = meta.connectedAt || existing.connectedAt;
      }
    }
  }
  return [...grouped.values()].sort(
    (a, b) => Date.parse(b.connectedAt || 0) - Date.parse(a.connectedAt || 0)
  );
}

function getAdminOnlineCount() {
  return getAdminSessionsList().length;
}

function getOnlineShopSessionsList() {
  pruneDeadSseClients();
  const grouped = new Map();
  const shopMap = new Map((db.shops || []).map((s) => [s.id, s]));
  for (const meta of sseClients.values()) {
    if (meta?.role !== "shop" || !meta?.shopId) continue;
    const shop = shopMap.get(meta.shopId);
    const ip = meta.ip || "Unknown";
    const deviceName = meta.deviceName || "Unknown Device";
    const key = `${meta.shopId}::${ip}::${deviceName}`;
    const existing = grouped.get(key);
    if (!existing) {
      grouped.set(key, {
        id: meta.id,
        shopId: meta.shopId,
        shopName: shop?.shopName || "Unknown Shop",
        email: shop?.email || "",
        ip,
        deviceName,
        deviceType: meta.deviceType || "desktop",
        os: meta.os || "Unknown",
        browser: meta.browser || "Browser",
        connectedAt: meta.connectedAt || null
      });
    } else if (Date.parse(meta.connectedAt || 0) >= Date.parse(existing.connectedAt || 0)) {
      existing.id = meta.id;
      existing.connectedAt = meta.connectedAt || existing.connectedAt;
    }
  }
  return [...grouped.values()].sort(
    (a, b) => Date.parse(b.connectedAt || 0) - Date.parse(a.connectedAt || 0)
  );
}

function isShopBlockedNow(shop) {
  if (!shop) return false;
  if (shop.blocked) return true;
  if (shop.paymentBlockAt) {
    const ts = Date.parse(shop.paymentBlockAt);
    if (Number.isFinite(ts) && Date.now() >= ts) return true;
  }
  return false;
}

function toPublicShop(shop, onlineIds = getOnlineShopIds()) {
  if (!shop) return null;
  return {
    id: shop.id,
    shopName: shop.shopName,
    email: shop.email || "",
    createdAt: shop.createdAt,
    lastLoginAt: shop.lastLoginAt || null,
    loginCount: shop.loginCount || 0,
    failedLoginCount: shop.failedLoginCount || 0,
    uiMessage: shop.uiMessage || "",
    blocked: isShopBlockedNow(shop),
    manualBlocked: Boolean(shop.blocked),
    paymentBlockAt: shop.paymentBlockAt || null,
    blockedReason: shop.blockedReason || "",
    passwordVersion: shop.passwordVersion || 1,
    online: onlineIds.has(shop.id)
  };
}

function toAdminShop(shop, onlineIds = getOnlineShopIds()) {
  if (!shop) return null;
  return {
    ...toPublicShop(shop, onlineIds),
    password: decryptSecret(shop.passwordEnc)
  };
}

function getHydratedShops({ includePasswords = false } = {}) {
  const onlineIds = getOnlineShopIds();
  return (db.shops || []).map((s) =>
    includePasswords ? toAdminShop(s, onlineIds) : toPublicShop(s, onlineIds)
  );
}

function hashRequestToken(token) {
  return crypto.createHash("sha256").update(String(token || "")).digest("hex");
}

function verifyRequestTokenHash(token, expectedHex) {
  if (!token || !expectedHex) return false;
  const actualHex = hashRequestToken(token);
  const a = Buffer.from(actualHex, "hex");
  const b = Buffer.from(String(expectedHex), "hex");
  return a.length === b.length && a.length > 0 && crypto.timingSafeEqual(a, b);
}

function deriveShopNameFromEmail(email) {
  const local = String(email || "").split("@")[0] || "Shop";
  const cleaned = local
    .replace(/[._-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "New Shop";
  return cleaned
    .split(" ")
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ""))
    .join(" ")
    .slice(0, 40);
}

function pruneLoginRequests() {
  const now = Date.now();
  const list = Array.isArray(db.loginRequests) ? db.loginRequests : [];
  const updated = list.map((r) => {
    if (r.status === "pending" && r.expiresAt && now >= Date.parse(r.expiresAt)) {
      return { ...r, status: "expired", resolvedAt: new Date(now).toISOString() };
    }
    return r;
  });
  const activePending = updated.filter((r) => r.status === "pending");
  const resolved = updated.filter((r) => r.status !== "pending").slice(0, 15);
  db.loginRequests = [...activePending, ...resolved];
}

function toAdminLoginRequests() {
  pruneLoginRequests();
  return (db.loginRequests || []).map(({ requestTokenHash: _omit, ...rest }) => rest);
}

function revokeAdminSid(sid) {
  if (!sid) return;
  if (!Array.isArray(db.revokedAdminSids)) db.revokedAdminSids = [];
  if (!db.revokedAdminSids.includes(sid)) {
    db.revokedAdminSids = [...db.revokedAdminSids, sid].slice(-300);
  }
}

function getAdminStatePayload() {
  const {
    shops: _omit,
    loginRequests: _omitReqs,
    revokedAdminSids: _omitRevoked,
    ...rest
  } = db;
  return {
    ...rest,
    shops: getHydratedShops({ includePasswords: true }),
    loginRequests: toAdminLoginRequests(),
    persistentDb: Boolean(pgPool),
    clientsCount: sseClients.size,
    adminOnlineCount: getAdminOnlineCount(),
    adminSessions: getAdminSessionsList(),
    onlineShopSessions: getOnlineShopSessionsList()
  };
}

function ensureShopWorkspace(shop) {
  if (!shop) return null;
  if (!Array.isArray(shop.products)) shop.products = [];
  if (!Array.isArray(shop.invoices)) shop.invoices = [];
  if (!Array.isArray(shop.draftItems)) shop.draftItems = [];
  if (!shop.gstSettings || typeof shop.gstSettings !== "object") {
    shop.gstSettings = { ...DEFAULT_GST };
  }
  return shop;
}

function getWorkspace(req) {
  if (req?.auth?.role === "shop" && req.auth.shop?.id) {
    const idx = (db.shops || []).findIndex((s) => s.id === req.auth.shop.id);
    if (idx !== -1) {
      return ensureShopWorkspace(db.shops[idx]);
    }
  }
  return db;
}

function getActorLabel(req) {
  if (req?.auth?.role === "shop") {
    return `shop:${req.auth.shop?.shopName || "Shop"}`;
  }
  return req?.auth?.role || "admin";
}

function getShopStatePayload(shopId) {
  const shop = ensureShopWorkspace((db.shops || []).find((s) => s.id === shopId));
  const shopBrand =
    shop?.brand && typeof shop.brand === "object"
      ? { ...DEFAULT_BRAND, ...shop.brand }
      : {
          ...DEFAULT_BRAND,
          name: shop?.shopName || "ZUVKO",
          logoImage: "",
          customized: false
        };
  return {
    products: shop ? shop.products : [],
    invoices: shop ? shop.invoices : [],
    draftItems: shop ? shop.draftItems : [],
    brand: shopBrand,
    gstSettings: shop ? shop.gstSettings : { ...DEFAULT_GST },
    uiConfig: db.uiConfig,
    myShop: toPublicShop(shop),
    serverTime: Date.now()
  };
}

function recordLog(source, action) {
  const entry = {
    id: Date.now() + Math.floor(Math.random() * 1000),
    time: new Date().toISOString(),
    source,
    action
  };
  db.activityLog = [entry, ...(db.activityLog || [])].slice(0, 100);
}

function pushSseToClients(eventType = "state_update", targetShopId = null) {
  for (const [res, meta] of sseClients.entries()) {
    try {
      if (meta.role === "admin") {
        res.write(
          `data: ${JSON.stringify({
            type: eventType,
            state: getAdminStatePayload()
          })}\n\n`
        );
      } else if (meta.role === "shop" && meta.shopId) {
        if (targetShopId && meta.shopId !== targetShopId) continue;
        const shop = (db.shops || []).find((s) => s.id === meta.shopId);
        if (!shop || shop.passwordVersion !== meta.pv) {
          res.write(`data: ${JSON.stringify({ type: "session_revoked" })}\n\n`);
          sseClients.delete(res);
          res.end();
        } else {
          res.write(
            `data: ${JSON.stringify({
              type: eventType,
              state: getShopStatePayload(meta.shopId)
            })}\n\n`
          );
        }
      }
    } catch {
      sseClients.delete(res);
    }
  }
}

function commitAndBroadcast(source, action, eventType = "state_update", targetShopId = null) {
  db.updatedAt = new Date().toISOString();
  if (action) {
    recordLog(source, action);
  }
  saveDatabase(db);
  pushSseToClients(eventType, targetShopId);
}

function broadcastAdminPresence(excludeRes = null) {
  const payload = `data: ${JSON.stringify({
    type: "presence_update",
    state: getAdminStatePayload()
  })}\n\n`;
  for (const [res, meta] of sseClients.entries()) {
    if (meta.role !== "admin" || res === excludeRes) continue;
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
}

function computeStockStatus(currentStatus, nextStock, threshold) {
  if (currentStatus === "Draft") return "Draft";
  if (nextStock <= 0) return "Out of Stock";
  if (nextStock <= threshold) return "Low Stock";
  return "Active";
}

function verifyAdminApiKey(req) {
  if (!ADMIN_API_KEY) return false;
  const candidate = req.headers["x-admin-key"];
  if (!candidate || typeof candidate !== "string") return false;
  const ip = getClientIp(req);
  const bucketKey = `admin-key:${ip}`;
  const rate = checkRateLimit(bucketKey);
  if (!rate.allowed) return false;
  const a = Buffer.from(crypto.createHash("sha256").update(candidate).digest());
  const b = Buffer.from(crypto.createHash("sha256").update(ADMIN_API_KEY).digest());
  const ok = crypto.timingSafeEqual(a, b);
  if (ok) {
    clearFailedAttempts(bucketKey);
  } else {
    recordFailedAttempt(bucketKey);
  }
  return ok;
}

// Auth resolvers & middlewares
function getAdminSession(req) {
  if (verifyAdminApiKey(req)) {
    return { role: "admin", via: "api-key" };
  }
  if (PUBLIC_ONLY) return null;
  const cookies = parseCookies(req);
  const parsed = verifySessionToken(cookies[ADMIN_COOKIE_NAME]);
  if (!parsed || parsed.role !== "admin") return null;
  if (parsed.sid && Array.isArray(db.revokedAdminSids) && db.revokedAdminSids.includes(parsed.sid)) {
    return null;
  }
  return parsed;
}

function getShopSession(req) {
  const cookies = parseCookies(req);
  const parsed = verifySessionToken(cookies[SHOP_COOKIE_NAME]);
  if (!parsed || parsed.role !== "shop" || !parsed.shopId) return null;
  const shop = (db.shops || []).find((s) => s.id === parsed.shopId);
  if (!shop || shop.passwordVersion !== parsed.pv) return null;
  return { shop, token: parsed };
}

function requireAdmin(req, res, next) {
  if (!getAdminSession(req)) {
    return res.status(401).json({ error: "Admin authentication required." });
  }
  next();
}

function requireAuthenticated(req, res, next) {
  const admin = getAdminSession(req);
  if (admin) {
    req.auth = { role: "admin", admin };
    return next();
  }
  const shopSession = getShopSession(req);
  if (shopSession) {
    req.auth = { role: "shop", shop: shopSession.shop };
    return next();
  }
  return res.status(401).json({ error: "Authentication required. Please sign in." });
}

function requireWriteAccess(req, res, next) {
  requireAuthenticated(req, res, () => {
    if (req.auth.role === "shop" && isShopBlockedNow(req.auth.shop)) {
      return res.status(403).json({
        error: req.auth.shop.uiMessage || req.auth.shop.blockedReason || "Your shop access is blocked."
      });
    }
    next();
  });
}

const app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(express.json({ limit: "15mb" }));

// Security headers & optional exact-origin CORS for split frontend/backend deploy
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");

  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Vary", "Origin");
    if (req.method === "OPTIONS") {
      return res.sendStatus(204);
    }
  }
  next();
});

// Minimal public health endpoint (no internal data leaked)
app.get("/api/health", (req, res) => {
  res.json({ ok: true });
});

// Admin Auth Endpoints (disabled in PUBLIC_ONLY mode)
app.get("/api/admin/session", (req, res) => {
  if (PUBLIC_ONLY) return res.status(404).json({ error: "Not found" });
  const admin = getAdminSession(req);
  if (admin && admin.via !== "api-key" && !admin.sid) {
    const sid = crypto.randomUUID();
    setSessionCookie(res, req, ADMIN_COOKIE_NAME, signSessionToken({ role: "admin", sid }));
  }
  res.json({ authenticated: Boolean(admin) });
});

app.post("/api/admin/login", (req, res) => {
  if (PUBLIC_ONLY) return res.status(404).json({ error: "Not found" });
  const ip = getClientIp(req);
  const bucketKey = `admin:${ip}`;
  const rate = checkRateLimit(bucketKey);
  if (!rate.allowed) {
    res.setHeader("Retry-After", String(rate.retrySeconds));
    return res.status(429).json({
      error: `Too many failed attempts. Try again in ${Math.ceil(rate.retrySeconds / 60)} minute(s).`
    });
  }

  const password = String(req.body?.password || "");
  if (!verifyAdminPassword(password)) {
    recordFailedAttempt(bucketKey);
    return res.status(401).json({ error: "Invalid admin password." });
  }

  clearFailedAttempts(bucketKey);
  const sid = crypto.randomUUID();
  const token = signSessionToken({ role: "admin", sid });
  setSessionCookie(res, req, ADMIN_COOKIE_NAME, token);
  recordLog("auth", "Admin signed in to Backend Control");
  saveDatabase(db);
  res.json({ ok: true, authenticated: true });
});

app.post("/api/admin/logout", (req, res) => {
  const admin = getAdminSession(req);
  clearSessionCookie(res, req, ADMIN_COOKIE_NAME);
  if (admin?.sid) {
    revokeAdminSid(admin.sid);
    for (const [clientRes, meta] of sseClients.entries()) {
      if (meta?.role === "admin" && meta?.sid === admin.sid) {
        try {
          clientRes.write(`data: ${JSON.stringify({ type: "admin_session_revoked" })}\n\n`);
          clientRes.end();
        } catch {
        }
        sseClients.delete(clientRes);
      }
    }
    saveDatabase(db);
    broadcastAdminPresence();
  }
  res.json({ ok: true });
});

app.post("/api/admin/sessions/revoke-others", requireAdmin, (req, res) => {
  const currentAdmin = getAdminSession(req);
  const keepSseId = String(req.body?.keepSseId || "").trim();
  const currentSid = currentAdmin?.sid || null;
  let removedCount = 0;

  for (const [clientRes, meta] of [...sseClients.entries()]) {
    if (meta?.role !== "admin") continue;
    if (keepSseId && meta.id === keepSseId) continue;

    const isDifferentBrowserSession = meta.sid && (!currentSid || meta.sid !== currentSid);
    if (isDifferentBrowserSession) {
      revokeAdminSid(meta.sid);
    }
    try {
      clientRes.write(
        `data: ${JSON.stringify({
          type: isDifferentBrowserSession ? "admin_session_revoked" : "admin_tab_closed"
        })}\n\n`
      );
      clientRes.end();
    } catch {
    }
    sseClients.delete(clientRes);
    removedCount += 1;
  }

  if (removedCount > 0) {
    recordLog("auth", `Removed ${removedCount} other backend session(s)`);
    saveDatabase(db);
    broadcastAdminPresence();
  }

  res.json({
    ok: true,
    removedCount,
    adminOnlineCount: getAdminOnlineCount(),
    adminSessions: getAdminSessionsList()
  });
});

app.post("/api/admin/sessions/:id/revoke", requireAdmin, (req, res) => {
  const targetId = decodeURIComponent(req.params.id || "").trim();
  const keepSseId = String(req.body?.keepSseId || "").trim();
  const currentAdmin = getAdminSession(req);
  const currentSid = currentAdmin?.sid || null;

  if (!targetId) {
    return res.status(400).json({ error: "Session ID is required." });
  }
  if (keepSseId && targetId === keepSseId) {
    return res.status(400).json({ error: "Cannot remove your current active session." });
  }

  let targetEntry = null;
  for (const [clientRes, meta] of sseClients.entries()) {
    if (meta?.role === "admin" && meta.id === targetId) {
      targetEntry = [clientRes, meta];
      break;
    }
  }

  if (!targetEntry) {
    return res.status(404).json({ error: "Session already disconnected." });
  }

  const [targetRes, targetMeta] = targetEntry;
  const targetGroupKey = `${targetMeta.ip || "Unknown"}::${targetMeta.deviceName || "Unknown Device"}`;
  const isDifferentBrowserSession = targetMeta.sid && (!currentSid || targetMeta.sid !== currentSid);

  if (isDifferentBrowserSession) {
    revokeAdminSid(targetMeta.sid);
  }

  for (const [clientRes, meta] of [...sseClients.entries()]) {
    if (meta?.role !== "admin") continue;
    if (keepSseId && meta.id === keepSseId) continue;
    const metaGroupKey = `${meta.ip || "Unknown"}::${meta.deviceName || "Unknown Device"}`;
    const sameRevokedSid = isDifferentBrowserSession && meta.sid === targetMeta.sid;
    if (sameRevokedSid || metaGroupKey === targetGroupKey) {
      const sidDifferent = meta.sid && (!currentSid || meta.sid !== currentSid);
      if (sidDifferent) revokeAdminSid(meta.sid);
      try {
        clientRes.write(
          `data: ${JSON.stringify({
            type: sidDifferent ? "admin_session_revoked" : "admin_tab_closed"
          })}\n\n`
        );
        clientRes.end();
      } catch {
      }
      sseClients.delete(clientRes);
    }
  }

  recordLog(
    "auth",
    `Permanently removed backend session: ${targetMeta.deviceName || "Unknown"} (${targetMeta.ip || "Unknown"})`
  );
  saveDatabase(db);
  broadcastAdminPresence();

  res.json({
    ok: true,
    adminOnlineCount: getAdminOnlineCount(),
    adminSessions: getAdminSessionsList()
  });
});

// Google ID Token verification (OIDC JWKS with in-memory cache)
let googleJwksCache = { keys: [], expiresAt: 0 };

async function fetchGoogleJwks(forceRefresh = false) {
  if (!forceRefresh && googleJwksCache.keys.length > 0 && Date.now() < googleJwksCache.expiresAt) {
    return googleJwksCache.keys;
  }
  const resp = await fetch("https://www.googleapis.com/oauth2/v3/certs");
  if (!resp.ok) {
    throw new Error(`Could not fetch Google signing certificates (${resp.status}).`);
  }
  const data = await resp.json();
  const keys = Array.isArray(data?.keys) ? data.keys : [];
  const cacheControl = resp.headers.get("cache-control") || "";
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const ttlMs = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) * 1000 : 3600 * 1000;
  googleJwksCache = { keys, expiresAt: Date.now() + ttlMs };
  return keys;
}

async function verifyGoogleIdToken(idToken, expectedClientId) {
  if (!expectedClientId) {
    throw new Error("Google Sign-In is not configured on the server (missing GOOGLE_CLIENT_ID).");
  }
  const parts = String(idToken || "").split(".");
  if (parts.length !== 3) {
    throw new Error("Invalid Google credential format.");
  }
  const [headerB64, payloadB64, sigB64] = parts;
  let header;
  let payload;
  try {
    header = JSON.parse(Buffer.from(headerB64, "base64url").toString("utf8"));
    payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
  } catch {
    throw new Error("Malformed Google credential token.");
  }
  if (header?.alg !== "RS256" || !header?.kid) {
    throw new Error("Unsupported Google token signature algorithm.");
  }

  let keys = await fetchGoogleJwks(false);
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    keys = await fetchGoogleJwks(true);
    jwk = keys.find((k) => k.kid === header.kid);
  }
  if (!jwk) {
    throw new Error("Google signing key not found.");
  }

  const publicKey = crypto.createPublicKey({ key: jwk, format: "jwk" });
  const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, "utf8");
  const signature = Buffer.from(sigB64, "base64url");
  const sigValid = crypto.verify("RSA-SHA256", signingInput, publicKey, signature);
  if (!sigValid) {
    throw new Error("Google token signature verification failed.");
  }

  const issuer = String(payload?.iss || "");
  if (issuer !== "https://accounts.google.com" && issuer !== "accounts.google.com") {
    throw new Error("Invalid Google token issuer.");
  }
  if (payload?.aud !== expectedClientId) {
    throw new Error("Google token audience mismatch.");
  }
  if (!payload?.exp || Number(payload.exp) * 1000 <= Date.now()) {
    throw new Error("Google sign-in token expired. Please try again.");
  }
  const email = String(payload?.email || "").trim().toLowerCase();
  if (!email || payload?.email_verified !== true) {
    throw new Error("Your Google account email is not verified.");
  }
  return {
    email,
    name: String(payload?.name || "").trim(),
    picture: String(payload?.picture || "").trim(),
    sub: String(payload?.sub || "").trim()
  };
}

// Shop Auth Endpoints
app.get("/api/auth/config", (req, res) => {
  res.json({
    googleClientId: GOOGLE_CLIENT_ID,
    googleConfigured: Boolean(GOOGLE_CLIENT_ID)
  });
});

app.get("/api/auth/session", (req, res) => {
  const shopSession = getShopSession(req);
  if (!shopSession) {
    return res.json({ authenticated: false, user: null });
  }
  res.json({
    authenticated: true,
    user: toPublicShop(shopSession.shop),
    serverTime: Date.now()
  });
});

app.post("/api/auth/google-request", async (req, res) => {
  const credential = String(req.body?.credential || "").trim();
  const shopName = String(req.body?.shopName || "").trim();
  if (!shopName) {
    return res.status(400).json({ error: "Please enter your Shop Name first." });
  }
  if (!credential) {
    return res.status(400).json({ error: "Google credential is required." });
  }

  let googleUser;
  try {
    googleUser = await verifyGoogleIdToken(credential, GOOGLE_CLIENT_ID);
  } catch (err) {
    return res.status(401).json({ error: err.message || "Google verification failed." });
  }

  pruneLoginRequests();
  const existingShop = (db.shops || []).find(
    (s) => String(s.email || "").trim().toLowerCase() === googleUser.email
  );

  const id = `req_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
  const requestToken = crypto.randomBytes(24).toString("hex");
  const createdAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

  const entry = {
    id,
    email: googleUser.email,
    googleName: googleUser.name,
    googlePicture: googleUser.picture,
    googleVerified: true,
    shopName,
    status: "pending",
    requestTokenHash: hashRequestToken(requestToken),
    createdAt,
    expiresAt,
    resolvedAt: null,
    ip: getClientIp(req),
    shopId: existingShop?.id || null,
    existingShop: Boolean(existingShop)
  };

  db.loginRequests = [entry, ...(db.loginRequests || [])];
  commitAndBroadcast("auth", `Google login request from ${googleUser.email} (${shopName})`);

  res.status(201).json({
    ok: true,
    requestId: id,
    requestToken,
    email: googleUser.email,
    googleName: googleUser.name,
    googlePicture: googleUser.picture,
    shopName,
    expiresAt
  });
});

app.post("/api/auth/email-request", (req, res) => {
  const rawEmail = String(req.body?.email || "").trim().toLowerCase();
  const requestedShopName = String(req.body?.shopName || "").trim();
  if (!rawEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(rawEmail)) {
    return res.status(400).json({ error: "Please enter a valid email address." });
  }

  pruneLoginRequests();
  const existingShop = (db.shops || []).find(
    (s) => String(s.email || "").trim().toLowerCase() === rawEmail
  );

  const id = `req_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
  const requestToken = crypto.randomBytes(24).toString("hex");
  const createdAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  const shopName =
    requestedShopName || existingShop?.shopName || deriveShopNameFromEmail(rawEmail);

  const entry = {
    id,
    email: rawEmail,
    shopName,
    status: "pending",
    requestTokenHash: hashRequestToken(requestToken),
    createdAt,
    expiresAt,
    resolvedAt: null,
    ip: getClientIp(req),
    shopId: existingShop?.id || null,
    existingShop: Boolean(existingShop)
  };

  db.loginRequests = [entry, ...(db.loginRequests || [])];
  commitAndBroadcast("auth", `Email login request from ${rawEmail}`);

  res.status(201).json({
    ok: true,
    requestId: id,
    requestToken,
    email: rawEmail,
    shopName,
    expiresAt
  });
});

app.get("/api/auth/email-request/:id/status", (req, res) => {
  const reqId = decodeURIComponent(req.params.id);
  const token = String(req.query?.token || "");
  pruneLoginRequests();
  const entry = (db.loginRequests || []).find((r) => r.id === reqId);
  if (!entry || !verifyRequestTokenHash(token, entry.requestTokenHash)) {
    return res.status(404).json({ error: "Login request not found." });
  }
  res.json({
    ok: true,
    status: entry.status,
    email: entry.email,
    shopName: entry.shopName,
    expiresAt: entry.expiresAt
  });
});

app.post("/api/auth/email-request/:id/complete", (req, res) => {
  const reqId = decodeURIComponent(req.params.id);
  const token = String(req.body?.token || "");
  pruneLoginRequests();
  const idx = (db.loginRequests || []).findIndex((r) => r.id === reqId);
  const entry = idx >= 0 ? db.loginRequests[idx] : null;
  if (!entry || !verifyRequestTokenHash(token, entry.requestTokenHash)) {
    return res.status(404).json({ error: "Login request not found." });
  }
  if (entry.status !== "approved") {
    return res.status(403).json({ error: "Login request is not approved yet." });
  }

  let shopIdx = (db.shops || []).findIndex((s) => s.id === entry.shopId);
  if (shopIdx === -1) {
    shopIdx = (db.shops || []).findIndex(
      (s) => String(s.email || "").trim().toLowerCase() === entry.email
    );
  }
  if (shopIdx === -1) {
    return res.status(403).json({ error: "Shop access is no longer available." });
  }

  const target = db.shops[shopIdx];
  db.shops[shopIdx] = {
    ...target,
    email: target.email || entry.email,
    failedLoginCount: 0,
    lastLoginAt: new Date().toISOString(),
    loginCount: (target.loginCount || 0) + 1
  };
  db.loginRequests[idx] = {
    ...entry,
    status: "consumed",
    resolvedAt: entry.resolvedAt || new Date().toISOString()
  };

  const sessionToken = signSessionToken({
    role: "shop",
    shopId: target.id,
    pv: target.passwordVersion || 1
  });
  setSessionCookie(res, req, SHOP_COOKIE_NAME, sessionToken);
  commitAndBroadcast("auth", `Email login completed: ${entry.email} (${target.shopName})`);

  res.json({
    ok: true,
    user: toPublicShop(db.shops[shopIdx]),
    state: getShopStatePayload(target.id)
  });
});

app.post("/api/auth/email-request/:id/cancel", (req, res) => {
  const reqId = decodeURIComponent(req.params.id);
  const token = String(req.body?.token || "");
  const idx = (db.loginRequests || []).findIndex((r) => r.id === reqId);
  const entry = idx >= 0 ? db.loginRequests[idx] : null;
  if (!entry || !verifyRequestTokenHash(token, entry.requestTokenHash)) {
    return res.status(404).json({ error: "Login request not found." });
  }
  if (entry.status === "pending") {
    db.loginRequests[idx] = {
      ...entry,
      status: "cancelled",
      resolvedAt: new Date().toISOString()
    };
    commitAndBroadcast("auth", `Email login request cancelled by ${entry.email}`);
  }
  res.json({ ok: true });
});

app.post("/api/auth/login", (req, res) => {
  const shopName = String(req.body?.shopName || "").trim();
  const password = String(req.body?.password || "").trim();
  if (!shopName || !password) {
    return res.status(400).json({ error: "Shop name and password are required." });
  }

  const ip = getClientIp(req);
  const ipBucket = `shop:${ip}:${shopName.toLowerCase()}`;
  const globalBucket = `shop-global:${shopName.toLowerCase()}`;

  const ipRate = checkRateLimit(ipBucket);
  if (!ipRate.allowed) {
    res.setHeader("Retry-After", String(ipRate.retrySeconds));
    return res.status(429).json({
      error: `Too many wrong password attempts. Try again in ${Math.ceil(ipRate.retrySeconds / 60)} minute(s).`
    });
  }
  const globalEntry = failedAttempts.get(globalBucket);
  if (globalEntry && globalEntry.count >= MAX_FAILED_ATTEMPTS * 2 && Date.now() - globalEntry.firstAt < LOCK_WINDOW_MS) {
    const retrySeconds = Math.ceil((LOCK_WINDOW_MS - (Date.now() - globalEntry.firstAt)) / 1000);
    res.setHeader("Retry-After", String(retrySeconds));
    return res.status(429).json({
      error: `Shop login temporarily locked due to repeated failed attempts. Try again in ${Math.ceil(retrySeconds / 60)} minute(s).`
    });
  }

  const idx = (db.shops || []).findIndex(
    (s) => s.shopName.trim().toLowerCase() === shopName.toLowerCase()
  );
  const target = idx >= 0 ? db.shops[idx] : null;

  // Always run scrypt verification even if shop doesn't exist to prevent timing enumeration
  const valid = verifyPassword(password, target ? target.passwordHash : DUMMY_HASH);
  if (!valid || !target) {
    recordFailedAttempt(ipBucket);
    recordFailedAttempt(globalBucket);
    if (target) {
      db.shops[idx] = {
        ...target,
        failedLoginCount: (target.failedLoginCount || 0) + 1
      };
      commitAndBroadcast("security", `Failed password attempt for shop: ${target.shopName}`);
    }
    return res.status(401).json({ error: "Invalid Shop Name or Password. Access denied." });
  }

  clearFailedAttempts(ipBucket);
  clearFailedAttempts(globalBucket);
  db.shops[idx] = {
    ...target,
    failedLoginCount: 0,
    lastLoginAt: new Date().toISOString(),
    loginCount: (target.loginCount || 0) + 1
  };

  const token = signSessionToken({
    role: "shop",
    shopId: target.id,
    pv: target.passwordVersion || 1
  });
  setSessionCookie(res, req, SHOP_COOKIE_NAME, token);
  commitAndBroadcast("auth", `Shop logged in: ${target.shopName}`);

  res.json({
    ok: true,
    user: toPublicShop(db.shops[idx]),
    state: getShopStatePayload(target.id)
  });
});

app.post("/api/auth/logout", (req, res) => {
  const shopSession = getShopSession(req);
  clearSessionCookie(res, req, SHOP_COOKIE_NAME);
  if (shopSession) {
    commitAndBroadcast("auth", `Shop logged out: ${shopSession.shop.shopName}`);
  }
  res.json({ ok: true });
});

// Scoped State & Real-time SSE (Auth required)
app.get("/api/state", requireAuthenticated, (req, res) => {
  if (req.auth.role === "admin") {
    if (req.auth.admin && req.auth.admin.via !== "api-key" && !req.auth.admin.sid) {
      const sid = crypto.randomUUID();
      setSessionCookie(res, req, ADMIN_COOKIE_NAME, signSessionToken({ role: "admin", sid }));
    }
    return res.json(getAdminStatePayload());
  }
  return res.json(getShopStatePayload(req.auth.shop.id));
});

app.get("/api/events", (req, res) => {
  const wantAdmin = req.query?.scope === "admin";
  let clientMeta = null;
  const deviceInfo = parseDeviceInfo(req);
  const clientIp = formatDisplayIp(getClientIp(req));
  const sessionId = crypto.randomUUID();
  const connectedAt = new Date().toISOString();

  if (wantAdmin) {
    const admin = getAdminSession(req);
    if (!admin) return res.status(401).json({ error: "Admin authentication required." });
    let sid = admin.sid || null;
    if (!sid && admin.via !== "api-key") {
      sid = crypto.randomUUID();
      setSessionCookie(res, req, ADMIN_COOKIE_NAME, signSessionToken({ role: "admin", sid }));
    }
    clientMeta = {
      id: sessionId,
      sid,
      role: "admin",
      shopId: null,
      pv: null,
      ip: clientIp,
      ...deviceInfo,
      connectedAt
    };
  } else {
    const shopSession = getShopSession(req);
    if (shopSession) {
      clientMeta = {
        id: sessionId,
        sid: null,
        role: "shop",
        shopId: shopSession.shop.id,
        pv: shopSession.shop.passwordVersion || 1,
        ip: clientIp,
        ...deviceInfo,
        connectedAt
      };
    } else {
      const admin = getAdminSession(req);
      if (!admin) return res.status(401).json({ error: "Authentication required." });
      let sid = admin.sid || null;
      if (!sid && admin.via !== "api-key") {
        sid = crypto.randomUUID();
        setSessionCookie(res, req, ADMIN_COOKIE_NAME, signSessionToken({ role: "admin", sid }));
      }
      clientMeta = {
        id: sessionId,
        sid,
        role: "admin",
        shopId: null,
        pv: null,
        ip: clientIp,
        ...deviceInfo,
        connectedAt
      };
    }
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();

  sseClients.set(res, clientMeta);

  const initialState =
    clientMeta.role === "admin" ? getAdminStatePayload() : getShopStatePayload(clientMeta.shopId);
  res.write(
    `data: ${JSON.stringify({ type: "connected", sessionId: clientMeta.id, state: initialState })}\n\n`
  );

  if (clientMeta.role === "shop" || clientMeta.role === "admin") {
    broadcastAdminPresence(clientMeta.role === "admin" ? res : null);
  }

  const heartbeat = setInterval(() => {
    try {
      res.write(`: ping ${Date.now()}\n\n`);
    } catch {
      clearInterval(heartbeat);
      const meta = sseClients.get(res);
      sseClients.delete(res);
      if (meta?.role === "shop" || meta?.role === "admin") {
        broadcastAdminPresence();
      }
    }
  }, 25000);

  req.on("close", () => {
    clearInterval(heartbeat);
    const meta = sseClients.get(res);
    sseClients.delete(res);
    if (meta?.role === "shop" || meta?.role === "admin") {
      broadcastAdminPresence();
    }
  });
});

app.post("/api/login-requests/:id/respond", requireAdmin, (req, res) => {
  const reqId = decodeURIComponent(req.params.id);
  const action = String(req.body?.action || "").trim().toLowerCase();
  const overrideShopName = String(req.body?.shopName || "").trim();
  if (action !== "approve" && action !== "decline") {
    return res.status(400).json({ error: "Action must be 'approve' or 'decline'." });
  }

  pruneLoginRequests();
  const idx = (db.loginRequests || []).findIndex((r) => r.id === reqId);
  if (idx === -1) {
    return res.status(404).json({ error: "Login request not found." });
  }
  const entry = db.loginRequests[idx];
  if (entry.status !== "pending") {
    return res.status(409).json({ error: `Request is already ${entry.status}.` });
  }

  const nowIso = new Date().toISOString();
  if (action === "decline") {
    db.loginRequests[idx] = {
      ...entry,
      status: "declined",
      resolvedAt: nowIso
    };
    commitAndBroadcast("backend-website", `Declined login request for ${entry.email}`);
    return res.json({
      ok: true,
      loginRequests: toAdminLoginRequests()
    });
  }

  let shopIdx = (db.shops || []).findIndex((s) => s.id === entry.shopId);
  if (shopIdx === -1) {
    shopIdx = (db.shops || []).findIndex(
      (s) => String(s.email || "").trim().toLowerCase() === entry.email
    );
  }

  let targetShop;
  if (shopIdx >= 0) {
    const existing = db.shops[shopIdx];
    const nextShopName = overrideShopName || existing.shopName;
    targetShop = {
      ...existing,
      email: existing.email || entry.email,
      shopName: nextShopName
    };
    db.shops[shopIdx] = targetShop;
  } else {
    let candidateName = overrideShopName || entry.shopName || deriveShopNameFromEmail(entry.email);
    const nameTaken = (db.shops || []).some(
      (s) => s.shopName.trim().toLowerCase() === candidateName.toLowerCase()
    );
    if (nameTaken) {
      candidateName = `${candidateName} (${entry.email.split("@")[0].slice(0, 6)})`;
    }
    const plainPassword = generateStrongPassword(16);
    targetShop = {
      id: `shop_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`,
      shopName: candidateName,
      email: entry.email,
      passwordHash: hashPassword(plainPassword),
      passwordEnc: encryptSecret(plainPassword),
      passwordVersion: 1,
      createdAt: nowIso,
      lastLoginAt: null,
      loginCount: 0,
      failedLoginCount: 0,
      uiMessage: "",
      blocked: false,
      paymentBlockAt: null,
      blockedReason: ""
    };
    db.shops = [targetShop, ...(db.shops || [])];
  }

  db.loginRequests[idx] = {
    ...entry,
    status: "approved",
    shopId: targetShop.id,
    shopName: targetShop.shopName,
    resolvedAt: nowIso
  };
  commitAndBroadcast(
    "backend-website",
    `Allowed login request for ${entry.email} (${targetShop.shopName})`
  );

  res.json({
    ok: true,
    shop: toAdminShop(targetShop),
    shops: getHydratedShops({ includePasswords: true }),
    loginRequests: toAdminLoginRequests()
  });
});

// Admin-Only Shop Management Endpoints
app.get("/api/shops", requireAdmin, (req, res) => {
  res.json(getHydratedShops({ includePasswords: true }));
});

app.post("/api/shops", requireAdmin, (req, res) => {
  const shopName = String(req.body?.shopName || "").trim();
  const rawPassword = String(req.body?.password || "").trim();
  if (!shopName) {
    return res.status(400).json({ error: "Shop name is required." });
  }
  if (rawPassword) {
    const pwErr = validateStrongPassword(rawPassword, shopName);
    if (pwErr) {
      return res.status(400).json({ error: pwErr });
    }
  }
  const duplicate = (db.shops || []).some(
    (s) => s.shopName.trim().toLowerCase() === shopName.toLowerCase()
  );
  if (duplicate) {
    return res.status(409).json({ error: `Shop "${shopName}" already exists.` });
  }

  const plainPassword = rawPassword || generateStrongPassword(16);
  const id = `shop_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
  const newShop = {
    id,
    shopName,
    passwordHash: hashPassword(plainPassword),
    passwordEnc: encryptSecret(plainPassword),
    passwordVersion: 1,
    createdAt: new Date().toISOString(),
    lastLoginAt: null,
    loginCount: 0,
    failedLoginCount: 0,
    uiMessage: "",
    blocked: false,
    paymentBlockAt: null,
    blockedReason: ""
  };
  db.shops = [newShop, ...(db.shops || [])];
  commitAndBroadcast("backend-website", `Generated shop access: ${shopName}`);

  res.status(201).json({
    ok: true,
    oneTimePassword: plainPassword,
    shop: toAdminShop(newShop),
    shops: getHydratedShops({ includePasswords: true })
  });
});

app.patch("/api/shops/:id/control", requireAdmin, (req, res) => {
  const shopId = decodeURIComponent(req.params.id);
  const idx = (db.shops || []).findIndex((s) => s.id === shopId);
  if (idx === -1) {
    return res.status(404).json({ error: "Shop not found" });
  }
  const target = db.shops[idx];
  const regenerate = Boolean(req.body?.regeneratePassword);
  const customPassword =
    req.body?.password !== undefined ? String(req.body.password).trim() : "";
  if (customPassword) {
    const pwErr = validateStrongPassword(customPassword, target.shopName);
    if (pwErr) {
      return res.status(400).json({ error: pwErr });
    }
  }

  let oneTimePassword = null;
  let passwordHash = target.passwordHash;
  let passwordEnc = target.passwordEnc || "";
  let passwordVersion = target.passwordVersion || 1;
  if (regenerate || customPassword) {
    oneTimePassword = customPassword || generateStrongPassword(16);
    passwordHash = hashPassword(oneTimePassword);
    passwordEnc = encryptSecret(oneTimePassword);
    passwordVersion += 1;
  }

  let paymentBlockAt = target.paymentBlockAt || null;
  if (req.body?.paymentBlockAt !== undefined) {
    const rawSchedule = String(req.body.paymentBlockAt || "").trim();
    if (!rawSchedule) {
      paymentBlockAt = null;
    } else {
      const parsedTs = Date.parse(rawSchedule);
      if (!Number.isFinite(parsedTs)) {
        return res.status(400).json({ error: "Invalid payment block date/time." });
      }
      paymentBlockAt = new Date(parsedTs).toISOString();
    }
  } else if (req.body?.blocked === false && paymentBlockAt) {
    const parsedTs = Date.parse(paymentBlockAt);
    if (Number.isFinite(parsedTs) && Date.now() >= parsedTs) {
      paymentBlockAt = null;
    }
  }

  const next = {
    ...target,
    passwordHash,
    passwordEnc,
    passwordVersion,
    uiMessage: req.body?.uiMessage !== undefined ? String(req.body.uiMessage) : target.uiMessage,
    blocked: req.body?.blocked !== undefined ? Boolean(req.body.blocked) : target.blocked,
    paymentBlockAt,
    blockedReason:
      req.body?.blockedReason !== undefined ? String(req.body.blockedReason) : target.blockedReason
  };
  db.shops[idx] = next;

  const actions = [];
  if (oneTimePassword) actions.push(`Regenerated password for ${next.shopName}`);
  if (req.body?.blocked !== undefined) {
    actions.push(next.blocked ? `Blocked UI for ${next.shopName}` : `Unblocked UI for ${next.shopName}`);
  }
  if (req.body?.paymentBlockAt !== undefined) {
    actions.push(
      next.paymentBlockAt
        ? `Scheduled payment block for ${next.shopName} at ${next.paymentBlockAt}`
        : `Cleared payment block schedule for ${next.shopName}`
    );
  }
  if (req.body?.uiMessage !== undefined) {
    actions.push(
      next.uiMessage
        ? `Sent UI message to ${next.shopName}: "${next.uiMessage}"`
        : `Cleared UI message for ${next.shopName}`
    );
  }
  commitAndBroadcast("backend-website", actions.join(" · ") || `Updated ${next.shopName}`);

  res.json({
    ok: true,
    oneTimePassword,
    shop: toAdminShop(next),
    shops: getHydratedShops({ includePasswords: true })
  });
});

app.post("/api/shops/broadcast", requireAdmin, (req, res) => {
  const uiMessage = String(req.body?.uiMessage ?? "");
  db.shops = (db.shops || []).map((s) => ({ ...s, uiMessage }));
  commitAndBroadcast(
    "backend-website",
    uiMessage ? `Broadcasted UI message to all shops: "${uiMessage}"` : "Cleared UI message for all shops"
  );
  res.json({ ok: true, shops: getHydratedShops({ includePasswords: true }) });
});

app.delete("/api/shops/:id", requireAdmin, (req, res) => {
  const shopId = decodeURIComponent(req.params.id);
  const target = (db.shops || []).find((s) => s.id === shopId);
  if (!target) {
    return res.status(404).json({ error: "Shop not found" });
  }
  db.shops = (db.shops || []).filter((s) => s.id !== shopId);
  commitAndBroadcast("backend-website", `Revoked shop access: ${target.shopName}`);
  res.json({ ok: true, shops: getHydratedShops({ includePasswords: true }) });
});

// UI Config Controls (Admin only)
app.get("/api/ui-config", requireAdmin, (req, res) => {
  res.json(db.uiConfig);
});

app.put("/api/ui-config", requireAdmin, (req, res) => {
  db.uiConfig = deepMergeUiConfig(req.body?.uiConfig || req.body);
  commitAndBroadcast("backend-website", "Updated UI configuration");
  res.json({ ok: true, uiConfig: db.uiConfig });
});

app.patch("/api/ui-config", requireAdmin, (req, res) => {
  const patch = req.body?.patch || req.body || {};
  db.uiConfig = deepMergeUiConfig({
    ...db.uiConfig,
    ...patch,
    theme: { ...db.uiConfig.theme, ...(patch.theme || {}) },
    navigation: {
      ...db.uiConfig.navigation,
      ...(patch.navigation || {}),
      visibleTabs: {
        ...db.uiConfig.navigation.visibleTabs,
        ...(patch.navigation?.visibleTabs || {})
      }
    },
    banner: { ...db.uiConfig.banner, ...(patch.banner || {}) },
    maintenance: { ...db.uiConfig.maintenance, ...(patch.maintenance || {}) },
    storefront: { ...db.uiConfig.storefront, ...(patch.storefront || {}) }
  });
  commitAndBroadcast("backend-website", req.body?.logMessage || "Updated UI settings");
  res.json({ ok: true, uiConfig: db.uiConfig });
});

// Brand & GST (Authenticated + unblocked shop or admin)
app.put("/api/brand", requireWriteAccess, (req, res) => {
  const nextBrand = req.body?.brand || req.body;
  if (req.auth.role === "shop" && req.auth.shop?.id) {
    const idx = (db.shops || []).findIndex((s) => s.id === req.auth.shop.id);
    if (idx === -1) return res.status(404).json({ error: "Shop not found" });
    const existingBrand = db.shops[idx].brand || {
      ...DEFAULT_BRAND,
      name: db.shops[idx].shopName || "ZUVKO",
      logoImage: "",
      customized: false
    };
    const updatedBrand = {
      ...DEFAULT_BRAND,
      ...existingBrand,
      name:
        nextBrand?.name !== undefined
          ? String(nextBrand.name).trim()
          : existingBrand.name ?? db.shops[idx].shopName ?? "ZUVKO",
      icon: nextBrand?.icon || "inventory_2",
      logoImage: nextBrand?.logoImage ?? existingBrand.logoImage ?? "",
      logoBg: nextBrand?.logoBg ?? existingBrand.logoBg ?? "#A04533",
      tagline: nextBrand?.tagline ?? existingBrand.tagline ?? "Product Catalog & Billing",
      customized: nextBrand?.customized !== undefined ? Boolean(nextBrand.customized) : true
    };
    db.shops[idx] = { ...db.shops[idx], brand: updatedBrand };
    commitAndBroadcast(
      `shop:${db.shops[idx].shopName}`,
      `Updated brand for ${db.shops[idx].shopName}${updatedBrand.name ? ` to "${updatedBrand.name}"` : " (logo only)"}`,
      "state_update",
      db.shops[idx].id
    );
    return res.json({ ok: true, brand: updatedBrand });
  }

  db.brand = {
    ...db.brand,
    name:
      nextBrand?.name !== undefined
        ? String(nextBrand.name).trim()
        : db.brand.name ?? "ZUVKO",
    icon: nextBrand?.icon || "inventory_2",
    logoImage: nextBrand?.logoImage ?? db.brand.logoImage ?? "",
    logoBg: nextBrand?.logoBg ?? db.brand.logoBg ?? "#A04533",
    tagline: nextBrand?.tagline ?? db.brand.tagline ?? "Product Catalog & Billing",
    customized: nextBrand?.customized !== undefined ? Boolean(nextBrand.customized) : true
  };
  commitAndBroadcast(req.auth.role, `Updated brand${db.brand.name ? ` to "${db.brand.name}"` : " logo"}`);
  res.json({ ok: true, brand: db.brand });
});

app.put("/api/gst", requireWriteAccess, (req, res) => {
  const ws = getWorkspace(req);
  const targetShopId = req.auth.role === "shop" ? req.auth.shop?.id || null : null;
  const nextGst = req.body?.gstSettings || req.body;
  const parsedRate = parseFloat(nextGst?.gstRate);
  ws.gstSettings = {
    gstNumber: String(nextGst?.gstNumber || "").trim().toUpperCase(),
    gstRate: Number.isFinite(parsedRate) && parsedRate >= 0 && parsedRate <= 100 ? parsedRate : 8
  };
  commitAndBroadcast(
    getActorLabel(req),
    `Updated GST settings (${ws.gstSettings.gstRate}%)`,
    "state_update",
    targetShopId
  );
  res.json({ ok: true, gstSettings: ws.gstSettings });
});

// Products CRUD (Authenticated + unblocked shop or admin)
app.get("/api/products", requireAuthenticated, (req, res) => {
  const ws = getWorkspace(req);
  res.json(ws.products);
});

app.post("/api/products", requireWriteAccess, (req, res) => {
  const ws = getWorkspace(req);
  const targetShopId = req.auth.role === "shop" ? req.auth.shop?.id || null : null;
  const entry = req.body?.product || req.body;
  if (!entry?.name) {
    return res.status(400).json({ error: "Product name is required" });
  }
  if (entry.id !== undefined) {
    const existing = ws.products.find((p) => Number(p.id) === Number(entry.id));
    if (existing) {
      return res.status(200).json({ ok: true, product: existing });
    }
  }
  const newProduct = {
    id: entry.id || Date.now(),
    name: String(entry.name).trim(),
    category: String(entry.category || "General").trim() || "General",
    sku: entry.sku || `SKU-${1000 + ws.products.length + 1}`,
    variants: Number(entry.variants) || 1,
    cost: Number(entry.cost) || 0,
    retail: Number(entry.retail) || 0,
    stock: Math.max(0, Number(entry.stock) || 0),
    status: entry.status || "Active",
    image: entry.image || ""
  };
  ws.products = [newProduct, ...ws.products];
  commitAndBroadcast(
    getActorLabel(req),
    `Added product "${newProduct.name}" (${newProduct.sku})`,
    "state_update",
    targetShopId
  );
  res.status(201).json({ ok: true, product: newProduct });
});

app.put("/api/products/:id", requireWriteAccess, (req, res) => {
  const ws = getWorkspace(req);
  const targetShopId = req.auth.role === "shop" ? req.auth.shop?.id || null : null;
  const id = Number(req.params.id);
  const entry = req.body?.product || req.body;
  const idx = ws.products.findIndex((p) => Number(p.id) === id);
  if (idx === -1) return res.status(404).json({ error: "Product not found" });
  const updated = { ...ws.products[idx], ...entry, id: ws.products[idx].id };
  ws.products[idx] = updated;
  commitAndBroadcast(
    getActorLabel(req),
    `Updated product "${updated.name}"`,
    "state_update",
    targetShopId
  );
  res.json({ ok: true, product: updated });
});

app.patch("/api/products/:id/stock", requireWriteAccess, (req, res) => {
  const ws = getWorkspace(req);
  const targetShopId = req.auth.role === "shop" ? req.auth.shop?.id || null : null;
  const id = Number(req.params.id);
  const delta = Number(req.body?.delta || 0);
  const exactStock = req.body?.stock;
  const idx = ws.products.findIndex((p) => Number(p.id) === id);
  if (idx === -1) return res.status(404).json({ error: "Product not found" });
  const threshold = Number(db.uiConfig?.storefront?.lowStockThreshold ?? 10);
  const target = ws.products[idx];
  const nextStock =
    exactStock !== undefined ? Math.max(0, Number(exactStock) || 0) : Math.max(0, target.stock + delta);
  const nextStatus = computeStockStatus(target.status, nextStock, threshold);
  ws.products[idx] = { ...target, stock: nextStock, status: nextStatus };
  commitAndBroadcast(
    getActorLabel(req),
    `Adjusted "${target.name}" stock to ${nextStock}`,
    "state_update",
    targetShopId
  );
  res.json({ ok: true, product: ws.products[idx] });
});

app.patch("/api/products/:id/price", requireWriteAccess, (req, res) => {
  const ws = getWorkspace(req);
  const targetShopId = req.auth.role === "shop" ? req.auth.shop?.id || null : null;
  const id = Number(req.params.id);
  const idx = ws.products.findIndex((p) => Number(p.id) === id);
  if (idx === -1) return res.status(404).json({ error: "Product not found" });
  const target = ws.products[idx];
  const cost = req.body?.cost !== undefined ? Math.max(0, Number(req.body.cost) || 0) : target.cost;
  const retail =
    req.body?.retail !== undefined ? Math.max(0, Number(req.body.retail) || 0) : target.retail;
  ws.products[idx] = { ...target, cost, retail };
  commitAndBroadcast(
    getActorLabel(req),
    `Updated pricing for "${target.name}"`,
    "state_update",
    targetShopId
  );
  res.json({ ok: true, product: ws.products[idx] });
});

app.post("/api/products/bulk-price", requireWriteAccess, (req, res) => {
  const ws = getWorkspace(req);
  const targetShopId = req.auth.role === "shop" ? req.auth.shop?.id || null : null;
  const category = req.body?.category || "All";
  const pctChange = Number(req.body?.pctChange || 0);
  const factor = 1 + pctChange / 100;
  ws.products = ws.products.map((p) => {
    if (category !== "All" && p.category !== category) return p;
    const nextRetail = Math.max(0, Math.round(p.retail * factor * 100) / 100);
    return { ...p, retail: nextRetail };
  });
  commitAndBroadcast(
    getActorLabel(req),
    `Applied ${pctChange > 0 ? `+${pctChange}` : pctChange}% price change to ${category}`,
    "state_update",
    targetShopId
  );
  res.json({ ok: true });
});

app.delete("/api/products/:id", requireWriteAccess, (req, res) => {
  const ws = getWorkspace(req);
  const targetShopId = req.auth.role === "shop" ? req.auth.shop?.id || null : null;
  const id = Number(req.params.id);
  const target = ws.products.find((p) => Number(p.id) === id);
  if (!target) return res.status(404).json({ error: "Product not found" });
  ws.products = ws.products.filter((p) => Number(p.id) !== id);
  commitAndBroadcast(
    getActorLabel(req),
    `Deleted product "${target.name}"`,
    "state_update",
    targetShopId
  );
  res.json({ ok: true });
});

// Draft & Invoices (Authenticated + unblocked shop or admin)
app.put("/api/draft", requireWriteAccess, (req, res) => {
  const ws = getWorkspace(req);
  const targetShopId = req.auth.role === "shop" ? req.auth.shop?.id || null : null;
  const items = Array.isArray(req.body?.items) ? req.body.items : [];
  ws.draftItems = items;
  commitAndBroadcast(getActorLabel(req), null, "state_update", targetShopId);
  res.json({ ok: true, draftItems: ws.draftItems });
});

app.get("/api/invoices", requireAuthenticated, (req, res) => {
  const ws = getWorkspace(req);
  res.json(ws.invoices);
});

app.post("/api/invoices", requireWriteAccess, (req, res) => {
  const ws = getWorkspace(req);
  const targetShopId = req.auth.role === "shop" ? req.auth.shop?.id || null : null;
  const { customer, phone, discountPct = 0, paymentMethod = "Cash", items, clientId } = req.body || {};
  const invoiceItems = Array.isArray(items) ? items : ws.draftItems;
  const safeClientId =
    typeof clientId === "string" && /^INV-\d{4}-\d{3,6}$/.test(clientId.trim())
      ? clientId.trim()
      : null;
  if (safeClientId) {
    const duplicate = ws.invoices.find((inv) => inv.id === safeClientId);
    if (duplicate) {
      return res.status(200).json({ ok: true, invoice: duplicate });
    }
  }
  const nums = ws.invoices
    .map((inv) => {
      const match = String(inv.id).match(/(\d+)$/);
      return match ? parseInt(match[1], 10) : 0;
    })
    .filter((n) => !Number.isNaN(n));
  const maxNum = nums.length > 0 ? Math.max(...nums) : 41;
  const newId = safeClientId || `INV-2026-${String(maxNum + 1).padStart(3, "0")}`;
  const today = new Date();
  const due = new Date(today.getTime() + 14 * 24 * 60 * 60 * 1000);
  const formatOpts = { month: "short", day: "2-digit", year: "numeric" };

  const newInvoice = {
    id: newId,
    customer: customer || "Walk-in Customer",
    phone: phone || "",
    discountPct: Number(discountPct) || 0,
    paymentMethod,
    date: today.toLocaleDateString("en-US", formatOpts),
    time: today.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: true }),
    due: due.toLocaleDateString("en-US", formatOpts),
    status: "Pending",
    items: invoiceItems.map((i) => ({ ...i }))
  };

  ws.invoices = [newInvoice, ...ws.invoices];
  const threshold = Number(db.uiConfig?.storefront?.lowStockThreshold ?? 10);
  ws.products = ws.products.map((p) => {
    const billedQty = invoiceItems.reduce((sum, item) => {
      const match = item.productId ? item.productId === p.id : item.sku === p.sku && item.name === p.name;
      return match ? sum + item.qty : sum;
    }, 0);
    if (billedQty <= 0) return p;
    const nextStock = Math.max(0, p.stock - billedQty);
    let nextStatus = p.status;
    if (nextStock === 0) nextStatus = "Out of Stock";
    else if (nextStock <= threshold) nextStatus = "Low Stock";
    else if (p.status === "Out of Stock" || p.status === "Low Stock") nextStatus = "Active";
    return { ...p, stock: nextStock, status: nextStatus };
  });

  commitAndBroadcast(
    getActorLabel(req),
    `Generated invoice ${newId} for ${newInvoice.customer}`,
    "state_update",
    targetShopId
  );
  res.status(201).json({ ok: true, invoice: newInvoice });
});

app.put("/api/invoices/:id", requireWriteAccess, (req, res) => {
  const ws = getWorkspace(req);
  const targetShopId = req.auth.role === "shop" ? req.auth.shop?.id || null : null;
  const invoiceId = req.params.id;
  const idx = ws.invoices.findIndex((inv) => inv.id === invoiceId);
  if (idx === -1) return res.status(404).json({ error: "Invoice not found" });
  const now = new Date();
  const editedTime = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: true });
  const { customer, phone, discountPct, paymentMethod, items, status } = req.body || {};
  ws.invoices[idx] = {
    ...ws.invoices[idx],
    customer: customer ?? ws.invoices[idx].customer,
    phone: phone ?? ws.invoices[idx].phone,
    discountPct: discountPct ?? ws.invoices[idx].discountPct ?? 0,
    paymentMethod: paymentMethod ?? ws.invoices[idx].paymentMethod ?? "Cash",
    status: status ?? ws.invoices[idx].status,
    items: Array.isArray(items) ? items.map((i) => ({ ...i })) : ws.invoices[idx].items,
    editedAt: now.getTime(),
    editedTime
  };
  commitAndBroadcast(getActorLabel(req), `Updated invoice ${invoiceId}`, "state_update", targetShopId);
  res.json({ ok: true, invoice: ws.invoices[idx] });
});

app.patch("/api/invoices/:id/status", requireWriteAccess, (req, res) => {
  const ws = getWorkspace(req);
  const targetShopId = req.auth.role === "shop" ? req.auth.shop?.id || null : null;
  const invoiceId = req.params.id;
  const idx = ws.invoices.findIndex((inv) => inv.id === invoiceId);
  if (idx === -1) return res.status(404).json({ error: "Invoice not found" });
  const current = ws.invoices[idx];
  const nextStatus = req.body?.status || (current.status === "Paid" ? "Pending" : "Paid");
  ws.invoices[idx] = { ...current, status: nextStatus };
  commitAndBroadcast(
    getActorLabel(req),
    `Marked invoice ${invoiceId} as ${nextStatus}`,
    "state_update",
    targetShopId
  );
  res.json({ ok: true, invoice: ws.invoices[idx] });
});

app.delete("/api/invoices/:id", requireWriteAccess, (req, res) => {
  const ws = getWorkspace(req);
  const targetShopId = req.auth.role === "shop" ? req.auth.shop?.id || null : null;
  const invoiceId = req.params.id;
  const exists = ws.invoices.some((inv) => inv.id === invoiceId);
  if (!exists) return res.status(404).json({ error: "Invoice not found" });
  ws.invoices = ws.invoices.filter((inv) => inv.id !== invoiceId);
  commitAndBroadcast(getActorLabel(req), `Deleted invoice ${invoiceId}`, "state_update", targetShopId);
  res.json({ ok: true });
});

// Backup / Restore / Reset (Admin & Write Access)
app.get("/api/backup/export", requireAdmin, (req, res) => {
  res.setHeader("Content-Disposition", 'attachment; filename="store-backup.json"');
  res.json({
    version: 2,
    exportedAt: new Date().toISOString(),
    products: db.products,
    invoices: db.invoices,
    brand: db.brand,
    gstSettings: db.gstSettings,
    uiConfig: db.uiConfig
  });
});

app.post("/api/backup/import", requireWriteAccess, (req, res) => {
  const ws = getWorkspace(req);
  const targetShopId = req.auth.role === "shop" ? req.auth.shop?.id || null : null;
  const data = req.body?.data || req.body;
  if (Array.isArray(data?.products)) ws.products = data.products;
  if (Array.isArray(data?.invoices)) ws.invoices = data.invoices;
  if (data?.brand && typeof data.brand === "object") ws.brand = { ...DEFAULT_BRAND, ...data.brand };
  if (data?.gstSettings && typeof data.gstSettings === "object") {
    ws.gstSettings = { ...DEFAULT_GST, ...data.gstSettings };
  }
  commitAndBroadcast(
    getActorLabel(req),
    "Restored data from JSON backup",
    "state_update",
    targetShopId
  );
  res.json({ ok: true });
});

app.post("/api/reset", requireAdmin, (req, res) => {
  const scope = req.body?.scope || "all";
  if (scope === "ui") {
    db.uiConfig = structuredClone(DEFAULT_UI_CONFIG);
    commitAndBroadcast("backend-website", "Reset UI config to defaults");
  } else {
    const existingShops = db.shops;
    db = createDefaultState();
    db.shops = existingShops;
    commitAndBroadcast("backend-website", "Reset store data to factory defaults");
  }
  res.json({ ok: true });
});

app.delete("/api/logs", requireAdmin, (req, res) => {
  db.activityLog = [];
  commitAndBroadcast("backend-website", "Cleared activity log");
  res.json({ ok: true });
});

// Serve built frontend (hide /admin & /backend completely in PUBLIC_ONLY mode)
if (fs.existsSync(DIST_DIR)) {
  app.use(
    express.static(DIST_DIR, {
      setHeaders(res, filePath) {
        if (filePath.endsWith(".webmanifest")) {
          res.setHeader("Content-Type", "application/manifest+json; charset=utf-8");
        } else if (path.basename(filePath) === "sw.js") {
          res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
        }
      }
    })
  );
  app.get("*", (req, res, next) => {
    if (req.path.startsWith("/api")) return next();
    if (
      PUBLIC_ONLY &&
      (req.path === "/admin" ||
        req.path.startsWith("/admin/") ||
        req.path === "/backend" ||
        req.path.startsWith("/backend/"))
    ) {
      return res.status(404).send("Not found");
    }
    res.sendFile(path.join(DIST_DIR, "index.html"));
  });
} else {
  app.get("/", (req, res) => {
    res.status(200).send(
      "Backend API is running. Run `npm run build` for production serving or `npm run dev` to access the UI on port 3000."
    );
  });
}

initDatabase()
  .then(() => {
    app.listen(PORT, "0.0.0.0", () => {
      console.log(`Folio Backend Server listening at http://localhost:${PORT}`);
      console.log(
        DATABASE_URL
          ? "Storage: PostgreSQL (DATABASE_URL)"
          : `Storage: Local file (${DB_PATH})`
      );
    });
  })
  .catch((err) => {
    console.error("Failed to initialize database:", err);
    process.exit(1);
  });

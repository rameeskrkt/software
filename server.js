import "dotenv/config";
import crypto from "crypto";
import express from "express";
import fs from "fs";
import http from "http";
import path from "path";
import pg from "pg";
import { fileURLToPath } from "url";
import { WebSocket, WebSocketServer } from "ws";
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
  name: "Folio",
  icon: "inventory_2",
  logoImage: "",
  tagline: "Product Catalog & Billing"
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
      "Manage SKUs, studio costs, retail pricing, and stock levels across your collections.",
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

function getClientIp(req) {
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
      passwordHash,
      passwordEnc,
      passwordVersion: s.passwordVersion || 1,
      createdAt: s.createdAt || new Date().toISOString(),
      lastLoginAt: s.lastLoginAt || null,
      loginCount: s.loginCount || 0,
      failedLoginCount: s.failedLoginCount || 0,
      uiMessage: s.uiMessage || "",
      uiVoice: normalizeStoredVoice(s.uiVoice),
      blocked: Boolean(s.blocked),
      blockedReason: s.blockedReason || ""
    };
  });
  return { clean, migrated };
}

const MAX_VOICE_BYTES = 4 * 1024 * 1024;

function parseVoiceDataUrl(rawUrl) {
  if (typeof rawUrl !== "string") return null;
  const match = rawUrl.match(/^data:(audio\/[a-z0-9.+-]+)(?:;[^,]*)?;base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) return null;
  const mimeType = match[1].toLowerCase();
  const base64Clean = match[2].replace(/\s+/g, "");
  const buffer = Buffer.from(base64Clean, "base64");
  if (!buffer.length || buffer.length > MAX_VOICE_BYTES) return null;
  return {
    mimeType,
    buffer,
    audioData: `data:${mimeType};base64,${buffer.toString("base64")}`
  };
}

function normalizeStoredVoice(rawVoice) {
  if (!rawVoice || typeof rawVoice !== "object") return null;
  const parsed = parseVoiceDataUrl(rawVoice.audioData);
  if (!parsed) return null;
  const durationNum = Number(rawVoice.durationSec);
  const durationSec =
    Number.isFinite(durationNum) && durationNum >= 0 ? Math.min(600, Math.round(durationNum)) : 0;
  return {
    id:
      typeof rawVoice.id === "string" && rawVoice.id
        ? rawVoice.id
        : `voice_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`,
    mimeType: parsed.mimeType,
    durationSec,
    sentAt:
      typeof rawVoice.sentAt === "string" && rawVoice.sentAt
        ? rawVoice.sentAt
        : new Date().toISOString(),
    audioData: parsed.audioData
  };
}

function hydrateParsedDb(parsed) {
  const { clean: shops, migrated } = sanitizeLoadedShops(parsed?.shops);
  const loaded = {
    version: 2,
    updatedAt: parsed?.updatedAt || new Date().toISOString(),
    products: Array.isArray(parsed?.products) ? parsed.products : structuredClone(INITIAL_PRODUCTS),
    invoices: Array.isArray(parsed?.invoices) ? parsed.invoices : structuredClone(INITIAL_INVOICES),
    draftItems: Array.isArray(parsed?.draftItems)
      ? parsed.draftItems
      : structuredClone(INITIAL_DRAFT_ITEMS),
    brand: { ...DEFAULT_BRAND, ...(parsed?.brand || {}) },
    gstSettings: { ...DEFAULT_GST, ...(parsed?.gstSettings || {}) },
    uiConfig: deepMergeUiConfig(parsed?.uiConfig),
    shops,
    activityLog: Array.isArray(parsed?.activityLog) ? parsed.activityLog.slice(0, 100) : []
  };
  return { loaded, migrated };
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
const shopVoiceSockets = new Map(); // shopId -> Set<WebSocket>
const activeLiveVoices = new Map(); // shopId -> { streamId, sampleRate, startedAt, lastChunkAt, wsAdmin? }

function sendSseToShop(shopId, payload) {
  const frame = `data: ${JSON.stringify(payload)}\n\n`;
  let delivered = 0;
  for (const [res, meta] of sseClients.entries()) {
    if (meta?.role !== "shop" || meta?.shopId !== shopId) continue;
    try {
      res.write(frame);
      delivered += 1;
    } catch {
      sseClients.delete(res);
    }
  }
  return delivered;
}

function sendWsToShop(shopId, payload, binary = false) {
  const clients = shopVoiceSockets.get(shopId);
  if (!clients || !clients.size) return 0;
  let delivered = 0;
  const frame = binary ? payload : JSON.stringify(payload);
  for (const ws of clients) {
    if (ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(frame, { binary });
        delivered += 1;
      } catch {
      }
    }
  }
  return delivered;
}

function startLiveVoiceStream(shopId, { wsAdmin = null, sampleRate = 16000 } = {}) {
  for (const existingShopId of activeLiveVoices.keys()) {
    if (existingShopId !== shopId) {
      stopLiveVoiceSession(existingShopId, "switched");
    }
  }

  const streamId = `live_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
  const startedAt = new Date().toISOString();
  activeLiveVoices.set(shopId, {
    streamId,
    sampleRate,
    startedAt,
    lastChunkAt: Date.now(),
    wsAdmin
  });

  const payload = {
    type: "live_voice_start",
    shopId,
    streamId,
    sampleRate,
    startedAt
  };
  const wsDelivered = sendWsToShop(shopId, payload, false);
  const sseDelivered = sendSseToShop(shopId, payload);
  broadcastAdminPresence();
  return { streamId, sampleRate, online: wsDelivered + sseDelivered > 0 };
}

function pushLiveAudioFrame(shopId, rawPcmBuffer, pcmBase64 = "", level = 0, seq = 0) {
  const session = activeLiveVoices.get(shopId);
  if (!session) return -1;
  session.lastChunkAt = Date.now();

  let delivered = 0;
  if (rawPcmBuffer && rawPcmBuffer.length > 0) {
    delivered = sendWsToShop(shopId, rawPcmBuffer, true);
  }
  if (delivered === 0) {
    const b64 = pcmBase64 || (rawPcmBuffer ? rawPcmBuffer.toString("base64") : "");
    if (b64) {
      delivered = sendSseToShop(shopId, {
        type: "live_voice_chunk",
        shopId,
        streamId: session.streamId,
        seq,
        sampleRate: session.sampleRate,
        pcmBase64: b64,
        level
      });
    }
  }
  return delivered;
}

function stopLiveVoiceSession(shopId, reason = "stopped") {
  const existing = activeLiveVoices.get(shopId);
  if (!existing) return false;
  activeLiveVoices.delete(shopId);
  const stopMsg = {
    type: "live_voice_stop",
    shopId,
    streamId: existing.streamId,
    reason
  };
  sendWsToShop(shopId, stopMsg, false);
  sendSseToShop(shopId, stopMsg);
  if (existing.wsAdmin && existing.wsAdmin.readyState === WebSocket.OPEN) {
    try {
      existing.wsAdmin.close(1000, reason);
    } catch {
    }
  }
  broadcastAdminPresence();
  return true;
}

setInterval(() => {
  const now = Date.now();
  for (const [shopId, session] of activeLiveVoices.entries()) {
    if (now - session.lastChunkAt > 25000) {
      stopLiveVoiceSession(shopId, "timeout");
    }
  }
}, 3000).unref();

function getOnlineShopIds() {
  const online = new Set();
  for (const meta of sseClients.values()) {
    if (meta?.role === "shop" && meta?.shopId) online.add(meta.shopId);
  }
  for (const [shopId, clients] of shopVoiceSockets.entries()) {
    if (clients && clients.size > 0) online.add(shopId);
  }
  return online;
}

function toPublicShop(shop, onlineIds = getOnlineShopIds()) {
  if (!shop) return null;
  return {
    id: shop.id,
    shopName: shop.shopName,
    createdAt: shop.createdAt,
    lastLoginAt: shop.lastLoginAt || null,
    loginCount: shop.loginCount || 0,
    failedLoginCount: shop.failedLoginCount || 0,
    uiMessage: shop.uiMessage || "",
    uiVoice: shop.uiVoice
      ? {
          id: shop.uiVoice.id,
          mimeType: shop.uiVoice.mimeType,
          durationSec: shop.uiVoice.durationSec || 0,
          sentAt: shop.uiVoice.sentAt
        }
      : null,
    blocked: Boolean(shop.blocked),
    blockedReason: shop.blockedReason || "",
    passwordVersion: shop.passwordVersion || 1,
    online: onlineIds.has(shop.id),
    liveVoiceActive: activeLiveVoices.has(shop.id)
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

function getAdminStatePayload() {
  const { shops: _omit, ...rest } = db;
  return {
    ...rest,
    shops: getHydratedShops({ includePasswords: true }),
    persistentDb: Boolean(pgPool),
    clientsCount: sseClients.size
  };
}

function getShopStatePayload(shopId) {
  const shop = (db.shops || []).find((s) => s.id === shopId);
  return {
    products: db.products,
    invoices: db.invoices,
    draftItems: db.draftItems,
    brand: db.brand,
    gstSettings: db.gstSettings,
    uiConfig: db.uiConfig,
    myShop: toPublicShop(shop)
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

function pushSseToClients(eventType = "state_update") {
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

function commitAndBroadcast(source, action, eventType = "state_update") {
  db.updatedAt = new Date().toISOString();
  if (action) {
    recordLog(source, action);
  }
  saveDatabase(db);
  pushSseToClients(eventType);
}

function broadcastAdminPresence() {
  for (const [res, meta] of sseClients.entries()) {
    if (meta.role !== "admin") continue;
    try {
      res.write(
        `data: ${JSON.stringify({
          type: "presence_update",
          state: getAdminStatePayload()
        })}\n\n`
      );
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
    req.auth = { role: "admin" };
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
    if (req.auth.role === "shop" && req.auth.shop.blocked) {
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
  res.setHeader("Permissions-Policy", "camera=(), microphone=(self), geolocation=()");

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
  res.json({ authenticated: Boolean(getAdminSession(req)) });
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
  const token = signSessionToken({ role: "admin" });
  setSessionCookie(res, req, ADMIN_COOKIE_NAME, token);
  recordLog("auth", "Admin signed in to Backend Control");
  saveDatabase(db);
  res.json({ ok: true, authenticated: true });
});

app.post("/api/admin/logout", (req, res) => {
  clearSessionCookie(res, req, ADMIN_COOKIE_NAME);
  res.json({ ok: true });
});

// Shop Auth Endpoints
app.get("/api/auth/session", (req, res) => {
  const shopSession = getShopSession(req);
  if (!shopSession) {
    return res.json({ authenticated: false, user: null });
  }
  res.json({
    authenticated: true,
    user: toPublicShop(shopSession.shop)
  });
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
    return res.json(getAdminStatePayload());
  }
  return res.json(getShopStatePayload(req.auth.shop.id));
});

app.get("/api/events", (req, res) => {
  const wantAdmin = req.query?.scope === "admin";
  let clientMeta = null;

  if (wantAdmin) {
    const admin = getAdminSession(req);
    if (!admin) return res.status(401).json({ error: "Admin authentication required." });
    clientMeta = { role: "admin", shopId: null, pv: null };
  } else {
    const shopSession = getShopSession(req);
    if (shopSession) {
      clientMeta = {
        role: "shop",
        shopId: shopSession.shop.id,
        pv: shopSession.shop.passwordVersion || 1
      };
    } else {
      const admin = getAdminSession(req);
      if (!admin) return res.status(401).json({ error: "Authentication required." });
      clientMeta = { role: "admin", shopId: null, pv: null };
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
  res.write(`data: ${JSON.stringify({ type: "connected", state: initialState })}\n\n`);

  if (clientMeta.role === "shop") {
    const activeStream = activeLiveVoices.get(clientMeta.shopId);
    if (activeStream) {
      res.write(
        `data: ${JSON.stringify({
          type: "live_voice_start",
          shopId: clientMeta.shopId,
          streamId: activeStream.streamId,
          sampleRate: activeStream.sampleRate,
          startedAt: activeStream.startedAt
        })}\n\n`
      );
    }
    broadcastAdminPresence();
  }

  const heartbeat = setInterval(() => {
    try {
      res.write(`: ping ${Date.now()}\n\n`);
    } catch {
      clearInterval(heartbeat);
      sseClients.delete(res);
    }
  }, 25000);

  req.on("close", () => {
    clearInterval(heartbeat);
    const meta = sseClients.get(res);
    sseClients.delete(res);
    if (meta?.role === "shop") {
      broadcastAdminPresence();
    }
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
    uiVoice: null,
    blocked: false,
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

  let nextVoice = target.uiVoice || null;
  if (req.body?.uiVoice !== undefined) {
    if (req.body.uiVoice === null) {
      nextVoice = null;
    } else {
      const normalized = normalizeStoredVoice(req.body.uiVoice);
      if (!normalized) {
        return res.status(400).json({
          error: "Invalid or oversized audio recording (max 4 MB audio supported)."
        });
      }
      nextVoice = normalized;
    }
  }

  const next = {
    ...target,
    passwordHash,
    passwordEnc,
    passwordVersion,
    uiMessage: req.body?.uiMessage !== undefined ? String(req.body.uiMessage) : target.uiMessage,
    uiVoice: nextVoice,
    blocked: req.body?.blocked !== undefined ? Boolean(req.body.blocked) : target.blocked,
    blockedReason:
      req.body?.blockedReason !== undefined ? String(req.body.blockedReason) : target.blockedReason
  };
  db.shops[idx] = next;

  const actions = [];
  if (oneTimePassword) actions.push(`Regenerated password for ${next.shopName}`);
  if (req.body?.blocked !== undefined) {
    actions.push(next.blocked ? `Blocked UI for ${next.shopName}` : `Unblocked UI for ${next.shopName}`);
  }
  if (req.body?.uiMessage !== undefined) {
    actions.push(
      next.uiMessage
        ? `Sent UI message to ${next.shopName}: "${next.uiMessage}"`
        : `Cleared UI message for ${next.shopName}`
    );
  }
  if (req.body?.uiVoice !== undefined) {
    actions.push(
      next.uiVoice
        ? `Sent voice message to ${next.shopName} (${next.uiVoice.durationSec}s)`
        : `Cleared voice message for ${next.shopName}`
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

app.get("/api/shops/:id/voice", requireAuthenticated, (req, res) => {
  const shopId = decodeURIComponent(req.params.id);
  if (req.auth.role === "shop" && req.auth.shop.id !== shopId) {
    return res.status(403).json({ error: "Access denied." });
  }
  const target = (db.shops || []).find((s) => s.id === shopId);
  if (!target || !target.uiVoice?.audioData) {
    return res.status(404).json({ error: "No voice message found." });
  }
  const parsed = parseVoiceDataUrl(target.uiVoice.audioData);
  if (!parsed) {
    return res.status(404).json({ error: "Voice recording unavailable." });
  }

  const total = parsed.buffer.length;
  res.setHeader("Content-Type", parsed.mimeType);
  res.setHeader("Accept-Ranges", "bytes");
  res.setHeader("Cache-Control", "private, max-age=3600");

  const rangeHeader = req.headers.range;
  if (rangeHeader) {
    const match = rangeHeader.match(/bytes=(\d*)-(\d*)/);
    if (match) {
      const start = match[1] ? parseInt(match[1], 10) : 0;
      const end = match[2] ? Math.min(total - 1, parseInt(match[2], 10)) : total - 1;
      if (start >= 0 && start <= end && start < total) {
        res.status(206);
        res.setHeader("Content-Range", `bytes ${start}-${end}/${total}`);
        res.setHeader("Content-Length", end - start + 1);
        return res.send(parsed.buffer.subarray(start, end + 1));
      }
    }
  }

  res.setHeader("Content-Length", total);
  return res.send(parsed.buffer);
});

app.post("/api/shops/:id/live-voice/start", requireAdmin, (req, res) => {
  const shopId = decodeURIComponent(req.params.id);
  const target = (db.shops || []).find((s) => s.id === shopId);
  if (!target) {
    return res.status(404).json({ error: "Shop not found" });
  }

  const info = startLiveVoiceStream(shopId, { sampleRate: 16000 });
  res.json({
    ok: true,
    streamId: info.streamId,
    sampleRate: info.sampleRate,
    online: info.online
  });
});

app.post("/api/shops/:id/live-voice/chunk", requireAdmin, (req, res) => {
  const shopId = decodeURIComponent(req.params.id);
  const session = activeLiveVoices.get(shopId);
  if (!session) {
    return res.status(409).json({ error: "Live voice stream is not active." });
  }

  const streamId = String(req.body?.streamId || "");
  if (streamId && streamId !== session.streamId) {
    return res.status(409).json({ error: "Stale live voice stream." });
  }

  const pcmBase64 = typeof req.body?.pcmBase64 === "string" ? req.body.pcmBase64 : "";
  if (!pcmBase64 || pcmBase64.length > 262144) {
    return res.status(400).json({ error: "Invalid audio chunk." });
  }

  const rawBuf = Buffer.from(pcmBase64, "base64");
  const delivered = pushLiveAudioFrame(
    shopId,
    rawBuf,
    pcmBase64,
    Math.max(0, Math.min(1, Number(req.body?.level) || 0)),
    Number(req.body?.seq) || 0
  );

  res.json({ ok: true, delivered });
});

app.post("/api/shops/:id/live-voice/stop", requireAdmin, (req, res) => {
  const shopId = decodeURIComponent(req.params.id);
  stopLiveVoiceSession(shopId, "stopped");
  res.json({ ok: true });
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
  stopLiveVoiceSession(shopId, "revoked");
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
  db.brand = {
    ...db.brand,
    name: String(nextBrand?.name || "Folio").trim() || "Folio",
    icon: nextBrand?.icon || "inventory_2",
    logoImage: nextBrand?.logoImage ?? db.brand.logoImage ?? "",
    tagline: nextBrand?.tagline ?? db.brand.tagline ?? "Product Catalog & Billing"
  };
  commitAndBroadcast(req.auth.role, `Updated brand to "${db.brand.name}"`);
  res.json({ ok: true, brand: db.brand });
});

app.put("/api/gst", requireWriteAccess, (req, res) => {
  const nextGst = req.body?.gstSettings || req.body;
  const parsedRate = parseFloat(nextGst?.gstRate);
  db.gstSettings = {
    gstNumber: String(nextGst?.gstNumber || "").trim().toUpperCase(),
    gstRate: Number.isFinite(parsedRate) && parsedRate >= 0 && parsedRate <= 100 ? parsedRate : 8
  };
  commitAndBroadcast(req.auth.role, `Updated GST settings (${db.gstSettings.gstRate}%)`);
  res.json({ ok: true, gstSettings: db.gstSettings });
});

// Products CRUD (Authenticated + unblocked shop or admin)
app.get("/api/products", requireAuthenticated, (req, res) => {
  res.json(db.products);
});

app.post("/api/products", requireWriteAccess, (req, res) => {
  const entry = req.body?.product || req.body;
  if (!entry?.name) {
    return res.status(400).json({ error: "Product name is required" });
  }
  const newProduct = {
    id: entry.id || Date.now(),
    name: String(entry.name).trim(),
    category: entry.category || "Ceramics",
    sku: entry.sku || `FOL-NEW-${String(db.products.length + 1).padStart(3, "0")}`,
    variants: Number(entry.variants) || 1,
    cost: Number(entry.cost) || 0,
    retail: Number(entry.retail) || 0,
    stock: Math.max(0, Number(entry.stock) || 0),
    status: entry.status || "Active",
    image: entry.image || ""
  };
  db.products = [newProduct, ...db.products];
  commitAndBroadcast(req.auth.role, `Added product "${newProduct.name}" (${newProduct.sku})`);
  res.status(201).json({ ok: true, product: newProduct });
});

app.put("/api/products/:id", requireWriteAccess, (req, res) => {
  const id = Number(req.params.id);
  const entry = req.body?.product || req.body;
  const idx = db.products.findIndex((p) => Number(p.id) === id);
  if (idx === -1) return res.status(404).json({ error: "Product not found" });
  const updated = { ...db.products[idx], ...entry, id: db.products[idx].id };
  db.products[idx] = updated;
  commitAndBroadcast(req.auth.role, `Updated product "${updated.name}"`);
  res.json({ ok: true, product: updated });
});

app.patch("/api/products/:id/stock", requireWriteAccess, (req, res) => {
  const id = Number(req.params.id);
  const delta = Number(req.body?.delta || 0);
  const exactStock = req.body?.stock;
  const idx = db.products.findIndex((p) => Number(p.id) === id);
  if (idx === -1) return res.status(404).json({ error: "Product not found" });
  const threshold = Number(db.uiConfig?.storefront?.lowStockThreshold ?? 10);
  const target = db.products[idx];
  const nextStock =
    exactStock !== undefined ? Math.max(0, Number(exactStock) || 0) : Math.max(0, target.stock + delta);
  const nextStatus = computeStockStatus(target.status, nextStock, threshold);
  db.products[idx] = { ...target, stock: nextStock, status: nextStatus };
  commitAndBroadcast(req.auth.role, `Adjusted "${target.name}" stock to ${nextStock}`);
  res.json({ ok: true, product: db.products[idx] });
});

app.patch("/api/products/:id/price", requireWriteAccess, (req, res) => {
  const id = Number(req.params.id);
  const idx = db.products.findIndex((p) => Number(p.id) === id);
  if (idx === -1) return res.status(404).json({ error: "Product not found" });
  const target = db.products[idx];
  const cost = req.body?.cost !== undefined ? Math.max(0, Number(req.body.cost) || 0) : target.cost;
  const retail =
    req.body?.retail !== undefined ? Math.max(0, Number(req.body.retail) || 0) : target.retail;
  db.products[idx] = { ...target, cost, retail };
  commitAndBroadcast(req.auth.role, `Updated pricing for "${target.name}"`);
  res.json({ ok: true, product: db.products[idx] });
});

app.post("/api/products/bulk-price", requireWriteAccess, (req, res) => {
  const category = req.body?.category || "All";
  const pctChange = Number(req.body?.pctChange || 0);
  const factor = 1 + pctChange / 100;
  db.products = db.products.map((p) => {
    if (category !== "All" && p.category !== category) return p;
    const nextRetail = Math.max(0, Math.round(p.retail * factor * 100) / 100);
    return { ...p, retail: nextRetail };
  });
  commitAndBroadcast(
    req.auth.role,
    `Applied ${pctChange > 0 ? `+${pctChange}` : pctChange}% price change to ${category}`
  );
  res.json({ ok: true });
});

app.delete("/api/products/:id", requireWriteAccess, (req, res) => {
  const id = Number(req.params.id);
  const target = db.products.find((p) => Number(p.id) === id);
  if (!target) return res.status(404).json({ error: "Product not found" });
  db.products = db.products.filter((p) => Number(p.id) !== id);
  commitAndBroadcast(req.auth.role, `Deleted product "${target.name}"`);
  res.json({ ok: true });
});

// Draft & Invoices (Authenticated + unblocked shop or admin)
app.put("/api/draft", requireWriteAccess, (req, res) => {
  const items = Array.isArray(req.body?.items) ? req.body.items : [];
  db.draftItems = items;
  commitAndBroadcast(req.auth.role, null);
  res.json({ ok: true, draftItems: db.draftItems });
});

app.get("/api/invoices", requireAuthenticated, (req, res) => {
  res.json(db.invoices);
});

app.post("/api/invoices", requireWriteAccess, (req, res) => {
  const { customer, phone, discountPct = 0, paymentMethod = "Cash", items } = req.body || {};
  const invoiceItems = Array.isArray(items) ? items : db.draftItems;
  const nums = db.invoices
    .map((inv) => {
      const match = String(inv.id).match(/(\d+)$/);
      return match ? parseInt(match[1], 10) : 0;
    })
    .filter((n) => !Number.isNaN(n));
  const maxNum = nums.length > 0 ? Math.max(...nums) : 41;
  const newId = `INV-2026-${String(maxNum + 1).padStart(3, "0")}`;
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

  db.invoices = [newInvoice, ...db.invoices];
  const threshold = Number(db.uiConfig?.storefront?.lowStockThreshold ?? 10);
  db.products = db.products.map((p) => {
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

  commitAndBroadcast(req.auth.role, `Generated invoice ${newId} for ${newInvoice.customer}`);
  res.status(201).json({ ok: true, invoice: newInvoice });
});

app.put("/api/invoices/:id", requireWriteAccess, (req, res) => {
  const invoiceId = req.params.id;
  const idx = db.invoices.findIndex((inv) => inv.id === invoiceId);
  if (idx === -1) return res.status(404).json({ error: "Invoice not found" });
  const now = new Date();
  const editedTime = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: true });
  const { customer, phone, discountPct, paymentMethod, items, status } = req.body || {};
  db.invoices[idx] = {
    ...db.invoices[idx],
    customer: customer ?? db.invoices[idx].customer,
    phone: phone ?? db.invoices[idx].phone,
    discountPct: discountPct ?? db.invoices[idx].discountPct ?? 0,
    paymentMethod: paymentMethod ?? db.invoices[idx].paymentMethod ?? "Cash",
    status: status ?? db.invoices[idx].status,
    items: Array.isArray(items) ? items.map((i) => ({ ...i })) : db.invoices[idx].items,
    editedAt: now.getTime(),
    editedTime
  };
  commitAndBroadcast(req.auth.role, `Updated invoice ${invoiceId}`);
  res.json({ ok: true, invoice: db.invoices[idx] });
});

app.patch("/api/invoices/:id/status", requireWriteAccess, (req, res) => {
  const invoiceId = req.params.id;
  const idx = db.invoices.findIndex((inv) => inv.id === invoiceId);
  if (idx === -1) return res.status(404).json({ error: "Invoice not found" });
  const current = db.invoices[idx];
  const nextStatus = req.body?.status || (current.status === "Paid" ? "Pending" : "Paid");
  db.invoices[idx] = { ...current, status: nextStatus };
  commitAndBroadcast(req.auth.role, `Marked invoice ${invoiceId} as ${nextStatus}`);
  res.json({ ok: true, invoice: db.invoices[idx] });
});

app.delete("/api/invoices/:id", requireWriteAccess, (req, res) => {
  const invoiceId = req.params.id;
  const exists = db.invoices.some((inv) => inv.id === invoiceId);
  if (!exists) return res.status(404).json({ error: "Invoice not found" });
  db.invoices = db.invoices.filter((inv) => inv.id !== invoiceId);
  commitAndBroadcast(req.auth.role, `Deleted invoice ${invoiceId}`);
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
  const data = req.body?.data || req.body;
  if (Array.isArray(data?.products)) db.products = data.products;
  if (Array.isArray(data?.invoices)) db.invoices = data.invoices;
  if (data?.brand && typeof data.brand === "object") db.brand = { ...DEFAULT_BRAND, ...data.brand };
  if (data?.gstSettings && typeof data.gstSettings === "object") {
    db.gstSettings = { ...DEFAULT_GST, ...data.gstSettings };
  }
  commitAndBroadcast(req.auth.role, "Restored data from JSON backup");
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
  app.use(express.static(DIST_DIR));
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

const httpServer = http.createServer(app);
const wssVoice = new WebSocketServer({ noServer: true });

const wsPingTimer = setInterval(() => {
  wssVoice.clients.forEach((ws) => {
    if (ws.isAlive === false) {
      ws.terminate();
      return;
    }
    ws.isAlive = false;
    try {
      ws.ping();
    } catch {
    }
  });
}, 20000);
wsPingTimer.unref();

httpServer.on("upgrade", (req, socket, head) => {
  let reqUrl;
  try {
    reqUrl = new URL(req.url || "/", "http://localhost");
  } catch {
    socket.destroy();
    return;
  }

  if (reqUrl.pathname !== "/api/ws-voice") {
    socket.destroy();
    return;
  }

  const scope = reqUrl.searchParams.get("scope") || "shop";

  if (scope === "admin") {
    const admin = getAdminSession(req);
    const shopId = reqUrl.searchParams.get("shopId") || "";
    const target = (db.shops || []).find((s) => s.id === shopId);
    if (!admin || !target) {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }

    wssVoice.handleUpgrade(req, socket, head, (ws) => {
      ws.isAlive = true;
      ws.on("pong", () => {
        ws.isAlive = true;
      });

      const info = startLiveVoiceStream(shopId, { wsAdmin: ws, sampleRate: 16000 });
      ws.send(
        JSON.stringify({
          type: "live_ready",
          streamId: info.streamId,
          sampleRate: info.sampleRate,
          online: info.online
        })
      );

      ws.on("message", (data, isBinary) => {
        if (isBinary) {
          const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
          if (buf.length > 0 && buf.length <= 262144) {
            pushLiveAudioFrame(shopId, buf);
          }
        } else {
          try {
            const parsed = JSON.parse(String(data));
            const cur = activeLiveVoices.get(shopId);
            if (parsed?.type === "ping" && cur) {
              cur.lastChunkAt = Date.now();
            } else if (parsed?.type === "stop") {
              stopLiveVoiceSession(shopId, "stopped");
            }
          } catch {
          }
        }
      });

      ws.on("close", () => {
        const cur = activeLiveVoices.get(shopId);
        if (cur?.wsAdmin === ws) {
          stopLiveVoiceSession(shopId, "admin_disconnected");
        }
      });

      ws.on("error", () => {
        const cur = activeLiveVoices.get(shopId);
        if (cur?.wsAdmin === ws) {
          stopLiveVoiceSession(shopId, "admin_error");
        }
      });
    });
    return;
  }

  const shopSession = getShopSession(req);
  if (!shopSession) {
    socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
    socket.destroy();
    return;
  }

  const shopId = shopSession.shop.id;
  wssVoice.handleUpgrade(req, socket, head, (ws) => {
    ws.isAlive = true;
    ws.on("pong", () => {
      ws.isAlive = true;
    });

    if (!shopVoiceSockets.has(shopId)) {
      shopVoiceSockets.set(shopId, new Set());
    }
    shopVoiceSockets.get(shopId).add(ws);
    broadcastAdminPresence();

    const activeStream = activeLiveVoices.get(shopId);
    if (activeStream) {
      ws.send(
        JSON.stringify({
          type: "live_voice_start",
          shopId,
          streamId: activeStream.streamId,
          sampleRate: activeStream.sampleRate,
          startedAt: activeStream.startedAt
        })
      );
    }

    ws.on("close", () => {
      const set = shopVoiceSockets.get(shopId);
      if (set) {
        set.delete(ws);
        if (set.size === 0) shopVoiceSockets.delete(shopId);
      }
      broadcastAdminPresence();
    });

    ws.on("error", () => {
      const set = shopVoiceSockets.get(shopId);
      if (set) {
        set.delete(ws);
        if (set.size === 0) shopVoiceSockets.delete(shopId);
      }
      broadcastAdminPresence();
    });
  });
});

initDatabase()
  .then(() => {
    httpServer.listen(PORT, "0.0.0.0", () => {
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

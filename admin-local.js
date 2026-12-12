import "dotenv/config";
import { execFileSync } from "child_process";
import crypto from "crypto";
import express from "express";
import fs from "fs";
import http from "http";
import https from "https";
import path from "path";
import { fileURLToPath } from "url";
import { WebSocket, WebSocketServer } from "ws";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const IS_CLOUD = Boolean(process.env.PORT);
const ADMIN_PORT = Number(process.env.PORT || process.env.ADMIN_PORT || 4000);
const BIND_HOST = process.env.ADMIN_BIND_HOST || (IS_CLOUD ? "0.0.0.0" : "127.0.0.1");
const TARGET_BACKEND_URL = String(process.env.TARGET_BACKEND_URL || "http://127.0.0.1:3001").replace(
  /\/+$/,
  ""
);
const ADMIN_API_KEY = String(process.env.ADMIN_API_KEY || "").trim();
const ADMIN_PASSWORD_RAW = String(process.env.ADMIN_PASSWORD || "").trim();
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");
const DIST_ADMIN_DIR = path.join(__dirname, "dist-admin");
const LOCAL_COOKIE_NAME = "folio_local_admin";
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 5;
const LOCK_WINDOW_MS = 15 * 60 * 1000;

if (!ADMIN_PASSWORD_RAW) {
  console.error("ERROR: ADMIN_PASSWORD is not set in environment.");
  process.exit(1);
}
if (!ADMIN_API_KEY) {
  console.error("ERROR: ADMIN_API_KEY is not set in environment.");
  process.exit(1);
}

if (!fs.existsSync(path.join(DIST_ADMIN_DIR, "index.html"))) {
  console.log("Building private admin UI bundle into dist-admin/ ...");
  execFileSync(
    process.execPath,
    [path.join(__dirname, "node_modules", "vite", "bin", "vite.js"), "build", "--outDir", "dist-admin"],
    { cwd: __dirname, stdio: "inherit", env: { ...process.env, VITE_PUBLIC_ONLY: "false" } }
  );
}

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

function signToken(payload) {
  const body = Buffer.from(
    JSON.stringify({ ...payload, exp: Date.now() + SESSION_TTL_MS })
  ).toString("base64url");
  const sig = crypto.createHmac("sha256", SESSION_SECRET).update(body).digest("base64url");
  return `${body}.${sig}`;
}

function verifyToken(token) {
  if (!token || !token.includes(".")) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = crypto.createHmac("sha256", SESSION_SECRET).update(body).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    return parsed?.exp && Date.now() < parsed.exp ? parsed : null;
  } catch {
    return null;
  }
}

function verifyAdminPassword(candidate) {
  if (!candidate) return false;
  const a = Buffer.from(crypto.createHash("sha256").update(String(candidate)).digest());
  const b = Buffer.from(crypto.createHash("sha256").update(ADMIN_PASSWORD_RAW).digest());
  return crypto.timingSafeEqual(a, b);
}

function isHttpsRequest(req) {
  return Boolean(req.secure || req.headers["x-forwarded-proto"] === "https");
}

function isLocalAuthenticated(req) {
  const cookies = parseCookies(req);
  const parsed = verifyToken(cookies[LOCAL_COOKIE_NAME]);
  return Boolean(parsed && parsed.role === "local-admin");
}

// Brute-force rate limiter for admin login
const failedAttempts = new Map();

setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of failedAttempts.entries()) {
    if (now - entry.firstAt > LOCK_WINDOW_MS && (!entry.lockedUntil || now > entry.lockedUntil)) {
      failedAttempts.delete(key);
    }
  }
}, 5 * 60 * 1000).unref();

function checkRateLimit(ip) {
  const now = Date.now();
  const entry = failedAttempts.get(ip);
  if (!entry) return { allowed: true };
  if (entry.lockedUntil && now < entry.lockedUntil) {
    return { allowed: false, retrySeconds: Math.ceil((entry.lockedUntil - now) / 1000) };
  }
  if (now - entry.firstAt > LOCK_WINDOW_MS) {
    failedAttempts.delete(ip);
    return { allowed: true };
  }
  return { allowed: true };
}

function recordFailedAttempt(ip) {
  const now = Date.now();
  const prev = failedAttempts.get(ip);
  if (!prev || now - prev.firstAt > LOCK_WINDOW_MS) {
    failedAttempts.set(ip, { count: 1, firstAt: now, lockedUntil: null });
    return;
  }
  const count = prev.count + 1;
  const lockedUntil = count >= MAX_FAILED_ATTEMPTS ? now + LOCK_WINDOW_MS : null;
  failedAttempts.set(ip, { count, firstAt: prev.firstAt, lockedUntil });
}

const app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");

// Security headers & block search engine indexing
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(self), geolocation=()");
  res.setHeader("X-Robots-Tag", "noindex, nofollow, noarchive");
  next();
});

app.get("/api/health", (req, res) => {
  res.json({ ok: true });
});

app.get("/api/admin/session", (req, res) => {
  const authenticated = isLocalAuthenticated(req);
  res.json({
    authenticated,
    storefrontUrl: authenticated ? TARGET_BACKEND_URL : null
  });
});

app.post("/api/admin/login", express.json(), (req, res) => {
  const ip = req.ip || req.socket?.remoteAddress || "unknown";
  const rate = checkRateLimit(ip);
  if (!rate.allowed) {
    res.setHeader("Retry-After", String(rate.retrySeconds));
    return res.status(429).json({
      error: `Too many failed attempts. Try again in ${Math.ceil(rate.retrySeconds / 60)} minute(s).`
    });
  }

  const pw = String(req.body?.password || "");
  if (!verifyAdminPassword(pw)) {
    recordFailedAttempt(ip);
    return res.status(401).json({ error: "Invalid admin password." });
  }

  failedAttempts.delete(ip);
  const token = signToken({ role: "local-admin" });
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  const cookieParts = [
    `${LOCAL_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAge}`
  ];
  if (isHttpsRequest(req)) cookieParts.push("Secure");
  res.setHeader("Set-Cookie", cookieParts.join("; "));
  res.json({ ok: true, authenticated: true, storefrontUrl: TARGET_BACKEND_URL });
});

app.post("/api/admin/logout", (req, res) => {
  const cookieParts = [`${LOCAL_COOKIE_NAME}=`, "Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=0"];
  if (isHttpsRequest(req)) cookieParts.push("Secure");
  res.setHeader("Set-Cookie", cookieParts.join("; "));
  res.json({ ok: true });
});

// Proxy all other /api/* requests to TARGET_BACKEND_URL with secret x-admin-key header
app.use("/api", (req, res) => {
  if (!isLocalAuthenticated(req)) {
    return res.status(401).json({ error: "Admin authentication required." });
  }

  const targetUrl = new URL(req.originalUrl, TARGET_BACKEND_URL);
  const isHttps = targetUrl.protocol === "https:";
  const transport = isHttps ? https : http;

  const headers = { ...req.headers };
  delete headers.host;
  delete headers.cookie;
  delete headers.origin;
  delete headers.referer;
  headers["x-admin-key"] = ADMIN_API_KEY;

  const proxyReq = transport.request(
    targetUrl,
    {
      method: req.method,
      headers
    },
    (proxyRes) => {
      res.status(proxyRes.statusCode || 500);
      for (const [key, val] of Object.entries(proxyRes.headers)) {
        if (key.toLowerCase() === "set-cookie") continue;
        if (val !== undefined) res.setHeader(key, val);
      }
      res.flushHeaders?.();
      proxyRes.pipe(res);
    }
  );

  proxyReq.setTimeout(0);
  proxyReq.on("error", (err) => {
    if (!res.headersSent) {
      res.status(502).json({ error: `Target backend unreachable: ${err.message}` });
    }
  });

  req.pipe(proxyReq);
});

app.get("/favicon.svg", (req, res) => {
  const adminIcon = path.join(DIST_ADMIN_DIR, "favicon-admin.svg");
  if (fs.existsSync(adminIcon)) {
    return res.sendFile(adminIcon);
  }
  res.sendFile(path.join(DIST_ADMIN_DIR, "favicon.svg"));
});

app.get("/", (req, res) => {
  res.redirect("/admin");
});

app.use(express.static(DIST_ADMIN_DIR));
app.get("*", (req, res) => {
  res.sendFile(path.join(DIST_ADMIN_DIR, "index.html"));
});

const server = http.createServer(app);
const adminWss = new WebSocketServer({ noServer: true });

server.on("upgrade", (req, socket, head) => {
  let reqUrl;
  try {
    reqUrl = new URL(req.url || "/", "http://localhost");
  } catch {
    socket.destroy();
    return;
  }

  if (reqUrl.pathname !== "/api/ws-voice" || !isLocalAuthenticated(req)) {
    socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
    socket.destroy();
    return;
  }

  const upstreamUrl = new URL(reqUrl.pathname + reqUrl.search, TARGET_BACKEND_URL);
  upstreamUrl.protocol = upstreamUrl.protocol === "https:" ? "wss:" : "ws:";

  adminWss.handleUpgrade(req, socket, head, (clientWs) => {
    const pendingFrames = [];
    let closed = false;

    const upstreamWs = new WebSocket(upstreamUrl.toString(), {
      headers: {
        "x-admin-key": ADMIN_API_KEY
      }
    });

    upstreamWs.on("open", () => {
      while (pendingFrames.length > 0 && upstreamWs.readyState === WebSocket.OPEN) {
        const frame = pendingFrames.shift();
        upstreamWs.send(frame.data, { binary: frame.isBinary });
      }
    });

    upstreamWs.on("message", (data, isBinary) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(data, { binary: isBinary });
      }
    });

    clientWs.on("message", (data, isBinary) => {
      if (upstreamWs.readyState === WebSocket.OPEN) {
        upstreamWs.send(data, { binary: isBinary });
      } else if (upstreamWs.readyState === WebSocket.CONNECTING) {
        pendingFrames.push({ data, isBinary });
      }
    });

    const closeBoth = () => {
      if (closed) return;
      closed = true;
      try {
        if (upstreamWs.readyState === WebSocket.OPEN || upstreamWs.readyState === WebSocket.CONNECTING) {
          upstreamWs.close();
        }
      } catch {
      }
      try {
        if (clientWs.readyState === WebSocket.OPEN || clientWs.readyState === WebSocket.CONNECTING) {
          clientWs.close();
        }
      } catch {
      }
    };

    upstreamWs.on("close", closeBoth);
    upstreamWs.on("error", closeBoth);
    clientWs.on("close", closeBoth);
    clientWs.on("error", closeBoth);
  });
});

server.listen(ADMIN_PORT, BIND_HOST, () => {
  console.log(`Admin Control Server listening on http://${BIND_HOST}:${ADMIN_PORT}/admin`);
  console.log(`Connected Target Backend: ${TARGET_BACKEND_URL}`);
});

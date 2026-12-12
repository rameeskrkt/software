const { app, BrowserWindow, Menu, shell } = require("electron");
const fs = require("fs");
const http = require("http");
const https = require("https");
const path = require("path");

const TARGET_BACKEND_URL = String(
  process.env.FOLIO_BACKEND_URL || "https://software-p8s6.onrender.com"
).replace(/\/+$/, "");
const DEBUG_LOG = process.env.FOLIO_DEBUG_LOG || "";

function dbg(msg) {
  if (!DEBUG_LOG) return;
  try {
    fs.appendFileSync(DEBUG_LOG, `${new Date().toISOString()} ${msg}\n`);
  } catch {
  }
}

process.on("uncaughtException", (err) => {
  dbg(`UNCAUGHT: ${err?.stack || err}`);
});

const APP_DIST_DIR = path.join(__dirname, "app-dist");
const ICON_PATH = path.join(__dirname, "assets", "icon.png");
const PREFERRED_PORTS = [47832, 47833, 47834, 47835, 47836];

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff"
};

let mainWindow = null;
let localServer = null;

function rewriteSetCookieForLocalhost(rawCookies) {
  if (!rawCookies) return undefined;
  const list = Array.isArray(rawCookies) ? rawCookies : [rawCookies];
  return list.map((cookieStr) =>
    String(cookieStr)
      .replace(/;\s*Secure/gi, "")
      .replace(/;\s*Domain=[^;]*/gi, "")
      .replace(/;\s*SameSite=None/gi, "; SameSite=Lax")
  );
}

function proxyApiRequest(req, res) {
  let targetUrl;
  try {
    targetUrl = new URL(req.url, TARGET_BACKEND_URL);
  } catch {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Invalid request URL" }));
    return;
  }

  const isHttps = targetUrl.protocol === "https:";
  const transport = isHttps ? https : http;
  const isSse = targetUrl.pathname.startsWith("/api/events");

  const forwardHeaders = { ...req.headers };
  forwardHeaders.host = targetUrl.host;
  delete forwardHeaders["origin"];
  forwardHeaders.origin = TARGET_BACKEND_URL;

  const upstream = transport.request(
    targetUrl,
    {
      method: req.method,
      headers: forwardHeaders,
      timeout: isSse ? 0 : 12000
    },
    (upstreamRes) => {
      const headers = { ...upstreamRes.headers };
      if (headers["set-cookie"]) {
        headers["set-cookie"] = rewriteSetCookieForLocalhost(headers["set-cookie"]);
      }
      res.writeHead(upstreamRes.statusCode || 502, headers);
      upstreamRes.pipe(res);
    }
  );

  upstream.on("timeout", () => {
    upstream.destroy(new Error("Upstream request timed out"));
  });

  upstream.on("error", () => {
    if (!res.headersSent) {
      res.writeHead(503, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          error: "Backend unreachable (offline mode active)."
        })
      );
    } else {
      try {
        res.end();
      } catch {
      }
    }
  });

  req.pipe(upstream);
}

function serveStaticAsset(req, res) {
  const reqUrl = new URL(req.url, "http://127.0.0.1");
  let cleanPath = decodeURIComponent(reqUrl.pathname || "/");

  if (
    cleanPath === "/admin" ||
    cleanPath.startsWith("/admin/") ||
    cleanPath === "/backend" ||
    cleanPath.startsWith("/backend/")
  ) {
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not found");
    return;
  }

  if (cleanPath === "/") cleanPath = "/index.html";
  const resolved = path.normalize(path.join(APP_DIST_DIR, cleanPath));
  if (!resolved.startsWith(APP_DIST_DIR)) {
    res.writeHead(403, { "Content-Type": "text/plain" });
    res.end("Forbidden");
    return;
  }

  let filePath = resolved;
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(APP_DIST_DIR, "index.html");
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || "application/octet-stream";
  res.writeHead(200, { "Content-Type": contentType });
  fs.createReadStream(filePath).pipe(res);
}

function startLocalAppServer() {
  const server = http.createServer((req, res) => {
    if ((req.url || "").startsWith("/api")) {
      proxyApiRequest(req, res);
      return;
    }
    serveStaticAsset(req, res);
  });

  return new Promise((resolve, reject) => {
    let idx = 0;
    const tryListen = () => {
      const port = PREFERRED_PORTS[idx];
      if (!port) {
        server.listen(0, "127.0.0.1", () => resolve(server));
        return;
      }
      server.once("error", onError);
      server.once("listening", () => {
        server.removeListener("error", onError);
        resolve(server);
      });
      server.listen(port, "127.0.0.1");
    };
    const onError = (err) => {
      if (err.code === "EADDRINUSE") {
        idx += 1;
        tryListen();
      } else {
        reject(err);
      }
    };
    tryListen();
  });
}

function createWindow(port) {
  Menu.setApplicationMenu(null);

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    title: "Folio POS",
    icon: fs.existsSync(ICON_PATH) ? ICON_PATH : undefined,
    autoHideMenuBar: true,
    backgroundColor: "#FAF8F5",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (!url || url === "about:blank") {
      return {
        action: "allow",
        overrideBrowserWindowOptions: {
          autoHideMenuBar: true,
          backgroundColor: "#FFFFFF"
        }
      };
    }
    if (url.startsWith("https://") || url.startsWith("http://")) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: "deny" };
  });

  mainWindow.loadURL(`http://127.0.0.1:${port}/`);
}

const gotLock = app.requestSingleInstanceLock();
dbg(`boot gotLock=${gotLock}`);
if (!gotLock) {
  app.quit();
} else {
  app.setAppUserModelId("com.folio.pos.desktop");

  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady()
    .then(async () => {
      dbg("app.whenReady");
      localServer = await startLocalAppServer();
      const { port } = localServer.address();
      dbg(`localServer listening on ${port}`);
      createWindow(port);
      dbg("createWindow called");
    })
    .catch((err) => {
      dbg(`whenReady error: ${err?.stack || err}`);
    });

  app.on("window-all-closed", () => {
    if (localServer) {
      try {
        localServer.close();
      } catch {
      }
    }
    if (process.platform !== "darwin") {
      app.quit();
    }
  });
}

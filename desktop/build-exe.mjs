import { execFileSync } from "child_process";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const DESKTOP_DIR = __dirname;
const DIST_DIR = path.join(ROOT_DIR, "dist");
const APP_DIST_DIR = path.join(DESKTOP_DIR, "app-dist");
const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";

console.log("1. Building public frontend bundle (VITE_PUBLIC_ONLY=true)...");
execFileSync(npmCmd, ["run", "build:public"], {
  cwd: ROOT_DIR,
  stdio: "inherit",
  shell: process.platform === "win32"
});

console.log("2. Syncing built frontend into desktop/app-dist/...");
fs.rmSync(APP_DIST_DIR, { recursive: true, force: true });
fs.cpSync(DIST_DIR, APP_DIST_DIR, { recursive: true });

if (!fs.existsSync(path.join(DESKTOP_DIR, "node_modules"))) {
  console.log("3. Installing Electron desktop builder dependencies...");
  execFileSync(npmCmd, ["install"], {
    cwd: DESKTOP_DIR,
    stdio: "inherit",
    shell: process.platform === "win32"
  });
}

const electronExe = path.join(DESKTOP_DIR, "node_modules", "electron", "dist", "electron.exe");
if (!fs.existsSync(electronExe)) {
  console.log("3b. Downloading Electron runtime binary...");
  execFileSync(process.execPath, [path.join(DESKTOP_DIR, "node_modules", "electron", "install.js")], {
    cwd: DESKTOP_DIR,
    stdio: "inherit"
  });
}

console.log("4. Packaging Windows .exe installer & portable .exe...");
execFileSync(npmCmd, ["run", "dist"], {
  cwd: DESKTOP_DIR,
  stdio: "inherit",
  shell: process.platform === "win32"
});

console.log("\nDone! Output files in dist-electron/:");
const outDir = path.join(ROOT_DIR, "dist-electron");
if (fs.existsSync(outDir)) {
  for (const name of fs.readdirSync(outDir)) {
    if (name.endsWith(".exe")) {
      const stats = fs.statSync(path.join(outDir, name));
      console.log(` - ${name} (${(stats.size / (1024 * 1024)).toFixed(1)} MB)`);
    }
  }
}

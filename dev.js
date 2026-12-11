import { spawn } from "child_process";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendPort = process.env.PORT || "3000";
const backendPort = process.env.BACKEND_PORT || "3001";

const serverProc = spawn(process.execPath, [path.join(__dirname, "server.js")], {
  cwd: __dirname,
  stdio: "inherit",
  env: { ...process.env, BACKEND_PORT: backendPort }
});

const viteEntry = path.join(__dirname, "node_modules", "vite", "bin", "vite.js");
const viteArgs = [viteEntry, `--port=${frontendPort}`, "--host=0.0.0.0"];
if (process.env.VITE_BYPASS_LOCK === "true") {
  viteArgs.push("--bypass-lock");
}

const viteProc = spawn(process.execPath, viteArgs, {
  cwd: __dirname,
  stdio: "inherit",
  env: { ...process.env, BACKEND_PORT: backendPort }
});

function shutdown(code = 0) {
  if (!serverProc.killed) serverProc.kill();
  if (!viteProc.killed) viteProc.kill();
  process.exit(code);
}

serverProc.on("exit", (code) => {
  if (code && code !== 0) shutdown(code);
});

viteProc.on("exit", (code) => {
  shutdown(code || 0);
});

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

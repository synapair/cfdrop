import { spawn } from "node:child_process";

const webPort = process.env.CFDROP_WEB_PORT || process.env.CF_DROP_WEB_PORT || "4173";

const api = spawn(process.execPath, ["server/index.ts"], {
  stdio: "inherit",
  env: { ...process.env, CFDROP_WEB_PORT: webPort },
});

const vite = spawn("npx", ["vite", "--port", "5173"], {
  stdio: "inherit",
  shell: process.platform === "win32",
});

const shutdown = () => {
  api.kill("SIGTERM");
  vite.kill("SIGTERM");
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
api.on("exit", () => vite.kill("SIGTERM"));
vite.on("exit", () => api.kill("SIGTERM"));

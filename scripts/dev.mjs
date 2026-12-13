// `pnpm run dev`: the Worker on the local D1, and the Vite dev server in front
// of it. The browser uses the Vite origin only, and Vite proxies the routes of
// the Worker (see client/vite.config.ts). The D1 state stays in
// `.wrangler/state/` between runs. Neither process touches a Cloudflare resource.
import { spawn, execFileSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
if (existsSync(path.join(root, ".env"))) {
  process.loadEnvFile(path.join(root, ".env"));
}
const bin = (name) => path.join(root, "node_modules", ".bin", name);
const env = {
  ...process.env,
  // Use local request metadata even when the machine has no DNS.
  CLOUDFLARE_CF_FETCH_ENABLED: "false",
  WRANGLER_SEND_METRICS: "false",
  WRANGLER_LOG_PATH: path.join(root, ".wrangler", "logs"),
};
const client = path.join(root, "client");
const workerPort = process.env.DEV_WORKER_PORT || "8787";

// Wrangler stops at start when the assets directory is missing, and the Vite
// dev server serves the pages, so an empty directory is enough.
mkdirSync(path.join(client, "dist"), { recursive: true });
execFileSync(bin("wrangler"), ["d1", "migrations", "apply", "DB", "--local"], {
  cwd: root,
  stdio: "inherit",
  env: { ...env, CI: "1" },
});

const children = [
  spawn(
    bin("wrangler"),
    ["dev", "--local", "--ip", "127.0.0.1", "--port", workerPort],
    { cwd: root, stdio: "inherit", env },
  ),
  spawn(
    path.join(client, "node_modules", ".bin", "vite"),
    ["--clearScreen", "false"],
    {
      cwd: client,
      stdio: "inherit",
      env: { ...env, DEV_WORKER_PORT: workerPort },
    },
  ),
];

let stopping = false;
function stop(code) {
  if (stopping) {
    return;
  }
  stopping = true;
  for (const child of children) {
    if (child.exitCode === null) {
      child.kill("SIGTERM");
    }
  }
  process.exitCode = code;
}
for (const child of children) {
  child.on("error", (error) => {
    console.error(error.message);
    stop(1);
  });
  child.on("exit", (code) => stop(code ?? 1));
}
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => stop(0));
}

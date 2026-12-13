import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

test("dev starts Vite in the client workspace with the local Worker port", (t) => {
  const root = mkdtempSync(path.join(tmpdir(), "daymark-dev-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(path.join(root, "scripts"));
  copyFileSync(
    new URL("dev.mjs", import.meta.url),
    path.join(root, "scripts/dev.mjs"),
  );
  // Test the launcher without opening ports or changing the developer's D1.
  function executable(file: string, script: string) {
    const target = path.join(root, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, "#!/bin/sh\nset -eu\n" + script, { mode: 0o755 });
  }
  executable(
    "node_modules/.bin/wrangler",
    `
    test -d client/dist
    if [ "$1" = dev ]; then
      exec sleep 10
    fi
  `,
  );
  executable(
    "client/node_modules/.bin/vite",
    `
    test "$(basename "$PWD")" = client
    echo "vite $DEV_WORKER_PORT"
  `,
  );
  const result = spawnSync(process.execPath, ["scripts/dev.mjs"], {
    cwd: root,
    env: { ...process.env, DEV_WORKER_PORT: "8912" },
    encoding: "utf8",
    timeout: 5000,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /vite 8912/);
});

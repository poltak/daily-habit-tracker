import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { createApplication } from "./project.ts";

const port = Number(process.argv[2]);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("Give the allocated E2E app port.");
}
const origin = `http://127.0.0.1:${port}`;
const build = path.resolve(
  process.env.E2E_APP_ROOT ?? process.cwd(),
  "frontend/.e2e-build",
);
const application = await createApplication(origin);
const contentTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".png": "image/png",
};

async function respond(request: IncomingMessage, response: ServerResponse) {
  const url = new URL(request.url ?? "/", origin);
  if (url.pathname.startsWith("/api/") || url.pathname === "/health") {
    const chunks: Buffer[] = [];
    for await (const chunk of request) {
      chunks.push(Buffer.from(chunk));
    }
    const headers = new Headers();
    for (const [name, value] of Object.entries(request.headers)) {
      if (value !== undefined) {
        headers.set(name, String(value));
      }
    }
    const body = Buffer.concat(chunks);
    const result = await application.fetch(
      new Request(url, {
        method: request.method ?? "GET",
        headers,
        ...(body.length ? { body } : {}),
      }),
    );
    response.statusCode = result.status;
    result.headers.forEach((value, name) => {
      if (name !== "set-cookie") {
        response.setHeader(name, value);
      }
    });
    const cookies = result.headers.getSetCookie();
    if (cookies.length) {
      response.setHeader("set-cookie", cookies);
    }
    response.end(Buffer.from(await result.arrayBuffer()));
    return;
  }
  let file = path.resolve(build, `.${decodeURIComponent(url.pathname)}`);
  if (file !== build && !file.startsWith(`${build}${path.sep}`)) {
    response.writeHead(403).end();
    return;
  }
  const found = await stat(file).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") {
      return undefined;
    }
    throw error;
  });
  if (!found?.isFile()) {
    if (path.extname(url.pathname)) {
      response.writeHead(404).end();
      return;
    }
    file = path.join(build, "index.html");
  }
  response.setHeader(
    "content-type",
    contentTypes[path.extname(file)] ?? "application/octet-stream",
  );
  response.end(await readFile(file));
}

const server = createServer((request, response) => {
  void respond(request, response).catch((error: unknown) => {
    console.error(error);
    if (!response.headersSent) {
      response.statusCode = 500;
    }
    response.end("E2E app request failed");
  });
});
try {
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
} catch (error) {
  await application.close();
  throw error;
}
let closing = false;
async function close() {
  if (closing) {
    return;
  }
  closing = true;
  try {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
      server.closeAllConnections();
    });
  } finally {
    await application.close();
  }
}
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => {
    void close().catch((error: unknown) => {
      console.error(error);
      process.exitCode = 1;
    });
  });
}

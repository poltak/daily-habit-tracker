import { connect, createServer } from "node:net";
import { createDatabaseTemplate, startTestBackendServer } from "server/testing";
import { expect, it, onTestFinished } from "vitest";
import { TEST_OWNER_CREDENTIALS } from "./test-owner.js";

const HOST = "127.0.0.1";

async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, HOST, resolve));
  const address = probe.address();
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  if (address === null || typeof address === "string") {
    throw new Error("The probe has no port");
  }
  return address.port;
}

// A browser test closes the backend while a WebSocket of the page is open.
// `closeAllConnections` leaves out a socket after an upgrade, so without its
// own close the backend waits for it, and the next test finds the port in use.
it("closes a socket that an upgrade left open", async () => {
  const port = await freePort();
  const server = await startTestBackendServer({
    template: await createDatabaseTemplate(TEST_OWNER_CREDENTIALS),
    port,
    trustedOrigins: [],
  });
  let serverClosed = false;
  onTestFinished(async () => {
    if (!serverClosed) {
      await server.close();
    }
  });
  const socket = connect(port, HOST);
  onTestFinished(() => {
    socket.destroy();
  });
  // A project may answer the upgrade. A paused socket never sees its end.
  socket.resume();
  const closed = new Promise<void>((resolve) => socket.once("close", resolve));
  await new Promise<void>((resolve) => socket.once("connect", resolve));
  socket.write(
    `GET /api/stream HTTP/1.1\r\nhost: ${HOST}:${port}\r\nconnection: Upgrade\r\nupgrade: websocket\r\n\r\n`,
  );
  // The server reads the upgrade before it answers a later request.
  await fetch(`http://${HOST}:${port}/health`);

  serverClosed = true;
  await server.close();
  await closed;

  expect(socket.destroyed).toBe(true);
});

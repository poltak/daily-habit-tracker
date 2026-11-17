import { describe, expect, it, onTestFinished } from "vitest";
import { retryLabel } from "./types.js";
import { ErrorsLogic } from "./errors-logic.js";
import { toastManager } from "../../coss/toast.js";
import type { ErrorCapture } from "../../../services/types.js";
import {
  setupLogicTest,
  type LogicTestParams,
  type TestDatabase,
} from "../../../tests/full-application.js";

const REPORT: ErrorCapture = {
  level: "error",
  key: "export:report",
  title: "The export failed",
  message: "The server could not make the file",
  source: "backend",
  path: "/reports",
  details: {
    requestId: "test-request",
    status: 503,
    stack: "Error: Export failed",
  },
};

function setupTest(params: LogicTestParams = {}) {
  return setupLogicTest(
    params,
    (app) =>
      new ErrorsLogic({
        ...app.frontend,
        userId: params.authenticated === false ? null : app.owner.id,
        notifications: toastManager,
      }),
  );
}

function readErrors(db: TestDatabase) {
  return db
    .selectFrom("trackedError")
    .selectAll()
    .orderBy("createdAt")
    .orderBy("id")
    .execute();
}

describe("ErrorsLogic", () => {
  it("captures every level, updates one open row, and keeps the server history", async () => {
    const { logic, frontend, backend, owner, transport } = await setupTest();
    expect(logic.state.errors).toEqual([]);
    expect(logic.state.syncState).toEqual("success");
    expect(await readErrors(backend.db)).toEqual([]);
    const held = transport.holdNextRequest();
    const capture = logic.capture(REPORT);
    expect(logic.state.syncState).toEqual("running");
    expect(logic.state.errors).toMatchObject([{ ...REPORT, count: 1 }]);
    await held.reached;
    expect(await readErrors(backend.db)).toEqual([]);
    held.release();
    await capture;
    expect(logic.state.syncState).toEqual("success");
    const [first] = await readErrors(backend.db);
    expect(first).toMatchObject({
      ...REPORT,
      userId: owner.id,
      count: 1,
      resolvedAt: null,
      dismissedAt: null,
    });
    await frontend.services.errorCapture.capture({
      ...REPORT,
      message: "The export failed again",
      level: "warning",
    });
    await frontend.services.errorCapture.capture({
      ...REPORT,
      key: "notice",
      level: "info",
    });
    const rows = await readErrors(backend.db);
    expect(rows).toHaveLength(2);
    expect(rows.find((row) => row.key === REPORT.key)).toMatchObject({
      id: first?.id,
      count: 2,
      level: "warning",
      message: "The export failed again",
      firstSeenAt: first?.firstSeenAt,
    });
    const load = logic.load();
    expect(logic.state.loadState).toEqual("running");
    await load;
    expect(logic.state.loadState).toEqual("success");
    expect(logic.state.errors).toHaveLength(2);
    expect(
      logic.state.errors.find((row) => row.key === REPORT.key)?.count,
    ).toEqual(2);
  });

  it("keeps an offline capture and saves it after the connection returns without a report loop", async () => {
    const { logic, frontend, backend, transport } = await setupTest();
    const notices: unknown[] = [];
    onTestFinished(
      toastManager[" subscribe"]((event) => {
        if (event.action === "add") {
          notices.push(event.options);
        }
      }),
    );
    expect(logic.state.syncState).toEqual("success");
    expect(await readErrors(backend.db)).toEqual([]);
    transport.goOffline();
    const capturing = frontend.services.errorCapture.capture(REPORT);
    expect(logic.state.syncState).toEqual("running");
    await capturing;
    expect(logic.state.syncState).toEqual("error");
    expect(logic.state.syncError).toContain("No connection");
    expect(logic.state.errors).toHaveLength(1);
    expect(await readErrors(backend.db)).toEqual([]);
    expect(notices).toMatchObject([{ title: REPORT.title }]);
    transport.goOnline();
    frontend.services.connection.goOnline();
    expect(logic.state.syncState).toEqual("running");
    await logic.sync();
    expect(logic.state.syncState).toEqual("success");
    expect(logic.state.syncError).toEqual(null);
    expect(logic.state.errors).toHaveLength(1);
    expect(await readErrors(backend.db)).toMatchObject([
      { key: REPORT.key, count: 1 },
    ]);
  });

  it("retries after a reconnect during an active history send", async () => {
    const { logic, frontend, backend, transport } = await setupTest();
    expect(logic.state.syncState).toEqual("success");
    expect(await readErrors(backend.db)).toEqual([]);
    transport.goOffline();
    const capturing = logic.capture(REPORT);
    expect(logic.state.syncState).toEqual("running");
    expect(logic.state.errors).toMatchObject([{ key: REPORT.key, count: 1 }]);
    transport.goOnline();
    frontend.services.connection.goOnline();
    await capturing;
    expect(logic.state.syncState).toEqual("success");
    expect(logic.state.syncError).toEqual(null);
    expect(logic.state.errors).toHaveLength(1);
    expect(await readErrors(backend.db)).toMatchObject([
      { key: REPORT.key, count: 1 },
    ]);
  });

  it("captures request failures with their request ID and resolves them when the same request succeeds", async () => {
    const { logic, frontend, backend, transport } = await setupTest();
    const refused = await frontend.api.session.$post({
      json: { email: "not-an-address", password: "" },
    });
    expect(refused.status).toEqual(400);
    expect(logic.state.errors).toEqual([]);
    expect(await readErrors(backend.db)).toEqual([]);
    transport.failNextRequestAtGateway(503);
    await frontend.api.me.$get();
    const requestKey = "request:GET:/api/me";
    expect(
      logic.state.errors.find((error) => error.key === requestKey),
    ).toMatchObject({
      title: "The request did not complete",
      details: { method: "GET", path: "/api/me", status: 503 },
      message: "Request failed with status 503",
      resolvedAt: null,
    });
    await frontend.api.me.$get();
    expect(
      logic.state.errors.find((error) => error.key === requestKey)?.resolvedAt,
    ).not.toEqual(null);
    await logic.sync();
    expect(
      (await readErrors(backend.db)).find((error) => error.key === requestKey)
        ?.resolvedAt,
    ).toBeInstanceOf(Date);
    transport.goOffline();
    await expect(frontend.api.me.$get()).rejects.toThrow("No connection");
    expect(
      logic.state.errors.filter((error) => error.key === requestKey),
    ).toHaveLength(2);
    transport.goOnline();
    await frontend.api.me.$get();
    expect(
      logic.state.errors
        .filter((error) => error.key === requestKey)
        .every((error) => error.resolvedAt !== null),
    ).toEqual(true);
  });

  it.each([
    { key: REPORT.key, label: "Retry" },
    { key: "render:/notes", label: "Try again" },
  ])(
    "uses one toast ID and resolves $key with its $label action",
    async ({ key, label }) => {
      const report = { ...REPORT, key };
      const { logic, frontend, backend } = await setupTest();
      const notices: {
        id: string;
        actionProps?: { children?: unknown; onClick?: () => void };
      }[] = [];
      onTestFinished(
        toastManager[" subscribe"]((event) => {
          if (event.action === "add") {
            notices.push(event.options);
          }
        }),
      );
      await frontend.services.errorCapture.capture({
        ...report,
        retry: () => Promise.resolve(),
      });
      await frontend.services.errorCapture.capture(report);
      expect(notices).toHaveLength(2);
      expect(notices[1]?.actionProps?.children).toEqual(label);
      expect(retryLabel(key)).toEqual(label);
      expect(notices[0]?.id).toEqual(notices[1]?.id);
      expect(logic.state.retryKeys).toEqual([key]);
      notices[1]?.actionProps?.onClick?.();
      expect(logic.state.retryState).toEqual("running");
      await expect.poll(() => logic.state.retryState).toEqual("success");
      expect(logic.state.errors[0]?.resolvedAt).not.toEqual(null);
      expect(logic.state.retryKeys).toEqual([]);
      expect((await readErrors(backend.db))[0]?.resolvedAt).toBeInstanceOf(
        Date,
      );
      await frontend.services.errorCapture.capture(report);
      expect(await readErrors(backend.db)).toHaveLength(2);
      expect(
        logic.state.errors.filter((error) => error.resolvedAt === null),
      ).toHaveLength(1);
    },
  );

  it("keeps an error open when its retry fails and updates its count", async () => {
    const { logic, frontend, backend } = await setupTest();
    await frontend.services.errorCapture.capture({
      ...REPORT,
      retry: () => {
        throw new Error("Still unavailable");
      },
    });
    const retry = logic.retry(REPORT.key);
    expect(logic.state.retryState).toEqual("running");
    expect(logic.state.retryKey).toEqual(REPORT.key);
    await retry;
    expect(logic.state.retryState).toEqual("error");
    expect(logic.state.retryError).toEqual("Still unavailable");
    expect(logic.state.errors).toMatchObject([
      { count: 2, resolvedAt: null, message: "Still unavailable" },
    ]);
    expect(await readErrors(backend.db)).toMatchObject([
      { count: 2, resolvedAt: null },
    ]);
    expect(logic.state.loadError).toEqual(null);
    expect(logic.state.retryKey).toEqual(REPORT.key);
    const retryKey = logic.state.retryKey;
    if (!retryKey) {
      throw new Error("The failed retry must keep its key");
    }
    const retryAgain = logic.retry(retryKey);
    expect(logic.state.retryState).toEqual("running");
    await retryAgain;
    expect(logic.state.retryState).toEqual("error");
    expect(logic.state.retryError).toEqual("Still unavailable");
    expect(logic.state.loadError).toEqual(null);
    expect(await readErrors(backend.db)).toMatchObject([
      { count: 3, resolvedAt: null },
    ]);
    await logic.retry("no-retry");
    expect(logic.state.retryState).toEqual("success");
  });

  it("dismisses an open error, keeps it in history, and starts a new row for the next failure", async () => {
    const { logic, frontend, backend, transport } = await setupTest();
    await frontend.services.errorCapture.capture(REPORT);
    const id = logic.state.errors[0]?.id ?? "";
    expect(logic.state.errors[0]?.dismissedAt).toEqual(null);
    const held = transport.holdNextRequest();
    const dismiss = logic.dismiss(id);
    expect(
      logic.state.errors.filter(
        (row) => row.resolvedAt === null && row.dismissedAt === null,
      ),
    ).toHaveLength(0);
    await held.reached;
    expect((await readErrors(backend.db))[0]?.dismissedAt).toEqual(null);
    held.release();
    expect(logic.state.syncState).toEqual("running");
    await dismiss;
    expect(logic.state.syncState).toEqual("success");
    expect(logic.state.errors[0]?.dismissedAt).not.toEqual(null);
    expect((await readErrors(backend.db))[0]?.dismissedAt).toBeInstanceOf(Date);
    await frontend.services.errorCapture.capture(REPORT);
    expect(logic.state.errors).toHaveLength(2);
    await logic.dismiss("missing");
    expect(await readErrors(backend.db)).toHaveLength(2);
    logic.setListOpen(true);
    expect(logic.state.listOpen).toEqual(true);
    logic.setListOpen(false);
    expect(logic.state.listOpen).toEqual(false);
  });

  it("does not change history on a failed dismissal and can send it again", async () => {
    const { logic, frontend, backend, transport } = await setupTest();
    await frontend.services.errorCapture.capture(REPORT);
    await logic.capture({ ...REPORT, key: "second", title: "Second error" });
    const before = logic.state.errors;
    const notices: { id: string }[] = [];
    const closed: string[] = [];
    onTestFinished(
      toastManager[" subscribe"]((event) => {
        if (event.action === "add") {
          notices.push(event.options);
        } else if (event.action === "close") {
          closed.push(event.options.id);
        }
      }),
    );
    transport.goOffline();
    const id = logic.state.errors[0]?.id ?? "";
    const dismiss = logic.dismiss(id);
    expect(
      logic.state.errors.find((row) => row.id === id)?.dismissedAt,
    ).not.toEqual(null);
    await dismiss;
    expect(logic.state.syncState).toEqual("success");
    expect(logic.state.syncError).toEqual(null);
    expect(logic.state.errors).toEqual(before);
    expect(notices).toMatchObject([
      { title: '"Second error" could not be dismissed' },
    ]);
    expect(await readErrors(backend.db)).toHaveLength(2);
    expect(
      logic.state.errors.find((row) => row.id === id)?.dismissedAt,
    ).toEqual(null);
    expect(
      logic.state.errors.some((row) => row.key === "errors:dismiss"),
    ).toEqual(false);
    expect(
      (await readErrors(backend.db)).find((row) => row.id === id)?.dismissedAt,
    ).toEqual(null);
    await logic.dismiss(before[1]?.id ?? "");
    expect(notices).toHaveLength(2);
    expect(notices[0]?.id).not.toEqual(notices[1]?.id);
    transport.goOnline();
    await logic.dismiss(id);
    expect(logic.state.syncState).toEqual("success");
    expect(
      (await readErrors(backend.db)).find((row) => row.id === id)?.dismissedAt,
    ).toBeInstanceOf(Date);
    expect(closed).toContain(notices[0]?.id);
    await logic.cleanup();
    expect(closed).toContain(notices[0]?.id);
    expect(closed).toContain(notices[1]?.id);
  });

  it("keeps records private to their user, including a dismissal with a foreign ID", async () => {
    const { logic, frontend, backend } = await setupTest();
    const other = await backend.services.auth.createAccount({
      email: "other@example.test",
      name: "Other",
      password: "another-test-password",
    });
    const foreign = await backend.logic.errors.capture({
      ...REPORT,
      user: other,
    });
    await logic.load();
    expect(logic.state.errors).toEqual([]);
    const refused = await frontend.api.errors[":errorId"].dismiss.$post({
      param: { errorId: foreign.id },
    });
    expect(refused.status).toEqual(404);
    await logic.resolve(REPORT.key);
    expect(await readErrors(backend.db)).toMatchObject([
      { id: foreign.id, userId: other.id, resolvedAt: null, dismissedAt: null },
    ]);
    await frontend.services.errorCapture.capture(REPORT);
    expect(await readErrors(backend.db)).toHaveLength(2);
    expect(logic.state.errors).toHaveLength(1);
  });

  it("refuses invalid reports and a session that has expired without recursively reporting saves", async () => {
    const { logic, frontend, backend } = await setupTest();
    await frontend.services.errorCapture.capture({ ...REPORT, key: "" });
    expect(logic.state.syncState).toEqual("success");
    expect(await readErrors(backend.db)).toEqual([]);
    expect(logic.state.errors).toHaveLength(1);
    await backend.db.deleteFrom("session").execute();
    await logic.load();
    expect(logic.state.loadState).toEqual("error");
    expect(logic.state.loadError).toEqual("Sign in to continue");
    expect(logic.state.errors).toHaveLength(1);
  });

  it("shows visitor errors without saving them to a user's history and stops after cleanup", async () => {
    const { logic, frontend, backend } = await setupTest({
      authenticated: false,
    });
    await frontend.services.errorCapture.capture(REPORT);
    expect(logic.state.errors).toHaveLength(1);
    expect(await readErrors(backend.db)).toEqual([]);
    await frontend.services.errorCapture.resolve(REPORT.key);
    expect(logic.state.errors[0]?.resolvedAt).not.toEqual(null);
    await logic.cleanup();
    await frontend.services.errorCapture.capture({
      ...REPORT,
      key: "after-cleanup",
    });
    expect(logic.state.errors).toHaveLength(1);
    expect(await readErrors(backend.db)).toEqual([]);
  });

  it("serializes captures that arrive together and preserves both generations around a resolution", async () => {
    const { logic, frontend, backend, transport } = await setupTest();
    const held = transport.holdNextRequest();
    const first = frontend.services.errorCapture.capture(REPORT);
    await held.reached;
    const second = frontend.services.errorCapture.capture(REPORT);
    const resolved = frontend.services.errorCapture.resolve(REPORT.key);
    const third = frontend.services.errorCapture.capture(REPORT);
    expect(logic.state.errors).toHaveLength(2);
    held.release();
    await Promise.all([first, second, resolved, third]);
    expect(await readErrors(backend.db)).toMatchObject([
      { count: 2, resolvedAt: expect.any(Date) },
      { count: 1, resolvedAt: null },
    ]);
    expect(
      logic.state.errors.filter((error) => error.id.startsWith("local:")),
    ).toEqual([]);
  });
  it("does not send a resolution for a success without an open error", async () => {
    const { logic, frontend, backend } = await setupTest();
    const before = backend.services.logger.entries.length;
    await frontend.api.me.$get();
    await logic.sync();
    expect(
      backend.services.logger.entries
        .slice(before)
        .filter((entry) => entry.fields?.path === "/api/errors/resolve"),
    ).toEqual([]);
    expect(logic.state.errors).toEqual([]);
  });

  it("returns a successful request while its known error resolution is held", async () => {
    const { logic, frontend, transport, backend } = await setupTest();
    const key = "request:GET:/api/me";
    await logic.capture({ ...REPORT, key });
    const response = transport.holdNextResponse();
    const success = frontend.api.me.$get();
    await response.reached;
    const resolution = transport.holdNextRequest();
    response.release();
    await resolution.reached;
    expect((await success).status).toEqual(200);
    expect((await readErrors(backend.db))[0]?.resolvedAt).toEqual(null);
    resolution.release();
    await logic.sync();
    expect((await readErrors(backend.db))[0]?.resolvedAt).toBeInstanceOf(Date);
  });

  it("bounds keys from all sources and skips invalid reports in the queue", async () => {
    const { logic, backend } = await setupTest();
    const key = "rejection:" + "x".repeat(600);
    await logic.capture({ ...REPORT, key });
    expect((await readErrors(backend.db))[0]?.key).toHaveLength(500);
    await logic.resolve(key);
    expect(logic.state.errors[0]?.resolvedAt).not.toEqual(null);
    await logic.capture({ ...REPORT, key: "" });
    await logic.capture(REPORT);
    expect(await readErrors(backend.db)).toHaveLength(2);
    expect(logic.state.syncState).toEqual("success");
  });

  it("drops a page retry without resolving its open history row", async () => {
    const { logic, backend } = await setupTest();
    await logic.capture({
      ...REPORT,
      key: "render:/notes",
      retry: () => Promise.resolve(),
    });
    expect(logic.state.retryKeys).toEqual(["render:/notes"]);
    await logic.forgetRetry("render:/notes");
    expect(logic.state.retryKeys).toEqual([]);
    expect(logic.state.errors[0]?.resolvedAt).toEqual(null);
    expect((await readErrors(backend.db))[0]?.resolvedAt).toEqual(null);
    await logic.retry("render:/notes");
    expect(logic.state.errors[0]?.resolvedAt).toEqual(null);
  });
});

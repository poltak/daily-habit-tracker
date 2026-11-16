import { describe, expect, it, onTestFinished } from "vitest";
import { requireApiSuccess } from "../../../../api/client/api-client.js";
import { ErrorsLogic } from "./errors-logic.js";
import { toastManager } from "../../coss/toast.js";
import {
  setupLogicTest,
  type LogicTestParams,
} from "../../../tests/full-application.js";

const REPORT = {
  level: "error",
  key: "file:export",
  title: "The export failed",
  message: "Try again",
  source: "frontend",
} as const;

function setupTest(params: LogicTestParams = {}) {
  return setupLogicTest(
    params,
    (app) =>
      new ErrorsLogic({
        ...app.frontend,
        userId: app.owner.id,
        notifications: toastManager,
      }),
  );
}

describe("Error delivery", () => {
  for (const operation of ["capture", "dismiss"] as const) {
    it(`does not show a ${operation} failure after cleanup`, async () => {
      const { logic, backend, transport } = await setupTest();
      if (operation === "dismiss") {
        await logic.capture(REPORT);
      }
      const notices: unknown[] = [];
      onTestFinished(
        toastManager[" subscribe"]((event) => {
          if (event.action === "add") {
            notices.push(event.options);
          }
        }),
      );
      const before = await backend.db
        .selectFrom("trackedError")
        .selectAll()
        .execute();
      const held = transport.holdNextRequest();
      const pending =
        operation === "capture"
          ? logic.capture(REPORT)
          : logic.dismiss(logic.state.errors[0]?.id ?? "");
      await held.reached;
      expect(logic.state.syncState).toEqual("running");
      const during = notices.length;
      await logic.cleanup();
      held.release();
      await pending;
      expect(notices).toHaveLength(during);
      expect(
        await backend.db.selectFrom("trackedError").selectAll().execute(),
      ).toEqual(before);
    });
  }

  it("keeps a refused history save warning visible", async () => {
    const { logic, backend } = await setupTest();
    const added: { id: string }[] = [];
    const closed: string[] = [];
    onTestFinished(
      toastManager[" subscribe"]((event) => {
        if (event.action === "add") {
          added.push(event.options);
        }
        if (event.action === "close") {
          closed.push(event.options.id);
        }
      }),
    );
    expect(logic.state.errors).toEqual([]);
    const pending = logic.capture({ ...REPORT, title: "x".repeat(201) });
    expect(logic.state.syncState).toEqual("running");
    await pending;
    expect(logic.state.errors).toHaveLength(1);
    expect(added).toMatchObject([
      { title: `${"x".repeat(80)}…` },
      { title: `"${"x".repeat(80)}…" could not be saved to history` },
    ]);
    expect(closed).not.toContain(added[1]?.id);
    expect(
      await backend.db.selectFrom("trackedError").selectAll().execute(),
    ).toEqual([]);
  });

  it("increments one row atomically for simultaneous requests and shows the server's count", async () => {
    const { logic, frontend, backend } = await setupTest();
    const responses = await Promise.all(
      Array.from({ length: 5 }, () =>
        frontend.api.errors.$post({ json: REPORT }),
      ),
    );
    expect(responses.map((response) => response.status)).toEqual([
      201, 201, 201, 201, 201,
    ]);
    await logic.load();
    expect(logic.state.errors).toMatchObject([{ key: REPORT.key, count: 5 }]);
    await frontend.services.errorCapture.capture(REPORT);
    expect(logic.state.errors).toMatchObject([{ key: REPORT.key, count: 6 }]);
    expect(
      await backend.db
        .selectFrom("trackedError")
        .select(["key", "count"])
        .execute(),
    ).toEqual([{ key: REPORT.key, count: 6 }]);
  });

  it("keeps a capture that arrives while an older history response is in flight", async () => {
    const { logic, frontend, backend, transport } = await setupTest();
    const held = transport.holdNextResponse();
    const load = logic.load();
    await held.reached;
    await frontend.services.errorCapture.capture(REPORT);
    expect(logic.state.errors).toHaveLength(1);
    const renderId = logic.state.errors[0]?.renderId;
    held.release();
    await load;
    expect(logic.state.loadState).toEqual("success");
    expect(logic.state.errors[0]?.renderId).toEqual(renderId);
    await logic.load();
    expect(logic.state.errors[0]?.renderId).toEqual(renderId);
    expect(logic.state.errors).toMatchObject([{ key: REPORT.key, count: 1 }]);
    expect(
      await backend.db.selectFrom("trackedError").select("id").execute(),
    ).toHaveLength(1);
  });

  it("delivers a capture from before the UI listener was ready", async () => {
    const { logic, frontend, backend } = await setupTest({
      skipInitialization: true,
    });
    await frontend.services.errorCapture.capture(REPORT);
    expect(logic.state.isReady).toEqual(false);
    expect(
      await backend.db.selectFrom("trackedError").select("id").execute(),
    ).toEqual([]);
    await logic.initialize();
    await logic.sync();
    expect(logic.state.isReady).toEqual(true);
    expect(logic.state.errors).toMatchObject([{ key: REPORT.key, count: 1 }]);
    expect(
      await backend.db.selectFrom("trackedError").select("key").execute(),
    ).toEqual([{ key: REPORT.key }]);
  });

  it("applies a resolution that arrives before the first history response", async () => {
    const { logic, frontend, backend, transport } = await setupTest({
      skipInitialization: true,
    });
    await frontend.api.errors.$post({ json: REPORT });
    const held = transport.holdNextResponse();
    const initialization = logic.initialize();
    await held.reached;
    await frontend.services.errorCapture.resolve(REPORT.key);
    expect(logic.state.errors).toEqual([]);
    expect(
      (
        await backend.db
          .selectFrom("trackedError")
          .select("resolvedAt")
          .execute()
      )[0]?.resolvedAt,
    ).toEqual(null);
    held.release();
    await initialization;
    expect(logic.state.loadState).toEqual("success");
    expect(logic.state.errors).toMatchObject([
      { key: REPORT.key, resolvedAt: expect.any(String) },
    ]);
    expect(
      (
        await backend.db
          .selectFrom("trackedError")
          .select("resolvedAt")
          .execute()
      )[0]?.resolvedAt,
    ).toBeInstanceOf(Date);
  });

  it("keeps a failed resolution in the send queue without adding history", async () => {
    const { logic, backend, transport } = await setupTest();
    await logic.capture(REPORT);
    const before = await backend.db
      .selectFrom("trackedError")
      .selectAll()
      .execute();
    const notices: { actionProps?: { onClick?: () => void } }[] = [];
    onTestFinished(
      toastManager[" subscribe"]((event) => {
        if (event.action === "add") {
          notices.push(event.options);
        }
      }),
    );
    transport.goOffline();
    const resolving = logic.resolve(REPORT.key);
    expect(logic.state.errors[0]?.resolvedAt).not.toEqual(null);
    await resolving;
    expect(logic.state.syncState).toEqual("error");
    expect(logic.state.errors).toHaveLength(1);
    expect(notices).toMatchObject([
      { title: '"The export failed" could not be saved to history' },
    ]);
    expect(
      await backend.db.selectFrom("trackedError").selectAll().execute(),
    ).toEqual(before);
    transport.goOnline();
    notices[0]?.actionProps?.onClick?.();
    await logic.sync();
    expect(logic.state.syncState).toEqual("success");
    expect(
      (
        await backend.db
          .selectFrom("trackedError")
          .select("resolvedAt")
          .execute()
      )[0]?.resolvedAt,
    ).toBeInstanceOf(Date);
  });

  it("drops the retry callback when a repeated dismissal reaches the server", async () => {
    const { logic, frontend, backend, transport } = await setupTest();
    const added: { id: string }[] = [];
    const closed: string[] = [];
    onTestFinished(
      toastManager[" subscribe"]((event) => {
        if (event.action === "add") {
          added.push(event.options);
        }
        if (event.action === "close") {
          closed.push(event.options.id);
        }
      }),
    );
    await frontend.services.errorCapture.capture({
      ...REPORT,
      retry: () => Promise.resolve(),
    });
    expect(logic.state.retryKeys).toEqual([REPORT.key]);
    transport.goOffline();
    await logic.dismiss(logic.state.errors[0]?.id ?? "");
    expect(logic.state.retryKeys).toEqual([REPORT.key]);
    const failureId = added.find((notice) =>
      notice.id.includes("dismiss-failure:"),
    )?.id;
    expect(failureId).toBeDefined();
    expect(closed).not.toContain(failureId);
    transport.goOnline();
    await logic.dismiss(
      logic.state.errors.find((row) => row.key === REPORT.key)?.id ?? "",
    );
    expect(logic.state.retryKeys).toEqual([]);
    expect(closed).toContain(failureId);
    expect(
      (
        await backend.db
          .selectFrom("trackedError")
          .select("dismissedAt")
          .where("key", "=", REPORT.key)
          .execute()
      )[0]?.dismissedAt,
    ).toBeInstanceOf(Date);
  });

  it("captures an explicitly retried 4xx once", async () => {
    const { logic, frontend, backend } = await setupTest();
    const key = "request:GET:/api/notes/:id";
    await frontend.services.errorCapture.capture({
      ...REPORT,
      key,
      retry: async () => {
        const response = await frontend.api.notes[":noteId"].$get({
          param: { noteId: "missing" },
        });
        await requireApiSuccess(response);
      },
    });
    await logic.retry(key);
    expect(logic.state.retryState).toEqual("error");
    expect(logic.state.errors).toMatchObject([
      { key, count: 2, resolvedAt: null },
    ]);
    expect(
      await backend.db
        .selectFrom("trackedError")
        .select(["key", "count"])
        .execute(),
    ).toEqual([{ key, count: 2 }]);
  });

  it("uses a route key for record requests and captures a retried 5xx only once", async () => {
    const { logic, frontend, backend, transport } = await setupTest();
    const key = "request:GET:/api/notes/:id";
    await frontend.services.errorCapture.capture({
      ...REPORT,
      key,
      retry: async () => {
        transport.failNextRequestAtGateway(503);
        const response = await frontend.api.notes[":noteId"].$get({
          param: { noteId: "11111111-1111-4111-8111-111111111111" },
        });
        await requireApiSuccess(response);
      },
    });
    await logic.retry(key);
    expect(logic.state.retryState).toEqual("error");
    expect(logic.state.errors).toMatchObject([
      {
        key,
        count: 2,
        title: "The request did not complete",
        details: {
          method: "GET",
          path: "/api/notes/11111111-1111-4111-8111-111111111111",
          status: 503,
        },
      },
    ]);
    transport.failNextRequestAtGateway(503);
    await frontend.api.notes[":noteId"].$get({
      param: { noteId: "22222222-2222-4222-8222-222222222222" },
    });
    for (const noteId of ["12345", "opaqueTokenAbcDef0123456789"]) {
      transport.failNextRequestAtGateway(503);
      await frontend.api.notes[":noteId"].$get({ param: { noteId } });
    }
    expect(
      await backend.db
        .selectFrom("trackedError")
        .select(["key", "count"])
        .execute(),
    ).toEqual([{ key, count: 5 }]);
  });

  it("does not reject the session when history delivery fails after sign-out", async () => {
    const { logic, frontend, backend } = await setupTest();
    const rejected: string[] = [];
    onTestFinished(
      frontend.apiAccessEvents.listen((event) => {
        rejected.push(event.type);
      }),
    );
    const key = "request:DELETE:/api/session";
    await frontend.services.errorCapture.capture({ ...REPORT, key });
    expect(logic.state.errors).toMatchObject([{ key, resolvedAt: null }]);
    expect(
      await backend.db.selectFrom("session").select("id").execute(),
    ).toHaveLength(1);
    const response = await frontend.api.session.$delete();
    expect(response.status).toEqual(204);
    expect(rejected).toEqual([]);
    expect(logic.state.errors[0]?.resolvedAt).not.toEqual(null);
    await logic.sync();
    expect(logic.state.syncState).toEqual("success");
    expect(
      await backend.db.selectFrom("session").select("id").execute(),
    ).toEqual([]);
    await frontend.api.me.$get();
    expect(rejected).toEqual(["sessionRejected"]);
  });

  it("does not capture an aborted request or report a history transport failure", async () => {
    const { logic, frontend, transport, backend } = await setupTest();
    const controller = new AbortController();
    const held = transport.holdNextRequest();
    const request = frontend.api.me.$get(undefined, {
      init: { signal: controller.signal },
    });
    await held.reached;
    controller.abort();
    await expect(request).rejects.toThrow();
    expect(logic.state.errors).toEqual([]);
    transport.failNextRequestAtGateway(503);
    await logic.load();
    expect(logic.state.loadState).toEqual("error");
    expect(logic.state.loadError).toEqual("Request failed with status 503");
    expect(logic.state.errors).toEqual([]);
    expect(
      await backend.db.selectFrom("trackedError").select("id").execute(),
    ).toEqual([]);
  });
});

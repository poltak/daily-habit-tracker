import { describe, expect, it } from "vitest";
import { requireApiSuccess } from "../../api/client/api-client.js";
import { ErrorsLogic } from "../../core/ui/registry/errors/errors-logic.js";
import { toastManager } from "../../core/ui/coss/toast.js";
import {
  setupLogicTest,
  type LogicTestParams,
} from "../../core/tests/full-application.js";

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

describe("Record request error delivery", () => {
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
});

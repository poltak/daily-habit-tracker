import { describe, expect, it } from "vitest";
import { ErrorHistoryLogic, visibleErrors } from "./error-history-logic.js";
import { setupLogicTest } from "../../../tests/full-application.js";

describe("ErrorHistoryLogic", () => {
  it("filters stored errors by level, state, and the last-seen time", async () => {
    const { logic, frontend, backend } = await setupLogicTest(
      {},
      (app) => new ErrorHistoryLogic(app.frontend),
    );
    logic.announceDismissal("Example");
    expect(logic.state.dismissedTitle).toEqual("Example");
    const first = logic.state.dismissalNumber;
    logic.announceDismissal("Example");
    expect(logic.state.dismissalNumber).toEqual(first + 1);
    logic.announceDismissal("");
    expect(logic.state.dismissedTitle).toEqual("");
    for (const level of ["info", "warning", "error"] as const) {
      await frontend.api.errors.$post({
        json: {
          level,
          key: level,
          title: level,
          message: "A stored report",
          source: "frontend",
        },
      });
    }
    const response = await frontend.api.errors.$get({ query: {} });
    if (response.status !== 200) {
      throw new Error("Could not read error history");
    }
    const { errors } = await response.json();
    expect(visibleErrors({ errors, filters: logic.state })).toHaveLength(3);
    logic.setLevel("warning");
    expect(logic.state.level).toEqual("warning");
    expect(
      visibleErrors({ errors, filters: logic.state }).map((error) => error.key),
    ).toEqual(["warning"]);
    logic.setLevel("all");
    await frontend.api.errors.resolve.$post({ json: { key: "info" } });
    const errorId = errors.find((error) => error.key === "error")?.id ?? "";
    await frontend.api.errors[":errorId"].dismiss.$post({ param: { errorId } });
    const updatedResponse = await frontend.api.errors.$get({ query: {} });
    if (updatedResponse.status !== 200) {
      throw new Error("Could not read error history");
    }
    const updated = (await updatedResponse.json()).errors;
    expect(
      visibleErrors({ errors: updated, filters: logic.state }).map(
        (error) => error.key,
      ),
    ).toEqual(["warning"]);
    logic.setStatus("resolved");
    expect(
      visibleErrors({ errors: updated, filters: logic.state }).map(
        (error) => error.key,
      ),
    ).toEqual(["info"]);
    logic.setStatus("dismissed");
    expect(
      visibleErrors({ errors: updated, filters: logic.state }).map(
        (error) => error.key,
      ),
    ).toEqual(["error"]);
    for (const [state, key] of [
      ["open", "warning"],
      ["resolved", "info"],
      ["dismissed", "error"],
    ] as const) {
      const filtered = await frontend.api.errors.$get({
        query: { state, level: key },
      });
      expect(filtered.status).toEqual(200);
      if (filtered.status !== 200) {
        throw new Error("Could not filter error history");
      }
      expect((await filtered.json()).errors.map((error) => error.key)).toEqual([
        key,
      ]);
    }
    const future = await frontend.api.errors.$get({
      query: { since: new Date(Date.now() + 86_400_000).toISOString() },
    });
    if (future.status !== 200) {
      throw new Error("Could not filter error history");
    }
    expect((await future.json()).errors).toEqual([]);
    const invalid = await frontend.api.errors.$get({
      query: { since: "invalid" },
    });
    expect(invalid.status).toEqual(400);
    logic.setStatus("all");
    logic.setTime("day");
    const seenAt = Date.parse(updated[0]?.lastSeenAt ?? "");
    const firstSeenAt = Math.min(
      ...updated.map((error) => Date.parse(error.lastSeenAt)),
    );
    expect(
      visibleErrors({
        errors: updated,
        filters: logic.state,
        now: firstSeenAt + 86_400_000,
      }),
    ).toHaveLength(3);
    expect(
      visibleErrors({
        errors: updated,
        filters: logic.state,
        now: seenAt + 86_400_001,
      }),
    ).toEqual([]);
    logic.setTime("week");
    expect(
      visibleErrors({
        errors: updated,
        filters: logic.state,
        now: seenAt + 2 * 86_400_000,
      }),
    ).toHaveLength(3);
    expect(
      visibleErrors({
        errors: updated,
        filters: logic.state,
        now: seenAt + 8 * 86_400_000,
      }),
    ).toEqual([]);
    logic.setTime("all");
    expect(
      visibleErrors({ errors: updated, filters: logic.state }),
    ).toHaveLength(3);
    expect(
      await backend.db.selectFrom("trackedError").select("id").execute(),
    ).toHaveLength(3);
  });
});

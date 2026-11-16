import assert from "node:assert/strict";
import { test } from "@playwright/test";
import { runScreenSteps, screenLocator } from "./screen-steps.js";

type ScreenPage = Parameters<typeof screenLocator>[0];

function fixture() {
  const events: unknown[] = [];
  const target = {
    scrollIntoViewIfNeeded: async () => events.push("scroll"),
    boundingBox: async () => ({ x: 10, y: 20, width: 40, height: 60 }),
    click: async () => events.push("click"),
    waitFor: async () => events.push("waitFor"),
    press: async (key: string) => events.push(["press", key]),
  };
  const page = {
    getByRole: (...args: unknown[]) => {
      events.push(["role", ...args]);
      return target;
    },
    getByLabel: (...args: unknown[]) => {
      events.push(["label", ...args]);
      return target;
    },
    getByTestId: (...args: unknown[]) => {
      events.push(["testId", ...args]);
      return target;
    },
    getByText: (...args: unknown[]) => {
      events.push(["text", ...args]);
      return target;
    },
    keyboard: { press: async (key: string) => events.push(["keyboard", key]) },
    mouse: {
      move: async (...args: unknown[]) => events.push(["move", ...args]),
      down: async () => events.push("down"),
      up: async () => events.push("up"),
    },
  } as unknown as ScreenPage;
  return { page, events, target };
}

test("resolves role, label, test-id, and existing text locators", () => {
  const { page, events } = fixture();
  screenLocator(page, { role: "button", name: "Move note" });
  screenLocator(page, { label: "Drop here" });
  screenLocator(page, { testId: "column" });
  screenLocator(page, { name: "Notes" });
  assert.deepEqual(events, [
    ["role", "button", { name: "Move note", exact: true }],
    ["label", "Drop here", { exact: true }],
    ["testId", "column"],
    ["text", "Notes", { exact: true }],
  ]);
});

for (const hold of [false, true]) {
  test(`runs a pointer drag with hold=${hold}`, async () => {
    const { page, events } = fixture();
    await runScreenSteps(
      page,
      [
        {
          action: "drag",
          from: { label: "Source" },
          to: { testId: "Target" },
          hold,
        },
      ],
      "desktop",
    );
    assert.deepEqual(events.slice(2), [
      "scroll",
      "scroll",
      ["move", 30, 50],
      "down",
      ["move", 30, 50, { steps: 10 }],
      ...(hold ? [] : ["up"]),
    ]);
  });
}

test("drops by default and skips steps for another width", async () => {
  const { page, events } = fixture();
  await runScreenSteps(
    page,
    [
      { action: "click", name: "Skip", width: "phone" },
      { action: "drag", from: { name: "Source" }, to: { name: "Target" } },
    ],
    "desktop",
  );
  assert.equal(events.at(-1), "up");
  assert.equal(JSON.stringify(events).includes("Skip"), false);
});

test("keeps click, keyboard focus, and stable-position waits", async () => {
  const { page, events } = fixture();
  await runScreenSteps(
    page,
    [
      { action: "click", name: "Open" },
      { action: "focus", label: "Title" },
      { action: "waitFor", testId: "indicator" },
    ],
    "phone",
  );
  assert.deepEqual(events, [
    ["text", "Open", { exact: true }],
    "click",
    ["label", "Title", { exact: true }],
    ["press", "Shift+Tab"],
    ["keyboard", "Tab"],
    ["testId", "indicator"],
    "waitFor",
    "scroll",
  ]);
});

test("refuses a drag endpoint with no visible box", async () => {
  const { page, target, events } = fixture();
  Object.assign(target, { boundingBox: async () => null });
  await assert.rejects(
    runScreenSteps(
      page,
      [{ action: "drag", from: { name: "Source" }, to: { name: "Target" } }],
      "desktop",
    ),
    /no visible box/,
  );
  assert.equal(events.includes("down"), false);
});

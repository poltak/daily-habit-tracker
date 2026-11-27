import { test } from "../tests/browser/browser-test.js";
import {
  captureScreens,
  seedThroughApi,
  type Screen,
} from "../tests/browser/screens.js";

const OPEN_HISTORY: NonNullable<Screen["steps"]> = [
  { role: "button", name: "Toggle Sidebar", action: "click", width: "phone" },
  { role: "dialog", name: "Sidebar", action: "waitFor", width: "phone" },
  { role: "button", name: "Error history, 3 open", action: "click" },
  { role: "dialog", name: "Error history", action: "waitFor" },
];

test("error history states", async ({ page }) => {
  test.setTimeout(120_000);
  await captureScreens(page, [
    {
      route: "/notes",
      url: "/notes",
      state: "errors-empty",
      steps: OPEN_HISTORY.map((step) =>
        "name" in step && step.name === "Error history, 3 open"
          ? { ...step, name: "Error history, 0 open" }
          : step,
      ),
    },
  ]);
  for (const level of ["info", "warning", "error"]) {
    await seedThroughApi(page, "/api/errors", {
      level,
      key: `example:${level}`,
      title: `${level} example`,
      message:
        level === "error"
          ? "x".repeat(300)
          : "The server did not complete the request.",
      source: "backend",
      path: "/notes",
      details: {
        requestId: `example-${level}`,
        status: 503,
        stack: Array.from(
          { length: 40 },
          (_, index) => `at operation${index} (example.ts:${index + 1})`,
        ).join("\n"),
      },
    });
  }
  await captureScreens(page, [
    {
      route: "/notes",
      url: "/notes",
      state: "errors-sidebar",
      steps: [
        {
          role: "button",
          name: "Toggle Sidebar",
          action: "click",
          width: "phone",
        },
        { role: "dialog", name: "Sidebar", action: "waitFor", width: "phone" },
        { role: "button", name: "Error history, 3 open", action: "waitFor" },
      ],
    },
    {
      route: "/notes",
      url: "/notes",
      state: "errors-sidebar-tooltip",
      steps: [
        {
          role: "button",
          name: "Toggle Sidebar",
          action: "click",
          width: "phone",
        },
        { role: "dialog", name: "Sidebar", action: "waitFor", width: "phone" },
        { role: "button", name: "Error history, 3 open", action: "focus" },
        { name: "Error history", action: "waitFor" },
      ],
    },
    {
      route: "/notes",
      url: "/notes",
      state: "errors-all-levels",
      steps: OPEN_HISTORY,
    },
    ...(["pending", "failed"] as const).map((status) => ({
      route: "/notes",
      url: "/notes",
      state: `errors-dismiss-${status}`,
      responses: [
        {
          url: "**/api/errors/*/dismiss",
          status: 500,
          json: { error: { code: "UNAVAILABLE", message: "Try again later." } },
          hold: status === "pending",
        },
      ],
      steps: [
        ...OPEN_HISTORY,
        {
          role: "button" as const,
          name: "Dismiss error example",
          action: "click" as const,
        },
        ...(status === "failed"
          ? [
              {
                role: "dialog" as const,
                name: '"error example" could not be dismissed',
                action: "waitFor" as const,
              },
            ]
          : [
              {
                role: "button" as const,
                name: "Dismiss warning example",
                action: "focus" as const,
              },
            ]),
      ],
    })),
    {
      route: "/notes",
      url: "/notes",
      state: "errors-filtered",
      steps: [
        ...OPEN_HISTORY,
        { role: "combobox", name: "Error level", action: "click" },
        { role: "option", name: "Warning", action: "click" },
        { role: "button", name: "Debug details", action: "click" },
        { label: "Debug details for warning example", action: "waitFor" },
      ],
    },
    {
      route: "/notes",
      url: "/notes",
      state: "errors-filtered-empty",
      steps: [
        ...OPEN_HISTORY,
        { role: "combobox", name: "Error state", action: "click" },
        { role: "option", name: "Dismissed", action: "click" },
        { name: "No errors match these filters", action: "waitFor" },
      ],
    },
    {
      route: "/notes",
      url: "/notes",
      state: "errors-long-details",
      steps: [
        ...OPEN_HISTORY,
        { role: "combobox", name: "Error level", action: "click" },
        { role: "option", name: "Error", action: "click" },
        { role: "button", name: "Debug details", action: "click" },
        { label: "Debug details for error example", action: "waitFor" },
      ],
    },
    {
      route: "/notes",
      url: "/notes",
      state: "errors-details-focused",
      steps: [
        ...OPEN_HISTORY,
        { role: "combobox", name: "Error level", action: "click" },
        { role: "option", name: "Error", action: "click" },
        { role: "button", name: "Debug details", action: "focus" },
      ],
    },
    {
      route: "/notes/:noteId",
      url: "/notes/00000000-0000-4000-8000-000000000000",
      state: "missing-note-no-toast",
      steps: [
        { role: "heading", name: "Unable to open the note", action: "waitFor" },
      ],
    },
  ]);
});

// errors-logic.test.ts checks that a failed offline sync adds no history toast.
test("offline history has no second toast", async ({ page }) => {
  await captureScreens(page, [
    {
      route: "/notes",
      url: "/notes",
      state: "errors-offline-no-history-toast",
      offlineBeforeSteps: true,
      steps: [
        {
          role: "button",
          name: "Toggle Sidebar",
          action: "click",
          width: "phone",
        },
        { role: "dialog", name: "Sidebar", action: "waitFor", width: "phone" },
        { role: "button", name: "Sign out", action: "click" },
        { role: "alert", name: "", action: "waitFor" },
      ],
    },
  ]);
});

test("request failure toast", async ({ page }) => {
  await captureScreens(page, [
    {
      route: "/notes",
      url: "/notes",
      state: "errors-request-toast",
      responses: [
        {
          url: "**/api/notes",
          status: 503,
          json: { error: { code: "UNAVAILABLE", message: "Try again later." } },
        },
      ],
      steps: [
        {
          role: "dialog",
          name: "The request did not complete",
          action: "waitFor",
        },
      ],
    },
  ]);
});

test("retry actions", async ({ page }) => {
  test.setTimeout(120_000);
  const responses = [
    {
      url: "**/api/notes",
      status: 200,
      json: { notes: null },
    },
  ];
  await captureScreens(page, [
    {
      route: "/notes",
      url: "/notes",
      state: "errors-retry-toast",
      responses,
      steps: [
        { role: "dialog", name: "A page could not render", action: "waitFor" },
        { role: "dialog", name: "A page could not render", action: "waitFor" },
      ],
    },
    {
      route: "/notes",
      url: "/notes",
      state: "errors-retry-row",
      responses,
      steps: [
        {
          role: "button",
          name: "Toggle Sidebar",
          action: "click",
          width: "phone",
        },
        { role: "dialog", name: "Sidebar", action: "waitFor", width: "phone" },
        { role: "button", name: "Error history, 1 open", action: "click" },
        { role: "dialog", name: "Error history", action: "waitFor" },
        {
          role: "button",
          name: "Try again A page could not render",
          action: "waitFor",
        },
      ],
    },
  ]);
});

test("render error without a retry after navigation", async ({ page }) => {
  const { note } = await seedThroughApi<{ note: { id: string } }>(
    page,
    "/api/notes",
    { title: "Recovery page", body: "" },
  );
  await captureScreens(page, [
    {
      route: "/notes/:noteId",
      url: `/notes/${note.id}`,
      state: "errors-render-no-retry",
      responses: [{ url: "**/api/notes", status: 200, json: { notes: null } }],
      steps: [
        {
          role: "button",
          name: "Toggle Sidebar",
          action: "click",
          width: "phone",
        },
        { role: "dialog", name: "Sidebar", action: "waitFor", width: "phone" },
        { role: "link", name: "Notes", action: "click" },
        {
          role: "heading",
          name: "This page failed to load",
          action: "waitFor",
        },
        { action: "back" },
        { role: "heading", name: "Edit note", action: "waitFor" },
        ...OPEN_HISTORY.map((step) =>
          "name" in step && step.name === "Error history, 3 open"
            ? { ...step, name: "Error history, 1 open" }
            : step,
        ),
        {
          role: "button",
          name: "Dismiss A page could not render",
          action: "focus",
        },
      ],
    },
  ]);
});

test("a failed dismissal with a long title", async ({ page }) => {
  const title = "x".repeat(200);
  await seedThroughApi(page, "/api/errors", {
    level: "error",
    key: "example:long",
    title,
    message: "Try again later.",
    source: "frontend",
  });
  await captureScreens(page, [
    {
      route: "/notes",
      url: "/notes",
      state: "errors-dismiss-failed-long",
      responses: [
        {
          url: "**/api/errors/*/dismiss",
          status: 500,
          json: { error: { code: "UNAVAILABLE", message: "Try again later." } },
        },
      ],
      steps: [
        ...OPEN_HISTORY.map((step) =>
          "name" in step && step.name === "Error history, 3 open"
            ? { ...step, name: "Error history, 1 open" }
            : step,
        ),
        { role: "button", name: `Dismiss ${title}`, action: "click" },
        {
          role: "dialog",
          name: `"${"x".repeat(80)}…" could not be dismissed`,
          action: "waitFor",
        },
      ],
    },
  ]);
});

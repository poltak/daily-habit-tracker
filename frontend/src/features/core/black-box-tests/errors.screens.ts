import { test } from "./black-box-test.js";
import {
  captureScreens,
  seedThroughApi,
  type Screen,
} from "../tests/browser/screens.js";

const OPEN_HISTORY: NonNullable<Screen["steps"]> = [
  { role: "button", name: "Toggle Sidebar", action: "click", width: "phone" },
  { role: "dialog", name: "Sidebar", action: "waitFor", width: "phone" },
  { role: "button", name: "Error history", action: "click" },
  { role: "dialog", name: "Error history", action: "waitFor" },
];

test("error history states", async ({ page }) => {
  await captureScreens(page, [
    {
      route: "/notes",
      url: "/notes",
      state: "errors-empty",
      steps: OPEN_HISTORY,
    },
  ]);
  for (const level of ["info", "warning", "error"]) {
    await seedThroughApi(page, "/api/errors", {
      level,
      key: `example:${level}`,
      title: `${level} example`,
      message: "The server did not complete the request.",
      source: "backend",
      path: "/notes",
      details: { requestId: `example-${level}`, status: 503 },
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
        { label: "3 open errors", action: "waitFor" },
      ],
    },
    {
      route: "/notes",
      url: "/notes",
      state: "errors-all-levels",
      steps: OPEN_HISTORY,
    },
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
      route: "/notes/:noteId",
      url: "/notes/00000000-0000-4000-8000-000000000000",
      state: "error-toast",
      steps: [
        { role: "heading", name: "Unable to open the note", action: "waitFor" },
      ],
    },
  ]);
});

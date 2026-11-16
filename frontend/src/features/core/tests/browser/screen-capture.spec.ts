import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { captureScreens, type Screen } from "./screens.js";

const REQUEST_FILE = path.resolve(".browser-test/screens/request.json");
const DRAG_PAGE = `<!doctype html>
<main style="min-height:2000px">
  <h1>Ready</h1>
  <button aria-label="Move note" style="touch-action:none">Note</button>
  <section aria-label="Drop target" style="margin-top:80px;height:100px">Drop here</section>
</main>
<script>
  const heading = document.querySelector('h1');
  const source = document.querySelector('button');
  const target = document.querySelector('section');
  let held = false;
  let moves = 0;
  source.addEventListener('pointerdown', () => { held = true; moves = 0; });
  document.addEventListener('pointermove', (event) => {
    if (!held || event.buttons !== 1) return;
    moves += 1;
    const box = target.getBoundingClientRect();
    if (moves > 1 && event.clientY >= box.top) heading.textContent = 'Dragging';
  });
  document.addEventListener('pointerup', () => {
    if (held) heading.textContent = 'Dropped';
    held = false;
  });
  window.addEventListener('resize', () => {
    if (held) {
      heading.textContent = 'Cancelled';
      held = false;
    }
  });
</script>`;

for (const hold of [true, false]) {
  test(`captures pointer drag states with hold=${hold}`, async ({ page }) => {
    const outputDirectory = await mkdtemp(
      path.join(os.tmpdir(), "screen-drag-"),
    );
    const original = await readFile(REQUEST_FILE, "utf8").catch(() => null);
    await mkdir(path.dirname(REQUEST_FILE), { recursive: true });
    await writeFile(
      REQUEST_FILE,
      JSON.stringify({ outputDirectory, routes: [] }),
    );
    await page.route("**/drag-fixture", (route) =>
      route.fulfill({ contentType: "text/html", body: DRAG_PAGE }),
    );
    try {
      const screens: Screen[] = [
        {
          route: "/drag-fixture",
          url: "/drag-fixture",
          steps: [
            {
              action: "drag",
              from: hold
                ? { role: "button", name: "Move note" }
                : { label: "Move note" },
              to: hold
                ? { role: "region", name: "Drop target" }
                : { name: "Drop here" },
              hold,
            },
          ],
        },
      ];
      await captureScreens(page, screens);
      const capture = JSON.parse(
        await readFile(path.join(outputDirectory, "drag-fixture.json"), "utf8"),
      ) as {
        results: {
          file: string;
          measurements: {
            headings: { text: string }[];
            viewport: { height: number };
            document: { height: number };
          };
        }[];
      };
      expect(capture.results).toHaveLength(4);
      for (const result of capture.results) {
        expect(result.measurements.headings[0]?.text).toBe(
          hold ? "Dragging" : "Dropped",
        );
        const png = await readFile(path.join(outputDirectory, result.file));
        expect(png.subarray(1, 4).toString()).toBe("PNG");
        expect(png.readUInt32BE(20)).toBe(
          hold
            ? result.measurements.viewport.height
            : result.measurements.document.height,
        );
      }
      await expect(page.getByRole("heading")).toHaveText("Dropped");
      page.screenshot = async () => {
        throw new Error("Capture failed");
      };
      await expect(captureScreens(page, screens)).rejects.toThrow(
        "Capture failed",
      );
      await expect(page.getByRole("heading")).toHaveText("Dropped");
    } finally {
      if (original === null) {
        await rm(REQUEST_FILE, { force: true });
      } else {
        await writeFile(REQUEST_FILE, original);
      }
      await rm(outputDirectory, { recursive: true, force: true });
    }
  });
}

import { expect } from "@playwright/test";
import { test } from "../../black-box-tests/black-box-test.js";

test("live audio sleeps when paused or off screen and limits reduced-motion paints", async ({
  page,
}) => {
  await page.clock.install();
  await page.addInitScript(() => {
    const clearRect = CanvasRenderingContext2D.prototype.clearRect;
    CanvasRenderingContext2D.prototype.clearRect = function (
      startX,
      startY,
      width,
      height,
    ) {
      const count = Number(Reflect.get(this.canvas, "paintCount") ?? 0);
      Reflect.set(this.canvas, "paintCount", count + 1);
      Reflect.set(this.canvas, "barHeights", []);
      clearRect.call(this, startX, startY, width, height);
    };
    const roundRect = CanvasRenderingContext2D.prototype.roundRect;
    CanvasRenderingContext2D.prototype.roundRect = function (...args) {
      const heights = Reflect.get(this.canvas, "barHeights") as number[];
      heights.push(args[3]);
      roundRect.apply(this, args);
    };
  });
  await page.goto("/components");
  const waveform = page
    .getByRole("region", { name: "Audio", exact: true })
    .locator("canvas");
  const paints = () =>
    waveform.evaluate((canvas) =>
      Number(Reflect.get(canvas, "paintCount") ?? 0),
    );
  await waveform.scrollIntoViewIfNeeded();
  await expect.poll(paints).toBeGreaterThan(5);
  await page.clock.runFor(500);
  const running = await paints();
  expect(running).toBeGreaterThan(5);
  await page
    .getByRole("button", { name: "Pause waveform", exact: true })
    .click();
  await page.clock.runFor(100);
  const paused = await paints();
  await page.clock.runFor(500);
  expect(await paints()).toBe(paused);
  const pausedColor = await waveform.evaluate(
    (canvas) => (canvas as HTMLCanvasElement).getContext("2d")?.fillStyle,
  );
  await waveform.evaluate((canvas) =>
    canvas.ownerDocument.documentElement.classList.toggle("dark"),
  );
  await page.clock.runFor(100);
  expect(await paints()).toBe(paused + 1);
  expect(
    await waveform.evaluate(
      (canvas) => (canvas as HTMLCanvasElement).getContext("2d")?.fillStyle,
    ),
  ).not.toBe(pausedColor);
  await page.clock.runFor(500);
  expect(await paints()).toBe(paused + 1);
  const pausedBars = await waveform.evaluate(
    (canvas) => Reflect.get(canvas, "barHeights") as number[],
  );
  await page
    .getByRole("button", { name: "Resume waveform", exact: true })
    .click();
  await page.clock.runFor(20);
  const resumedBars = await waveform.evaluate(
    (canvas) => Reflect.get(canvas, "barHeights") as number[],
  );
  expect(resumedBars.join(",")).toContain(pausedBars.slice(-15, -5).join(","));
  await page.clock.runFor(500);
  expect(await paints()).toBeGreaterThan(paused + 5);
  await page
    .getByRole("heading", { name: "Component library", exact: true })
    .scrollIntoViewIfNeeded();
  await expect(waveform).not.toBeInViewport();
  await page.clock.runFor(100);
  const hidden = await paints();
  await page.clock.runFor(500);
  expect(await paints()).toBe(hidden);
  const hiddenColor = await waveform.evaluate(
    (canvas) => (canvas as HTMLCanvasElement).getContext("2d")?.fillStyle,
  );
  await waveform.evaluate((canvas) =>
    canvas.ownerDocument.documentElement.classList.toggle("dark"),
  );
  await page.clock.runFor(100);
  expect(await paints()).toBe(hidden + 1);
  expect(
    await waveform.evaluate(
      (canvas) => (canvas as HTMLCanvasElement).getContext("2d")?.fillStyle,
    ),
  ).not.toBe(hiddenColor);
  await page.clock.runFor(500);
  expect(await paints()).toBe(hidden + 1);
  await waveform.scrollIntoViewIfNeeded();
  await page.clock.runFor(500);
  await expect.poll(paints).toBeGreaterThan(hidden);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.runFor(300);
  const reduced = await paints();
  await page.clock.runFor(1000);
  const reducedPaints = (await paints()) - reduced;
  expect(reducedPaints).toBeGreaterThanOrEqual(3);
  expect(reducedPaints).toBeLessThanOrEqual(5);
});

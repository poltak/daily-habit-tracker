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
  await page.clock.fastForward(100);
  const slowFrame = await waveform.evaluate((canvas) => ({
    heights: Reflect.get(canvas, "barHeights") as number[],
    height: (canvas as HTMLCanvasElement).height,
  }));
  expect(slowFrame.heights.slice(-2)).toHaveLength(2);
  for (const height of slowFrame.heights.slice(-2)) {
    expect(height).toBeGreaterThanOrEqual(slowFrame.height * 0.15);
  }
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

  await page.setViewportSize({ width: 390, height: 844 });
  await waveform.scrollIntoViewIfNeeded();
  await page.clock.runFor(500);
  const liveSize = await waveform.evaluate((canvas) => ({
    count: (Reflect.get(canvas, "barHeights") as number[]).length,
    width: canvas.clientWidth,
  }));
  expect(liveSize.count).toBeGreaterThan(0);
  expect(liveSize.count).toBeLessThanOrEqual(Math.floor(liveSize.width / 4));
  const player = page.getByRole("img", {
    name: "Sample audio position waveform",
  });
  const playerSize = () =>
    player.evaluate((svg) => ({
      width: svg.clientWidth,
      bars: Array.from(
        svg.querySelectorAll("rect"),
        (bar) => bar.getBoundingClientRect().width,
      ),
    }));
  await expect
    .poll(async () => (await playerSize()).bars.length)
    .toBeGreaterThan(0);
  const narrow = await playerSize();
  expect(narrow.bars.length).toBeLessThanOrEqual(Math.floor(narrow.width / 4));
  for (const width of narrow.bars) {
    expect(width).toBeGreaterThanOrEqual(2);
  }
});

test("narrow live audio moves each retained sample by one bar step per 50 ms", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(1000);
  await page.addInitScript(() => {
    const requestFrame = globalThis.requestAnimationFrame.bind(globalThis);
    globalThis.requestAnimationFrame = (callback) =>
      requestFrame((time) => {
        Reflect.set(globalThis, "frameTime", time);
        callback(time);
      });
    const clearRect = CanvasRenderingContext2D.prototype.clearRect;
    CanvasRenderingContext2D.prototype.clearRect = function (...args) {
      const frames = (Reflect.get(this.canvas, "frames") ?? []) as unknown[];
      frames.push({
        time: Number(Reflect.get(globalThis, "frameTime")),
        bars: [],
      });
      Reflect.set(this.canvas, "frames", frames);
      clearRect.apply(this, args);
    };
    const roundRect = CanvasRenderingContext2D.prototype.roundRect;
    CanvasRenderingContext2D.prototype.roundRect = function (...args) {
      const frames = Reflect.get(this.canvas, "frames") as {
        bars: { x: number; height: number }[];
      }[];
      frames.at(-1)?.bars.push({ x: args[0], height: args[3] });
      roundRect.apply(this, args);
    };
  });
  await page.goto("/components");
  const waveform = page.getByRole("img", {
    name: "Running live waveform",
    exact: true,
  });
  await waveform.scrollIntoViewIfNeeded();
  await expect
    .poll(async () => {
      await page.clock.runFor(50);
      return waveform.evaluate((canvas) => {
        const frames = Reflect.get(canvas, "frames") as
          { bars: unknown[] }[] | undefined;
        return frames?.some((frame) => frame.bars.length > 0) ?? false;
      });
    })
    .toBe(true);
  await waveform.evaluate((canvas) => Reflect.set(canvas, "frames", []));
  await expect
    .poll(async () => {
      await page.clock.runFor(200);
      return waveform.evaluate(
        (canvas) => (Reflect.get(canvas, "frames") as unknown[]).length,
      );
    })
    .toBeGreaterThan(5);
  const { frames, step, count } = await waveform.evaluate((canvas) => ({
    frames: Reflect.get(canvas, "frames") as {
      time: number;
      bars: { x: number; height: number }[];
    }[],
    step:
      (canvas as HTMLCanvasElement).width / Math.floor(canvas.clientWidth / 4),
    count: Math.floor(canvas.clientWidth / 4),
  }));
  expect(count).toBeLessThan(100);
  expect(frames.length).toBeGreaterThan(5);
  let boundaries = 0;
  for (let index = 1; index < frames.length; index += 1) {
    const previous = frames[index - 1]!;
    const current = frames[index]!;
    const bar = previous.bars[20]!;
    const retained = current.bars.find(
      (candidate) => candidate.height === bar.height,
    );
    expect(retained).toBeDefined();
    expect(bar.x - retained!.x).toBeCloseTo(
      ((current.time - previous.time) / 50) * step,
      5,
    );
    if (current.bars[20]!.height !== bar.height) {
      boundaries += 1;
    }
  }
  expect(boundaries).toBeGreaterThan(0);
});

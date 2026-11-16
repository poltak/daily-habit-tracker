import { useEffect, useEffectEvent, useRef } from "react";
import { useReducedMotion } from "../../vendor/audiocn/hooks/use-reduced-motion.js";
import { useVisibility } from "../../vendor/audiocn/hooks/use-visibility.js";
import { useFrameSource } from "../../vendor/audiocn/hooks/use-frame-source.js";
import {
  createFrameTask,
  createPainterClock,
} from "../../vendor/audiocn/lib/audio/frame-loop.js";
import { clamp } from "../../vendor/audiocn/lib/audio/decibels.js";
import type {
  FrameSource,
  VisualFrame,
} from "../../vendor/audiocn/lib/audio/types.js";

export interface LiveWaveformProps {
  label: string;
  getLevel?: () => number;
  source?: FrameSource<VisualFrame>;
  paused?: boolean;
}

const SAMPLE_MS = 50;
const BAR_COUNT = 100;

export function LiveWaveform({
  label,
  getLevel,
  source,
  paused = false,
}: LiveWaveformProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const taskRef = useRef<ReturnType<typeof createFrameTask> | null>(null);
  const visible = useVisibility(canvasRef, () => taskRef.current?.wake());
  const reducedMotion = useReducedMotion();
  const sourceLevel = useRef(0);
  useFrameSource(
    source,
    (frame) => {
      if (!visible.current) {
        return;
      }
      const index =
        (frame.historyStart + frame.historyLength - 1) % frame.history.length;
      sourceLevel.current =
        frame.historyLength > 0 ? (frame.history[index] ?? 0) : 0;
    },
    { enabled: !paused },
  );
  const readSample = useEffectEvent(() => ({
    paused,
    reducedMotion,
    level: paused ? 0 : (getLevel?.() ?? sourceLevel.current),
  }));

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    const view = canvas?.ownerDocument.defaultView;
    if (!canvas || !context || !view) {
      return;
    }
    const clock = createPainterClock();
    const history = Array<number>(BAR_COUNT).fill(0);
    const samples = { lastSample: 0, lastPaint: -Infinity, peak: 0 };
    const task = createFrameTask((frameTime) => {
      const now = clock(frameTime);
      if (!visible.current) {
        samples.lastSample = now;
        return false;
      }
      const sample = readSample();
      if (!sample.paused) {
        const level = Number.isFinite(sample.level)
          ? clamp(sample.level, 0, 1)
          : 0;
        samples.peak = Math.max(samples.peak, level);
        while (now - samples.lastSample >= SAMPLE_MS) {
          history.shift();
          history.push(samples.peak);
          samples.peak = 0;
          samples.lastSample += SAMPLE_MS;
        }
      } else {
        samples.lastSample = now;
      }
      if (
        sample.reducedMotion &&
        !sample.paused &&
        now - samples.lastPaint < 250
      ) {
        return true;
      }
      samples.lastPaint = now;
      const scale = view.devicePixelRatio || 1;
      const width = Math.round(canvas.clientWidth * scale);
      const height = Math.round(canvas.clientHeight * scale);
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      context.clearRect(0, 0, width, height);
      context.fillStyle = view.getComputedStyle(canvas).color;
      const step = width / (BAR_COUNT - 1);
      const barWidth = Math.max(scale, step * 0.55);
      const shift =
        sample.paused || sample.reducedMotion
          ? 0
          : ((now - samples.lastSample) / SAMPLE_MS) * step;
      for (let index = 0; index < BAR_COUNT; index += 1) {
        const position = index * step - shift;
        if (position + barWidth < 0) {
          continue;
        }
        const barHeight = Math.max(0.04, history[index] ?? 0) * height;
        context.beginPath();
        context.roundRect(
          position,
          (height - barHeight) / 2,
          barWidth,
          barHeight,
          barWidth / 2,
        );
        context.fill();
      }
      return !sample.paused;
    });
    taskRef.current = task;
    return () => {
      task.stop();
      taskRef.current = null;
    };
  }, [visible]);

  useEffect(() => {
    if (!paused || reducedMotion) {
      taskRef.current?.wake();
    }
  }, [paused, reducedMotion]);

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={label}
      data-paused={paused || undefined}
      className="block h-10 w-full text-primary data-paused:text-muted-foreground"
    />
  );
}

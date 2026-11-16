import { resampleLevels } from "../../vendor/audiocn/lib/audio/bands.js";
import { clamp } from "../../vendor/audiocn/lib/audio/decibels.js";

export interface WaveformProps {
  label: string;
  bars: readonly number[];
  durationMs?: number;
  positionMs?: number;
  marks?: readonly number[];
}

export function Waveform({
  label,
  bars,
  durationMs = 0,
  positionMs = 0,
  marks = [],
}: WaveformProps) {
  const levels = resampleLevels(
    bars,
    0,
    bars.length,
    new Float32Array(Math.min(bars.length, 100)),
  );
  const progress = durationMs > 0 ? clamp(positionMs / durationMs, 0, 1) : 0;
  const cuts = new Set(
    marks
      .filter((mark) => mark > 0 && mark < durationMs)
      .map((mark) => Math.floor((mark / durationMs) * levels.length)),
  );
  return (
    <svg
      role="img"
      className="block h-10 w-full fill-none"
      viewBox={`0 0 ${Math.max(levels.length * 4, 1)} 40`}
      preserveAspectRatio="none"
      aria-label={label}
    >
      <title>{label}</title>
      {levels.length === 0 && (
        <path
          vectorEffect="non-scaling-stroke"
          d="M0 20H1"
          className="stroke-muted-foreground stroke-2"
        />
      )}
      {Array.from(levels, (level, index) => {
        const height = Math.max(
          2,
          (Number.isFinite(level) ? clamp(level, 0, 1) : 0) * 40,
        );
        return (
          <rect
            key={index}
            x={index * 4 + 1}
            y={(40 - height) / 2}
            width={2}
            height={height}
            rx={1}
            className={
              cuts.has(index)
                ? "fill-warning"
                : index < progress * levels.length
                  ? "fill-primary"
                  : "fill-muted-foreground"
            }
          />
        );
      })}
    </svg>
  );
}

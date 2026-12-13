// Lightweight hand-rolled SVG charts — no charting dependency.

export interface DayActivity {
  date: string; // YYYY-MM-DD (local)
  count: number;
}

/** GitHub-style contribution calendar: weeks as columns, Mon-Sun rows. */
export function StreakCalendar({ days }: { days: DayActivity[] }) {
  const weeks = Math.ceil(days.length / 7);
  const cell = 12;
  const gap = 3;
  const width = weeks * (cell + gap);
  const height = 7 * (cell + gap);

  function fill(count: number): string {
    if (count === 0) return '#27272a';
    if (count === 1) return '#064e3b';
    if (count <= 3) return '#059669';
    return '#34d399';
  }

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full"
      role="img"
      aria-label="practice activity calendar"
    >
      {days.map((d, i) => {
        const col = Math.floor(i / 7);
        const row = i % 7;
        return (
          <rect
            key={d.date}
            x={col * (cell + gap)}
            y={row * (cell + gap)}
            width={cell}
            height={cell}
            rx={2}
            fill={fill(d.count)}
          >
            <title>{`${d.date}: ${d.count} session${d.count === 1 ? '' : 's'}`}</title>
          </rect>
        );
      })}
    </svg>
  );
}

export interface TrendPoint {
  label: string;
  value: number;
}

/** Minimal line chart with dots, gridlines and first/last labels. */
export function TrendChart({
  points,
  color,
  unit = '',
  height = 120,
}: {
  points: TrendPoint[];
  color: string;
  unit?: string;
  height?: number;
}) {
  if (points.length === 0) {
    return <div className="flex h-28 items-center justify-center text-sm text-zinc-600">No data yet</div>;
  }
  const width = 320;
  const pad = 10;
  const max = Math.max(...points.map((p) => p.value), 1);
  const min = Math.min(...points.map((p) => p.value), 0);
  const span = max - min || 1;
  const x = (i: number) =>
    points.length === 1 ? width / 2 : pad + (i / (points.length - 1)) * (width - pad * 2);
  const y = (v: number) => height - pad - ((v - min) / span) * (height - pad * 2);
  const path = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');

  return (
    <div>
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full" role="img" aria-label="trend chart">
        {[0.25, 0.5, 0.75].map((f) => (
          <line
            key={f}
            x1={pad}
            x2={width - pad}
            y1={pad + f * (height - pad * 2)}
            y2={pad + f * (height - pad * 2)}
            stroke="#27272a"
            strokeDasharray="3 3"
          />
        ))}
        <path d={path} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" />
        {points.map((p, i) => (
          <circle key={i} cx={x(i)} cy={y(p.value)} r={2.5} fill={color}>
            <title>{`${p.label}: ${p.value}${unit}`}</title>
          </circle>
        ))}
      </svg>
      <div className="mt-1 flex justify-between font-mono text-[10px] text-zinc-500">
        <span>{points[0].label}</span>
        <span>
          latest {points[points.length - 1].value}
          {unit}
        </span>
        <span>{points[points.length - 1].label}</span>
      </div>
    </div>
  );
}

export interface BreakdownRow {
  label: string;
  value: number;
  color: string;
}

/** Horizontal bar breakdown (cards by source). */
export function SourceBars({ rows }: { rows: BreakdownRow[] }) {
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <div className="space-y-3">
      {rows.map((r) => (
        <div key={r.label}>
          <div className="flex items-baseline justify-between text-sm">
            <span className="text-zinc-400">{r.label}</span>
            <span className="font-mono text-zinc-200">{r.value}</span>
          </div>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-zinc-800">
            <div
              className="h-full rounded-full"
              style={{ width: `${(r.value / max) * 100}%`, backgroundColor: r.color }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}
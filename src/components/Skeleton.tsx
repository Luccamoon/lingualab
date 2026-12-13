interface Props {
  rows?: number;
  label?: string;
}

/** Loading placeholder with shimmer; respects prefers-reduced-motion via CSS. */
export function Skeleton({ rows = 3, label = 'Loading content' }: Props) {
  return (
    <div role="status" aria-label={label} className="space-y-3 py-4">
      <span className="sr-only">{label}…</span>
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          aria-hidden="true"
          className="h-14 animate-pulse rounded-xl border border-zinc-800 bg-zinc-900/60"
          style={{ animationDelay: `${i * 120}ms` }}
        />
      ))}
    </div>
  );
}
interface Props {
  label: string;
  value: string | number;
  hint?: string;
}

export function StatCard({ label, value, hint }: Props) {
  return (
    <div className="flex h-full flex-col rounded-xl border border-zinc-800 bg-zinc-900/60 px-4 py-3">
      {/* Reserve two lines: a bilingual label that wraps used to push this card's value
          below the ones beside it, so the row read as a ragged baseline. */}
      <div className="min-h-[2.25rem] text-xs uppercase leading-snug tracking-wide text-zinc-500">{label}</div>
      <div className="mt-1 font-mono text-2xl text-zinc-100">{value}</div>
      {hint ? <div className="mt-0.5 text-xs text-zinc-500">{hint}</div> : null}
    </div>
  );
}

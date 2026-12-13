import { judge } from '../lib/typing';

interface Props {
  target: string;
  typed: string;
  revealed: boolean;
}

/** Per-letter boxes: green correct, red wrong, dim not-yet-typed. */
export function CharFeedback({ target, typed, revealed }: Props) {
  const verdicts = judge(target, typed);
  return (
    <div className="flex flex-wrap justify-center gap-1.5" aria-label="letter feedback">
      {verdicts.map((v, i) => {
        let cls = 'border-zinc-700 text-zinc-500';
        if (revealed) {
          cls =
            v.state === 'correct'
              ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-300'
              : v.state === 'wrong'
                ? 'border-rose-500/60 bg-rose-500/10 text-rose-300'
                : 'border-amber-500/50 bg-amber-500/10 text-amber-300';
        } else if (v.state === 'correct') {
          cls = 'border-emerald-500/60 bg-emerald-500/10 text-emerald-300';
        } else if (v.state === 'wrong') {
          cls = 'border-rose-500/60 bg-rose-500/10 text-rose-300';
        }
        const shown = revealed ? v.expected : (v.typed ?? '');
        return (
          <span
            key={i}
            className={`flex h-11 w-9 items-center justify-center rounded-md border font-mono text-xl ${cls}`}
          >
            {shown === ' ' ? '␣' : shown}
          </span>
        );
      })}
    </div>
  );
}
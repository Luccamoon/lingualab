import type { ReactNode } from 'react';

interface Props {
  title: string;
  hint?: string;
  action?: ReactNode;
}

export function EmptyState({ title, hint, action }: Props) {
  return (
    <div className="rounded-xl border border-dashed border-zinc-700 bg-zinc-900/40 px-6 py-10 text-center">
      <div aria-hidden="true" className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-zinc-800 text-lg">
        ◇
      </div>
      <h3 className="text-sm font-semibold text-zinc-200">{title}</h3>
      {hint ? <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-zinc-400">{hint}</p> : null}
      {action ? <div className="mt-4 flex justify-center">{action}</div> : null}
    </div>
  );
}
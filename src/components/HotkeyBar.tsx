'use client';

import { useI18n } from '../lib/i18n';

const KEYS: [string, string][] = [
  ['Enter', 'submit / continue'],
  ['Tab', 'skip word'],
  ['Alt+R', 'replay audio'],
  ['Ctrl+Enter', 'reveal answer'],
];

export function HotkeyBar() {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1 text-xs text-zinc-500">
      {KEYS.map(([key, label]) => (
        <span key={key} className="flex items-center gap-1.5">
          <kbd className="rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 font-mono text-[11px] text-zinc-300">
            {key}
          </kbd>
          {t(label)}
        </span>
      ))}
    </div>
  );
}
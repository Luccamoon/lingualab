import type { Config } from 'tailwindcss';

export default {
  darkMode: 'class',
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
      colors: {
        // Accessibility: remap low-contrast zinc shades so muted text on the
        // near-black background clears WCAG AA (4.5:1) for normal-size text.
        zinc: {
          500: '#a1a1aa', // was #71717a (~3.9:1) -> zinc-400 value (~7:1)
          600: '#a1a1aa', // was #52525b (~2.5:1)
        },
      },
    },
  },
  plugins: [],
} satisfies Config;
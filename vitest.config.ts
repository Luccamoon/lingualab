import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
  resolve: {
    // Route handlers import through `@/`; without this alias no test can import them.
    alias: { '@': path.resolve(__dirname, 'src') },
  },
});
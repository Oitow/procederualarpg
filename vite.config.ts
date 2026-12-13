import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  build: { rolldownOptions: { input: { main: 'index.html', probe: 'probe.html' } } },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});

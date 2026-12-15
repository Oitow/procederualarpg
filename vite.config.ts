import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  build: {
    rolldownOptions: { input: { main: 'index.html', lab: 'lab/index.html', grim: 'lab/grim.html', breed: 'lab/breed.html' } },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});

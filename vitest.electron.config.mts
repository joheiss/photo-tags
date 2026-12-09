import { defineConfig } from 'vitest/config';

// Unit tests for the Electron main-process code (runs in plain Node, no Electron needed).
export default defineConfig({
  test: {
    include: ['electron/**/*.spec.ts'],
    environment: 'node',
  },
});

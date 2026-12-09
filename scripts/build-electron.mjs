// Bundles the Electron main and preload scripts into dist-electron/.
// Bundling matters for the preload: a sandboxed preload may only require('electron'),
// so the shared IPC contract has to be inlined.
import { build } from 'esbuild';

const watch = process.argv.includes('--watch');

const common = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node24',
  sourcemap: true,
  external: ['electron'],
  logLevel: 'info',
};

const configs = [
  { ...common, entryPoints: ['electron/main.ts'], outfile: 'dist-electron/main.js' },
  { ...common, entryPoints: ['electron/preload.ts'], outfile: 'dist-electron/preload.js' },
];

if (watch) {
  const { context } = await import('esbuild');
  for (const config of configs) await (await context(config)).watch();
} else {
  await Promise.all(configs.map((config) => build(config)));
}

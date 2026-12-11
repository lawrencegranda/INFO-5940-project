import { build } from 'esbuild';
import { copyFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const source = new URL('../src/extension/', import.meta.url);
const output = new URL('../dist/extension/', import.meta.url);
await mkdir(output, { recursive: true });
await build({ absWorkingDir: root, entryPoints: ['src/extension/popup.ts', 'src/extension/background.ts', 'src/extension/capture.ts'],
  outdir: 'dist/extension', bundle: true, platform: 'browser', format: 'iife' });
for (const name of ['manifest.json', 'popup.html', 'popup.css']) {
  await copyFile(new URL(name, source), new URL(name, output));
}

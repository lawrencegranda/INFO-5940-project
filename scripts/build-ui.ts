// Builds the library page into dist/ui/ (plan Step 1). `npm start` runs this
// first, so the page the library serves always matches the source.
import { copyFileSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = join(root, "src", "ui");

export const DEFAULT_UI_OUT = join(root, "dist", "ui");

export async function buildUi(outDir: string = DEFAULT_UI_OUT): Promise<void> {
  // Start clean so a file removed from the source is not still served.
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  await build({
    entryPoints: [join(source, "main.tsx")],
    outfile: join(outDir, "main.js"),
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    jsx: "automatic",
    minify: true,
    define: { "process.env.NODE_ENV": '"production"' },
    logLevel: "warning",
  });
  copyFileSync(join(source, "index.html"), join(outDir, "index.html"));
  // Bundle the shared token import into the already-allowlisted stylesheet.
  await build({
    entryPoints: [join(source, "styles.css")],
    outfile: join(outDir, "styles.css"),
    bundle: true,
    logLevel: "warning",
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await buildUi();
  console.log(`Library page built in ${DEFAULT_UI_OUT}`);
}

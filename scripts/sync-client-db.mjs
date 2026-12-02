#!/usr/bin/env node
/**
 * Regenerate the browser bundle.
 *
 * `index.html` loads `alpha_db.js` from the repository root so static mode works
 * from the filesystem, but the TypeScript source is `src/client/alpha_db.ts`.
 * `tsc` emits to `dist/client/alpha_db.js`, so this step copies the compiled
 * output back to the served path. Keeping it in the build means the two can
 * never drift apart.
 */
import { copyFileSync, existsSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const built = join(root, "dist", "client", "alpha_db.js");
const served = join(root, "alpha_db.js");

if (!existsSync(built)) {
  console.error(
    `[sync-client-db] ${relative(root, built)} is missing. Run "npx tsc" before this step.`
  );
  process.exit(1);
}

const builtSource = readFileSync(built, "utf-8");

if (existsSync(served) && readFileSync(served, "utf-8") === builtSource) {
  console.log("[sync-client-db] alpha_db.js is already up to date.");
  process.exit(0);
}

copyFileSync(built, served);
console.log("[sync-client-db] Regenerated alpha_db.js from dist/client/alpha_db.js.");

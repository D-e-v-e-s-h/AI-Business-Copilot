import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Copies the widget's library build into this app's `public/` so the simulated
 * customer page can load it exactly as a real customer would - through a plain
 * `<script src="/widget.js">` tag, not a bundler import. Importing it as a
 * module would test a path no customer uses.
 *
 * Missing build is a warning, not a failure: demo-host must still boot so the
 * page can say what is missing and how to produce it.
 */

const here = dirname(fileURLToPath(import.meta.url));
const source = join(here, "..", "..", "widget", "dist", "widget.js");
const targetDirectory = join(here, "..", "public");
const target = join(targetDirectory, "widget.js");

if (!existsSync(source)) {
  console.warn(`[demo-host] widget bundle not found at ${source}. Run \`pnpm --filter @copilot/widget build\` first.`);
  process.exit(0);
}

mkdirSync(targetDirectory, { recursive: true });
copyFileSync(source, target);
console.log(`[demo-host] copied widget bundle to ${target}`);

import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/**
 * Vite library mode, IIFE output.
 *
 * React and ReactDOM are deliberately NOT externalised: the bundle is dropped
 * into an arbitrary customer page via `<script src="widget.js">`, which has no
 * module loader and no guarantee of a React on the page - and if it had one, it
 * would be a version we do not control. A standalone bundle is the price of the
 * `<script>` tag contract the architecture specifies.
 *
 * Output is a single `dist/widget.js` with CSS inlined, because the widget
 * styles its own Shadow DOM and a separate stylesheet would never reach inside
 * it.
 */
export default defineConfig({
  plugins: [react()],
  define: {
    // React reads this at runtime; without it the IIFE build throws on
    // `process is not defined` in a plain browser page.
    "process.env.NODE_ENV": JSON.stringify("production")
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    cssCodeSplit: false,
    lib: {
      entry: "src/index.ts",
      name: "AIBusinessCopilot",
      formats: ["iife"],
      fileName: () => "widget.js"
    },
    rollupOptions: {
      output: {
        extend: true
      }
    }
  }
});

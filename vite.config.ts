import { resolve } from "node:path";
import { defineConfig } from "vite";
import { cspPlugin, serviceWorkerPlugin } from "./scripts/sw-plugin.ts";

// BASE_PATH lets the bundle live under a path (e.g. /weight-tracker/ on a
// project Pages site); the default is the root of a custom domain.
const base = process.env["BASE_PATH"] ?? "/";

export default defineConfig({
  base,
  publicDir: "public",
  plugins: [cspPlugin(), serviceWorkerPlugin(base)],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2022",
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, "index.html"),
        graph: resolve(import.meta.dirname, "graph/index.html"),
        settings: resolve(import.meta.dirname, "settings/index.html"),
        stats: resolve(import.meta.dirname, "stats/index.html"),
        privacy: resolve(import.meta.dirname, "privacy/index.html"),
        terms: resolve(import.meta.dirname, "terms/index.html"),
      },
    },
  },
  preview: { port: 4173, strictPort: true },
  server: { port: 5173 },
});

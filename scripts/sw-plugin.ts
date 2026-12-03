// Build-time plugins for the static bundle (ADR-016):
//  * `serviceWorkerPlugin` emits sw.js listing every built file as the app
//    shell, under a cache name derived from the bundle's content, so a new
//    build always replaces the old shell (the SHELL_CACHE bump, automated).
//  * `cspPlugin` injects the strict Content-Security-Policy meta tag: own
//    origin, plus exactly the origins the replica adapters need (D-11 /
//    ADR-016 script policy). A static meta tag cannot change once a replica
//    is attached, so the provider origins are named statically and the
//    provider script is injected only after attach (app/shell/replica.ts);
//    with no replica attached the page makes no request to them (pinned by
//    the acceptance suite). Build only: the dev server's HMR client needs a
//    websocket the policy would refuse.
import { createHash } from "node:crypto";
import type { Plugin } from "vite";

/** The provider origins a replica adapter reaches, per directive. Google
 * Drive: the GIS script and its popup, plus the Drive API. Dropbox: the
 * token and API hosts only; its consent is a navigation to www.dropbox.com,
 * which no fetch directive governs, and it needs no script. */
export const REPLICA_ORIGINS = {
  script: ["https://accounts.google.com"],
  frame: ["https://accounts.google.com"],
  connect: ["https://accounts.google.com", "https://www.googleapis.com", "https://api.dropboxapi.com", "https://content.dropboxapi.com"],
} as const;

export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  `script-src 'self' ${REPLICA_ORIGINS.script.join(" ")}`,
  "style-src 'self'",
  "img-src 'self' data:",
  `connect-src 'self' ${REPLICA_ORIGINS.connect.join(" ")}`,
  `frame-src ${REPLICA_ORIGINS.frame.join(" ")}`,
  "manifest-src 'self'",
  "worker-src 'self'",
  "font-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

export function cspPlugin(): Plugin {
  return {
    name: "weight-tracker-csp",
    apply: "build",
    transformIndexHtml(html) {
      return html.replace(
        '<meta charset="utf-8">',
        `<meta charset="utf-8">\n  <meta http-equiv="Content-Security-Policy" content="${CONTENT_SECURITY_POLICY}">`,
      );
    },
  };
}

export function serviceWorkerPlugin(base: string): Plugin {
  return {
    name: "weight-tracker-service-worker",
    apply: "build",
    writeBundle: {
      sequential: true,
      order: "post",
      async handler(options) {
        const { readFile, writeFile, readdir, stat } = await import("node:fs/promises");
        const { join, relative } = await import("node:path");
        const outDir = options.dir ?? "dist";
        const files: string[] = [];
        async function walk(dir: string): Promise<void> {
          for (const name of await readdir(dir)) {
            const full = join(dir, name);
            if ((await stat(full)).isDirectory()) await walk(full);
            else files.push(relative(outDir, full).split("\\").join("/"));
          }
        }
        await walk(outDir);
        const shell = files.filter((f) => f !== "sw.js").sort();
        const hash = createHash("sha256");
        for (const file of shell) {
          hash.update(file);
          hash.update(await readFile(join(outDir, file)));
        }
        const urls = shell.map((f) => base + f.replace(/(^|\/)index\.html$/, "$1"));
        const cacheName = `weight-tracker-shell-${hash.digest("hex").slice(0, 16)}`;
        await writeFile(join(outDir, "sw.js"), serviceWorkerSource(cacheName, urls, base));
      },
    },
  };
}

function serviceWorkerSource(cacheName: string, urls: string[], base: string): string {
  return `// App-shell service worker: the whole static bundle is the shell (ADR-016).
// Network-first with cache fallback, GET only; a navigation that cannot reach
// the network is served the cached page, so the morning entry works offline.
const SHELL_CACHE = ${JSON.stringify(cacheName)};
const APP_SHELL = ${JSON.stringify(urls, null, 1)};
const BASE = ${JSON.stringify(base)};

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(SHELL_CACHE).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((names) =>
      Promise.all(names.filter((name) => name !== SHELL_CACHE).map((name) => caches.delete(name))),
    ).then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(SHELL_CACHE).then((cache) => cache.put(event.request, copy)).catch(() => {});
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(event.request, { ignoreSearch: true });
        if (cached) return cached;
        if (event.request.mode === "navigate") {
          const page = await caches.match(url.pathname.endsWith("/") ? url.pathname : url.pathname + "/");
          if (page) return page;
          return caches.match(BASE);
        }
        return Response.error();
      }),
  );
});
`;
}

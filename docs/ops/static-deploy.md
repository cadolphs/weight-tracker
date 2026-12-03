# Static deploy of the app (ADR-016, slice 1)

The TypeScript app is a static bundle built by `npm run build` into `dist/`
and deployed by the `pages` job in `.github/workflows/ci-deploy.yml` on every
push to `main`. The Fly deploy stays beside it until slice 2 retires the
server. Nothing in the bundle talks to any server: the record is a working
copy in the browser's IndexedDB.

## Human steps (once)

1. **Enable GitHub Pages with Actions as the source.** Repository → Settings
   → Pages → Build and deployment → Source: *GitHub Actions*. Until this is
   done the `pages` job fails at `deploy-pages` and nothing else is affected.
2. **Attach the owner's domain.** Settings → Pages → Custom domain: enter the
   host (e.g. `weight.example.org`), tick *Enforce HTTPS* once the certificate
   is issued. At the DNS provider add a `CNAME` for that host pointing to
   `<owner>.github.io`. Then commit a `public/CNAME` file holding the bare
   host name so a redeploy never drops the domain. The bundle assumes it is
   served at the root of a host (`base: "/"`); for a project page under
   `https://<owner>.github.io/weight-tracker/` build with
   `BASE_PATH=/weight-tracker/ npm run build` instead (set it as a workflow
   `env`).
3. **Check on an Android phone.** Open the URL in Chrome, install to the home
   screen from the browser menu, open the installed app, import an exported
   document from Settings, and compare the trend line with the hosted app
   for the same record (the "done when" of issue #8). Then turn on airplane
   mode and confirm the entry screen still opens and saves.

## The Google Drive replica (slice 2)

The bundle offers "Attach Google Drive" only when it was built with
`VITE_GOOGLE_CLIENT_ID` set (a public OAuth Web client id, not a secret).
`scripts/ops/google-drive-setup.sh` walks through registering the app with
Google and sets the id as a GitHub repository variable; the `app-gates` job
passes `vars.VITE_GOOGLE_CLIENT_ID` to `npm run build`. Without it the
settings page says the provider is not set up on this site and everything
else works as in slice 1.

## The Dropbox replica (slice 3)

The bundle offers "Attach Dropbox" only when it was built with
`VITE_DROPBOX_APP_KEY` set (the Dropbox app key, public by nature; the app
secret is never used, since the browser flow is PKCE). `scripts/ops/dropbox-setup.sh`
walks through creating the app in the Dropbox App Console (scoped access,
App folder, `files.content.read` and `files.content.write`, the settings
page as the redirect URI) and sets the key as a GitHub repository variable;
`app-gates` passes `vars.VITE_DROPBOX_APP_KEY` to `npm run build`. Dropbox
sends the person to its own consent page and back to `<origin>/settings/`
with a code; that exact URL must be registered as a redirect URI, so a
change of domain means a change in the App Console too. Until Dropbox
approves the app for production, only the owner's account and up to 50
invited accounts can attach; the wizard's last stages cover the
production-approval request with the privacy page as the policy URL.

## What the deploy ships

- `index.html`, `graph/`, `settings/`, `stats/`, `privacy/`, `terms/`, the
  hashed `assets/`, `manifest.webmanifest`, `icon.svg` with its PNG
  rasters (`npm run icons` regenerates them from the SVG), and `sw.js`.
- The service worker precaches the whole bundle under a cache name derived
  from the bundle's content, so every build replaces the previous shell;
  fetches are network-first with cache fallback, GET only.
- A strict Content-Security-Policy meta tag on every page: `default-src
  'self'`, `script-src 'self' https://accounts.google.com`, `connect-src
  'self' https://accounts.google.com https://www.googleapis.com
  https://api.dropboxapi.com https://content.dropboxapi.com`,
  `frame-src https://accounts.google.com`, no inline script, no other
  origin. The provider origins are named statically because a meta tag cannot
  change at runtime; the Google script is injected only after Google Drive is
  attached, Dropbox needs no script and its consent page is a navigation
  (which no fetch directive governs), and the acceptance suite pins that an
  unattached page makes no request to any provider origin. GitHub Pages
  cannot send custom headers, which is why the policy is a meta tag.
  (If the host moves to Cloudflare Pages, the same policy can also go in a
  `_headers` file.)

## Gates, locally

```
npm run typecheck        # TypeScript strict
npm test                 # vitest: goldens, unit, fast-check properties
npm run build            # the bundle + sw.js + CSP
npm run test:acceptance  # Playwright against the built bundle (builds first)
npm run mutate           # Stryker on app/core (gate >= 80 %); scope with --mutate <file>
npm run goldens          # regenerate goldens from the Python core (uv)
uv run pytest -q         # the Python suite still passes until slice 2
```

Regenerate the goldens whenever the Python core changes (it should not: ADR-004,
006, 011 and 012 are frozen) and commit the result; the TS suite asserts them
bit-for-bit. Slice 2 runs `uv run python scripts/goldens/generate.py --db
<weight.db>` against the owner's real record before the Python core is deleted;
that golden is private and not committed.

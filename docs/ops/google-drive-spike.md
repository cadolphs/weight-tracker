# Google Drive replica: the spike (ADR-016, slice 2)

Issue #9 asks for a spike before the adapter is built out: Google sign-in
from an installed PWA on Android Chrome, a scope limited to files the app
created, and silent token renewal across days without a visible redirect.
The desk research is done and fixed the adapter's shape; the on-device
checks need a real phone and a real client id and are a human procedure,
driven by `scripts/ops/google-drive-setup.sh` (stages 9 to 11), which
records each verdict in `docs/ops/google-drive-spike-results.md`.

## What the desk research settled (December 2026)

Sources: Google Identity Services JavaScript reference and token-model
guide, the GIS client-id setup page (CSP section), Drive API v3 reference
for `files.list` and uploads, and the Drive API scopes page.

- **Library and model.** GIS is loaded from
  `https://accounts.google.com/gsi/client` (Google says not to self-host
  it). The browser-only *token model* is
  `google.accounts.oauth2.initTokenClient({client_id, scope, callback,
  error_callback, prompt})` and `tokenClient.requestAccessToken({prompt})`.
  There is no client secret and no redirect: the consent runs in a popup
  and the `TokenResponse` (`access_token`, `expires_in`, `scope`,
  `token_type`, or `error`) arrives in the callback. `error_callback`
  receives `popup_failed_to_open`, `popup_closed` or `unknown`.
- **Lifetime and renewal.** Access tokens are short-lived (about an hour,
  `expires_in`). The token model has no refresh token. Google's guide says
  to obtain a new token by calling `requestAccessToken()` again "from a
  user-driven event such as a button press"; its own multi-page sample
  calls it at load time. `prompt: ""` asks for a token with no consent or
  chooser when the person already granted the scope: the popup opens and
  closes itself. Whether a browser lets that popup open with no tap behind
  it, in an installed PWA, is exactly the open spike question (S4, S5).
- **Scope.** `https://www.googleapis.com/auth/drive.file` is listed by
  Google as a non-sensitive scope: per-file access to files the app
  created or the person opened with it. Apps using only non-sensitive
  scopes need only basic verification; the consent text reads "See, edit,
  create, and delete only the specific Google Drive files you use with
  this app".
- **Drive v3 REST, four calls.** Locate: `GET
  https://www.googleapis.com/drive/v3/files?q=name = 'weight-tracker.json'
  and trashed = false&spaces=drive&fields=files(id,name)`; under
  `drive.file` the list only ever returns files the app created. Create:
  `POST https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart`
  with a `multipart/related` body whose first part is the JSON metadata
  (`{"name": "weight-tracker.json", "mimeType": "application/json"}`) and
  whose second part is the document. Read: `GET
  /drive/v3/files/{id}?alt=media`. Update: `PATCH
  /upload/drive/v3/files/{id}?uploadType=media` with the document as the
  body. A 401 means the token is no longer honoured; a 404 on the id means
  the person deleted the file, which is then created again.
- **CSP.** Google's setup page asks for `https://accounts.google.com/gsi/client`
  in `script-src`, `https://accounts.google.com/gsi/` in `frame-src` and
  `connect-src`, and `https://accounts.google.com/gsi/style` in `style-src`.
  The bundle names the two origins (`https://accounts.google.com`,
  `https://www.googleapis.com`) statically because a meta-tag policy on
  GitHub Pages cannot change once a replica is attached; the script is
  injected only after attach. `style-src` was left at `'self'`: the token
  popup renders in its own window and needs no styles on our page. If the
  spike shows a console CSP violation on `gsi/style`, add that one URL.

## The adapter's shape, as the research fixed it

`app/shell/google-drive.ts`, behind the port in `app/shell/replica.ts`:

- `attach()` always runs from a gesture (the settings button) and always
  asks with `prompt: "select_account"`, so the person sees whose Drive
  they are attaching.
- Sync's own renewal is quiet: when the stored token is within a minute
  of its expiry, or a request answers 401, the adapter calls
  `requestAccessToken({prompt: ""})` once and retries. If that is refused
  (`popup_failed_to_open`, `popup_closed`, no token), the failure is
  reported as `session_expired`: the save is already in the working copy,
  settings show "Sign in again", and nothing is lost.
- Tokens live only in `localStorage` (`weight-tracker.replica`), with the
  file id cached beside them. Detach clears that and revokes the token.
- A locate is by name among the files the app created; the first match
  wins. Two files of that name can only arise if the person created one by
  hand, in which case the app's own file still wins (`drive.file` hides
  files it did not create).

## The on-phone procedure

Run `scripts/ops/google-drive-setup.sh` from the repository root. Stages
1 to 8 register the app and redeploy; stages 9 to 11 are the spike, with a
PASS/FAIL prompt per check:

| id | check | decides |
|---|---|---|
| S1 | attach from the installed PWA, drive.file wording, first sync succeeded | sign-in works in standalone display mode |
| S2 | `weight-tracker.json` visible and readable in Drive | the replica is literally the person's file |
| S3 | account connections page shows per-file access only | the scope is what we promised |
| S4 | after more than an hour, the installed app syncs with no visible sign-in | quiet renewal in a PWA, same day |
| S5 | next morning, same | quiet renewal across days, after process death |
| S6 | if S4/S5 failed: "Sign in again" recovers, entry intact | the fallback is acceptable |
| S7 | after 7 days (only while the app is in Testing status) | the 7-day grant expiry does not bite in production |
| S8 | desktop Chromium shows the phone's record and back | two-device convergence for real |
| S9 | desktop Firefox attaches and syncs | the popup is not blocked there |

## What each outcome changes

- S4 and S5 pass: nothing changes; the morning is one tap and the sync is
  invisible.
- S4 or S5 fail with the popup blocked: the adapter's shape already copes
  (S6). The follow-up is a UX choice, not an architecture change: either
  keep "Sign in again" in settings (one tap, at most daily), or move the
  renewal onto the save gesture itself (call `requestAccessToken` inside
  the submit handler when the token is expired, so the popup has a tap
  behind it). The second is a small change in `app/pages/front.ts` and is
  the recommended next step if S6 is judged too much friction.
- S1 fails: an installed PWA on this phone cannot open Google's popup at
  all. Fall back to attaching in the browser tab (same origin, same
  storage? no: the installed app and the tab share storage on Android
  Chrome, so attach in the tab and use the installed app) and record it.
- S9 fails in Firefox: check the popup-blocker setting; the attach is
  behind a click and should be allowed.

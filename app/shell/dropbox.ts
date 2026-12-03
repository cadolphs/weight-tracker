// The Dropbox adapter of the replica port (ADR-016, slice 3).
//
// Session: OAuth 2 authorization-code flow with PKCE, as Dropbox prescribes
// for a browser app: no client secret, `token_access_type=offline` so the
// hand-out carries a refresh token, and a quiet renewal through
// /oauth2/token with grant_type=refresh_token. Dropbox has no popup token
// model: attach LEAVES the page for Dropbox's consent and comes back to the
// settings page with `code` and `state` in the query; the adapter completes
// the exchange there and cleans the URL. The PKCE verifier waits in browser
// storage across that round trip; tokens live in the same one-slot session
// store as any other provider's, so one replica at a time holds.
//
// File: ONE visible file in the app's own folder (an "App folder" app:
// Apps/<app name> in the person's Dropbox, the only thing the app can see).
// files/download is locate and read in one call (a path/not_found answer is
// `missing`); files/upload with mode=overwrite is locate-or-create and
// write in one call. No provider script is needed.
import type { Document } from "../core/document";
import type { ReplicaContent } from "../core/sync";
import type { Clock } from "./clock";
import { documentAsJson } from "./files";
import {
  bearerFetch,
  contentOf,
  detachSession,
  hasStoredSession,
  REPLICA_FILE_NAME,
  ReplicaFailure,
  replicaFileLocation,
  reviseStoredSession,
  sessionKeeper,
  sessionTokenOf,
  takeSessionSlot,
  type DropboxSession,
  type ReplicaProvider,
  type TokenGrant,
} from "./replica";

export const DROPBOX_AUTHORIZE = "https://www.dropbox.com/oauth2/authorize";
const API = "https://api.dropboxapi.com";
const CONTENT = "https://content.dropboxapi.com";
const FILE_PATH = `/${REPLICA_FILE_NAME}`;
/** The PKCE verifier and state of an attach in flight, between leaving for
 * Dropbox and coming back. Browser storage, like the tokens. */
export const DROPBOX_ATTACH_KEY = "weight-tracker.dropbox-attach";

interface PendingAttach {
  readonly verifier: string;
  readonly state: string;
  readonly redirect_uri: string;
}

interface TokenResponse extends TokenGrant {
  refresh_token?: string;
  error_description?: string;
}

function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function randomToken(): string {
  return base64url(crypto.getRandomValues(new Uint8Array(32)));
}

async function challengeOf(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64url(new Uint8Array(digest));
}

function readPendingAttach(): PendingAttach | null {
  try {
    const raw = localStorage.getItem(DROPBOX_ATTACH_KEY);
    if (raw === null) return null;
    const parsed = JSON.parse(raw) as Partial<PendingAttach>;
    if (typeof parsed.verifier !== "string" || typeof parsed.state !== "string" || typeof parsed.redirect_uri !== "string") return null;
    return parsed as PendingAttach;
  } catch {
    return null;
  }
}

/** The page's own URL without query or fragment: where Dropbox sends the
 * person back, and what the app registered as its redirect URI. */
function redirectUri(): string {
  return `${location.origin}${location.pathname}`;
}

/** The `code` and `state` Dropbox put in the query, if this page was opened
 * by the way back from its consent. */
function returnedCode(): { code: string; state: string } | null {
  const params = new URLSearchParams(location.search);
  const code = params.get("code");
  const state = params.get("state");
  return code !== null && state !== null ? { code, state } : null;
}

export function dropboxProvider(appKey: string, clock: Clock): ReplicaProvider {
  const kind = "dropbox" as const;

  async function tokenCall(form: Record<string, string>): Promise<TokenResponse> {
    let response: Response;
    try {
      response = await fetch(`${API}/oauth2/token`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ ...form, client_id: appKey }).toString(),
      });
    } catch (failure) {
      throw new ReplicaFailure("unreachable", failure instanceof Error ? failure.message : String(failure));
    }
    const body = (await response.json().catch(() => ({}))) as TokenResponse;
    if (!response.ok) {
      // A refused grant (invalid, revoked, used-up code) is a session the
      // provider no longer honours; anything else is the provider's fault.
      if (response.status === 400 || response.status === 401) {
        throw new ReplicaFailure("session_expired", body.error_description ?? body.error ?? `token ${response.status}`);
      }
      throw new ReplicaFailure("provider_error", `token ${response.status}`);
    }
    return body;
  }

  /** Leave for Dropbox's consent; the page is gone once this navigates, so
   * the promise never settles here. The attach completes in
   * `completeAttach` when Dropbox sends the person back. */
  async function beginAttach(): Promise<never> {
    const pending: PendingAttach = { verifier: randomToken(), state: randomToken(), redirect_uri: redirectUri() };
    localStorage.setItem(DROPBOX_ATTACH_KEY, JSON.stringify(pending));
    const params = new URLSearchParams({
      client_id: appKey,
      response_type: "code",
      code_challenge: await challengeOf(pending.verifier),
      code_challenge_method: "S256",
      token_access_type: "offline",
      redirect_uri: pending.redirect_uri,
      state: pending.state,
    });
    location.assign(`${DROPBOX_AUTHORIZE}?${params}`);
    return new Promise<never>(() => {});
  }

  async function completeAttach(returned: { code: string; state: string }): Promise<void> {
    const pending = readPendingAttach();
    localStorage.removeItem(DROPBOX_ATTACH_KEY);
    history.replaceState(null, "", location.pathname);
    if (pending === null || pending.state !== returned.state) {
      throw new ReplicaFailure("session_expired", "the sign-in that came back is not the one that was started");
    }
    const response = await tokenCall({
      grant_type: "authorization_code",
      code: returned.code,
      code_verifier: pending.verifier,
      redirect_uri: pending.redirect_uri,
    });
    const token = sessionTokenOf(response, clock);
    takeSessionSlot({ kind, ...token, ...(response.refresh_token !== undefined ? { refresh_token: response.refresh_token } : {}) });
  }

  const keeper = sessionKeeper(kind, clock, async (held) => {
    if (held.refresh_token === undefined) throw new ReplicaFailure("session_expired", "no refresh token");
    const response = await tokenCall({ grant_type: "refresh_token", refresh_token: held.refresh_token });
    const renewed: DropboxSession = { ...held, ...sessionTokenOf(response, clock), refresh_token: response.refresh_token ?? held.refresh_token };
    reviseStoredSession(kind, () => renewed);
    return renewed;
  });

  function contentCall(endpoint: string, arg: Record<string, unknown>, body?: string): Promise<Response> {
    return keeper.withSession((token) =>
      bearerFetch(
        `${CONTENT}/2/files/${endpoint}`,
        {
          method: "POST",
          headers: {
            "Dropbox-API-Arg": JSON.stringify(arg),
            ...(body !== undefined ? { "Content-Type": "application/octet-stream" } : {}),
          },
          ...(body !== undefined ? { body } : {}),
        },
        token,
      ),
    );
  }

  async function isPathNotFound(response: Response): Promise<boolean> {
    if (response.status !== 409) return false;
    const body = (await response.json().catch(() => ({}))) as { error_summary?: string };
    return (body.error_summary ?? "").startsWith("path/not_found");
  }

  return {
    kind,
    name: "Dropbox",
    fileName: REPLICA_FILE_NAME,
    permission: {
      scope: "App folder",
      reach: "It reaches only files this app created, inside the app's own folder under Apps in your Dropbox, never your other files.",
      location: replicaFileLocation("in that folder"),
    },
    available: () => appKey !== "",
    attached: () => hasStoredSession(kind),
    returningFromAttach: () => returnedCode() !== null && readPendingAttach() !== null,
    async attach() {
      const returned = returnedCode();
      if (returned !== null && readPendingAttach() !== null) await completeAttach(returned);
      else await beginAttach();
    },
    // Revokes the access token and the refresh token behind it.
    detach: () => detachSession(kind, async (held) => void (await bearerFetch(`${API}/2/auth/token/revoke`, { method: "POST" }, held.access_token))),
    async read(): Promise<ReplicaContent> {
      const response = await contentCall("download", { path: FILE_PATH });
      if (await isPathNotFound(response)) return { kind: "missing" };
      if (!response.ok) throw new ReplicaFailure("provider_error", `files/download ${response.status}`);
      return contentOf(await response.text());
    },
    async write(document: Document) {
      const response = await contentCall("upload", { path: FILE_PATH, mode: "overwrite", mute: true }, documentAsJson(document));
      if (!response.ok) throw new ReplicaFailure("provider_error", `files/upload ${response.status}`);
    },
  };
}

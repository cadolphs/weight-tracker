// The Google Drive adapter of the replica port (ADR-016, slice 2).
//
// Session: Google Identity Services' token model (initTokenClient /
// requestAccessToken) from https://accounts.google.com/gsi/client, scope
// drive.file -- non-sensitive, reaching only files this app created. Tokens
// are short-lived; a renewal is asked for without a prompt first
// (prompt: "") and, when the provider refuses that, the person is asked to
// sign in again from the settings. Nothing but browser storage holds tokens.
//
// File: ONE visible file in the person's Drive, found again by name among
// the files the app created (files.list with q and spaces=drive), created by
// a multipart files.create, read by files.get?alt=media, updated by a media
// files.update. A file the person deleted is simply created again.
import type { ReplicaContent } from "../core/sync";
import type { Clock } from "./clock";
import {
  clearStoredSession,
  loadProviderScript,
  readStoredSession,
  ReplicaFailure,
  writeStoredSession,
  type ReplicaProvider,
  type StoredSession,
} from "./replica";

export const GIS_SCRIPT = "https://accounts.google.com/gsi/client";
export const DRIVE_FILE_SCOPE = "https://www.googleapis.com/auth/drive.file";
const API = "https://www.googleapis.com";
export const DRIVE_FILE_NAME = "weight-tracker.json";
/** Renew this long before the provider's own expiry, so a request never
 * races the deadline. */
const EXPIRY_MARGIN_MS = 60_000;

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
}
interface TokenClientError {
  type?: string;
  error?: string;
}
interface TokenClient {
  requestAccessToken(override?: { prompt?: string }): void;
}
interface GoogleAccounts {
  accounts: {
    oauth2: {
      initTokenClient(config: {
        client_id: string;
        scope: string;
        prompt?: string;
        callback: (response: TokenResponse) => void;
        error_callback?: (error: TokenClientError) => void;
      }): TokenClient;
      revoke(token: string, done?: (response: { successful: boolean }) => void): void;
    };
  };
}

declare global {
  interface Window {
    google?: GoogleAccounts;
  }
}

export function googleDriveProvider(clientId: string, clock: Clock): ReplicaProvider {
  const kind = "google-drive" as const;

  async function requestToken(prompt: string): Promise<StoredSession> {
    await loadProviderScript(GIS_SCRIPT);
    const google = window.google;
    if (google === undefined) throw new ReplicaFailure("unreachable", "the sign-in library did not load");
    return new Promise<StoredSession>((resolve, reject) => {
      const client = google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: DRIVE_FILE_SCOPE,
        callback: (response) => {
          if (typeof response.access_token !== "string" || typeof response.expires_in !== "number") {
            reject(new ReplicaFailure("session_expired", response.error ?? "no token"));
            return;
          }
          const held = readStoredSession(kind);
          const session: StoredSession = {
            kind,
            access_token: response.access_token,
            expires_at: clock.now().getTime() + response.expires_in * 1000,
            ...(held?.file_id !== undefined ? { file_id: held.file_id } : {}),
          };
          writeStoredSession(session);
          resolve(session);
        },
        error_callback: (error) => reject(new ReplicaFailure("session_expired", error.type ?? error.error ?? "sign-in refused")),
      });
      client.requestAccessToken({ prompt });
    });
  }

  /** A session the provider should still honour: the stored one, or a
   * renewal asked for without a prompt. */
  async function session(): Promise<StoredSession> {
    const held = readStoredSession(kind);
    if (held === null) throw new ReplicaFailure("session_expired", "no session");
    if (held.expires_at - EXPIRY_MARGIN_MS > clock.now().getTime()) return held;
    return renewQuietly();
  }

  async function renewQuietly(): Promise<StoredSession> {
    try {
      return await requestToken("");
    } catch (failure) {
      if (failure instanceof ReplicaFailure && failure.reason === "session_expired") {
        const held = readStoredSession(kind);
        if (held !== null) writeStoredSession({ ...held, expires_at: 0 });
      }
      throw failure;
    }
  }

  async function call(path: string, init: RequestInit, token: string): Promise<Response> {
    try {
      return await fetch(`${API}${path}`, {
        ...init,
        headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${token}` },
      });
    } catch (failure) {
      throw new ReplicaFailure("unreachable", failure instanceof Error ? failure.message : String(failure));
    }
  }

  /** Run a request with the held session; on 401 renew once without a
   * prompt and retry, then give up as session_expired. */
  async function withSession(request: (token: string) => Promise<Response>): Promise<Response> {
    const held = await session();
    let response = await request(held.access_token);
    if (response.status !== 401) return response;
    const renewed = await renewQuietly();
    response = await request(renewed.access_token);
    if (response.status === 401) throw new ReplicaFailure("session_expired", "the provider refused the renewed session");
    return response;
  }

  function rememberFileId(id: string | undefined): void {
    const held = readStoredSession(kind);
    if (held === null) return;
    if (id === undefined) {
      const { file_id: _dropped, ...rest } = held;
      writeStoredSession(rest);
    } else writeStoredSession({ ...held, file_id: id });
  }

  async function locate(): Promise<string | null> {
    const q = `name = '${DRIVE_FILE_NAME}' and trashed = false`;
    const params = new URLSearchParams({ q, spaces: "drive", fields: "files(id,name)", pageSize: "10" });
    const response = await withSession((token) => call(`/drive/v3/files?${params}`, { method: "GET" }, token));
    if (!response.ok) throw new ReplicaFailure("provider_error", `files.list ${response.status}`);
    const listed = (await response.json()) as { files?: { id: string; name: string }[] };
    const id = listed.files?.[0]?.id ?? null;
    rememberFileId(id ?? undefined);
    return id;
  }

  async function readFile(id: string): Promise<Response> {
    return withSession((token) => call(`/drive/v3/files/${encodeURIComponent(id)}?alt=media`, { method: "GET" }, token));
  }

  async function create(body: string): Promise<void> {
    const boundary = `weight-tracker-${Date.now().toString(36)}`;
    const metadata = JSON.stringify({ name: DRIVE_FILE_NAME, mimeType: "application/json" });
    const multipart =
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n` +
      `--${boundary}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${boundary}--`;
    const response = await withSession((token) =>
      call(
        "/upload/drive/v3/files?uploadType=multipart",
        { method: "POST", headers: { "Content-Type": `multipart/related; boundary=${boundary}` }, body: multipart },
        token,
      ),
    );
    if (!response.ok) throw new ReplicaFailure("provider_error", `files.create ${response.status}`);
    const created = (await response.json()) as { id?: string };
    rememberFileId(created.id);
  }

  async function update(id: string, body: string): Promise<boolean> {
    const response = await withSession((token) =>
      call(
        `/upload/drive/v3/files/${encodeURIComponent(id)}?uploadType=media`,
        { method: "PATCH", headers: { "Content-Type": "application/json" }, body },
        token,
      ),
    );
    if (response.status === 404) return false;
    if (!response.ok) throw new ReplicaFailure("provider_error", `files.update ${response.status}`);
    return true;
  }

  return {
    kind,
    name: "Google Drive",
    fileName: DRIVE_FILE_NAME,
    permission: {
      scope: "drive.file",
      reach: "It reaches only files this app created in your Google Drive, never your other files.",
      location: `The replica is one file named ${DRIVE_FILE_NAME} in your Drive, which you can open and read.`,
    },
    available: () => clientId !== "",
    attached: () => readStoredSession(kind) !== null,
    returningFromAttach: () => false,
    async attach() {
      // Always from a gesture, always with a visible chooser: the quiet
      // renewal (prompt "") is what sync tries on its own first.
      await requestToken("select_account");
    },
    async detach() {
      const held = readStoredSession(kind);
      clearStoredSession();
      if (held === null) return;
      try {
        await loadProviderScript(GIS_SCRIPT);
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 3000);
          window.google?.accounts.oauth2.revoke(held.access_token, () => {
            clearTimeout(timer);
            resolve();
          });
        });
      } catch {
        // Revocation is a courtesy; the token is short-lived and forgotten.
      }
    },
    async read(): Promise<ReplicaContent> {
      const cached = readStoredSession(kind)?.file_id;
      let id = cached ?? (await locate());
      if (id === null) return { kind: "missing" };
      let response = await readFile(id);
      if (response.status === 404 && cached !== undefined) {
        id = await locate();
        if (id === null) return { kind: "missing" };
        response = await readFile(id);
      }
      if (response.status === 404) return { kind: "missing" };
      if (!response.ok) throw new ReplicaFailure("provider_error", `files.get ${response.status}`);
      const text = await response.text();
      try {
        return { kind: "content", raw: JSON.parse(text) as unknown };
      } catch {
        return { kind: "content", raw: text };
      }
    },
    async write(document) {
      const body = JSON.stringify(document, null, 1) + "\n";
      const cached = readStoredSession(kind)?.file_id;
      const id = cached ?? (await locate());
      if (id !== null && (await update(id, body))) return;
      const relocated = cached !== undefined ? await locate() : null;
      if (relocated !== null && (await update(relocated, body))) return;
      await create(body);
    },
  };
}

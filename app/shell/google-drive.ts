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
import { documentAsJson } from "./files";
import {
  bearerFetch,
  contentOf,
  detachSession,
  hasStoredSession,
  loadProviderScript,
  readStoredSession,
  REPLICA_FILE_NAME,
  ReplicaFailure,
  replicaFileLocation,
  reviseStoredSession,
  sessionKeeper,
  sessionTokenOf,
  takeSessionSlot,
  type GoogleDriveSession,
  type ReplicaProvider,
  type TokenGrant,
} from "./replica";

export const GIS_SCRIPT = "https://accounts.google.com/gsi/client";
export const DRIVE_FILE_SCOPE = "https://www.googleapis.com/auth/drive.file";
const API = "https://www.googleapis.com";

interface TokenResponse extends TokenGrant {
  scope?: string;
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

  /** Ask GIS for a token, with the given prompt ("" for a quiet renewal). */
  async function requestToken(prompt: string): Promise<TokenResponse> {
    await loadProviderScript(GIS_SCRIPT);
    const google = window.google;
    if (google === undefined) throw new ReplicaFailure("unreachable", "the sign-in library did not load");
    return new Promise<TokenResponse>((resolve, reject) => {
      const client = google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: DRIVE_FILE_SCOPE,
        callback: resolve,
        error_callback: (error) => reject(new ReplicaFailure("session_expired", error.type ?? error.error ?? "sign-in refused")),
      });
      client.requestAccessToken({ prompt });
    });
  }

  const keeper = sessionKeeper(kind, clock, async (held) => {
    const renewed: GoogleDriveSession = { ...held, ...sessionTokenOf(await requestToken(""), clock) };
    reviseStoredSession(kind, () => renewed);
    return renewed;
  });

  function call(path: string, init: RequestInit, token: string): Promise<Response> {
    return bearerFetch(`${API}${path}`, init, token);
  }

  function rememberFileId(id: string | undefined): void {
    reviseStoredSession(kind, (held) => {
      const { file_id: _dropped, ...rest } = held;
      return id === undefined ? rest : { ...rest, file_id: id };
    });
  }

  async function locate(): Promise<string | null> {
    const q = `name = '${REPLICA_FILE_NAME}' and trashed = false`;
    const params = new URLSearchParams({ q, spaces: "drive", fields: "files(id,name)", pageSize: "10" });
    const response = await keeper.withSession((token) => call(`/drive/v3/files?${params}`, { method: "GET" }, token));
    if (!response.ok) throw new ReplicaFailure("provider_error", `files.list ${response.status}`);
    const listed = (await response.json()) as { files?: { id: string; name: string }[] };
    const id = listed.files?.[0]?.id ?? null;
    rememberFileId(id ?? undefined);
    return id;
  }

  async function readFile(id: string): Promise<Response> {
    return keeper.withSession((token) => call(`/drive/v3/files/${encodeURIComponent(id)}?alt=media`, { method: "GET" }, token));
  }

  async function create(body: string): Promise<void> {
    const boundary = `weight-tracker-${Date.now().toString(36)}`;
    const metadata = JSON.stringify({ name: REPLICA_FILE_NAME, mimeType: "application/json" });
    const multipart =
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n` +
      `--${boundary}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${boundary}--`;
    const response = await keeper.withSession((token) =>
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
    const response = await keeper.withSession((token) =>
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
    fileName: REPLICA_FILE_NAME,
    permission: {
      scope: "drive.file",
      reach: "It reaches only files this app created in your Google Drive, never your other files.",
      location: replicaFileLocation("in your Drive"),
    },
    available: () => clientId !== "",
    attached: () => hasStoredSession(kind),
    returningFromAttach: () => false,
    async attach() {
      // Always from a gesture, always with a visible chooser: the quiet
      // renewal (prompt "") is what sync tries on its own first. The file id
      // found under the previous session is kept.
      const held = readStoredSession(kind);
      const token = sessionTokenOf(await requestToken("select_account"), clock);
      takeSessionSlot({ kind, ...token, ...(held?.file_id !== undefined ? { file_id: held.file_id } : {}) });
    },
    detach: () =>
      detachSession(kind, async (held) => {
        await loadProviderScript(GIS_SCRIPT);
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 3000);
          window.google?.accounts.oauth2.revoke(held.access_token, () => {
            clearTimeout(timer);
            resolve();
          });
        });
      }),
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
      return contentOf(await response.text());
    },
    async write(document) {
      const body = documentAsJson(document);
      const cached = readStoredSession(kind)?.file_id;
      const id = cached ?? (await locate());
      if (id !== null && (await update(id, body))) return;
      const relocated = cached !== undefined ? await locate() : null;
      if (relocated !== null && (await update(relocated, body))) return;
      await create(body);
    },
  };
}

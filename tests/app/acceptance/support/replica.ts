// The replica seam: the provider's network stood in for by an in-memory fake
// behind Playwright route interception, honouring locate-or-create, read and
// write of ONE file plus the provider's token hand-out. The fake is a fixture
// option (`provider`), so the same scenarios run against every replica kind
// the app offers: add a second ProviderFake to PROVIDER_FAKES and nothing
// else changes.
import { test as base, expect, type Browser, type BrowserContext, type Page, type Route } from "@playwright/test";
import { createHash } from "node:crypto";
import type { Document } from "../../../../app/core/document";
import type { ReplicaKind } from "../../../../app/shell/replica";
import { DEFAULT_TODAY, Tracker } from "./tracker";

/** What the fake provider holds: one file, the tokens it honours, and the
 * faults a scenario can inject. */
export class FakeStore {
  file: { id: string; name: string; content: string } | null = null;
  readonly tokens = new Set<string>();
  /** Which prompts the token endpoint was asked with, in order. */
  readonly tokenRequests: string[] = [];
  reachable = true;
  /** A renewal without a visible prompt is refused (popup blocked). */
  silentRenewalBlocked = false;
  /** The next write of the file is acknowledged but never stored. */
  dropNextWrite = false;
  /** Every request the page made to a provider origin. */
  readonly requests: string[] = [];
  /** Reads waiting on `holdReads` to be released. */
  pendingReads = 0;
  private readGate: { promise: Promise<void>; release: () => void } | null = null;
  private issued = 0;
  private files = 0;

  /** Hold every read of the file until the returned release runs: a sync
   * whose read is in flight while the person goes on using the page. */
  holdReads(): () => void {
    let release!: () => void;
    const promise = new Promise<void>((resolve) => (release = resolve));
    this.readGate = { promise, release };
    return () => {
      this.readGate = null;
      release();
    };
  }

  async readGateOpen(): Promise<void> {
    if (this.readGate === null) return;
    this.pendingReads += 1;
    await this.readGate.promise;
    this.pendingReads -= 1;
  }

  issueToken(): string {
    this.issued += 1;
    const token = `tok-${this.issued}`;
    this.tokens.add(token);
    return token;
  }

  newFileId(): string {
    this.files += 1;
    return `file-${this.files}`;
  }

  document(): Document | null {
    return this.file === null ? null : (JSON.parse(this.file.content) as Document);
  }

  entriesOn(day: string) {
    return (this.document()?.entries ?? []).filter((entry) => entry.day === day);
  }

  overwriteFile(content: string): void {
    this.file = { id: this.file?.id ?? this.newFileId(), name: FILE_NAME, content };
  }

  deleteFile(): void {
    this.file = null;
  }

  expireSession(): void {
    this.tokens.clear();
  }
}

export const FILE_NAME = "weight-tracker.json";

export interface ProviderFake {
  readonly kind: ReplicaKind;
  readonly name: string;
  readonly origins: readonly string[];
  install(context: BrowserContext, store: FakeStore): Promise<void>;
}

// ---- Google Drive ------------------------------------------------------------

const GIS_FAKE_SCRIPT = `
window.google = { accounts: { oauth2: {
  initTokenClient(config) {
    return {
      requestAccessToken(override) {
        const prompt = override && override.prompt !== undefined ? override.prompt : (config.prompt === undefined ? "select_account" : config.prompt);
        fetch("https://accounts.google.com/gsi/fake-token", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prompt, scope: config.scope, client_id: config.client_id }) })
          .then((r) => r.json())
          .then((t) => { if (t.error) (config.error_callback || (() => {}))(t); else config.callback(t); })
          .catch(() => (config.error_callback || (() => {}))({ type: "unknown", error: "unknown" }));
      },
    };
  },
  revoke(token, done) {
    fetch("https://accounts.google.com/gsi/fake-revoke", { method: "POST", body: token })
      .then(() => done && done({ successful: true }))
      .catch(() => done && done({ successful: false, error: "unknown" }));
  },
  hasGrantedAllScopes(t, ...scopes) { return scopes.every((s) => (t.scope || "").split(" ").includes(s)); },
}}};
`;

function json(route: Route, status: number, body: unknown): Promise<void> {
  return route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
}

function bearerOf(route: Route): string | null {
  const header = route.request().headers()["authorization"] ?? "";
  return header.startsWith("Bearer ") ? header.slice(7) : null;
}

function multipartContent(body: string, contentType: string): { metadata: Record<string, unknown>; content: string } {
  const boundary = /boundary=([^;]+)/.exec(contentType)?.[1]?.replace(/^"|"$/g, "");
  if (boundary === undefined) throw new Error("multipart upload without a boundary");
  const parts = body
    .split(`--${boundary}`)
    .map((part) => part.replace(/^\r\n/, "").replace(/\r\n$/, ""))
    .filter((part) => part !== "" && part !== "--" && part !== "--\r\n");
  const bodyOf = (part: string) => part.slice(part.indexOf("\r\n\r\n") + 4);
  return { metadata: JSON.parse(bodyOf(parts[0]!)) as Record<string, unknown>, content: bodyOf(parts[1]!) };
}

export const GOOGLE_DRIVE_FAKE: ProviderFake = {
  kind: "google-drive",
  name: "Google Drive",
  origins: ["https://accounts.google.com", "https://www.googleapis.com"],
  async install(context, store) {
    await context.route("https://accounts.google.com/**", async (route) => {
      const url = new URL(route.request().url());
      store.requests.push(`${route.request().method()} ${url.origin}${url.pathname}`);
      if (!store.reachable) return route.abort("connectionrefused");
      if (url.pathname === "/gsi/client") {
        return route.fulfill({ status: 200, contentType: "text/javascript", body: GIS_FAKE_SCRIPT });
      }
      if (url.pathname === "/gsi/fake-token") {
        const asked = JSON.parse(route.request().postData() ?? "{}") as { prompt: string; scope: string };
        store.tokenRequests.push(asked.prompt);
        if (asked.prompt === "" && store.silentRenewalBlocked) {
          return json(route, 200, { type: "popup_failed_to_open", error: "popup_failed_to_open" });
        }
        return json(route, 200, { access_token: store.issueToken(), expires_in: 3599, scope: asked.scope, token_type: "Bearer" });
      }
      if (url.pathname === "/gsi/fake-revoke") {
        store.tokens.delete(route.request().postData() ?? "");
        return json(route, 200, {});
      }
      return route.fulfill({ status: 404, body: "" });
    });

    await context.route("https://www.googleapis.com/**", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      store.requests.push(`${request.method()} ${url.origin}${url.pathname}`);
      if (!store.reachable) return route.abort("connectionrefused");
      const token = bearerOf(route);
      if (token === null || !store.tokens.has(token)) {
        return json(route, 401, { error: { code: 401, message: "Invalid Credentials", status: "UNAUTHENTICATED" } });
      }
      const method = request.method();
      if (method === "GET" && url.pathname === "/drive/v3/files") {
        const q = url.searchParams.get("q") ?? "";
        const named = /name\s*=\s*'([^']+)'/.exec(q)?.[1];
        const wantsUntrashed = /trashed\s*=\s*false/.test(q);
        if (named === undefined || !wantsUntrashed || url.searchParams.get("spaces") !== "drive") {
          return json(route, 400, { error: { code: 400, message: "the fake only answers a name-and-not-trashed query in the drive space" } });
        }
        const files = store.file !== null && store.file.name === named ? [{ id: store.file.id, name: store.file.name }] : [];
        return json(route, 200, { kind: "drive#fileList", incompleteSearch: false, files });
      }
      const getMedia = /^\/drive\/v3\/files\/([^/]+)$/.exec(url.pathname);
      if (method === "GET" && getMedia !== null) {
        if (url.searchParams.get("alt") !== "media") return json(route, 400, { error: { code: 400, message: "the fake serves media only" } });
        await store.readGateOpen();
        if (store.file === null || store.file.id !== getMedia[1]) return json(route, 404, { error: { code: 404, message: "File not found" } });
        return route.fulfill({ status: 200, contentType: "application/json", body: store.file.content });
      }
      if (method === "POST" && url.pathname === "/upload/drive/v3/files") {
        if (url.searchParams.get("uploadType") !== "multipart") return json(route, 400, { error: { code: 400, message: "the fake creates by multipart only" } });
        const { metadata, content } = multipartContent(request.postData() ?? "", request.headers()["content-type"] ?? "");
        const id = store.newFileId();
        if (store.dropNextWrite) store.dropNextWrite = false;
        else store.file = { id, name: String(metadata["name"]), content };
        return json(route, 200, { kind: "drive#file", id, name: metadata["name"], mimeType: metadata["mimeType"] });
      }
      const patchMedia = /^\/upload\/drive\/v3\/files\/([^/]+)$/.exec(url.pathname);
      if (method === "PATCH" && patchMedia !== null) {
        if (url.searchParams.get("uploadType") !== "media") return json(route, 400, { error: { code: 400, message: "the fake updates by media only" } });
        if (store.file === null || store.file.id !== patchMedia[1]) return json(route, 404, { error: { code: 404, message: "File not found" } });
        if (store.dropNextWrite) store.dropNextWrite = false;
        else store.file = { ...store.file, content: request.postData() ?? "" };
        return json(route, 200, { kind: "drive#file", id: store.file.id, name: store.file.name });
      }
      return json(route, 404, { error: { code: 404, message: `the fake does not serve ${method} ${url.pathname}` } });
    });
  },
};

// ---- Dropbox -----------------------------------------------------------------

/** What the fake Dropbox holds beside the shared store: the PKCE codes it
 * handed out and the refresh tokens it still honours. */
interface DropboxGrants {
  readonly codes: Map<string, { challenge: string; redirectUri: string }>;
  readonly refreshTokens: Set<string>;
  issued: number;
}
const DROPBOX_GRANTS = new WeakMap<FakeStore, DropboxGrants>();
function grantsOf(store: FakeStore): DropboxGrants {
  let grants = DROPBOX_GRANTS.get(store);
  if (grants === undefined) {
    grants = { codes: new Map(), refreshTokens: new Set(), issued: 0 };
    DROPBOX_GRANTS.set(store, grants);
  }
  return grants;
}

function s256(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

function apiArg(route: Route): Record<string, unknown> {
  return JSON.parse(route.request().headers()["dropbox-api-arg"] ?? "{}") as Record<string, unknown>;
}

function fileMetadata(file: { id: string; name: string; content: string }) {
  return {
    ".tag": "file",
    name: file.name,
    path_lower: `/${file.name.toLowerCase()}`,
    path_display: `/${file.name}`,
    id: `id:${file.id}`,
    rev: `rev-${file.content.length}`,
    size: file.content.length,
    is_downloadable: true,
  };
}

export const DROPBOX_FAKE: ProviderFake = {
  kind: "dropbox",
  name: "Dropbox",
  origins: ["https://www.dropbox.com", "https://api.dropboxapi.com", "https://content.dropboxapi.com"],
  async install(context, store) {
    const grants = grantsOf(store);
    const log = (route: Route) => {
      const url = new URL(route.request().url());
      store.requests.push(`${route.request().method()} ${url.origin}${url.pathname}`);
      return url;
    };
    const unauthorised = (route: Route) =>
      json(route, 401, { error_summary: "expired_access_token/...", error: { ".tag": "expired_access_token" } });
    const pathNotFound = (route: Route) =>
      json(route, 409, { error_summary: "path/not_found/..", error: { ".tag": "path", path: { ".tag": "not_found" } } });

    // The consent page: a navigation, answered by sending the person straight
    // back with a code bound to the PKCE challenge.
    await context.route("https://www.dropbox.com/**", async (route) => {
      const url = log(route);
      if (!store.reachable) return route.abort("connectionrefused");
      if (url.pathname !== "/oauth2/authorize") return route.fulfill({ status: 404, body: "" });
      const p = url.searchParams;
      const redirectUri = p.get("redirect_uri") ?? "";
      const challenge = p.get("code_challenge");
      if (
        p.get("client_id") !== "acceptance-test-app-key" ||
        p.get("response_type") !== "code" ||
        p.get("code_challenge_method") !== "S256" ||
        p.get("token_access_type") !== "offline" ||
        challenge === null ||
        p.get("state") === null ||
        !redirectUri.startsWith("http://localhost:4173/")
      ) {
        return route.fulfill({ status: 400, contentType: "text/plain", body: `the fake refuses this authorize request: ${url.search}` });
      }
      grants.issued += 1;
      const code = `code-${grants.issued}`;
      grants.codes.set(code, { challenge, redirectUri });
      store.tokenRequests.push("consent");
      const back = new URL(redirectUri);
      back.searchParams.set("code", code);
      back.searchParams.set("state", p.get("state")!);
      return route.fulfill({ status: 302, headers: { location: back.toString() }, body: "" });
    });

    await context.route("https://api.dropboxapi.com/**", async (route) => {
      const url = log(route);
      if (!store.reachable) return route.abort("connectionrefused");
      if (url.pathname === "/oauth2/token") {
        const form = new URLSearchParams(route.request().postData() ?? "");
        if (form.get("client_id") !== "acceptance-test-app-key") return json(route, 400, { error: "invalid_client" });
        if (form.get("grant_type") === "authorization_code") {
          const granted = grants.codes.get(form.get("code") ?? "");
          grants.codes.delete(form.get("code") ?? "");
          if (granted === undefined || s256(form.get("code_verifier") ?? "") !== granted.challenge || form.get("redirect_uri") !== granted.redirectUri) {
            return json(route, 400, { error: "invalid_grant", error_description: "code, verifier or redirect_uri do not match" });
          }
          const refresh = `refresh-${grants.issued}`;
          grants.refreshTokens.add(refresh);
          return json(route, 200, {
            access_token: store.issueToken(),
            expires_in: 14400,
            token_type: "bearer",
            scope: "files.content.read files.content.write",
            refresh_token: refresh,
            uid: "12345",
            account_id: "dbid:fake",
          });
        }
        if (form.get("grant_type") === "refresh_token") {
          // A renewal the person never sees: "" in the log, like a quiet prompt.
          store.tokenRequests.push("");
          if (store.silentRenewalBlocked || !grants.refreshTokens.has(form.get("refresh_token") ?? "")) {
            return json(route, 400, { error: "invalid_grant", error_description: "refresh token is invalid or revoked" });
          }
          return json(route, 200, { access_token: store.issueToken(), expires_in: 14400, token_type: "bearer" });
        }
        return json(route, 400, { error: "unsupported_grant_type" });
      }
      const token = bearerOf(route);
      if (token === null || !store.tokens.has(token)) return unauthorised(route);
      if (url.pathname === "/2/auth/token/revoke") {
        store.tokens.delete(token);
        grants.refreshTokens.clear();
        return route.fulfill({ status: 200, body: "" });
      }
      return json(route, 404, { error_summary: `the fake does not serve ${url.pathname}` });
    });

    await context.route("https://content.dropboxapi.com/**", async (route) => {
      const url = log(route);
      if (!store.reachable) return route.abort("connectionrefused");
      const token = bearerOf(route);
      if (token === null || !store.tokens.has(token)) return unauthorised(route);
      const arg = apiArg(route);
      const path = String(arg["path"] ?? "");
      if (path.toLowerCase() !== `/${FILE_NAME}`) return pathNotFound(route);
      if (url.pathname === "/2/files/download") {
        await store.readGateOpen();
        if (store.file === null) return pathNotFound(route);
        return route.fulfill({
          status: 200,
          headers: { "content-type": "application/octet-stream", "dropbox-api-result": JSON.stringify(fileMetadata(store.file)) },
          body: store.file.content,
        });
      }
      if (url.pathname === "/2/files/upload") {
        if (arg["mode"] !== "overwrite") return json(route, 400, { error_summary: "the fake uploads with mode overwrite only" });
        if (route.request().headers()["content-type"] !== "application/octet-stream") {
          return json(route, 400, { error_summary: "the fake expects an application/octet-stream body" });
        }
        const content = route.request().postData() ?? "";
        if (store.dropNextWrite) store.dropNextWrite = false;
        else store.file = { id: store.file?.id ?? store.newFileId(), name: FILE_NAME, content };
        return json(route, 200, fileMetadata(store.file ?? { id: "dropped", name: FILE_NAME, content }));
      }
      return json(route, 404, { error_summary: `the fake does not serve ${url.pathname}` });
    });
  },
};

/** Every replica kind the app offers; the scenarios run once per entry. */
export const PROVIDER_FAKES: readonly ProviderFake[] = [GOOGLE_DRIVE_FAKE, DROPBOX_FAKE];

// ---- the settings page, replica section ---------------------------------------

export class ReplicaSettings {
  constructor(readonly page: Page, readonly provider: ProviderFake) {}

  attachButton() {
    return this.page.locator(`button[data-attach-replica="${this.provider.kind}"]`);
  }
  permission() {
    return this.page.locator(`[data-replica-permission="${this.provider.kind}"]`);
  }
  state() {
    return this.page.locator("#replica-state");
  }
  syncState() {
    return this.page.locator("#sync-state");
  }
  detachButton() {
    return this.page.locator("#detach-replica");
  }
  signInAgainButton() {
    return this.page.locator("#reauthorise-replica");
  }
}

export interface Device {
  tracker: Tracker;
  settings: ReplicaSettings;
}

/** Attach from the settings and wait for the first sync to land. */
export async function attachOn(device: Device): Promise<void> {
  await device.tracker.openSettings();
  await device.settings.attachButton().click();
  await expect(device.settings.state()).toContainText("attached");
  await expect(device.settings.syncState()).toContainText("succeeded");
}

/** A page as one device: the provider's fake on its context, the clock set. */
async function deviceOn(page: Page, context: BrowserContext, provider: ProviderFake, store: FakeStore): Promise<Device> {
  await provider.install(context, store);
  const tracker = new Tracker(page, context);
  await tracker.setToday(DEFAULT_TODAY);
  return { tracker, settings: new ReplicaSettings(page, provider) };
}

export async function newDevice(browser: Browser, provider: ProviderFake, store: FakeStore): Promise<Device> {
  const context = await browser.newContext();
  return deviceOn(await context.newPage(), context, provider, store);
}

type Fixtures = { provider: ProviderFake; store: FakeStore; tracker: Tracker; settings: ReplicaSettings; secondDevice: () => Promise<Device> };

export const test = base.extend<Fixtures>({
  provider: [GOOGLE_DRIVE_FAKE, { option: true }],
  store: async ({}, use) => {
    await use(new FakeStore());
  },
  tracker: async ({ page, context, provider, store }, use) => {
    await use((await deviceOn(page, context, provider, store)).tracker);
  },
  settings: async ({ page, provider }, use) => {
    await use(new ReplicaSettings(page, provider));
  },
  secondDevice: async ({ browser, provider, store }, use) => {
    const opened: Device[] = [];
    await use(async () => {
      const device = await newDevice(browser, provider, store);
      opened.push(device);
      return device;
    });
    for (const device of opened) await device.tracker.context.close();
  },
});

export { expect };

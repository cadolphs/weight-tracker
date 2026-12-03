// The replica port (ADR-016): ONE interface over storage the person owns.
// Locate-or-create of the app's file, read, write, and attach / detach of the
// provider session. Two adapters: Google Drive (google-drive.ts) and Dropbox
// (dropbox.ts). The core never sees a provider: it sees ReplicaContent.
import type { Document } from "../core/document";
import type { ReplicaContent } from "../core/sync";

export type ReplicaKind = "google-drive" | "dropbox";

/** Why a replica call did not complete. The save is never blocked by any of
 * these: the entry lands in the working copy and sync retries later. */
export type ReplicaFailureReason = "unreachable" | "session_expired" | "provider_error";

export class ReplicaFailure extends Error {
  constructor(
    readonly reason: ReplicaFailureReason,
    detail = "",
  ) {
    super(detail === "" ? reason : `${reason}: ${detail}`);
    this.name = "ReplicaFailure";
  }
}

/** The permission a provider will ask for, in words a person can read before
 * granting it. */
export interface ReplicaPermission {
  /** The OAuth scope's own name, verbatim, so the consent screen matches. */
  readonly scope: string;
  /** What the scope reaches, in plain words. */
  readonly reach: string;
  /** Where the replica file lives, in plain words. */
  readonly location: string;
}

export interface ReplicaProvider {
  readonly kind: ReplicaKind;
  /** The provider's name as the person knows it. */
  readonly name: string;
  readonly fileName: string;
  readonly permission: ReplicaPermission;
  /** Whether this site is set up for the provider at all (client id present). */
  available(): boolean;
  /** Whether a session with this provider is held in browser storage. */
  attached(): boolean;
  /** Whether this page was opened by the provider sending the person back
   * mid-attach (a redirect flow): `attach()` then completes that attach
   * instead of starting one. A popup flow never returns true. */
  returningFromAttach(): boolean;
  /** Obtain (or renew, interactively) the provider session. Call it from a
   * user gesture: the provider opens its consent in a popup, or leaves the
   * page for it and comes back (see `returningFromAttach`). */
  attach(): Promise<void>;
  /** Forget the session; revoke it with the provider where that is possible. */
  detach(): Promise<void>;
  /** Locate the app's file and read it; `missing` when there is none. */
  read(): Promise<ReplicaContent>;
  /** Locate-or-create the app's file and write the document to it. */
  write(document: Document): Promise<void>;
}

/** Shared storage of the attached session: which provider holds it and what
 * it stored. Tokens live here, in browser storage, and nowhere else. */
export const REPLICA_SESSION_KEY = "weight-tracker.replica";

export interface StoredSession {
  readonly kind: ReplicaKind;
  readonly access_token: string;
  /** Epoch ms after which the provider will refuse the token. */
  readonly expires_at: number;
  /** A long-lived grant for renewing the access token quietly, where the
   * provider hands one out. */
  readonly refresh_token?: string;
  readonly file_id?: string;
}

export function readStoredSession(kind: ReplicaKind): StoredSession | null {
  try {
    const raw = localStorage.getItem(REPLICA_SESSION_KEY);
    if (raw === null) return null;
    const parsed = JSON.parse(raw) as Partial<StoredSession>;
    if (parsed.kind !== kind || typeof parsed.access_token !== "string" || typeof parsed.expires_at !== "number") return null;
    return parsed as StoredSession;
  } catch {
    return null;
  }
}

export function writeStoredSession(session: StoredSession): void {
  localStorage.setItem(REPLICA_SESSION_KEY, JSON.stringify(session));
}

export function clearStoredSession(): void {
  localStorage.removeItem(REPLICA_SESSION_KEY);
}

/** Which provider, if any, holds the attached session. */
export function attachedProvider(providers: readonly ReplicaProvider[]): ReplicaProvider | null {
  return providers.find((provider) => provider.attached()) ?? null;
}

/** Load a provider's script once, by injecting a script tag -- never part of
 * the base bundle, never before the person attached the provider. */
const loading = new Map<string, Promise<void>>();
export function loadProviderScript(src: string): Promise<void> {
  const held = loading.get(src);
  if (held !== undefined) return held;
  const loaded = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      script.remove();
      loading.delete(src);
      reject(new ReplicaFailure("unreachable", `could not load ${src}`));
    };
    document.head.appendChild(script);
  });
  loading.set(src, loaded);
  return loaded;
}

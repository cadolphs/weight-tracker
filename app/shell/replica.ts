// The replica port (ADR-016): ONE interface over storage the person owns.
// Locate-or-create of the app's file, read, write, and attach / detach of the
// provider session. Two adapters: Google Drive (google-drive.ts) and Dropbox
// (dropbox.ts). The core never sees a provider: it sees ReplicaContent.
//
// What every adapter shares lives here: the one-slot session store, the
// session keeper (freshness against the clock, bearer calls, one quiet
// renewal on a 401, marking a refused renewal), the detach shape, and the
// reading of a file's text as content. An adapter keeps only its provider's
// own requests.
import type { Document } from "../core/document";
import type { ReplicaContent } from "../core/sync";
import type { Clock } from "./clock";

export type ReplicaKind = "google-drive" | "dropbox";

/** The one file every replica kind writes, by the name the person sees. */
export const REPLICA_FILE_NAME = "weight-tracker.json";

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

/** The `location` every permission phrases the same way, given where the
 * file sits ("in your Drive", "in that folder"). */
export function replicaFileLocation(where: string): string {
  return `The replica is one file named ${REPLICA_FILE_NAME} ${where}, which you can open and read.`;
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

// ---- the one-slot session store ---------------------------------------------

/** Shared storage of the attached session: which provider holds it and what
 * it stored. Tokens live here, in browser storage, and nowhere else. ONE
 * slot, so one replica at a time holds. */
export const REPLICA_SESSION_KEY = "weight-tracker.replica";

interface SessionCommon {
  readonly access_token: string;
  /** Epoch ms after which the provider will refuse the token. */
  readonly expires_at: number;
}

export interface GoogleDriveSession extends SessionCommon {
  readonly kind: "google-drive";
  /** The replica file's id once located, so a read need not search. */
  readonly file_id?: string;
}

export interface DropboxSession extends SessionCommon {
  readonly kind: "dropbox";
  /** A long-lived grant for renewing the access token quietly. */
  readonly refresh_token?: string;
}

export type StoredSession = GoogleDriveSession | DropboxSession;
export type SessionOf<K extends ReplicaKind> = Extract<StoredSession, { kind: K }>;

export function readStoredSession<K extends ReplicaKind>(kind: K): SessionOf<K> | null {
  try {
    const raw = localStorage.getItem(REPLICA_SESSION_KEY);
    if (raw === null) return null;
    const parsed = JSON.parse(raw) as Partial<StoredSession>;
    if (parsed.kind !== kind || typeof parsed.access_token !== "string" || typeof parsed.expires_at !== "number") return null;
    return parsed as SessionOf<K>;
  } catch {
    return null;
  }
}

export function hasStoredSession(kind: ReplicaKind): boolean {
  return readStoredSession(kind) !== null;
}

/** Take the slot: an attach replaces whatever session was held. */
export function takeSessionSlot(session: StoredSession): void {
  localStorage.setItem(REPLICA_SESSION_KEY, JSON.stringify(session));
}

/** Change the held session of this kind in place. When the slot holds no
 * session of this kind -- a detach landed meanwhile, or another provider
 * took the slot -- nothing is written, so a renewal (or a refused one)
 * never resurrects a session the person let go of. */
export function reviseStoredSession<K extends ReplicaKind>(kind: K, revise: (held: SessionOf<K>) => SessionOf<K>): void {
  const held = readStoredSession(kind);
  if (held !== null) localStorage.setItem(REPLICA_SESSION_KEY, JSON.stringify(revise(held)));
}

export function clearStoredSession(): void {
  localStorage.removeItem(REPLICA_SESSION_KEY);
}

/** Which provider, if any, holds the attached session. */
export function attachedProvider(providers: readonly ReplicaProvider[]): ReplicaProvider | null {
  return providers.find((provider) => provider.attached()) ?? null;
}

// ---- the session keeper -----------------------------------------------------

/** Renew this long before the provider's own expiry, so a request never
 * races the deadline. */
const EXPIRY_MARGIN_MS = 60_000;

/** What a provider's token endpoint handed out, in the shape both speak. */
export interface TokenGrant {
  access_token?: string;
  expires_in?: number;
  error?: string;
}

/** The token and its deadline from a grant; a grant without them is a
 * session the provider refused. */
export function sessionTokenOf(grant: TokenGrant, clock: Clock): SessionCommon {
  if (typeof grant.access_token !== "string" || typeof grant.expires_in !== "number") {
    throw new ReplicaFailure("session_expired", grant.error ?? "no token");
  }
  return { access_token: grant.access_token, expires_at: clock.now().getTime() + grant.expires_in * 1000 };
}

export interface SessionKeeper {
  /** Run a request with a session the provider should still honour; on 401
   * renew once quietly and retry, then give up as session_expired. */
  withSession(request: (token: string) => Promise<Response>): Promise<Response>;
}

/** `renew` asks the provider for a fresh token without a prompt and stores
 * it (through `reviseStoredSession`); a refusal it throws as
 * session_expired is marked on the stored session so the settings can say
 * "Sign in again". */
export function sessionKeeper<K extends ReplicaKind>(kind: K, clock: Clock, renew: (held: SessionOf<K>) => Promise<SessionOf<K>>): SessionKeeper {
  async function renewQuietly(held: SessionOf<K>): Promise<SessionOf<K>> {
    try {
      return await renew(held);
    } catch (failure) {
      if (failure instanceof ReplicaFailure && failure.reason === "session_expired") {
        reviseStoredSession(kind, (current) => ({ ...current, expires_at: 0 }));
      }
      throw failure;
    }
  }

  async function session(): Promise<SessionOf<K>> {
    const held = readStoredSession(kind);
    if (held === null) throw new ReplicaFailure("session_expired", "no session");
    if (held.expires_at - EXPIRY_MARGIN_MS > clock.now().getTime()) return held;
    return renewQuietly(held);
  }

  return {
    async withSession(request) {
      const held = await session();
      let response = await request(held.access_token);
      if (response.status !== 401) return response;
      const renewed = await renewQuietly(held);
      response = await request(renewed.access_token);
      if (response.status === 401) throw new ReplicaFailure("session_expired", "the provider refused the renewed session");
      return response;
    },
  };
}

/** A fetch with the bearer token; a network failure is `unreachable`. */
export async function bearerFetch(url: string, init: RequestInit, token: string): Promise<Response> {
  try {
    return await fetch(url, {
      ...init,
      headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${token}` },
    });
  } catch (failure) {
    throw new ReplicaFailure("unreachable", failure instanceof Error ? failure.message : String(failure));
  }
}

/** Forget the session first, then revoke it with the provider as a
 * courtesy: the token is forgotten either way, so a failed revocation is
 * nothing to report. */
export async function detachSession<K extends ReplicaKind>(kind: K, revoke: (held: SessionOf<K>) => Promise<void>): Promise<void> {
  const held = readStoredSession(kind);
  clearStoredSession();
  if (held === null) return;
  try {
    await revoke(held);
  } catch {
    // The session is gone from this browser; that is what detach promises.
  }
}

/** A file's text as what the replica held: parsed JSON when it is JSON, the
 * text itself otherwise (the core judges either). */
export function contentOf(text: string): ReplicaContent {
  try {
    return { kind: "content", raw: JSON.parse(text) as unknown };
  } catch {
    return { kind: "content", raw: text };
  }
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

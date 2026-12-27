import { Capacitor, registerPlugin } from "@capacitor/core";

import { GOOGLE_WEB_CLIENT_ID, PHOTOS_PICKER_SCOPE } from "@/config/google";

import { isAbortError, withTimeout } from "./abort";

/**
 * Thrown when a token can only be obtained through user interaction.
 * On the web a Google window may only be opened from a click handler, so the
 * UI must show a "connect" button and call `getAccessToken(true)` from it.
 */
export class GoogleAuthRequiredError extends Error {
  constructor() {
    super("google_auth_required");
    this.name = "GoogleAuthRequiredError";
  }
}

/**
 * Why the user could not be connected:
 * - `cancelled`: the user closed the Google window or refused the access;
 * - `popup-blocked`: the browser did not let the Google window open;
 * - `network`: Google could not be reached;
 * - `failed`: anything else (Play services, the OAuth client setup).
 */
export type GoogleAuthFailure =
  | "cancelled"
  | "popup-blocked"
  | "network"
  | "failed";

export class GoogleAuthError extends Error {
  constructor(
    readonly reason: GoogleAuthFailure,
    detail: string
  ) {
    super(detail);
    this.name = "GoogleAuthError";
  }
}

/**
 * How long Google is given to answer a request. Native HTTP sets no limit
 * of its own: without one, a connection that stalls would never end.
 */
const REQUEST_TIMEOUT_MS = 30_000;

/** A request never reached Google, or its answer never came back. */
export class GoogleUnreachableError extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause));
    this.name = "GoogleUnreachableError";
  }
}

interface GoogleAuthorizePlugin {
  authorize(options: {
    scopes: string[];
    interactive?: boolean;
  }): Promise<{ accessToken: string; grantedScopes: string[] }>;
  clearToken(options: { token: string }): Promise<void>;
}

const GoogleAuthorize =
  registerPlugin<GoogleAuthorizePlugin>("GoogleAuthorize");

/** Asked at each call, not once: the answer is the platform's, not the module's. */
function isAndroid(): boolean {
  return Capacitor.getPlatform() === "android";
}

/** Rejection codes of GoogleAuthorizePlugin.java that say more than "failed". */
const ANDROID_FAILURES: Readonly<Record<string, GoogleAuthFailure>> = {
  CANCELED: "cancelled",
  NETWORK_ERROR: "network"
};

function androidAuthError(error: unknown): Error {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === "INTERACTION_REQUIRED") return new GoogleAuthRequiredError();
  const reason = typeof code === "string" ? ANDROID_FAILURES[code] : undefined;
  return new GoogleAuthError(
    reason ?? "failed",
    error instanceof Error ? error.message : String(error)
  );
}

// --- Web: Google Identity Services token client -----------------------------

interface GisTokenResponse {
  access_token?: string;
  expires_in?: number | string;
  error?: string;
}

interface GisRevocationResponse {
  successful?: boolean;
  error?: string;
}

interface GisOauth2 {
  initTokenClient(config: {
    client_id: string;
    scope: string;
    prompt?: string;
    callback: (response: GisTokenResponse) => void;
    error_callback?: (error: { type: string }) => void;
  }): { requestAccessToken(): void };
  revoke(
    accessToken: string,
    done: (response: GisRevocationResponse) => void
  ): void;
}

function gisOauth2(): GisOauth2 {
  const g = (globalThis as { google?: { accounts?: { oauth2?: GisOauth2 } } })
    .google;
  const oauth2 = g?.accounts?.oauth2;
  if (!oauth2) throw new GoogleAuthError("failed", "gis_not_loaded");
  return oauth2;
}

let gisLoading: Promise<void> | null = null;

function loadGis(): Promise<void> {
  gisLoading ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    // Google requires this script to be loaded from its servers, never bundled.
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.addEventListener("load", () => resolve());
    script.addEventListener("error", () => {
      gisLoading = null;
      script.remove();
      reject(new GoogleAuthError("network", "gis_load_failed"));
    });
    document.head.append(script);
  });
  return gisLoading;
}

/** What the token client reports when no token came, by `type` or `error`. */
const WEB_FAILURES: Readonly<Record<string, GoogleAuthFailure>> = {
  popup_failed_to_open: "popup-blocked",
  popup_closed: "cancelled",
  access_denied: "cancelled"
};

function webAuthError(code: string): GoogleAuthError {
  return new GoogleAuthError(WEB_FAILURES[code] ?? "failed", code);
}

let webToken: { token: string; expiresAt: number } | null = null;

function cachedWebToken(): string | null {
  return webToken && Date.now() < webToken.expiresAt - 60_000
    ? webToken.token
    : null;
}

function requestWebToken(): Promise<string> {
  if (!GOOGLE_WEB_CLIENT_ID) {
    return Promise.reject(
      new GoogleAuthError("failed", "missing_web_client_id")
    );
  }
  return new Promise<string>((resolve, reject) => {
    const client = gisOauth2().initTokenClient({
      client_id: GOOGLE_WEB_CLIENT_ID,
      scope: PHOTOS_PICKER_SCOPE,
      prompt: "", // consent is asked only the first time
      callback: response => {
        if (response.error || !response.access_token) {
          reject(webAuthError(response.error ?? "no_access_token"));
          return;
        }
        const lifetime = Number(response.expires_in ?? 3600);
        webToken = {
          token: response.access_token,
          expiresAt:
            Date.now() + (Number.isFinite(lifetime) ? lifetime : 3600) * 1000
        };
        resolve(response.access_token);
      },
      // popup_failed_to_open | popup_closed | unknown
      error_callback: error => reject(webAuthError(error.type))
    });
    client.requestAccessToken();
  });
}

// --- Public API -------------------------------------------------------------

/**
 * Call when the photo panel mounts, so that the first click can open the
 * Google window without waiting for a script download (popup blockers).
 */
export function preloadGoogleAuth(): Promise<void> {
  return isAndroid() ? Promise.resolve() : loadGis();
}

/**
 * Whether connecting the user opens a browser window. A browser lets a page
 * open one window for each click: where this is true, connecting and
 * opening the Google Photos picker are two steps, each from its own click.
 */
export function connectOpensWindow(): boolean {
  return !isAndroid();
}

/**
 * Web: whether a token is at hand, so that none has to be asked for in a
 * window. Android keeps its tokens in Play services: only `getAccessToken`
 * can tell there.
 */
export function hasCachedToken(): boolean {
  return !isAndroid() && cachedWebToken() !== null;
}

/**
 * Returns a valid access token.
 * - `interactive = false` never shows UI and throws GoogleAuthRequiredError
 *   when the user has to act.
 * - `interactive = true` on the web MUST be called from a click handler.
 *
 * A token has no known expiry on Android (Play services exposes none): ask
 * for one before each sequence of calls, and once more after an HTTP 401.
 */
export async function getAccessToken(interactive: boolean): Promise<string> {
  if (isAndroid()) {
    try {
      // Play services caches the token and refreshes it silently while the grant exists.
      const { accessToken } = await GoogleAuthorize.authorize({
        scopes: [PHOTOS_PICKER_SCOPE],
        interactive
      });
      return accessToken;
    } catch (error) {
      throw androidAuthError(error);
    }
  }

  const cached = cachedWebToken();
  if (cached !== null) return cached;
  if (!interactive) throw new GoogleAuthRequiredError();
  // No await before the window opens when preloadGoogleAuth() already ran.
  if (!(globalThis as { google?: unknown }).google) await loadGis();
  return requestWebToken();
}

/** Forgets a token that the API rejected, so that the next call fetches a new one. */
export async function invalidateToken(token: string): Promise<void> {
  if (webToken?.token === token) webToken = null;
  if (isAndroid()) await GoogleAuthorize.clearToken({ token });
}

/**
 * `fetch` with a Bearer token. On HTTP 401 the token is discarded and the
 * request retried once with a fresh one. Never opens a Google window:
 * throws GoogleAuthRequiredError when the user has to reconnect, and
 * GoogleUnreachableError when the network fails or no answer comes in time.
 */
export async function googleFetch(
  url: string,
  init: RequestInit = {}
): Promise<Response> {
  const run = async (token: string): Promise<Response> => {
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${token}`);
    try {
      return await withTimeout(
        signal => fetch(url, { ...init, headers, signal }),
        REQUEST_TIMEOUT_MS,
        init.signal
      );
    } catch (error) {
      if (isAbortError(error)) throw error;
      // `fetch` only rejects when no answer came: any answer, even a
      // refusal, is a response.
      throw new GoogleUnreachableError(error);
    }
  };

  let token = await getAccessToken(false);
  let response = await run(token);
  if (response.status === 401) {
    await invalidateToken(token);
    token = await getAccessToken(false);
    response = await run(token);
  }
  return response;
}

export type DisconnectOutcome =
  | "revoked"
  | "revoke-failed"
  | "nothing-to-revoke";

/**
 * Revokes the grant, so that the next connection asks for consent again.
 * Reports what actually happened: a failed revocation leaves the grant in
 * place, and the token with it where Google was not heard to refuse it, so
 * that the user can try again.
 */
export async function disconnect(): Promise<{
  outcome: DisconnectOutcome;
  detail?: string;
}> {
  let token: string;
  try {
    token = await getAccessToken(false);
  } catch (error) {
    if (!(error instanceof GoogleAuthRequiredError)) throw error;
    webToken = null;
    return { outcome: "nothing-to-revoke" };
  }

  if (isAndroid()) {
    // clearToken alone only evicts the cache; revoking removes the grant.
    const response = await withTimeout(
      signal =>
        fetch("https://oauth2.googleapis.com/revoke", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: `token=${encodeURIComponent(token)}`,
          signal
        }),
      REQUEST_TIMEOUT_MS
    ).catch(() => null);
    // Not when Google was not reached: Play services may be unable to give
    // another token just then, and the user would have nothing left to
    // revoke the access with.
    if (response) await GoogleAuthorize.clearToken({ token });
    return response?.ok
      ? { outcome: "revoked" }
      : {
          outcome: "revoke-failed",
          detail: response ? `HTTP ${response.status}` : "network error"
        };
  }

  const result = await new Promise<GisRevocationResponse>(resolve =>
    gisOauth2().revoke(token, resolve)
  );
  // Kept after a failure: it is all the page has to try again with.
  if (result.successful) webToken = null;
  return result.successful
    ? { outcome: "revoked" }
    : { outcome: "revoke-failed", detail: result.error ?? "unknown" };
}

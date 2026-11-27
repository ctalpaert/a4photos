import { Capacitor, registerPlugin } from "@capacitor/core";

import { GOOGLE_WEB_CLIENT_ID, PHOTOS_PICKER_SCOPE } from "@/config/google";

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

export interface AuthorizeResult {
  accessToken: string;
  grantedScopes: string[];
  /** Prototype diagnostic: names of the token response params Play services exposes. */
  tokenResponseParamKeys?: string[];
}

interface GoogleAuthorizePlugin {
  authorize(options: {
    scopes: string[];
    interactive?: boolean;
  }): Promise<AuthorizeResult>;
  clearToken(options: { token: string }): Promise<void>;
}

const GoogleAuthorize =
  registerPlugin<GoogleAuthorizePlugin>("GoogleAuthorize");

const isAndroid = Capacitor.getPlatform() === "android";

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
  if (!oauth2) throw new Error("gis_not_loaded");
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
      reject(new Error("gis_load_failed"));
    });
    document.head.append(script);
  });
  return gisLoading;
}

let webToken: { token: string; expiresAt: number } | null = null;

function requestWebToken(): Promise<string> {
  if (!GOOGLE_WEB_CLIENT_ID) {
    return Promise.reject(new Error("missing_web_client_id"));
  }
  return new Promise<string>((resolve, reject) => {
    const client = gisOauth2().initTokenClient({
      client_id: GOOGLE_WEB_CLIENT_ID,
      scope: PHOTOS_PICKER_SCOPE,
      prompt: "", // consent is asked only the first time
      callback: response => {
        if (response.error || !response.access_token) {
          reject(new Error(response.error ?? "no_access_token"));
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
      error_callback: error => reject(new Error(error.type))
    });
    client.requestAccessToken();
  });
}

// --- Public API -------------------------------------------------------------

/**
 * Call when the page mounts, so that the first click can open the Google
 * window without waiting for a script download (popup blockers).
 */
export function preloadGoogleAuth(): Promise<void> {
  return isAndroid ? Promise.resolve() : loadGis();
}

/**
 * Android: details of the last authorization, for prototype diagnostics.
 */
export let lastAuthorizeResult: AuthorizeResult | null = null;

/**
 * Returns a valid access token.
 * - `interactive = false` never shows UI and throws GoogleAuthRequiredError
 *   when the user has to act.
 * - `interactive = true` on the web MUST be called from a click handler.
 */
export async function getAccessToken(interactive: boolean): Promise<string> {
  if (isAndroid) {
    try {
      // Play services caches the token and refreshes it silently while the grant exists.
      lastAuthorizeResult = await GoogleAuthorize.authorize({
        scopes: [PHOTOS_PICKER_SCOPE],
        interactive
      });
      return lastAuthorizeResult.accessToken;
    } catch (error) {
      if ((error as { code?: string }).code === "INTERACTION_REQUIRED") {
        throw new GoogleAuthRequiredError();
      }
      throw error;
    }
  }

  if (webToken && Date.now() < webToken.expiresAt - 60_000) {
    return webToken.token;
  }
  if (!interactive) throw new GoogleAuthRequiredError();
  // No await before the window opens when preloadGoogleAuth() already ran.
  if (!(globalThis as { google?: unknown }).google) await loadGis();
  return requestWebToken();
}

/** Forgets a token that the API rejected, so that the next call fetches a new one. */
export async function invalidateToken(token: string): Promise<void> {
  if (webToken?.token === token) webToken = null;
  if (isAndroid) await GoogleAuthorize.clearToken({ token });
}

/**
 * `fetch` with a Bearer token. On HTTP 401 the token is discarded and the
 * request retried once with a fresh one. Never opens a Google window:
 * throws GoogleAuthRequiredError when the user has to reconnect.
 */
export async function googleFetch(
  url: string,
  init: RequestInit = {}
): Promise<Response> {
  const run = (token: string) => {
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${token}`);
    return fetch(url, { ...init, headers });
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
 * Reports what actually happened: a failed revocation leaves the grant in place.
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

  if (isAndroid) {
    // clearToken alone only evicts the cache; revoking removes the grant.
    const response = await fetch("https://oauth2.googleapis.com/revoke", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: `token=${encodeURIComponent(token)}`
    }).catch(() => null);
    try {
      await GoogleAuthorize.clearToken({ token });
    } finally {
      lastAuthorizeResult = null;
    }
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
  webToken = null;
  return result.successful
    ? { outcome: "revoked" }
    : { outcome: "revoke-failed", detail: result.error ?? "unknown" };
}

import { Capacitor, CapacitorHttp } from "@capacitor/core";

import { isTimeoutError, withTimeout } from "./abort";

/** Must match the proxy entry in quasar.config.ts (devServer.proxy). */
const DEV_PROXY_PATH = "/__gphoto";
const DEV_PROXY_HOST = "lh3.googleusercontent.com";

const DOWNLOAD_TIMEOUT_MS = 60_000;

/** The server refused the request. */
export class ImageDownloadError extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`);
    this.name = "ImageDownloadError";
  }
}

/** The server answered, with something that is not an image. */
export class NotAnImageError extends Error {
  constructor(contentType: string) {
    super(`not an image (content-type "${contentType}")`);
    this.name = "NotAnImageError";
  }
}

/**
 * The server was answering with the image, which did not come whole in the
 * time a download is given: a slow network, not a lost one.
 */
export class SlowDownloadError extends Error {
  constructor() {
    super("download too slow");
    this.name = "SlowDownloadError";
  }
}

/** How far a download is, for the one that takes too long. */
interface DownloadState {
  /** The server accepted the request: what is awaited is the image. */
  answered: boolean;
}

function checkAnswer(status: number, contentType: string): void {
  if (status < 200 || status >= 300) throw new ImageDownloadError(status);
  // With live reload, a request that native code failed to intercept is
  // answered by the dev server with the app's HTML and a 200 status.
  if (!contentType.startsWith("image/")) {
    throw new NotAnImageError(contentType);
  }
}

/**
 * Downloads a Google Photos image that needs an Authorization header.
 *
 * On Android `fetch` is patched by CapacitorHttp (see capacitor.config.ts):
 * a GET is streamed by native code, so WebView CORS does not apply and the
 * resulting blob can be drawn on a canvas without tainting it.
 * In a desktop browser this is a normal `fetch` and CORS applies.
 */
async function viaFetch(
  url: string,
  token: string,
  signal: AbortSignal,
  state: DownloadState
): Promise<Blob> {
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    signal
  });
  checkAnswer(response.status, response.headers.get("content-type") ?? "");
  state.answered = true;
  return response.blob();
}

/** Explicit native call; the whole body crosses the bridge as base64. */
async function viaBridge(url: string, token: string): Promise<Blob> {
  const response = await CapacitorHttp.get({
    url,
    headers: { Authorization: `Bearer ${token}` },
    responseType: "blob",
    connectTimeout: DOWNLOAD_TIMEOUT_MS,
    readTimeout: DOWNLOAD_TIMEOUT_MS
  });
  const headers = response.headers as Record<string, string | undefined>;
  const type =
    (headers["Content-Type"] ?? headers["content-type"] ?? "").split(";")[0] ??
    "";
  checkAnswer(response.status, type);
  const binary = atob(String(response.data).replace(/\s/g, ""));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type });
}

async function download(
  url: string,
  token: string,
  signal: AbortSignal,
  state: DownloadState
): Promise<Blob> {
  try {
    return await viaFetch(url, token, signal, state);
  } catch (error) {
    // A refusal is Google's answer: asked another way, it is the same.
    if (error instanceof ImageDownloadError || signal.aborted) throw error;
    // Asked again from the start: nothing is answered yet.
    state.answered = false;
    if (Capacitor.isNativePlatform()) return viaBridge(url, token);
    // Browsers block this cross-origin request (the image host does not
    // allow the Authorization header). In development the Vite server
    // relays it; a production web build would need a server-side proxy.
    const target = new URL(url);
    if (import.meta.env.DEV && target.hostname === DEV_PROXY_HOST) {
      const proxied = `${DEV_PROXY_PATH}${target.pathname}${target.search}`;
      return viaFetch(proxied, token, signal, state);
    }
    throw error;
  }
}

/**
 * Downloads an image with a Bearer token. Rejects with an
 * ImageDownloadError when the server refuses (status 401: the token is no
 * longer good), with an AbortError as soon as `signal` aborts, and when the
 * download takes too long: with a TimeoutError if the server had not
 * answered, with a SlowDownloadError if the image was on its way.
 */
export async function downloadImage(
  url: string,
  token: string,
  signal?: AbortSignal
): Promise<Blob> {
  const state: DownloadState = { answered: false };
  try {
    return await withTimeout(
      limit => download(url, token, limit, state),
      DOWNLOAD_TIMEOUT_MS,
      signal
    );
  } catch (error) {
    if (isTimeoutError(error) && state.answered) throw new SlowDownloadError();
    throw error;
  }
}

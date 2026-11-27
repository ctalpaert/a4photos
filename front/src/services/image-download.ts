import { Capacitor, CapacitorHttp } from "@capacitor/core";

/** Must match the proxy entry in quasar.config.ts (devServer.proxy). */
const DEV_PROXY_PATH = "/__gphoto";
const DEV_PROXY_HOST = "lh3.googleusercontent.com";

export interface DownloadedImage {
  blob: Blob;
  /** Which transport delivered the bytes; recorded for the phase 1 measurements. */
  via: "fetch" | "bridge" | "dev-proxy";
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
  timeoutMs: number
): Promise<Blob> {
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  // With live reload, a request that native code failed to intercept is
  // answered by the dev server with the app's HTML and a 200 status.
  const type = response.headers.get("content-type") ?? "";
  if (!type.startsWith("image/")) {
    throw new Error(`not an image (content-type "${type}")`);
  }
  return response.blob();
}

/** Explicit native call; the whole body crosses the bridge as base64. */
async function viaBridge(
  url: string,
  token: string,
  timeoutMs: number
): Promise<Blob> {
  const response = await CapacitorHttp.get({
    url,
    headers: { Authorization: `Bearer ${token}` },
    responseType: "blob",
    connectTimeout: timeoutMs,
    readTimeout: timeoutMs
  });
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`HTTP ${response.status}`);
  }
  const headers = response.headers as Record<string, string | undefined>;
  const type =
    (headers["Content-Type"] ?? headers["content-type"] ?? "").split(";")[0] ??
    "";
  if (!type.startsWith("image/")) {
    throw new Error(`not an image (content-type "${type}")`);
  }
  const binary = atob(String(response.data).replace(/\s/g, ""));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type });
}

export async function downloadImage(
  url: string,
  token: string,
  log: (message: string) => void = () => undefined,
  timeoutMs = 60_000
): Promise<DownloadedImage> {
  try {
    return { blob: await viaFetch(url, token, timeoutMs), via: "fetch" };
  } catch (error) {
    log(`download via fetch failed: ${String(error)}`);
    if (!Capacitor.isNativePlatform()) {
      // Browsers block this cross-origin request (the image host does not
      // allow the Authorization header). In development the Vite server
      // relays it; a production web build would need a server-side proxy.
      const target = new URL(url);
      if (import.meta.env.DEV && target.hostname === DEV_PROXY_HOST) {
        log("retrying through the dev-server proxy");
        const proxied = `${DEV_PROXY_PATH}${target.pathname}${target.search}`;
        return {
          blob: await viaFetch(proxied, token, timeoutMs),
          via: "dev-proxy"
        };
      }
      throw error;
    }
  }
  return { blob: await viaBridge(url, token, timeoutMs), via: "bridge" };
}

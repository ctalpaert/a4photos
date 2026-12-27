import { googleFetch } from "./google-auth";

const API = "https://photospicker.googleapis.com/v1";

export interface PickingSession {
  id: string;
  pickerUri: string;
  /** Only present while `mediaItemsSet` is false. Durations are strings such as "5s". */
  pollingConfig?: { pollInterval?: string; timeoutIn?: string };
  expireTime?: string;
  mediaItemsSet?: boolean;
}

export interface PickedMediaItem {
  /** Lasts from one session to the next: the same photo keeps its id. */
  id: string;
  createTime?: string;
  /** PHOTO, VIDEO or TYPE_UNSPECIFIED. */
  type?: string;
  mediaFile: {
    /** Valid 60 minutes; needs a size or download suffix and the Authorization header. */
    baseUrl: string;
    mimeType: string;
    filename?: string;
    mediaFileMetadata?: { width?: number; height?: number };
  };
}

/**
 * Whether a picked item is a photo. The picker also offers the user's
 * videos, and the API has no setting to leave them out.
 */
export function isPhoto(item: PickedMediaItem): boolean {
  if (item.type === "PHOTO") return true;
  if (item.type === "VIDEO") return false;
  return item.mediaFile.mimeType.startsWith("image/");
}

export class PhotosPickerError extends Error {
  constructor(
    readonly status: number,
    /** Google's canonical error code, e.g. FAILED_PRECONDITION, RESOURCE_EXHAUSTED. */
    readonly code: string | undefined,
    message: string
  ) {
    super(message);
    this.name = "PhotosPickerError";
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await googleFetch(`${API}${path}`, init);
  const text = await response.text();
  let body: unknown;
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = undefined;
  }
  if (!response.ok) {
    const error = (body as { error?: { status?: string; message?: string } })
      ?.error;
    throw new PhotosPickerError(
      response.status,
      error?.status,
      error?.message ?? `HTTP ${response.status}`
    );
  }
  if (body === null || typeof body !== "object") {
    // E.g. the dev server answering with the app's HTML during live reload.
    // Status 0 marks it as a transport problem, not an answer from Google.
    throw new PhotosPickerError(
      0,
      undefined,
      `unexpected non-JSON response (content-type "${response.headers.get("content-type") ?? ""}")`
    );
  }
  return body as T;
}

/**
 * Opens a session in which the user can pick up to `maxItemCount` items
 * (Google's own limit, 2000, when left out). Google answers
 * FAILED_PRECONDITION for an account without Google Photos, and
 * RESOURCE_EXHAUSTED when the app has too many sessions open for the user.
 */
export function createSession(maxItemCount?: number): Promise<PickingSession> {
  return call<PickingSession>("/sessions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(
      // int64 fields are strings in Google's JSON mapping.
      maxItemCount
        ? { pickingConfig: { maxItemCount: String(maxItemCount) } }
        : {}
    )
  });
}

export function getSession(
  id: string,
  signal?: AbortSignal
): Promise<PickingSession> {
  return call<PickingSession>(
    `/sessions/${encodeURIComponent(id)}`,
    signal ? { signal } : undefined
  );
}

/** Google asks apps to delete a session once its media has been retrieved. */
export async function deleteSession(id: string): Promise<void> {
  try {
    await call<unknown>(`/sessions/${encodeURIComponent(id)}`, {
      method: "DELETE"
    });
  } catch (error) {
    if (error instanceof PhotosPickerError && error.status === 404) return;
    throw error;
  }
}

export async function listPickedItems(
  sessionId: string
): Promise<PickedMediaItem[]> {
  const items: PickedMediaItem[] = [];
  let pageToken: string | undefined;
  do {
    const query = new URLSearchParams({ sessionId, pageSize: "100" });
    if (pageToken) query.set("pageToken", pageToken);
    const page = await call<{
      mediaItems?: PickedMediaItem[];
      nextPageToken?: string;
    }>(`/mediaItems?${query.toString()}`);
    items.push(...(page.mediaItems ?? []));
    pageToken = page.nextPageToken || undefined;
  } while (pageToken);
  return items;
}

/** Parses a protobuf Duration string such as "3.5s" into milliseconds. */
export function durationMs(
  duration: string | undefined,
  fallbackMs: number
): number {
  const seconds = duration ? Number.parseFloat(duration) : Number.NaN;
  return Number.isFinite(seconds) ? seconds * 1000 : fallbackMs;
}

/** Largest side Google accepts in a `=w{W}-h{H}` suffix. */
const MAX_SIDE = 16_383;

/** URL of a picked photo scaled to fit in `maxSide` pixels, aspect ratio kept. */
export function sizedImageUrl(item: PickedMediaItem, maxSide: number): string {
  const side = Math.max(1, Math.min(MAX_SIDE, Math.round(maxSide)));
  return `${item.mediaFile.baseUrl}=w${side}-h${side}`;
}

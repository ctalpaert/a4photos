import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  createSession,
  deleteSession,
  durationMs,
  getSession,
  isPhoto,
  listPickedItems,
  PhotosPickerError,
  sizedImageUrl,
  type PickedMediaItem
} from "./photos-picker";

const googleFetch = vi.hoisted(() =>
  vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()
);

vi.mock("./google-auth", () => ({ googleFetch }));

const API = "https://photospicker.googleapis.com/v1";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" }
  });
}

function item(id: string, overrides: Partial<PickedMediaItem> = {}) {
  return {
    id,
    type: "PHOTO",
    mediaFile: {
      baseUrl: `https://lh3.googleusercontent.com/p/${id}`,
      mimeType: "image/jpeg",
      filename: `${id}.jpg`
    },
    ...overrides
  } satisfies PickedMediaItem;
}

beforeEach(() => {
  googleFetch.mockReset();
});

describe("sessions", () => {
  it("opens a session limited to a number of items", async () => {
    googleFetch.mockResolvedValue(json({ id: "s1", pickerUri: "https://p" }));

    const session = await createSession(7);

    expect(session).toEqual({ id: "s1", pickerUri: "https://p" });
    expect(googleFetch).toHaveBeenCalledExactlyOnceWith(`${API}/sessions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // A 64-bit number is a string in Google's JSON.
      body: JSON.stringify({ pickingConfig: { maxItemCount: "7" } })
    });
  });

  it("leaves the limit to Google when none is given", async () => {
    googleFetch.mockResolvedValue(json({ id: "s1", pickerUri: "https://p" }));

    await createSession();

    expect(googleFetch.mock.calls[0]?.[1]?.body).toBe("{}");
  });

  it("reports Google's refusal with its status and code", async () => {
    googleFetch.mockResolvedValue(
      json(
        {
          error: {
            code: 400,
            status: "FAILED_PRECONDITION",
            message: "The user does not have a Google Photos account."
          }
        },
        400
      )
    );

    const error = await createSession(1).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(PhotosPickerError);
    expect(error).toMatchObject({
      status: 400,
      code: "FAILED_PRECONDITION",
      message: "The user does not have a Google Photos account."
    });
  });

  it("reports a refusal that says nothing more than its status", async () => {
    googleFetch.mockResolvedValue(new Response("oops", { status: 502 }));

    await expect(createSession(1)).rejects.toMatchObject({
      status: 502,
      code: undefined,
      message: "HTTP 502"
    });
  });

  it("takes an answer that is not Google's for no answer at all", async () => {
    googleFetch.mockResolvedValue(
      new Response("<html>", { headers: { "content-type": "text/html" } })
    );

    await expect(createSession(1)).rejects.toMatchObject({
      name: "PhotosPickerError",
      status: 0
    });
  });

  it("reads a session, with the signal it is given", async () => {
    googleFetch.mockResolvedValue(json({ id: "s 1", mediaItemsSet: true }));
    const controller = new AbortController();

    const session = await getSession("s 1", controller.signal);

    expect(session.mediaItemsSet).toBe(true);
    expect(googleFetch).toHaveBeenCalledExactlyOnceWith(
      `${API}/sessions/s%201`,
      { signal: controller.signal }
    );
  });

  it("deletes a session, and does not mind one that is gone", async () => {
    googleFetch.mockResolvedValue(new Response(null, { status: 200 }));
    await expect(deleteSession("s1")).resolves.toBeUndefined();
    expect(googleFetch).toHaveBeenCalledExactlyOnceWith(`${API}/sessions/s1`, {
      method: "DELETE"
    });

    googleFetch.mockResolvedValue(
      json({ error: { status: "NOT_FOUND" } }, 404)
    );
    await expect(deleteSession("s1")).resolves.toBeUndefined();

    googleFetch.mockResolvedValue(json({ error: { status: "INTERNAL" } }, 500));
    await expect(deleteSession("s1")).rejects.toMatchObject({ status: 500 });
  });
});

describe("listPickedItems", () => {
  it("reads every page of the selection, in order", async () => {
    googleFetch
      .mockResolvedValueOnce(
        json({ mediaItems: [item("a"), item("b")], nextPageToken: "page 2" })
      )
      .mockResolvedValueOnce(
        json({ mediaItems: [item("c")], nextPageToken: "page-3" })
      )
      .mockResolvedValueOnce(json({ mediaItems: [item("d")] }));

    const items = await listPickedItems("s1");

    expect(items.map(picked => picked.id)).toEqual(["a", "b", "c", "d"]);
    expect(googleFetch.mock.calls.map(([url]) => url)).toEqual([
      `${API}/mediaItems?sessionId=s1&pageSize=100`,
      `${API}/mediaItems?sessionId=s1&pageSize=100&pageToken=page+2`,
      `${API}/mediaItems?sessionId=s1&pageSize=100&pageToken=page-3`
    ]);
  });

  it("gives an empty list for a selection of nothing", async () => {
    googleFetch.mockResolvedValue(json({}));

    expect(await listPickedItems("s1")).toEqual([]);
    expect(googleFetch).toHaveBeenCalledOnce();
  });

  it("fails as a whole when a page cannot be read", async () => {
    googleFetch
      .mockResolvedValueOnce(
        json({ mediaItems: [item("a")], nextPageToken: "next" })
      )
      .mockResolvedValueOnce(json({ error: { status: "UNAVAILABLE" } }, 503));

    await expect(listPickedItems("s1")).rejects.toMatchObject({ status: 503 });
  });
});

describe("isPhoto", () => {
  it("goes by the type Google gives", () => {
    expect(isPhoto(item("a"))).toBe(true);
    expect(isPhoto(item("b", { type: "VIDEO" }))).toBe(false);
    // Whatever the file is said to be.
    expect(
      isPhoto(
        item("c", {
          type: "VIDEO",
          mediaFile: { baseUrl: "https://u", mimeType: "image/gif" }
        })
      )
    ).toBe(false);
  });

  it("goes by the kind of file when Google gives no type", () => {
    const untyped = { id: "a", mediaFile: { baseUrl: "https://u" } };

    expect(
      isPhoto({
        ...untyped,
        mediaFile: { ...untyped.mediaFile, mimeType: "image/heic" }
      })
    ).toBe(true);
    expect(
      isPhoto({
        ...untyped,
        type: "TYPE_UNSPECIFIED",
        mediaFile: { ...untyped.mediaFile, mimeType: "video/mp4" }
      })
    ).toBe(false);
  });
});

describe("sizedImageUrl", () => {
  it("asks for the photo fitted in a square, its proportions kept", () => {
    expect(sizedImageUrl(item("a"), 3508)).toBe(
      "https://lh3.googleusercontent.com/p/a=w3508-h3508"
    );
  });

  it("keeps the side within what Google accepts", () => {
    expect(sizedImageUrl(item("a"), 100_000)).toMatch(/=w16383-h16383$/);
    expect(sizedImageUrl(item("a"), 0)).toMatch(/=w1-h1$/);
    expect(sizedImageUrl(item("a"), 2047.6)).toMatch(/=w2048-h2048$/);
  });
});

describe("durationMs", () => {
  it("reads a duration as Google writes it", () => {
    expect(durationMs("5s", 1)).toBe(5000);
    expect(durationMs("3.5s", 1)).toBe(3500);
    expect(durationMs("1799.918163s", 1)).toBeCloseTo(1_799_918.163);
    expect(durationMs("0s", 1)).toBe(0);
  });

  it("falls back when there is none, or none that can be read", () => {
    expect(durationMs(undefined, 5000)).toBe(5000);
    expect(durationMs("", 5000)).toBe(5000);
    expect(durationMs("soon", 5000)).toBe(5000);
  });
});

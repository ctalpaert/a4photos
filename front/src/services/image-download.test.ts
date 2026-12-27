import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  downloadImage,
  ImageDownloadError,
  NotAnImageError,
  SlowDownloadError
} from "./image-download";

const native = vi.hoisted(() => ({
  isNative: true,
  bridgeGet: vi.fn<
    (options: {
      url: string;
      headers: Record<string, string>;
      responseType: string;
    }) => Promise<{
      status: number;
      headers: Record<string, string>;
      data: unknown;
    }>
  >()
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => native.isNative },
  CapacitorHttp: { get: native.bridgeGet }
}));

const URL_3508 = "https://lh3.googleusercontent.com/p/abc=w3508-h3508";

let fetchMock: ReturnType<
  typeof vi.fn<(url: string, init?: RequestInit) => Promise<Response>>
>;

function image(bytes = "jpeg bytes", type = "image/jpeg"): Response {
  return new Response(new Blob([bytes]), { headers: { "content-type": type } });
}

beforeEach(() => {
  native.isNative = true;
  native.bridgeGet.mockReset();
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("downloadImage", () => {
  it("fetches the image with the token", async () => {
    fetchMock.mockResolvedValue(image("jpeg bytes"));

    const blob = await downloadImage(URL_3508, "token-1");

    expect(await blob.text()).toBe("jpeg bytes");
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe(URL_3508);
    expect(init?.headers).toEqual({ Authorization: "Bearer token-1" });
    expect(native.bridgeGet).not.toHaveBeenCalled();
  });

  it("reports a refusal with its status, and does not ask another way", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 401 }));

    const error = await downloadImage(URL_3508, "stale").catch(
      (e: unknown) => e
    );

    expect(error).toBeInstanceOf(ImageDownloadError);
    expect(error).toMatchObject({ status: 401, message: "HTTP 401" });
    expect(native.bridgeGet).not.toHaveBeenCalled();
  });

  describe("in the app", () => {
    it("asks native HTTP itself when fetch fails", async () => {
      fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
      native.bridgeGet.mockResolvedValue({
        status: 200,
        headers: { "Content-Type": "image/png; charset=binary" },
        data: btoa("png bytes")
      });

      const blob = await downloadImage(URL_3508, "token-1");

      expect(await blob.text()).toBe("png bytes");
      expect(blob.type).toBe("image/png");
      expect(native.bridgeGet).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          url: URL_3508,
          headers: { Authorization: "Bearer token-1" },
          responseType: "blob"
        })
      );
    });

    it("asks native HTTP itself when the answer is not an image", async () => {
      // Live reload: the dev server answers with the page of the app.
      fetchMock.mockResolvedValue(
        new Response("<html>", { headers: { "content-type": "text/html" } })
      );
      native.bridgeGet.mockResolvedValue({
        status: 200,
        headers: { "content-type": "image/jpeg" },
        data: btoa("jpeg bytes")
      });

      const blob = await downloadImage(URL_3508, "token-1");

      expect(await blob.text()).toBe("jpeg bytes");
    });

    it("reports a refusal that native HTTP got", async () => {
      fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
      native.bridgeGet.mockResolvedValue({
        status: 403,
        headers: {},
        data: ""
      });

      await expect(downloadImage(URL_3508, "token-1")).rejects.toMatchObject({
        name: "ImageDownloadError",
        status: 403
      });
    });

    it("fails when native HTTP got no image either", async () => {
      fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
      native.bridgeGet.mockResolvedValue({
        status: 200,
        headers: { "Content-Type": "text/html" },
        data: ""
      });

      const result = downloadImage(URL_3508, "token-1");

      await expect(result).rejects.toThrow(
        'not an image (content-type "text/html")'
      );
      // Told from a network failure: an answer came.
      await expect(result).rejects.toBeInstanceOf(NotAnImageError);
    });
  });

  describe("in a browser", () => {
    beforeEach(() => {
      native.isNative = false;
    });

    it("goes through the dev server when the browser blocks Google's host", async () => {
      fetchMock
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockResolvedValueOnce(image("relayed"));

      const blob = await downloadImage(`${URL_3508}?x=1`, "token-1");

      expect(await blob.text()).toBe("relayed");
      expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
        `${URL_3508}?x=1`,
        "/__gphoto/p/abc=w3508-h3508?x=1"
      ]);
      expect(fetchMock.mock.calls[1]?.[1]?.headers).toEqual({
        Authorization: "Bearer token-1"
      });
      expect(native.bridgeGet).not.toHaveBeenCalled();
    });

    it("relays no other host", async () => {
      fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));

      await expect(
        downloadImage("https://example.com/a.jpg", "token-1")
      ).rejects.toThrow("Failed to fetch");
      expect(fetchMock).toHaveBeenCalledOnce();
    });
  });

  describe("when it is stopped", () => {
    /** A download that never ends and takes no notice of its signal. */
    function hang(): void {
      fetchMock.mockReturnValue(new Promise<Response>(() => undefined));
    }

    it("does not start for a signal that has aborted already", async () => {
      const controller = new AbortController();
      controller.abort();
      hang();

      await expect(
        downloadImage(URL_3508, "token-1", controller.signal)
      ).rejects.toMatchObject({ name: "AbortError" });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("ends at once, even where the request itself cannot be stopped", async () => {
      const controller = new AbortController();
      hang();

      const download = downloadImage(URL_3508, "token-1", controller.signal);
      controller.abort();

      await expect(download).rejects.toMatchObject({ name: "AbortError" });
      expect(native.bridgeGet).not.toHaveBeenCalled();
    });

    it("hands the request a signal that follows the stop", async () => {
      const controller = new AbortController();
      hang();

      const download = downloadImage(URL_3508, "token-1", controller.signal);
      const passed = fetchMock.mock.calls[0]?.[1]?.signal;
      expect(passed?.aborted).toBe(false);
      controller.abort();

      await expect(download).rejects.toMatchObject({ name: "AbortError" });
      expect(passed?.aborted).toBe(true);
    });

    it("does not ask another way for a request that was stopped", async () => {
      const controller = new AbortController();
      fetchMock.mockImplementation(
        (_url, init) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError"))
            );
          })
      );

      const download = downloadImage(URL_3508, "token-1", controller.signal);
      controller.abort();

      await expect(download).rejects.toMatchObject({ name: "AbortError" });
      await Promise.resolve();
      expect(native.bridgeGet).not.toHaveBeenCalled();
    });

    it("gives up a download that takes more than a minute", async () => {
      vi.useFakeTimers();
      hang();

      const download = downloadImage(URL_3508, "token-1");
      const outcome = download.catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(59_999);
      expect(fetchMock.mock.calls[0]?.[1]?.signal?.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);

      expect(await outcome).toMatchObject({ name: "TimeoutError" });
    });

    it("tells apart an image that was coming, too slowly", async () => {
      vi.useFakeTimers();
      fetchMock.mockResolvedValue({
        status: 200,
        headers: new Headers({ "content-type": "image/jpeg" }),
        blob: () => new Promise<Blob>(() => undefined)
      } as unknown as Response);

      const outcome = downloadImage(URL_3508, "token-1").catch(
        (e: unknown) => e
      );
      await vi.advanceTimersByTimeAsync(60_000);

      expect(await outcome).toBeInstanceOf(SlowDownloadError);
      expect(native.bridgeGet).not.toHaveBeenCalled();
    });

    it("takes for no answer an image whose second request hangs", async () => {
      vi.useFakeTimers();
      // The image was coming and the connection was cut: asked again by
      // native code, which gets no answer.
      fetchMock.mockResolvedValue({
        status: 200,
        headers: new Headers({ "content-type": "image/jpeg" }),
        blob: () => Promise.reject(new TypeError("network error"))
      } as unknown as Response);
      native.bridgeGet.mockReturnValue(new Promise(() => undefined));

      const outcome = downloadImage(URL_3508, "token-1").catch(
        (e: unknown) => e
      );
      await vi.advanceTimersByTimeAsync(60_000);

      expect(await outcome).toMatchObject({ name: "TimeoutError" });
    });

    it("leaves no timer behind once the image is in", async () => {
      vi.useFakeTimers();
      fetchMock.mockResolvedValue(image());

      await downloadImage(URL_3508, "token-1");

      expect(vi.getTimerCount()).toBe(0);
    });
  });
});

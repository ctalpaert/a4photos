import { afterEach, describe, expect, it, vi } from "vitest";

import {
  abortable,
  abortError,
  isAbortError,
  isTimeoutError,
  timeoutError,
  withTimeout
} from "./abort";

afterEach(() => {
  vi.useRealTimers();
});

describe("abortError", () => {
  it("is told from any other error", () => {
    expect(isAbortError(abortError())).toBe(true);
    expect(isAbortError(new Error("AbortError"))).toBe(false);
    expect(isAbortError(timeoutError())).toBe(false);
    expect(timeoutError().name).toBe("TimeoutError");
    expect(isAbortError(undefined)).toBe(false);
  });
});

describe("timeoutError", () => {
  it("is told from any other error", () => {
    expect(isTimeoutError(timeoutError())).toBe(true);
    expect(isTimeoutError(abortError())).toBe(false);
    expect(isTimeoutError(new Error("TimeoutError"))).toBe(false);
    expect(isTimeoutError({ name: "TimeoutError" })).toBe(false);
    expect(isTimeoutError(undefined)).toBe(false);
  });

  it("is what an operation that took too long ends with", async () => {
    vi.useFakeTimers();
    const result = withTimeout(() => new Promise<never>(() => undefined), 50);
    const settled = result.catch((error: unknown) => error);

    await vi.advanceTimersByTimeAsync(50);

    expect(isTimeoutError(await settled)).toBe(true);
  });
});

describe("abortable", () => {
  it("is the promise itself without a signal", () => {
    const promise = Promise.resolve(1);
    expect(abortable(promise, undefined)).toBe(promise);
  });

  it("settles as the promise does while the signal holds", async () => {
    const controller = new AbortController();

    await expect(
      abortable(Promise.resolve("done"), controller.signal)
    ).resolves.toBe("done");
    await expect(
      abortable(Promise.reject(new Error("broken")), controller.signal)
    ).rejects.toThrow("broken");
  });

  it("rejects at once when the signal aborts, whatever the promise does", async () => {
    const controller = new AbortController();
    let finish: (value: string) => void = () => undefined;
    const pending = new Promise<string>(resolve => {
      finish = resolve;
    });

    const result = abortable(pending, controller.signal);
    controller.abort();

    await expect(result).rejects.toSatisfy(isAbortError);
    // What the operation ends with afterwards changes nothing.
    finish("too late");
    await expect(result).rejects.toSatisfy(isAbortError);
  });

  it("rejects for a signal that has aborted already", async () => {
    const controller = new AbortController();
    controller.abort();

    await expect(
      abortable(Promise.resolve("done"), controller.signal)
    ).rejects.toSatisfy(isAbortError);
    // A failure of the operation that was given up is not left unhandled.
    await expect(
      abortable(Promise.reject(new Error("broken")), controller.signal)
    ).rejects.toSatisfy(isAbortError);
  });

  it("stops listening to the signal once the promise has settled", async () => {
    const controller = new AbortController();
    const remove = vi.spyOn(controller.signal, "removeEventListener");

    await abortable(Promise.resolve("done"), controller.signal);
    await abortable(
      Promise.reject(new Error("broken")),
      controller.signal
    ).catch(() => undefined);

    expect(remove).toHaveBeenCalledTimes(2);
    expect(remove).toHaveBeenCalledWith("abort", expect.any(Function));
  });
});

describe("withTimeout", () => {
  /** An operation that never ends and takes no notice of its signal. */
  function hang(seen: AbortSignal[] = []) {
    return (signal: AbortSignal): Promise<never> => {
      seen.push(signal);
      return new Promise<never>(() => undefined);
    };
  }

  it("settles as the operation does, and leaves no timer behind", async () => {
    vi.useFakeTimers();

    await expect(
      withTimeout(() => Promise.resolve("done"), 1000)
    ).resolves.toBe("done");
    await expect(
      withTimeout(() => Promise.reject(new Error("broken")), 1000)
    ).rejects.toThrow("broken");

    expect(vi.getTimerCount()).toBe(0);
  });

  it("gives up an operation that takes too long, and tells it so", async () => {
    vi.useFakeTimers();
    const seen: AbortSignal[] = [];

    const outcome = withTimeout(hang(seen), 1000).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(999);
    expect(seen[0]?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    expect(await outcome).toMatchObject({ name: "TimeoutError" });
    expect(seen[0]?.aborted).toBe(true);
  });

  it("gives up an operation that is stopped, at once", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const seen: AbortSignal[] = [];

    const outcome = withTimeout(hang(seen), 1000, controller.signal).catch(
      (e: unknown) => e
    );
    controller.abort();

    expect(await outcome).toSatisfy(isAbortError);
    expect(seen[0]?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not start an operation that was stopped beforehand", async () => {
    const controller = new AbortController();
    controller.abort();
    const run = vi.fn(() => Promise.resolve("done"));

    await expect(withTimeout(run, 1000, controller.signal)).rejects.toSatisfy(
      isAbortError
    );
    expect(run).not.toHaveBeenCalled();
  });

  it("tells a stop from whatever the operation ended with because of it", async () => {
    const controller = new AbortController();

    const outcome = withTimeout(
      signal =>
        new Promise<never>((_resolve, reject) => {
          signal.addEventListener("abort", () =>
            reject(new TypeError("network error"))
          );
        }),
      1000,
      controller.signal
    ).catch((e: unknown) => e);
    controller.abort();

    expect(await outcome).toSatisfy(isAbortError);
  });

  it("works without a signal, or with none at all given", async () => {
    await expect(
      withTimeout(() => Promise.resolve(1), 1000, null)
    ).resolves.toBe(1);
    await expect(
      withTimeout(() => Promise.resolve(2), 1000, undefined)
    ).resolves.toBe(2);
  });
});

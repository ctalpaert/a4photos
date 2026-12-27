/** The error an aborted operation ends with, the one `fetch` itself gives. */
export function abortError(): DOMException {
  return new DOMException("The operation was aborted.", "AbortError");
}

/** The error an operation that took too long ends with. */
export function timeoutError(): DOMException {
  return new DOMException("The operation timed out.", "TimeoutError");
}

export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

export function isTimeoutError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "TimeoutError";
}

/**
 * Settles as `promise` does, unless `signal` aborts first: it then rejects
 * at once with an AbortError, and whatever `promise` ends with is dropped.
 *
 * On Android `fetch` is carried out by native code (CapacitorHttp), which
 * takes no signal: a request cannot be stopped there, only given up.
 */
export function abortable<T>(
  promise: Promise<T>,
  signal: AbortSignal | undefined
): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) {
    // Nobody is left to handle what the given-up operation ends with.
    promise.catch(() => undefined);
    return Promise.reject(abortError());
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => reject(abortError());
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      value => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      }
    );
  });
}

/**
 * Runs an operation that must not take more than `timeoutMs`, and that
 * `signal` can stop. The operation gets a signal of its own, which aborts
 * in both cases; it is also given up then, for the operations that take no
 * notice of a signal. Rejects with an AbortError when it was stopped, with
 * a TimeoutError when it took too long.
 */
export async function withTimeout<T>(
  run: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
  signal?: AbortSignal | null
): Promise<T> {
  if (signal?.aborted) throw abortError();
  const limit = new AbortController();
  const timer = setTimeout(() => limit.abort(timeoutError()), timeoutMs);
  const stop = (): void => limit.abort(abortError());
  signal?.addEventListener("abort", stop, { once: true });
  try {
    return await abortable(run(limit.signal), limit.signal);
  } catch (error) {
    // Whatever the operation itself ended with, the reason it was ended for.
    if (limit.signal.aborted) throw limit.signal.reason;
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
  }
}

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GOOGLE_WEB_CLIENT_ID, PHOTOS_PICKER_SCOPE } from "@/config/google";

/** The native side and the platform, replaced for the tests. */
const native = vi.hoisted(() => ({
  platform: "android",
  authorize:
    vi.fn<
      (options: {
        scopes: string[];
        interactive?: boolean;
      }) => Promise<{ accessToken: string; grantedScopes: string[] }>
    >(),
  clearToken: vi.fn<(options: { token: string }) => Promise<void>>()
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: { getPlatform: () => native.platform },
  registerPlugin: () => ({
    authorize: native.authorize,
    clearToken: native.clearToken
  })
}));

interface TokenClientConfig {
  client_id: string;
  scope: string;
  prompt?: string;
  callback: (response: {
    access_token?: string;
    expires_in?: number | string;
    error?: string;
  }) => void;
  error_callback?: (error: { type: string }) => void;
}

/** Google Identity Services, as the page has it once its script is loaded. */
let tokenClients: TokenClientConfig[];
let revoke: ReturnType<
  typeof vi.fn<
    (
      token: string,
      done: (response: { successful?: boolean; error?: string }) => void
    ) => void
  >
>;
let fetchMock: ReturnType<
  typeof vi.fn<(url: string, init?: RequestInit) => Promise<Response>>
>;

/** The module holds the web token: each test gets a module of its own. */
function load(): Promise<typeof import("./google-auth")> {
  vi.resetModules();
  return import("./google-auth");
}

function rejection(code: string, message = code): Error {
  return Object.assign(new Error(message), { code });
}

function grant(accessToken: string): {
  accessToken: string;
  grantedScopes: string[];
} {
  return { accessToken, grantedScopes: [PHOTOS_PICKER_SCOPE] };
}

function installGis(): void {
  vi.stubGlobal("google", {
    accounts: {
      oauth2: {
        initTokenClient(config: TokenClientConfig) {
          return {
            requestAccessToken() {
              tokenClients.push(config);
            }
          };
        },
        revoke
      }
    }
  });
}

/** The request for a token the page made last. */
function lastTokenClient(): TokenClientConfig {
  const client = tokenClients.at(-1);
  if (!client) throw new Error("no token was asked for");
  return client;
}

beforeEach(() => {
  native.platform = "android";
  native.authorize.mockReset();
  native.clearToken.mockReset().mockResolvedValue();
  tokenClients = [];
  revoke = vi.fn();
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("on Android", () => {
  it("asks Play services for a token of the picker scope", async () => {
    const auth = await load();
    native.authorize.mockResolvedValue(grant("token-1"));

    expect(await auth.getAccessToken(false)).toBe("token-1");
    expect(await auth.getAccessToken(true)).toBe("token-1");

    expect(native.authorize.mock.calls).toEqual([
      [{ scopes: [PHOTOS_PICKER_SCOPE], interactive: false }],
      [{ scopes: [PHOTOS_PICKER_SCOPE], interactive: true }]
    ]);
  });

  it("says that the user has to act when no token comes without it", async () => {
    const auth = await load();
    native.authorize.mockRejectedValue(rejection("INTERACTION_REQUIRED"));

    await expect(auth.getAccessToken(false)).rejects.toBeInstanceOf(
      auth.GoogleAuthRequiredError
    );
  });

  it.each([
    ["CANCELED", "cancelled"],
    ["NETWORK_ERROR", "network"],
    ["AUTHORIZE_FAILED", "failed"],
    ["BUSY", "failed"],
    ["NO_ACCESS_TOKEN", "failed"]
  ] as const)("sorts the failure %s as %s", async (code, reason) => {
    const auth = await load();
    native.authorize.mockRejectedValue(rejection(code, "status 10"));

    const error = await auth.getAccessToken(true).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(auth.GoogleAuthError);
    expect(error).toMatchObject({ reason, message: "status 10" });
  });

  it("takes a failure without a code for a failure", async () => {
    const auth = await load();
    native.authorize.mockRejectedValue("boom");

    await expect(auth.getAccessToken(true)).rejects.toMatchObject({
      name: "GoogleAuthError",
      reason: "failed",
      message: "boom"
    });
  });

  it("connects without a browser window, and holds no token itself", async () => {
    const auth = await load();

    expect(auth.connectOpensWindow()).toBe(false);
    expect(auth.hasCachedToken()).toBe(false);
    await expect(auth.preloadGoogleAuth()).resolves.toBeUndefined();
  });

  it("drops a rejected token in Play services", async () => {
    const auth = await load();

    await auth.invalidateToken("stale");

    expect(native.clearToken).toHaveBeenCalledExactlyOnceWith({
      token: "stale"
    });
  });

  describe("googleFetch", () => {
    it("sends the token with the request", async () => {
      const auth = await load();
      native.authorize.mockResolvedValue(grant("token-1"));
      fetchMock.mockResolvedValue(new Response("{}"));

      const response = await auth.googleFetch("https://api.test/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}"
      });

      expect(response.status).toBe(200);
      expect(fetchMock).toHaveBeenCalledOnce();
      const [url, init] = fetchMock.mock.calls[0] ?? [];
      expect(url).toBe("https://api.test/sessions");
      expect(init).toMatchObject({ method: "POST", body: "{}" });
      const headers = new Headers(init?.headers);
      expect(headers.get("Authorization")).toBe("Bearer token-1");
      expect(headers.get("Content-Type")).toBe("application/json");
      // The user is never asked anything on the way.
      expect(native.authorize).toHaveBeenCalledExactlyOnceWith({
        scopes: [PHOTOS_PICKER_SCOPE],
        interactive: false
      });
    });

    it("asks for a new token once when the first one is refused", async () => {
      const auth = await load();
      native.authorize
        .mockResolvedValueOnce(grant("stale"))
        .mockResolvedValueOnce(grant("fresh"));
      fetchMock
        .mockResolvedValueOnce(new Response(null, { status: 401 }))
        .mockResolvedValueOnce(new Response("ok"));

      const response = await auth.googleFetch("https://api.test/sessions");

      expect(await response.text()).toBe("ok");
      expect(native.clearToken).toHaveBeenCalledExactlyOnceWith({
        token: "stale"
      });
      expect(
        fetchMock.mock.calls.map(([, init]) =>
          new Headers(init?.headers).get("Authorization")
        )
      ).toEqual(["Bearer stale", "Bearer fresh"]);
    });

    it("gives the second refusal back, without a third try", async () => {
      const auth = await load();
      native.authorize.mockResolvedValue(grant("token"));
      fetchMock.mockImplementation(() =>
        Promise.resolve(new Response(null, { status: 401 }))
      );

      const response = await auth.googleFetch("https://api.test/sessions");

      expect(response.status).toBe(401);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("does not retry another refusal", async () => {
      const auth = await load();
      native.authorize.mockResolvedValue(grant("token"));
      fetchMock.mockResolvedValue(new Response(null, { status: 403 }));

      const response = await auth.googleFetch("https://api.test/sessions");

      expect(response.status).toBe(403);
      expect(fetchMock).toHaveBeenCalledOnce();
      expect(native.clearToken).not.toHaveBeenCalled();
    });

    it("fails without a request when the user has to reconnect", async () => {
      const auth = await load();
      native.authorize.mockRejectedValue(rejection("INTERACTION_REQUIRED"));

      await expect(
        auth.googleFetch("https://api.test/sessions")
      ).rejects.toBeInstanceOf(auth.GoogleAuthRequiredError);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("says that Google could not be reached when no answer comes", async () => {
      const auth = await load();
      native.authorize.mockResolvedValue(grant("token"));
      // What native HTTP rejects with: an error named after a Java exception.
      fetchMock.mockRejectedValue(
        rejection("UnknownHostException", "Unable to resolve host")
      );

      const error = await auth
        .googleFetch("https://api.test/sessions")
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(auth.GoogleUnreachableError);
      expect(error).toMatchObject({ message: "Unable to resolve host" });
    });

    it("says that Google could not be reached when no answer comes in time", async () => {
      vi.useFakeTimers();
      const auth = await load();
      native.authorize.mockResolvedValue(grant("token"));
      // Native HTTP has no time limit of its own, and takes no signal.
      fetchMock.mockReturnValue(new Promise(() => undefined));

      const outcome = auth
        .googleFetch("https://api.test/sessions")
        .catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(29_999);
      expect(fetchMock.mock.calls[0]?.[1]?.signal?.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);

      expect(await outcome).toBeInstanceOf(auth.GoogleUnreachableError);
      expect(fetchMock.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    });

    it("ends a request its caller stops, at once and as aborted", async () => {
      const auth = await load();
      native.authorize.mockResolvedValue(grant("token"));
      fetchMock.mockReturnValue(new Promise(() => undefined));
      const controller = new AbortController();

      const outcome = auth
        .googleFetch("https://api.test/sessions/1", {
          signal: controller.signal
        })
        .catch((e: unknown) => e);
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
      controller.abort();

      expect(await outcome).toMatchObject({ name: "AbortError" });
    });

    it("lets an aborted request end as aborted", async () => {
      const auth = await load();
      native.authorize.mockResolvedValue(grant("token"));
      fetchMock.mockRejectedValue(new DOMException("aborted", "AbortError"));

      await expect(
        auth.googleFetch("https://api.test/sessions")
      ).rejects.toMatchObject({ name: "AbortError" });
    });
  });

  describe("disconnect", () => {
    it("revokes the access at Google and drops the token", async () => {
      const auth = await load();
      native.authorize.mockResolvedValue(grant("token/1"));
      fetchMock.mockResolvedValue(new Response("{}"));

      expect(await auth.disconnect()).toEqual({ outcome: "revoked" });

      expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
        "https://oauth2.googleapis.com/revoke",
        {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: "token=token%2F1",
          signal: expect.any(AbortSignal)
        }
      );
      expect(native.clearToken).toHaveBeenCalledExactlyOnceWith({
        token: "token/1"
      });
    });

    it("says so when Google refuses to revoke", async () => {
      const auth = await load();
      native.authorize.mockResolvedValue(grant("token"));
      fetchMock.mockResolvedValue(new Response("{}", { status: 400 }));

      expect(await auth.disconnect()).toEqual({
        outcome: "revoke-failed",
        detail: "HTTP 400"
      });
      expect(native.clearToken).toHaveBeenCalledOnce();
    });

    it("says so when Google cannot be reached, and keeps the token to try again with", async () => {
      const auth = await load();
      native.authorize.mockResolvedValue(grant("token"));
      fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));

      expect(await auth.disconnect()).toEqual({
        outcome: "revoke-failed",
        detail: "network error"
      });
      // Dropped, Play services could not give another one without network:
      // the access would still be there, with nothing to revoke it with.
      expect(native.clearToken).not.toHaveBeenCalled();
    });

    it("says so when Google does not answer in time", async () => {
      vi.useFakeTimers();
      const auth = await load();
      native.authorize.mockResolvedValue(grant("token"));
      fetchMock.mockReturnValue(new Promise(() => undefined));

      const outcome = auth.disconnect();
      await vi.advanceTimersByTimeAsync(30_000);

      expect(await outcome).toEqual({
        outcome: "revoke-failed",
        detail: "network error"
      });
      expect(native.clearToken).not.toHaveBeenCalled();
    });

    it("has nothing to revoke when the app holds no access", async () => {
      const auth = await load();
      native.authorize.mockRejectedValue(rejection("INTERACTION_REQUIRED"));

      expect(await auth.disconnect()).toEqual({ outcome: "nothing-to-revoke" });
      expect(fetchMock).not.toHaveBeenCalled();
      expect(native.clearToken).not.toHaveBeenCalled();
    });

    it("rethrows a failure to even ask for the token", async () => {
      const auth = await load();
      native.authorize.mockRejectedValue(rejection("AUTHORIZE_FAILED"));

      await expect(auth.disconnect()).rejects.toBeInstanceOf(
        auth.GoogleAuthError
      );
    });
  });
});

describe("in a browser", () => {
  beforeEach(() => {
    native.platform = "web";
    installGis();
  });

  /** Connects the user: asks for a token and lets Google answer. */
  async function connect(
    auth: typeof import("./google-auth"),
    token = "web-token",
    expiresIn: number | string = 3600
  ): Promise<string> {
    const asked = auth.getAccessToken(true);
    await Promise.resolve();
    lastTokenClient().callback({ access_token: token, expires_in: expiresIn });
    return asked;
  }

  it("connects in a window of its own, and knows whether it holds a token", async () => {
    const auth = await load();

    expect(auth.connectOpensWindow()).toBe(true);
    expect(auth.hasCachedToken()).toBe(false);

    await connect(auth);

    expect(auth.hasCachedToken()).toBe(true);
  });

  it("never opens a window when it may not", async () => {
    const auth = await load();

    await expect(auth.getAccessToken(false)).rejects.toBeInstanceOf(
      auth.GoogleAuthRequiredError
    );
    expect(tokenClients).toEqual([]);
    expect(native.authorize).not.toHaveBeenCalled();
  });

  it("asks Google for a token of the picker scope, and keeps it", async () => {
    const auth = await load();

    expect(await connect(auth, "web-token")).toBe("web-token");

    expect(lastTokenClient()).toMatchObject({
      client_id: GOOGLE_WEB_CLIENT_ID,
      scope: PHOTOS_PICKER_SCOPE,
      prompt: ""
    });
    // Kept: no window for the calls that follow.
    expect(await auth.getAccessToken(false)).toBe("web-token");
    expect(await auth.getAccessToken(true)).toBe("web-token");
    expect(tokenClients).toHaveLength(1);
  });

  it("stops using a token a minute before it expires", async () => {
    vi.useFakeTimers();
    const auth = await load();
    await connect(auth, "web-token", "3600");

    vi.advanceTimersByTime(3539_000);
    expect(auth.hasCachedToken()).toBe(true);
    expect(await auth.getAccessToken(false)).toBe("web-token");

    vi.advanceTimersByTime(2000);
    expect(auth.hasCachedToken()).toBe(false);
    await expect(auth.getAccessToken(false)).rejects.toBeInstanceOf(
      auth.GoogleAuthRequiredError
    );
  });

  it.each([
    ["popup_failed_to_open", "popup-blocked"],
    ["popup_closed", "cancelled"],
    ["unknown", "failed"]
  ] as const)("sorts the window failure %s as %s", async (type, reason) => {
    const auth = await load();

    const asked = auth.getAccessToken(true);
    await Promise.resolve();
    lastTokenClient().error_callback?.({ type });

    await expect(asked).rejects.toMatchObject({
      name: "GoogleAuthError",
      reason
    });
    expect(auth.hasCachedToken()).toBe(false);
  });

  it.each([
    [{ error: "access_denied" }, "cancelled"],
    [{ error: "invalid_client" }, "failed"],
    [{}, "failed"]
  ] as const)("sorts the answer %o as %s", async (response, reason) => {
    const auth = await load();

    const asked = auth.getAccessToken(true);
    await Promise.resolve();
    lastTokenClient().callback(response);

    await expect(asked).rejects.toMatchObject({
      name: "GoogleAuthError",
      reason
    });
  });

  it("forgets a token the API refused", async () => {
    const auth = await load();
    await connect(auth, "web-token");

    await auth.invalidateToken("another");
    expect(auth.hasCachedToken()).toBe(true);

    await auth.invalidateToken("web-token");
    expect(auth.hasCachedToken()).toBe(false);
    expect(native.clearToken).not.toHaveBeenCalled();
  });

  it("revokes the access through Google's script and forgets the token", async () => {
    const auth = await load();
    await connect(auth, "web-token");
    revoke.mockImplementation((_token, done) => done({ successful: true }));

    expect(await auth.disconnect()).toEqual({ outcome: "revoked" });

    expect(revoke).toHaveBeenCalledExactlyOnceWith(
      "web-token",
      expect.any(Function)
    );
    expect(auth.hasCachedToken()).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("says so when the access was not revoked", async () => {
    const auth = await load();
    await connect(auth, "web-token");
    revoke.mockImplementation((_token, done) =>
      done({ successful: false, error: "invalid_token" })
    );

    expect(await auth.disconnect()).toEqual({
      outcome: "revoke-failed",
      detail: "invalid_token"
    });
  });

  it("keeps the token of an access that was not revoked, to try again with", async () => {
    const auth = await load();
    await connect(auth, "web-token");
    revoke.mockImplementationOnce((_token, done) =>
      done({ successful: false, error: "network" })
    );

    expect((await auth.disconnect()).outcome).toBe("revoke-failed");
    expect(auth.hasCachedToken()).toBe(true);
    expect(await auth.getAccessToken(false)).toBe("web-token");

    // The second try revokes for good, and does not claim there was
    // nothing to revoke.
    revoke.mockImplementation((_token, done) => done({ successful: true }));
    expect(await auth.disconnect()).toEqual({ outcome: "revoked" });
    expect(revoke).toHaveBeenLastCalledWith("web-token", expect.any(Function));
    expect(auth.hasCachedToken()).toBe(false);
  });

  it("has nothing to revoke without a token", async () => {
    const auth = await load();

    expect(await auth.disconnect()).toEqual({ outcome: "nothing-to-revoke" });
    expect(revoke).not.toHaveBeenCalled();
  });

  describe("Google's script", () => {
    interface FakeScript {
      src: string;
      async: boolean;
      removed: boolean;
      listeners: Map<string, () => void>;
      addEventListener(type: string, listener: () => void): void;
      remove(): void;
    }

    let scripts: FakeScript[];

    beforeEach(() => {
      vi.unstubAllGlobals();
      vi.stubGlobal("fetch", fetchMock);
      scripts = [];
      vi.stubGlobal("document", {
        createElement(): FakeScript {
          return {
            src: "",
            async: false,
            removed: false,
            listeners: new Map(),
            addEventListener(type, listener) {
              this.listeners.set(type, listener);
            },
            remove() {
              this.removed = true;
            }
          };
        },
        head: { append: (script: FakeScript) => scripts.push(script) }
      });
    });

    it("is loaded from Google, once, ahead of the first click", async () => {
      const auth = await load();

      const first = auth.preloadGoogleAuth();
      const second = auth.preloadGoogleAuth();
      scripts[0]?.listeners.get("load")?.();
      await Promise.all([first, second]);

      expect(scripts).toHaveLength(1);
      expect(scripts[0]).toMatchObject({
        src: "https://accounts.google.com/gsi/client",
        async: true
      });
    });

    it("can be asked for again after it failed to load", async () => {
      const auth = await load();

      const failed = auth.preloadGoogleAuth();
      scripts[0]?.listeners.get("error")?.();

      await expect(failed).rejects.toMatchObject({
        name: "GoogleAuthError",
        reason: "network"
      });
      expect(scripts[0]?.removed).toBe(true);

      const again = auth.preloadGoogleAuth();
      scripts[1]?.listeners.get("load")?.();
      await expect(again).resolves.toBeUndefined();
    });

    it("is loaded on the way when the user connects before it is there", async () => {
      const auth = await load();

      const asked = auth.getAccessToken(true);
      expect(scripts).toHaveLength(1);
      installGis();
      scripts[0]?.listeners.get("load")?.();
      await vi.waitFor(() => expect(tokenClients).toHaveLength(1));
      lastTokenClient().callback({ access_token: "late", expires_in: 3600 });

      expect(await asked).toBe("late");
    });
  });
});

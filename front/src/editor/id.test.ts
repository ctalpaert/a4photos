import { afterEach, describe, expect, it, vi } from "vitest";

import { createId } from "./id";

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

afterEach(() => {
  vi.unstubAllGlobals();
});

/** The crypto object of a page that is not in a secure context. */
function stubInsecureCrypto(
  fill: (bytes: Uint8Array<ArrayBuffer>) => void
): void {
  vi.stubGlobal("crypto", {
    getRandomValues(bytes: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
      fill(bytes);
      return bytes;
    }
  });
}

describe("createId", () => {
  it("returns a version 4 UUID, different on every call", () => {
    const ids = Array.from({ length: 50 }, createId);
    for (const id of ids) expect(id).toMatch(UUID_V4);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("works where crypto.randomUUID does not exist", () => {
    const random = globalThis.crypto;
    stubInsecureCrypto(bytes => random.getRandomValues(bytes));

    const ids = Array.from({ length: 50 }, createId);
    for (const id of ids) expect(id).toMatch(UUID_V4);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("sets the version and variant bits whatever the random bytes are", () => {
    stubInsecureCrypto(bytes => bytes.fill(0xff));
    expect(createId()).toBe("ffffffff-ffff-4fff-bfff-ffffffffffff");

    stubInsecureCrypto(bytes => bytes.fill(0x00));
    expect(createId()).toBe("00000000-0000-4000-8000-000000000000");
  });
});

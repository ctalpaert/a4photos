/** A random identifier, in the form of a version 4 UUID. */
export function createId(): string {
  // randomUUID only exists in secure contexts, and the dev server reached by
  // its LAN address (live reload on a device) is not one; getRandomValues is
  // available everywhere.
  const secure: Partial<Pick<Crypto, "randomUUID">> = crypto;
  if (secure.randomUUID) return secure.randomUUID();

  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const hex = Array.from(bytes, (byte, index) => {
    // The version (4) and the variant (10xx) bits of RFC 4122.
    const value =
      index === 6
        ? (byte & 0x0f) | 0x40
        : index === 8
          ? (byte & 0x3f) | 0x80
          : byte;
    return value.toString(16).padStart(2, "0");
  }).join("");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20)
  ].join("-");
}

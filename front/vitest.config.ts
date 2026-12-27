import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

// Same two constants as build.define in quasar.config.ts.
const packageJson = JSON.parse(
  readFileSync(new URL("./package.json", import.meta.url), "utf8")
) as { version: string; a4photos: { versionCode: number } };

export default defineConfig({
  define: {
    __APP_VERSION_NAME__: JSON.stringify(packageJson.version),
    __APP_VERSION_CODE__: JSON.stringify(packageJson.a4photos.versionCode)
  },
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) }
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"]
  }
});

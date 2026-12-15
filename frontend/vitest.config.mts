import { defineConfig } from "vitest/config"

/** Unit tests of logic that doesn't need a browser; pages are checked end to end. */
export default defineConfig({
  resolve: { alias: { "@": new URL("./src", import.meta.url).pathname } },
  test: { include: ["src/**/*.test.ts"] },
})

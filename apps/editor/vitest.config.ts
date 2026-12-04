import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vitest/config";
import { spellDictPlugin } from "./spell-dict-plugin";

export default defineConfig({
  plugins: [spellDictPlugin()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    environment: "happy-dom",
    include: ["test/**/*.test.ts"],
  },
});

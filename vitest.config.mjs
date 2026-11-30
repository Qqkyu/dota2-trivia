import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
    extensions: [".tsx", ".ts", ".jsx", ".js", ".mjs", ".json"],
  },
  test: {
    include: ["tests/**/*.test.mjs"],
    environment: "node",
  },
});

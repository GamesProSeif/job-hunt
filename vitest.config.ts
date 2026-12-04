import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: { exclude: ["**/node_modules/**", "dist/**", ".next/**"], environment: "node", testTimeout: 60_000, hookTimeout: 60_000 },
});

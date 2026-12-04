import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  css: {
    // Disable CSS processing — codec tests are pure TypeScript, no CSS imports
    postcss: {},
  },
  test: {
    environment: "node",
    include: ["src/lib/__tests__/**/*.test.ts"],
    passWithNoTests: true,
    coverage: {
      provider: "v8",
      include: ["src/lib/**/*.ts"],
      exclude: ["src/lib/__tests__/**"],
      thresholds: {
        lines:      90,
        functions:  90,
        branches:   85,
        statements: 90,
      },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});

import { coverageConfigDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    // picocolors enables color when CI is set (GitHub Actions), which breaks the
    // logger tests' plain-string assertions. Pin it off so CI matches local runs.
    env: { NO_COLOR: "1" },
    include: ["src/**/*.test.ts", "src/**/*.spec.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text", "json", "html"],
      exclude: [...coverageConfigDefaults.exclude, "src/**/*.test.ts", "src/**/*.spec.ts"],
    },
  },
});

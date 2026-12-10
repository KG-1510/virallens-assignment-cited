import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Unit tests cover pure functions; these placeholders only satisfy config validation.
    env: { DATABASE_URL: "postgres://unit-test", JWT_SECRET: "unit-test-secret-unit-test-secret-0000" },
  },
});

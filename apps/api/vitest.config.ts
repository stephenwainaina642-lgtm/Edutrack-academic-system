import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Modules that import config need a JWT secret to load; the value is irrelevant to the tests.
    env: { JWT_SECRET: "test-secret" },
  },
});

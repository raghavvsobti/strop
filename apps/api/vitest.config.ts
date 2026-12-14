import { defineConfig } from "vitest/config";

const base = process.env.TEST_DB_BASE ?? "postgres://postgres@/strop_test?host=/tmp";

export default defineConfig({
  test: {
    globalSetup: ["./test/global-setup.ts"],
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 60_000,
    env: {
      NODE_ENV: "test",
      DATABASE_OWNER_URL: base,
      DATABASE_URL: process.env.TEST_DB_APP ?? "postgres://strop_app:strop_app@/strop_test?host=/tmp",
      JWT_SECRET: "test-secret-test-secret-test-secret-1234",
    },
  },
});

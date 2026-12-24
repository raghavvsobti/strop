import { defineConfig } from "vitest/config";

/**
 * Tests run like production: migrations as a database owner that is NOT a superuser
 * (as on Neon or any managed PostgreSQL), and the API as strop_app.
 * TEST_DB_ADMIN must be a superuser connection, used only to create the test database and owner.
 */
const admin = process.env.TEST_DB_ADMIN ?? "postgres://postgres@localhost:5432/postgres?host=/tmp";

function withUser(url: string, user: string, password: string, db: string): string {
  const u = new URL(url);
  u.username = user;
  u.password = password;
  u.pathname = `/${db}`;
  return u.toString();
}

/** Set TEST_DB_NAME to run suites side by side without sharing a database. */
const dbName = process.env.TEST_DB_NAME ?? "strop_test";
export const TEST_APP_PASSWORD = "test-app-password-123";

const testEnv = {
  NODE_ENV: "test",
  TEST_DB_NAME: dbName,
  TEST_DB_ADMIN: admin,
  DATABASE_OWNER_URL: withUser(admin, "strop_owner", "test-owner-password", dbName),
  DATABASE_URL: withUser(admin, "strop_app", TEST_APP_PASSWORD, dbName),
  DATABASE_APP_PASSWORD: TEST_APP_PASSWORD,
  JWT_SECRET: "test-secret-test-secret-test-secret-1234",
};
// Global setup runs in this process, test files in workers: both need the same values.
Object.assign(process.env, testEnv);

export default defineConfig({
  test: {
    globalSetup: ["./test/global-setup.ts"],
    setupFiles: ["./test/own-db.ts"],
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 60_000,
    env: testEnv,
  },
});

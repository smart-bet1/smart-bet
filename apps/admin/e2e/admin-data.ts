// What the admin tests sign in with. playwright.config.ts passes it to apps/api/e2e/admin-seed.ts,
// which writes it before the API starts, so both read one source.

export const adminSeed = {
  admin: { email: "admin-e2e@example.com", password: "admin e2e password" },
  /** The error the seeded failed run of the import stored. */
  jobError: "e2e: odds-collector unreachable",
} as const;

/** The API's port in these tests: admin's is 3102, and web's tests use 3100 and this one in turn. */
export const E2E_API_PORT = 3101;

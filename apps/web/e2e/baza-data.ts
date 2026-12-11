// What the База tests sign in with and find in the test database. playwright.config.ts passes it
// to apps/api/e2e/seed.ts, which writes it before the API starts, so both read one source.

export const bazaSeed = {
  user: { email: "baza-e2e@example.com", password: "baza e2e password" },
  championship: { id: "e2e0b0a0-0000-4000-8000-000000000001", name: "E2E League" },
  /**
   * Settled matches without prices, more than two pages of them, for paging: one a day, the
   * newest kicking off at `firstKickoff`.
   */
  pagingChampionship: {
    id: "e2e0b0a0-0000-4000-8000-000000000002",
    name: "E2E Paging League",
    matches: 120,
    firstKickoff: "2024-12-31T18:00:00.000Z",
  },
  teams: [
    { id: "e2e0b0a0-0000-4000-8000-000000000011", name: "Alpha FC" },
    { id: "e2e0b0a0-0000-4000-8000-000000000012", name: "Beta FC" },
    { id: "e2e0b0a0-0000-4000-8000-000000000013", name: "Gamma FC" },
    { id: "e2e0b0a0-0000-4000-8000-000000000014", name: "Delta FC" },
  ],
} as const;

/** The API's port in these tests; web's is 3100 and admin's 3102. */
export const E2E_API_PORT = 3101;

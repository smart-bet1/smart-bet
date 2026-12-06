import { configDefaults, defineConfig } from "vitest/config";

// Integration tests need PostgreSQL; the root "integration" project runs them.
export default defineConfig({
  test: { exclude: [...configDefaults.exclude, "**/*.int.test.ts"] },
});

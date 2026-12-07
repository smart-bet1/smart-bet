import { adminConfig } from "./config.ts";

// Next.js only logs an error thrown from register() and keeps serving 500s, so invalid
// configuration exits the process instead.
try {
  adminConfig();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma/client.ts";

export type Db = PrismaClient;

// The adapter sends Dates without an offset, so PostgreSQL reads them in the session time zone;
// pinning it to UTC keeps a server or role with another TimeZone from shifting every timestamp.
const sessionUtc = { options: "-c TimeZone=UTC" } as const;

/**
 * Creates the Prisma client for one process. Composition roots call it once and inject the
 * client; they call `db.$disconnect()` on shutdown.
 */
export function createDb(databaseUrl: string): Db {
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString: databaseUrl, ...sessionUtc }),
  });
}

// Bound stalled connections and queries without changing the business pool's timeout policy.
export function createProbeDb(databaseUrl: string): Db {
  const adapter = new PrismaPg({
    connectionString: databaseUrl,
    ...sessionUtc,
    max: 1,
    connectionTimeoutMillis: 1_000,
    statement_timeout: 1_000,
    query_timeout: 2_000,
  });
  return new PrismaClient({ adapter });
}

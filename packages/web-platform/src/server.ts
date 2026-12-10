// Server-only: reads the incoming request through next/headers, or calls the API with the
// browser's cookies. The import below fails the build if a client component imports this.
import "server-only";

export { type Answer, apiCalls, type Deps as ApiCallDeps } from "./api-calls.ts";
export { apiClient, apiReadHeaders, apiReadInit, apiRequest } from "./api-client.ts";
export { createFlagReader, type FlagReader, hideUnlessOn } from "./flags.ts";
export { proxyToApi } from "./proxy.ts";
export { readSession, type Session } from "./session.ts";

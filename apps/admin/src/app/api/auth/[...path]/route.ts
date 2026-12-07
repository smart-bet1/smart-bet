import { proxyToApi } from "@smart-bet/web-platform/server";
import { adminConfig } from "../../../../config.ts";

// Same-origin entry to the API's Better Auth routes (see packages/web-platform/src/proxy.ts), so
// the admin session cookie is first-party to the admin origin. The API answers 404 while the
// accounts flag is off.
const handler = (request: Request) => proxyToApi(request, adminConfig());

export { handler as GET, handler as POST };

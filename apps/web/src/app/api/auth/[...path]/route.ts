import { proxyToApi } from "@smart-bet/web-platform/server";
import { webConfig } from "../../../../config.ts";

// Same-origin entry to the API's Better Auth routes (see packages/web-platform/src/proxy.ts). The API
// itself answers 404 while the accounts flag is off.
const handler = (request: Request) => proxyToApi(request, webConfig());

export { handler as GET, handler as POST };

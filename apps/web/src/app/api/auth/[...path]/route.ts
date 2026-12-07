import { webConfig } from "../../../../config.ts";
import { proxyToApi } from "../../../../features/access/proxy.ts";

// Same-origin entry to the API's Better Auth routes (see features/access/proxy.ts). The API
// itself answers 404 while the accounts flag is off.
const handler = (request: Request) => proxyToApi(request, webConfig().apiUrl);

export { handler as GET, handler as POST };

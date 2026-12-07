// Code that runs anywhere. Code that reads the incoming request or calls the API is in server.ts.
export { type ApiRequest, apiHeaders } from "./api-headers.ts";
export { type ClientIpSource, resolveClientIp } from "./client-ip.ts";
export type { WebPlatformSettings } from "./settings.ts";

// Code that runs anywhere, the browser included. Code that reads the incoming request or calls
// the API with the browser's cookies is in server.ts.
export { type ApiRequest, apiHeaders } from "./api-headers.ts";
export { type AuthResult, postAuth } from "./auth-client.ts";
export type { ClientIpSource } from "./client-ip.ts";
export { authErrorKey, errorKeyByCode, type SharedErrorKey } from "./error-keys.ts";
export { securityHeaders } from "./security-headers.ts";
export {
  parseWebPlatformSettings,
  type SettingsResult,
  type WebPlatformEnv,
  type WebPlatformSettings,
} from "./settings.ts";

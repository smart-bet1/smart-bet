import type { ClientIpSource } from "./client-ip.ts";

/**
 * What the package needs from the app that uses it. It never reads process.env: each app passes
 * these from its own validated config (docs/adr/007-admin-app.md, "Shape").
 */
export type WebPlatformSettings = { apiUrl: string; clientIp: ClientIpSource };

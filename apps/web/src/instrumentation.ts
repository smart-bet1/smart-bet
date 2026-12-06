// Runs once before the server accepts requests. NEXT_RUNTIME is set by Next.js, not by us: the
// literal check lets the Edge build drop the Node-only file (Next.js instrumentation guide).
export async function register() {
  // biome-ignore lint/style/noProcessEnv: NEXT_RUNTIME is set by Next.js, not deploy configuration.
  if (process.env.NEXT_RUNTIME === "nodejs") await import("./instrumentation-node.ts");
}

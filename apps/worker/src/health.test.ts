import { expect, test } from "vitest";
import { startHealthProbe } from "./health.ts";

test("serves liveness only on loopback and stops answering when closed", async () => {
  const server = await startHealthProbe(0);
  let url: string;
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Expected a TCP listener");
    expect(address.address).toBe("127.0.0.1");
    url = `http://127.0.0.1:${address.port}/health`;
    expect((await fetch(url)).status).toBe(200);
    expect((await fetch(`${url}/other`)).status).toBe(404);
  } finally {
    await server[Symbol.asyncDispose]();
  }
  await expect(fetch(url)).rejects.toThrow();
});

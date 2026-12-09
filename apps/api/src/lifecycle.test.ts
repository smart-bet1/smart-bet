import { expect, it, vi } from "vitest";
import { createApiLifecycle } from "./lifecycle.ts";

it("does not disconnect the database until the listener and a live handler have finished", async () => {
  const listener = Promise.withResolvers<void>();
  const response = Promise.withResolvers<Response>();
  const closeServer = vi.fn(() => listener.promise);
  const disconnect = vi.fn(async () => {});
  const handle = vi.fn(() => response.promise);
  const api = createApiLifecycle(handle, closeServer, disconnect);
  const request = api.fetch();

  const stopped = api.close();
  expect(closeServer).toHaveBeenCalledOnce();
  expect(disconnect).not.toHaveBeenCalled();

  const rejected = await api.fetch();
  expect(rejected.status).toBe(503);
  expect(rejected.headers.get("connection")).toBe("close");
  expect(handle).toHaveBeenCalledOnce();

  listener.resolve();
  await listener.promise;
  expect(disconnect).not.toHaveBeenCalled();

  response.resolve(new Response("finished"));
  expect(await (await request).text()).toBe("finished");
  await stopped;
  expect(disconnect).toHaveBeenCalledOnce();
});

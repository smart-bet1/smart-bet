export function createApiLifecycle<Args extends unknown[]>(
  fetch: (...args: Args) => Response | Promise<Response>,
  closeServer: () => Promise<void>,
  disconnect: () => Promise<void>,
) {
  const pending = new Set<Promise<Response>>();
  let closing = false;

  return {
    fetch: async (...args: Args) => {
      // Closing the listener does not prevent requests on every existing HTTP/1.1 connection.
      if (closing) {
        return Response.json(
          { code: "SERVICE_UNAVAILABLE", message: "API shutting down" },
          { status: 503, headers: { Connection: "close" } },
        );
      }
      const response = Promise.resolve(fetch(...args));
      pending.add(response);
      try {
        return await response;
      } finally {
        pending.delete(response);
      }
    },
    close: async () => {
      closing = true;
      try {
        await closeServer();
      } finally {
        // A client can drop its connection while a handler is still working (e.g. sending mail).
        await Promise.allSettled(pending);
        await disconnect();
      }
    },
  };
}

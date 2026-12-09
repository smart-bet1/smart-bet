export function createReadinessProbe(query: () => Promise<unknown>, timeoutMs = 1_000) {
  let inFlight: Promise<boolean> | undefined;

  return (): Promise<boolean> => {
    if (inFlight !== undefined) return inFlight;

    inFlight = new Promise<boolean>((resolve) => {
      const deadline = setTimeout(() => resolve(false), timeoutMs);
      // Prisma doesn't cancel the query when the HTTP deadline expires. Keep sharing the result
      // until the query settles so a slow database cannot accumulate probes in the pool.
      const complete = (ready: boolean) => {
        clearTimeout(deadline);
        inFlight = undefined;
        resolve(ready);
      };
      void Promise.resolve()
        .then(query)
        .then(
          () => complete(true),
          () => complete(false),
        );
    });
    return inFlight;
  };
}

type ShutdownOptions = {
  close: () => Promise<void>;
  onError: (err: unknown) => void;
  timeoutMs?: number;
};

export function gracefulShutdown({ close, onError, timeoutMs = 50_000 }: ShutdownOptions): void {
  let stopping = false;

  async function shutdown() {
    const deadline = Promise.withResolvers<never>();
    const timer = setTimeout(() => {
      deadline.reject(new Error(`Graceful shutdown timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    timer.unref();

    let exitCode = 0;
    try {
      await Promise.race([close(), deadline.promise]);
    } catch (err) {
      exitCode = 1;
      onError(err);
    } finally {
      clearTimeout(timer);
      process.exit(exitCode);
    }
  }

  const onSignal = () => {
    if (stopping) return;
    stopping = true;
    // If cleanup leaves no active handles, Node can exit before the unref'ed deadline fires.
    process.exitCode = 1;
    void shutdown();
  };

  // Keep both handlers installed so subsequent signals cannot restore the default exit behavior.
  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);
}

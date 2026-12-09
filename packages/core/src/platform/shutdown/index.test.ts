import { execFile } from "node:child_process";
import { EventEmitter } from "node:events";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { gracefulShutdown } from "./index.ts";

function register(options: Parameters<typeof gracefulShutdown>[0]) {
  const signals = new EventEmitter();
  const on = vi.spyOn(process, "on").mockImplementation((signal, listener) => {
    signals.on(signal, listener);
    return process;
  });
  try {
    gracefulShutdown(options);
  } finally {
    on.mockRestore();
  }
  return signals;
}

describe("gracefulShutdown", () => {
  const originalExitCode = process.exitCode;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(process, "exit").mockReturnValue(undefined as never);
  });

  afterEach(() => {
    process.exitCode = originalExitCode;
    // Restore the setTimeout spy before uninstalling fake timers.
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("runs ordered cleanup once and waits for all of it before exiting successfully", async () => {
    const httpClosed = Promise.withResolvers<void>();
    const dbClosed = Promise.withResolvers<void>();
    const closeDb = vi.fn(() => dbClosed.promise);
    const close = vi.fn(async () => {
      await httpClosed.promise;
      await closeDb();
    });
    const onError = vi.fn();
    const signals = register({ close, onError });

    expect(close).not.toHaveBeenCalled();
    signals.emit("SIGTERM");
    signals.emit("SIGTERM");
    signals.emit("SIGINT");
    expect(close).toHaveBeenCalledTimes(1);
    expect(closeDb).not.toHaveBeenCalled();
    expect(process.exit).not.toHaveBeenCalled();

    httpClosed.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(closeDb).toHaveBeenCalledOnce();
    expect(process.exit).not.toHaveBeenCalled();

    dbClosed.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(process.exit).toHaveBeenCalledExactlyOnceWith(0);
    expect(onError).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("reports a cleanup rejection and clears the deadline before exiting with code 1", async () => {
    const error = new Error("database failed to close");
    const close = vi.fn<() => Promise<void>>().mockRejectedValue(error);
    const onError = vi.fn();
    const signals = register({ close, onError });

    signals.emit("SIGINT");
    await vi.advanceTimersByTimeAsync(0);

    expect(onError).toHaveBeenCalledExactlyOnceWith(error);
    expect(onError).toHaveBeenCalledBefore(vi.mocked(process.exit));
    expect(process.exit).toHaveBeenCalledExactlyOnceWith(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("uses an unref'ed 50-second deadline and does not exit again after late cleanup", async () => {
    const setTimer = vi.spyOn(globalThis, "setTimeout");
    const closing = Promise.withResolvers<void>();
    const onError = vi.fn();
    const signals = register({ close: () => closing.promise, onError });

    signals.emit("SIGTERM");
    expect(setTimer.mock.results[0]?.value?.hasRef()).toBe(false);
    await vi.advanceTimersByTimeAsync(49_999);
    expect(process.exit).not.toHaveBeenCalled();

    signals.emit("SIGINT");
    await vi.advanceTimersByTimeAsync(1);
    expect(onError).toHaveBeenCalledExactlyOnceWith(
      new Error("Graceful shutdown timed out after 50000ms"),
    );
    expect(process.exit).toHaveBeenCalledExactlyOnceWith(1);

    closing.reject(new Error("late cleanup rejection"));
    await vi.advanceTimersByTimeAsync(0);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(process.exit).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});

it("exits with code 1 when pending cleanup leaves no active handles", async () => {
  const moduleUrl = new URL("./index.ts", import.meta.url).href;
  const script = `
    import { gracefulShutdown } from ${JSON.stringify(moduleUrl)};
    gracefulShutdown({ close: () => new Promise(() => {}), onError: () => {} });
    process.emit("SIGTERM");
  `;
  await expect(
    promisify(execFile)(process.execPath, ["--input-type=module", "--eval", script]),
  ).rejects.toMatchObject({ code: 1, stderr: "" });
});

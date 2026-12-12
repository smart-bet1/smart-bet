import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPendingSend } from "./pending-send.ts";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("the grid's pending send", () => {
  it("sends once, after the pause following the last key", () => {
    const pending = createPendingSend(500);
    const send = vi.fn();
    pending.typed(send);
    vi.advanceTimersByTime(400);
    pending.typed(send);
    vi.advanceTimersByTime(400);
    expect(send).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    expect(send).toHaveBeenCalledOnce();
  });

  it("knows its own send's URL until another URL replaces it", () => {
    const pending = createPendingSend(500);
    pending.sent("/baza?home=2.1");
    expect(pending.urlChanged("/baza?home=2.1")).toBe(true);
    expect(pending.isOwn("/baza?home=2.1")).toBe(true);
    expect(pending.urlChanged("/baza?draw=3")).toBe(true);
    expect(pending.isOwn("/baza?draw=3")).toBe(false);
    expect(pending.isOwn("/baza?home=2.1")).toBe(false);
  });

  it("keeps typing that follows its own send when that URL comes back", () => {
    const pending = createPendingSend(500);
    const send = vi.fn();
    pending.sent("/baza?home=2.1");
    pending.typed(send);
    expect(pending.urlChanged("/baza?home=2.1")).toBe(false);
    vi.advanceTimersByTime(500);
    expect(send).toHaveBeenCalledOnce();
  });

  it("follows its own URL when no typing waits", () => {
    const pending = createPendingSend(500);
    pending.sent("/baza?home=2.1");
    expect(pending.urlChanged("/baza?home=2.1")).toBe(true);
  });

  it("drops waiting typing when another URL arrives, e.g. back or forward", () => {
    const pending = createPendingSend(500);
    const send = vi.fn();
    pending.sent("/baza?home=2.1");
    pending.typed(send);
    expect(pending.urlChanged("/baza?home=2.1&draw=3.4")).toBe(true);
    vi.advanceTimersByTime(1_000);
    expect(send).not.toHaveBeenCalled();
    // The grid's old send is forgotten: its URL coming back later is another URL too.
    pending.typed(send);
    expect(pending.urlChanged("/baza?home=2.1")).toBe(true);
    vi.advanceTimersByTime(1_000);
    expect(send).not.toHaveBeenCalled();
  });

  it("sends nothing once disposed", () => {
    const pending = createPendingSend(500);
    const send = vi.fn();
    pending.typed(send);
    pending.dispose();
    vi.advanceTimersByTime(1_000);
    expect(send).not.toHaveBeenCalled();
  });
});

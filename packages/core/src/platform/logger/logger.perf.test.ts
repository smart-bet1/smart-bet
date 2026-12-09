import { describe, expect, it } from "vitest";
import { redactString } from "./redact.ts";

// Up to about a second per case when idle; a busy machine must not turn that into a timeout.
describe("redaction cost", { timeout: 30_000 }, () => {
  const repeatTo = (unit: string, length: number) =>
    unit.repeat(Math.ceil(length / unit.length)).slice(0, length);
  const timed = (inputs: readonly string[]) => {
    const started = performance.now();
    for (const input of inputs) redactString(input);
    return performance.now() - started;
  };

  // Same character count on both sides (one 8n string vs eight n strings): linear is about 1x,
  // quadratic about 8x, so the limit sits at 3. Many alternating samples, fastest of each, so load
  // slows both sides alike.
  it.each([
    ["a word", "a"],
    ["a hex string", "0123456789abcdef"],
    ["a path", "/ab.cd-"],
    ["quote openers", ' a="'],
    ["@ signs", "a@"],
    ["open parentheses", "(("],
    ["encoded @ signs", "a%40"],
    ["schemes without hosts", "(a://:"],
    ["bare pairs", " a="],
  ])("redacts %s in linear time", (_name, unit) => {
    const n = 25_000;
    const pieces = Array.from({ length: 8 }, () => repeatTo(unit, n));
    const whole = [repeatTo(unit, 8 * n)];
    let piecesTime = Number.POSITIVE_INFINITY;
    let wholeTime = Number.POSITIVE_INFINITY;
    for (let round = 0; round < 20; round += 1) {
      piecesTime = Math.min(piecesTime, timed(pieces));
      wholeTime = Math.min(wholeTime, timed(whole));
    }
    expect(wholeTime / piecesTime).toBeLessThan(3);
  });
});

import { AccessChangeRefused } from "@smart-bet/core";
import { describe, expect, it, vi } from "vitest";
import { runAccessCommand } from "./access-command.ts";

const changed = { userId: "u1", accessUntil: new Date("2027-04-01T00:00:00Z") };
const input = (overrides: Partial<Parameters<typeof runAccessCommand>[0]> = {}) => ({
  email: "ann@example.com",
  until: undefined,
  end: undefined,
  changeAccess: vi.fn(async () => changed),
  ...overrides,
});

describe("runAccessCommand", () => {
  it("extends access through the end of the given UTC day", async () => {
    const args = input({ until: "2027-03-31" });
    expect(await runAccessCommand(args)).toEqual({ ok: true, ...changed });
    expect(args.changeAccess).toHaveBeenCalledWith({
      email: "ann@example.com",
      change: { kind: "until", until: new Date("2027-04-01T00:00:00Z") },
    });
  });

  it("ends access", async () => {
    const args = input({ end: true });
    await runAccessCommand(args);
    expect(args.changeAccess).toHaveBeenCalledWith({
      email: "ann@example.com",
      change: { kind: "end" },
    });
  });

  it.each([
    ["no email", { email: undefined, end: true }],
    ["neither --until nor --end", {}],
    ["both --until and --end", { until: "2027-03-31", end: true }],
    ["a date in another format", { until: "31.03.2027" }],
  ])("refuses %s as a usage error, changing nothing", async (_name, overrides) => {
    const args = input(overrides);
    expect(await runAccessCommand(args)).toMatchObject({ ok: false, usage: true });
    expect(args.changeAccess).not.toHaveBeenCalled();
  });

  it("reports a refused change, such as an admin's", async () => {
    const args = input({
      end: true,
      changeAccess: vi.fn(async () => {
        throw new AccessChangeRefused("permanent");
      }),
    });
    expect(await runAccessCommand(args)).toEqual({
      ok: false,
      reason: expect.stringMatching(/never ends/),
    });
  });
});

import { expect, it, vi } from "vitest";
import { applyFilter } from "./filter-applied.ts";

const at = new Date("2026-12-07T12:00:00Z");
const user = { id: "account-from-session", role: "user" } as const;
const filter = { home: "2.15" };

const setup = () => ({
  now: () => at,
  search: vi.fn(async () => ({ rows: [] })),
  record: vi.fn(async () => {}),
  log: { warn: vi.fn() },
});

it("passes the filter to search and records only identity and server time after even an empty read", async () => {
  const deps = setup();
  const historical = { ...filter, asOf: new Date("2025-04-01T00:00:00Z") };
  const pending = Promise.withResolvers<{ rows: never[] }>();
  deps.search.mockReturnValueOnce(pending.promise);
  const applied = applyFilter(deps, user, historical);
  expect(deps.search).toHaveBeenCalledExactlyOnceWith(historical, historical.asOf);
  expect(deps.record).not.toHaveBeenCalled();
  pending.resolve({ rows: [] });
  await applied;
  expect(deps.record).toHaveBeenCalledExactlyOnceWith(user.id, at);
});

it("does not write on a failed read, and keeps error details out of telemetry", async () => {
  const deps = setup();
  deps.search.mockRejectedValueOnce(new Error(`query parameter: ${filter.home}`));
  await expect(applyFilter(deps, user, filter)).rejects.toThrow("Baza filter search failed");
  expect(deps.record).not.toHaveBeenCalled();
  expect(deps.log.warn).not.toHaveBeenCalled();
});

it("counts no admin usage and treats a failed metric write separately from a successful read", async () => {
  const deps = setup();
  await applyFilter(deps, { ...user, role: "admin" }, filter);
  expect(deps.search).toHaveBeenCalledExactlyOnceWith(filter, at);
  expect(deps.record).not.toHaveBeenCalled();

  deps.record.mockRejectedValueOnce(new Error("store unavailable"));
  await expect(applyFilter(deps, user, filter)).resolves.toBeUndefined();
  expect(deps.log.warn).toHaveBeenCalledExactlyOnceWith("Baza filter usage write failed");
});

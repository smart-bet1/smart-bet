import { afterAll, expect, it } from "vitest";
import { loadConfigOrExit } from "../../../platform/config/index.ts";
import { createDb } from "../../../platform/db/index.ts";
import { countNewFeedback } from "./prisma-feedback-store.ts";

const db = createDb(loadConfigOrExit().databaseUrl);
afterAll(() => db.$disconnect());

it("counts new feedback but not closed feedback", async () => {
  const rollback = new Error("Rollback scoped feedback seeds");
  const run = db.$transaction(
    async (tx) => {
      // Keep the baseline stable while the API integration suites also write feedback.
      const before = await countNewFeedback(tx);
      const report = {
        authorId: crypto.randomUUID(),
        text: "Feedback count fixture",
        url: "/",
        filters: {},
        theme: "light",
        appVersion: "test",
        clientTime: new Date("2026-12-07T12:00:00Z"),
      };
      await tx.feedback.createMany({
        data: [
          { ...report, status: "new" },
          { ...report, status: "done" },
        ],
      });
      expect(await countNewFeedback(tx)).toBe(before + 1);
      throw rollback;
    },
    { isolationLevel: "RepeatableRead" },
  );
  await expect(run).rejects.toBe(rollback);
});

// The access command's decision, apart from its wiring so it can be tested without a database.
import { accessUntilDateSchema } from "@smart-bet/contracts";
import { type AccessChange, AccessChangeRefused } from "@smart-bet/core";

export const ACCESS_USAGE =
  "Usage: access --email <address> (--until <YYYY-MM-DD, last day, UTC> | --end)";

export type AccessCommandInput = {
  email?: string | undefined;
  until?: string | undefined;
  end?: boolean | undefined;
  changeAccess: (input: {
    email: string;
    change: AccessChange;
  }) => Promise<{ userId: string; accessUntil: Date }>;
};

export type AccessCommandResult =
  | { ok: true; userId: string; accessUntil: Date }
  | { ok: false; reason: string; usage?: true };

/** Parses the arguments, then extends or ends a user's access. */
export async function runAccessCommand(input: AccessCommandInput): Promise<AccessCommandResult> {
  const { email, until, end } = input;
  if (!email || (until === undefined) === !end)
    return { ok: false, reason: ACCESS_USAGE, usage: true };
  let change: AccessChange = { kind: "end" };
  if (until !== undefined) {
    const parsed = accessUntilDateSchema.safeParse(until);
    if (!parsed.success)
      return { ok: false, reason: "--until must be a date as YYYY-MM-DD", usage: true };
    change = { kind: "until", until: parsed.data };
  }
  try {
    return { ok: true, ...(await input.changeAccess({ email, change })) };
  } catch (error) {
    if (error instanceof AccessChangeRefused) return { ok: false, reason: error.message };
    throw error;
  }
}

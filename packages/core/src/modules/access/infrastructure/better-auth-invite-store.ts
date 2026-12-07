import type { DBTransactionAdapter } from "better-auth";
import type { InviteLookup, InviteRedemptionStore, Random } from "../application/ports.ts";
import type { Invite } from "../domain/invite.ts";
import { isRole } from "../domain/permissions.ts";

// The invite store as seen through Better Auth's adapter. Inside sign-up, Better Auth hands out an
// adapter bound to its transaction (getCurrentAdapter), so these writes commit or roll back with
// the account.

type Row = {
  id: string;
  email: string;
  role: string;
  expiresAt: Date;
  usedAt: Date | null;
  accessUntil: Date | null;
};

const toInvite = (row: Row | null): Invite | null =>
  row && isRole(row.role)
    ? {
        id: row.id,
        email: row.email,
        role: row.role,
        expiresAt: row.expiresAt,
        usedAt: row.usedAt,
        accessUntil: row.accessUntil ?? null,
      }
    : null;

export const adapterInviteLookup = (adapter: DBTransactionAdapter): InviteLookup => ({
  findByTokenHash: async (tokenHash) =>
    toInvite(
      await adapter.findOne<Row>({
        model: "invite",
        where: [{ field: "tokenHash", value: tokenHash }],
      }),
    ),
});

export const adapterInviteRedemptionStore = (
  adapter: DBTransactionAdapter,
  random: Random,
): InviteRedemptionStore => ({
  ...adapterInviteLookup(adapter),
  markUsed: async (id, tokenHash, at) =>
    // The usedAt condition is the guard: of two concurrent sign-ups, one updates the row. The
    // token hash one stops a link that a resend replaced after it was looked up.
    (await adapter.updateMany({
      model: "invite",
      where: [
        { field: "id", value: id },
        { field: "usedAt", value: null },
        { field: "tokenHash", value: tokenHash },
      ],
      update: { usedAt: at },
    })) === 1,
  appendAudit: async (entry) => {
    await adapter.create({
      model: "auditRecord",
      data: { id: random.id(), ...entry },
      forceAllowId: true,
    });
  },
});

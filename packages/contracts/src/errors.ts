import { z } from "zod";

/** The one error shape every API endpoint returns (ADR-003, "API Conventions"). */
export const apiErrorSchema = z.object({
  code: z.string(),
  message: z.string(),
  details: z.unknown().optional(),
});
export type ApiError = z.infer<typeof apiErrorSchema>;

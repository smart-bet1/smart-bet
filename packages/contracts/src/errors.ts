import { z } from "zod";

const httpCodes = {
  BAD_REQUEST: "BAD_REQUEST",
  UNAUTHORIZED: "UNAUTHORIZED",
  FORBIDDEN: "FORBIDDEN",
  NOT_FOUND: "NOT_FOUND",
  METHOD_NOT_ALLOWED: "METHOD_NOT_ALLOWED",
  CONFLICT: "CONFLICT",
  PAYLOAD_TOO_LARGE: "PAYLOAD_TOO_LARGE",
  UNSUPPORTED_MEDIA_TYPE: "UNSUPPORTED_MEDIA_TYPE",
  UNPROCESSABLE_ENTITY: "UNPROCESSABLE_ENTITY",
  TOO_MANY_REQUESTS: "TOO_MANY_REQUESTS",
  INTERNAL_ERROR: "INTERNAL_ERROR",
  BAD_GATEWAY: "BAD_GATEWAY",
  SERVICE_UNAVAILABLE: "SERVICE_UNAVAILABLE",
  GATEWAY_TIMEOUT: "GATEWAY_TIMEOUT",
  CLIENT_IP_UNKNOWN: "CLIENT_IP_UNKNOWN",
} as const;

const usersCodes = {
  ACCESS_UNTIL_INVALID: "ACCESS_UNTIL_INVALID",
  INVITE_NOT_FOUND: "INVITE_NOT_FOUND",
  INVITE_USED: "INVITE_USED",
  INVITE_REPLACED: "INVITE_REPLACED",
  INVITE_ROLE_NOT_ALLOWED: "INVITE_ROLE_NOT_ALLOWED",
  ACCOUNT_EXISTS: "ACCOUNT_EXISTS",
  USER_NOT_FOUND: "USER_NOT_FOUND",
  ACCESS_PERMANENT: "ACCESS_PERMANENT",
  ACCESS_ALREADY_ENDED: "ACCESS_ALREADY_ENDED",
  ACCESS_CHANGE_CONFLICT: "ACCESS_CHANGE_CONFLICT",
  BLOCK_SELF: "BLOCK_SELF",
  BLOCK_ADMIN: "BLOCK_ADMIN",
  USER_ALREADY_BLOCKED: "USER_ALREADY_BLOCKED",
  USER_NOT_BLOCKED: "USER_NOT_BLOCKED",
} as const;

const feedbackCodes = {
  FEEDBACK_NOT_FOUND: "FEEDBACK_NOT_FOUND",
  FEEDBACK_STATUS_UNCHANGED: "FEEDBACK_STATUS_UNCHANGED",
  FEEDBACK_STATUS_CONFLICT: "FEEDBACK_STATUS_CONFLICT",
} as const;

const savedFilterCodes = {
  SAVED_FILTER_LIMIT: "SAVED_FILTER_LIMIT",
  SAVED_FILTER_NOT_FOUND: "SAVED_FILTER_NOT_FOUND",
} as const;

type ValueOf<T> = T[keyof T];
export type UsersErrorCode = ValueOf<typeof usersCodes> | typeof httpCodes.BAD_REQUEST;
export type FeedbackErrorCode = ValueOf<typeof feedbackCodes> | typeof httpCodes.BAD_REQUEST;
export type SaveFilterErrorCode =
  | typeof savedFilterCodes.SAVED_FILTER_LIMIT
  | typeof httpCodes.BAD_REQUEST;

export const API_ERROR_CODES = {
  ...httpCodes,
  ...usersCodes,
  ...feedbackCodes,
  ...savedFilterCodes,
  ACCESS_EXPIRED: "ACCESS_EXPIRED",
} as const;

// The Better Auth routes have their own response contract, outside the Hono OpenAPI document.
const signInCodes = {
  INVALID_EMAIL_OR_PASSWORD: "INVALID_EMAIL_OR_PASSWORD",
  USER_BLOCKED: "USER_BLOCKED",
} as const;

export const AUTH_ERROR_CODES = {
  ...signInCodes,
  INVITE_INVALID: "INVITE_INVALID",
  PASSWORD_TOO_SHORT: "PASSWORD_TOO_SHORT",
  PASSWORD_TOO_LONG: "PASSWORD_TOO_LONG",
  INVALID_TOKEN: "INVALID_TOKEN",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL",
  USER_ALREADY_EXISTS: "USER_ALREADY_EXISTS",
} as const;

export type SignInErrorCode = ValueOf<typeof signInCodes>;
export type AuthErrorCode = ValueOf<typeof AUTH_ERROR_CODES>;

const apiErrorCodeSchema = z.enum(API_ERROR_CODES);
export type ApiErrorCode = z.infer<typeof apiErrorCodeSchema>;

/** Compatibility code for an unmapped exception handled outside the declared routes. */
export const httpExceptionFallbackCode = (status: number): `HTTP_${number}` => `HTTP_${status}`;

/** The one error shape every API endpoint returns (ADR-003, "API Conventions"). */
export const apiErrorSchema = z.object({
  code: apiErrorCodeSchema,
  message: z.string(),
  details: z.unknown().optional(),
});
export type ApiError = z.infer<typeof apiErrorSchema>;

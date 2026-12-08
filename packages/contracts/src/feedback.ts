import { z } from "zod";

// Feedback from beta testers: what the web app sends and the API stores. Context is what the
// team needs to rebuild the tester's view: the page with its filters, the theme and the version.

export const FEEDBACK_TEXT_MAX_LENGTH = 5000;
/** Longest stored URL (path and query). */
export const FEEDBACK_URL_MAX_LENGTH = 2048;
/** Largest filter state, as JSON. */
export const FEEDBACK_FILTERS_MAX_LENGTH = 8192;

export const feedbackCategories = ["bug", "idea", "data"] as const;
export type FeedbackCategory = (typeof feedbackCategories)[number];

export const feedbackThemes = ["light", "dark"] as const;

// Names that carry credentials are never stored, in the query or anywhere in the filter state:
// equal to a SECRET_NAMES entry or ending in a SECRET_SUFFIXES one, ignoring case, "-" and "_".
// Path segments are not checked; apps/web/src/app/route-segments.test.ts keeps secrets out.
const SECRET_NAMES = new Set([
  "code",
  "key",
  "sig",
  "sid",
  "otp",
  "jwt",
  "auth",
  "session",
  "invite",
]);
const SECRET_SUFFIXES = [
  "token",
  "secret",
  "password",
  "passwd",
  "apikey",
  "accesskey",
  "privatekey",
  "signature",
  "authorization",
  "sessionid",
  "credential",
  "credentials",
  "jwt",
  "email",
];

export function isSecretParam(name: string): boolean {
  const key = name.toLowerCase().replace(/[-_]/g, "");
  return SECRET_NAMES.has(key) || SECRET_SUFFIXES.some((suffix) => key.endsWith(suffix));
}

/** A parameter name as a browser decodes it; null when it is malformed. */
function paramName(pair: string): string | null {
  try {
    return decodeURIComponent((pair.split("=")[0] ?? "").replace(/\+/g, " "));
  } catch {
    return null;
  }
}

/**
 * Path and query of a page, without the fragment or any secret parameter. The kept parameters
 * stay byte for byte as they were. Written without URL: this package runs in browser and server.
 */
export function sanitizeFeedbackUrl(path: string): string {
  const [beforeHash = ""] = path.split("#");
  const queryStart = beforeHash.indexOf("?");
  if (queryStart === -1) return beforeHash;
  const kept = beforeHash
    .slice(queryStart + 1)
    .split("&")
    .filter((pair) => {
      const name = pair === "" ? null : paramName(pair);
      // A malformed name cannot be checked, so it is dropped too.
      return name !== null && !isSecretParam(name);
    });
  const pathname = beforeHash.slice(0, queryStart);
  return kept.length > 0 ? `${pathname}?${kept.join("&")}` : pathname;
}

/**
 * Whether the value is a path on this site: "//host" or "/\host" would name another one, and
 * browsers drop tabs and newlines, so "/\t/host" would too; no control characters at all.
 */
export const isFeedbackPagePath = (value: string): boolean =>
  value.startsWith("/") &&
  !/^.[/\\]/.test(value) &&
  [...value].every((char) => char.charCodeAt(0) > 0x1f && char.charCodeAt(0) !== 0x7f);

const pagePath = z
  .string()
  .refine(isFeedbackPagePath, "expected a page path")
  .transform(sanitizeFeedbackUrl);

type Json = z.infer<ReturnType<typeof z.json>>;

/** The value without any object key that names a secret, at any depth. */
function withoutSecrets(value: Json): Json {
  if (Array.isArray(value)) return value.map(withoutSecrets);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([name]) => !isSecretParam(name))
      .map(([name, inner]) => [name, withoutSecrets(inner)]),
  );
}

const FILTER_NAME_MAX_LENGTH = 100;

/**
 * Filters in order while they fit in FEEDBACK_FILTERS_MAX_LENGTH characters of JSON; a filter
 * with an overlong name or that does not fit is left out.
 */
function fitFilters(filters: Record<string, Json>): {
  filters: Record<string, Json>;
  cut: boolean;
} {
  const kept: Record<string, Json> = {};
  let cut = false;
  // Length of JSON.stringify(kept) so far: "{}", then `"name":value` per entry, comma-separated.
  let length = 2;
  for (const [name, value] of Object.entries(filters)) {
    const entry = `${JSON.stringify(name)}:${JSON.stringify(value)}`.length;
    const next = length + entry + (length > 2 ? 1 : 0);
    if (name.length <= FILTER_NAME_MAX_LENGTH && next <= FEEDBACK_FILTERS_MAX_LENGTH) {
      kept[name] = value;
      length = next;
    } else cut = true;
  }
  return { filters: kept, cut };
}

/** Deepest filter state accepted: real filters are shallow, and the checks below recurse. */
const FILTERS_MAX_DEPTH = 8;

/** Nesting depth of a value, counted without recursion, so any input is safe to measure. */
function depthOf(value: unknown): number {
  let deepest = 0;
  const pending: [unknown, number][] = [[value, 0]];
  for (let item = pending.pop(); item; item = pending.pop()) {
    const [current, depth] = item;
    if (current === null || typeof current !== "object") continue;
    deepest = Math.max(deepest, depth + 1);
    if (deepest > FILTERS_MAX_DEPTH) return deepest;
    for (const inner of Object.values(current)) pending.push([inner, depth + 1]);
  }
  return deepest;
}

/** Filter state of the page: what its filters are set to, as JSON. */
const feedbackFiltersSchema = z
  .unknown()
  .refine(
    (value) => depthOf(value) <= FILTERS_MAX_DEPTH,
    `expected at most ${FILTERS_MAX_DEPTH} levels of nesting`,
  )
  .pipe(z.record(z.string(), z.json()));
export type FeedbackFilters = z.input<typeof feedbackFiltersSchema>;

const contextFields = z.object({
  url: pagePath,
  filters: feedbackFiltersSchema,
  theme: z.enum(feedbackThemes),
  /** When the tester sent it, by the browser's clock. */
  clientTime: z.iso.datetime({ offset: true }),
  /** Set when an earlier step already cut the context. */
  truncated: z.boolean().optional(),
});

type ContextFields = z.output<typeof contextFields>;

// A long URL or a large filter state must not block a report: they are cut to the limits, and
// `truncated` records that the context is incomplete.
const fitContext = <T extends ContextFields>({ url, filters, truncated, ...rest }: T) => {
  const fitted = fitFilters(withoutSecrets(filters) as Record<string, Json>);
  const urlCut = url.length > FEEDBACK_URL_MAX_LENGTH;
  return {
    ...rest,
    url: urlCut ? url.slice(0, FEEDBACK_URL_MAX_LENGTH) : url,
    filters: fitted.filters,
    truncated: truncated === true || urlCut || fitted.cut,
  };
};

/** What the browser sends to the web server: the web server adds the app version. */
export const feedbackDraftSchema = z.object({
  text: z.string().trim().min(1).max(FEEDBACK_TEXT_MAX_LENGTH),
  category: z.enum(feedbackCategories).nullable(),
  context: contextFields.transform(fitContext),
});
export type FeedbackDraft = z.input<typeof feedbackDraftSchema>;

/** Body of POST /api/feedback. */
export const feedbackRequestSchema = feedbackDraftSchema.extend({
  context: contextFields.extend({ appVersion: z.string().min(1).max(100) }).transform(fitContext),
});
export type FeedbackRequest = z.output<typeof feedbackRequestSchema>;

/** Response of POST /api/feedback: the stored report's ID. */
export const feedbackResponseSchema = z.object({ id: z.string() });
export type FeedbackResponse = z.infer<typeof feedbackResponseSchema>;

// --- Admin inbox ---

/** Where the team is with a report; any status may follow any other, reopening included. */
export const feedbackStatuses = ["new", "in_progress", "done"] as const;
export type FeedbackStatus = (typeof feedbackStatuses)[number];

/** Category filter of the inbox: a category, or `none` for reports sent without one. */
export const feedbackCategoryFilters = [...feedbackCategories, "none"] as const;
export type FeedbackCategoryFilter = (typeof feedbackCategoryFilters)[number];

/** `<createdAt ISO instant>_<report id>` of the last report of a page: the next starts after it. */
export const feedbackCursorSchema = z
  .string()
  .regex(
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z_[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/,
    "expected a cursor",
  )
  .transform((cursor) => {
    const split = cursor.indexOf("_");
    return { createdAt: new Date(cursor.slice(0, split)), id: cursor.slice(split + 1) };
  })
  .refine(({ createdAt }) => !Number.isNaN(createdAt.getTime()), "expected a cursor");

export const feedbackCursor = (report: { createdAt: string; id: string }): string =>
  `${report.createdAt}_${report.id}`;

const FEEDBACK_PAGE_MAX = 100;
export const FEEDBACK_PAGE_DEFAULT = 50;

/** Query of GET /api/admin/feedback: every filter given must match. */
export const feedbackQuerySchema = z.object({
  cursor: feedbackCursorSchema.optional(),
  limit: z.coerce.number().int().min(1).max(FEEDBACK_PAGE_MAX).optional(),
  status: z.enum(feedbackStatuses).optional(),
  category: z.enum(feedbackCategoryFilters).optional(),
});

/** One report as the admin inbox reads it. */
export const feedbackReportSchema = z.object({
  id: z.uuid(),
  /** When the API stored it. */
  createdAt: z.iso.datetime(),
  status: z.enum(feedbackStatuses),
  category: z.enum(feedbackCategories).nullable(),
  text: z.string(),
  /** The author's current email; null when the account no longer exists. */
  author: z.object({ id: z.string(), email: z.string().nullable() }),
  context: z.object({
    /** As stored: a path with its query, never an origin. */
    url: z.string(),
    /** The stored URL on the web origin; null when the stored value is not a page path. */
    webUrl: z.string().nullable(),
    // Values as stored: z.json() here would send the OpenAPI generator into endless recursion.
    filters: z.record(z.string(), z.unknown()),
    theme: z.string(),
    appVersion: z.string(),
    /** By the tester's clock, in UTC. */
    clientTime: z.iso.datetime(),
    /** The URL or the filter state was cut to fit the limits. */
    truncated: z.boolean(),
  }),
});
export type FeedbackReport = z.infer<typeof feedbackReportSchema>;

/** Response of GET /api/admin/feedback: newest first; nextCursor is null on the last page. */
export const feedbackPageSchema = z.object({
  reports: z.array(feedbackReportSchema),
  nextCursor: z.string().nullable(),
});
export type FeedbackPage = z.infer<typeof feedbackPageSchema>;

/**
 * Body of POST /api/admin/feedback/{id}/status: the status the admin saw (`from`) and the one to
 * set. A report whose status is no longer `from` is refused, so a stale page changes nothing.
 */
export const feedbackStatusRequestSchema = z.strictObject({
  from: z.enum(feedbackStatuses),
  status: z.enum(feedbackStatuses),
});
export type FeedbackStatusRequest = z.infer<typeof feedbackStatusRequestSchema>;

/** Response of POST /api/admin/feedback/{id}/status: the stored status. */
export const feedbackStatusResponseSchema = z.object({
  id: z.uuid(),
  status: z.enum(feedbackStatuses),
});
export type FeedbackStatusResponse = z.infer<typeof feedbackStatusResponseSchema>;

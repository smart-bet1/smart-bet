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

const feedbackThemes = ["light", "dark"] as const;

// Names that carry credentials (an invite or reset token, a password, an email, a session) are
// never stored, in the query or at any depth of the filter state. Matched ignoring case, "-" and
// "_": a name equal to one of SECRET_NAMES, or ending in one of SECRET_SUFFIXES. Page routes must
// keep secrets out of path segments too, which only the query is checked for here.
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

const pagePath = z
  .string()
  // A path on this site: "//host" or "/\host" would name another one, and browsers drop tabs
  // and newlines, so "/\t/host" would too; no control characters at all.
  .refine(
    (value) =>
      value.startsWith("/") &&
      !/^.[/\\]/.test(value) &&
      [...value].every((char) => char.charCodeAt(0) > 0x1f && char.charCodeAt(0) !== 0x7f),
    "expected a page path",
  )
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
  for (const [name, value] of Object.entries(filters)) {
    if (name.length <= FILTER_NAME_MAX_LENGTH) {
      kept[name] = value;
      if (JSON.stringify(kept).length <= FEEDBACK_FILTERS_MAX_LENGTH) continue;
      delete kept[name];
    }
    cut = true;
  }
  return { filters: kept, cut };
}

/** Filter state of the page: what its filters are set to, as JSON. */
const feedbackFiltersSchema = z.record(z.string(), z.json());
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

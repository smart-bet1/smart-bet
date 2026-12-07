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
export type FeedbackTheme = (typeof feedbackThemes)[number];

// Query parameters that carry credentials (an invite or reset token, a password, an email) are
// never stored, matched by name ignoring case and "-" or "_".
const SECRET_NAMES = new Set(["code", "key", "sig", "auth", "session"]);
const SECRET_SUFFIXES = ["token", "secret", "password", "passwd", "apikey", "signature", "email"];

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
  .max(FEEDBACK_URL_MAX_LENGTH)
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

/** Filter state of the page: what its filters are set to, as JSON, secret names dropped. */
export const feedbackFiltersSchema = z
  .record(z.string().max(100), z.json())
  .refine(
    (value) => JSON.stringify(value).length <= FEEDBACK_FILTERS_MAX_LENGTH,
    `expected at most ${FEEDBACK_FILTERS_MAX_LENGTH} characters of JSON`,
  )
  .transform((value) =>
    Object.fromEntries(Object.entries(value).filter(([name]) => !isSecretParam(name))),
  );
export type FeedbackFilters = z.input<typeof feedbackFiltersSchema>;

const draftContext = z.object({
  url: pagePath,
  filters: feedbackFiltersSchema,
  theme: z.enum(feedbackThemes),
  /** When the tester sent it, by the browser's clock. */
  clientTime: z.iso.datetime({ offset: true }),
});

/** What the browser sends to the web server: the web server adds the app version. */
export const feedbackDraftSchema = z.object({
  text: z.string().trim().min(1).max(FEEDBACK_TEXT_MAX_LENGTH),
  category: z.enum(feedbackCategories).nullable(),
  context: draftContext,
});
export type FeedbackDraft = z.input<typeof feedbackDraftSchema>;

/** Body of POST /api/feedback. */
export const feedbackRequestSchema = feedbackDraftSchema.extend({
  context: draftContext.extend({ appVersion: z.string().min(1).max(100) }),
});
export type FeedbackRequest = z.output<typeof feedbackRequestSchema>;

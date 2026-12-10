import {
  API_ERROR_CODES,
  type ApiError,
  type FlagList,
  type FlagName,
  type WebFlags,
} from "@smart-bet/contracts";
import type { MiddlewareHandler } from "hono";

// Resolves flag values (docs/adr/004-platform-code-and-flag-delivery.md, "Feature flags end to
// end"). Values come from config for now; the database table joins when the admin area lands.

// Async so call sites stay unchanged when values come from the database (OpenFeature-style).
// Properties, not methods: method parameters are bivariant, which would let an unknown flag name
// type-check.
export type Flags<N extends string = FlagName> = {
  isOn: (name: N) => Promise<boolean>;
  /** Values of the flags the web app may see, for GET /flags. */
  webValues: () => Promise<WebFlags>;
};

export function createFlags<L extends FlagList>(
  list: L,
  values: Readonly<Partial<Record<keyof L & string, boolean>>>,
): Flags<keyof L & string> {
  const isOn = (name: keyof L & string) => values[name] === true;
  return {
    isOn: async (name) => isOn(name),
    webValues: async () =>
      Object.fromEntries(
        Object.keys(list)
          .filter((name) => list[name]?.webVisible)
          .map((name) => [name, isOn(name)]),
      ),
  };
}

const notFound: ApiError = { code: API_ERROR_CODES.NOT_FOUND, message: "Not found" };

/** Answers 404 while the flag is off, as if the route did not exist. */
export const requireFlag =
  <N extends string>(flags: Flags<N>, name: NoInfer<N>): MiddlewareHandler =>
  async (c, next) => {
    if (!(await flags.isOn(name))) return c.json(notFound, 404);
    await next();
  };

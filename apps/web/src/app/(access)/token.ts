/** The single `token` query parameter of an emailed link, if present. */
export const tokenFrom = (value: string | string[] | undefined): string | undefined =>
  typeof value === "string" && value !== "" ? value : undefined;

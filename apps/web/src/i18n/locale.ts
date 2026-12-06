// Russian is the only locale in v1 (ADR-002, "Frontend"); URLs carry no locale prefix.
export const locales = ["ru"] as const;
export type AppLocale = (typeof locales)[number];
export const defaultLocale: AppLocale = "ru";

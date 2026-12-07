import { readSession } from "@smart-bet/web-platform/server";
import { cache } from "react";
import { adminConfig } from "../../config.ts";

/** Who is signed in, asked of the API once per render however many components ask. */
export const getSession = cache(() => readSession(adminConfig()));

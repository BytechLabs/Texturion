import { LOCALES } from "@loonext/shared";
import { areaCodeHint, areaCodeNear, searchAreaCodes } from "@loonext/shared/area-codes";
import type { AreaCodeHint } from "@loonext/shared/area-codes";
import { Hono } from "hono";
import { z } from "zod";

import type { AppEnv } from "../context";
import { errorResponse } from "../http/errors";

/**
 * GET /v1/area-codes finds an area code by city, province, state or digits. Without a search
 * it answers with the one local to the caller, so nobody has to type where they are. No
 * company is needed: a number is picked before there is one.
 */
export const areaCodesRoutes = new Hono<AppEnv>();

const querySchema = z.object({
  q: z.string().trim().max(80).default(""),
  /** Once a workspace has a number, only its own country can be searched. */
  country: z.enum(["US", "CA"]).optional(),
  locale: z.enum(LOCALES).default("en"),
});

function areaCodeJson(hint: AreaCodeHint) {
  return { code: hint.code, country: hint.country, region: hint.regionName };
}

areaCodesRoutes.get("/", (c) => {
  const parsed = querySchema.safeParse(c.req.query());
  if (!parsed.success) {
    return errorResponse(c, "validation_failed", "Search for a city, a province, a state or an area code.", { key: "apiRefusals.areaCodeSearchEmpty" });
  }
  const { q, country, locale } = parsed.data;
  const { cf } = c.req.raw;
  const caller = { country: cf?.country, region: cf?.regionCode, city: cf?.city } as Parameters<typeof areaCodeNear>[0];
  if (q !== "") {
    const first = caller.country === "CA" ? "CA" : "US";
    return c.json({ data: searchAreaCodes(q, country ?? null, locale, { first }).map(areaCodeJson) });
  }
  const near = areaCodeNear(caller);
  const hint = near === null ? null : areaCodeHint(near, country ?? null, locale);
  return c.json({ data: hint ? [areaCodeJson(hint)] : [] });
});

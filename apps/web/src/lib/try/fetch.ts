import { DEFAULT_LOCALE, isLocale, normalizeDeviceLocale } from "@loonext/shared";
import type { Locale } from "@loonext/shared";

import type { Office } from "./office";
import { announce } from "./session";

const LANGUAGE_KEY = "loonext:try-language";

/** The language of the page that led here, which a reload keeps, or the browser's. */
function language(): Locale {
  const asked = new URLSearchParams(window.location.search).get("lang") ?? sessionStorage.getItem(LANGUAGE_KEY);
  const chosen = isLocale(asked) ? asked : (normalizeDeviceLocale(navigator.language) ?? DEFAULT_LOCALE);
  sessionStorage.setItem(LANGUAGE_KEY, chosen);
  return chosen;
}

let office: Promise<Office> | undefined;

/** Answers the API client out of the sample business. It never asks the network. */
export async function tryFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const { Office: Sample, NotHereError } = await import("./office");
  office ??= Promise.resolve(new Sample(language(), announce));
  const { pathname, searchParams } = new URL(input instanceof Request ? input.url : input);
  const body = typeof init.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};
  try {
    const answer = (await office).answer(init.method ?? "GET", pathname, searchParams, body);
    return answer === undefined ? new Response(null, { status: 204 }) : Response.json(answer);
  } catch (error) {
    if (!(error instanceof NotHereError)) throw error;
    const { status, key } = error;
    return Response.json(
      { error: { code: status === 404 ? "not_found" : "forbidden", message: key, message_key: key } },
      { status },
    );
  }
}

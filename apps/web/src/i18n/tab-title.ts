import type { Metadata } from "next";
import { headers } from "next/headers";

import { AUTH_LOCALE_HEADER, authLocale } from "./auth-locale";
import { CATALOGS } from "./catalog";
import type { EN } from "./catalog";

/**
 * The browser tab's name, in the reader's language, for the pages before the
 * app: sign-in and setting up. Their pages are client components, so a layout
 * of their own exports this as `generateMetadata`.
 */
export async function tabTitle(key: keyof (typeof EN)["onboarding"]): Promise<Metadata> {
  const request = await headers();
  const locale = authLocale(request.get(AUTH_LOCALE_HEADER), request.get("accept-language"));
  return { title: (CATALOGS[locale].onboarding as Record<string, string>)[key] };
}

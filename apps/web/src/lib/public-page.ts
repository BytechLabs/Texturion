import type { Metadata } from "next";
import { headers } from "next/headers";
import { cache } from "react";

import { resolveLocale } from "@loonext/shared";
import type { Locale } from "@loonext/shared";

import { publicEnv } from "@/env";
import { authLocale } from "@/i18n/auth-locale";
import { makeTranslate } from "@/i18n/translate";
import type { Translate } from "@/i18n/translate";

/**
 * Reads what a link stands for. Null is a link that doesn't work (any more). "down" is a server
 * that didn't answer, which must never read as a dead link: that reader would ask the business
 * for a new one.
 */
export function publicPageLoader<T>(page: "q" | "pay" | "photos" | "not-me" | "recovery") {
  return cache(async (token: string): Promise<T | null | "down"> => {
    const base = publicEnv.NEXT_PUBLIC_API_URL.replace(/\/$/, "");
    try {
      const response = await fetch(`${base}/${page}/${encodeURIComponent(token)}`, {
        cache: "no-store",
      });
      if (response.ok) return (await response.json()) as T;
      return response.status === 404 ? null : "down";
    } catch (error) {
      console.error(`the ${page} page didn't load:`, error);
      return "down";
    }
  });
}

/** What the reader's own browser asks for, where no link says whose page it is. */
export async function readerLocale(): Promise<Locale> {
  return authLocale(null, (await headers()).get("accept-language"));
}

export function publicPageMetadata(
  locale: string | undefined,
  title: Parameters<Translate>[0],
): Metadata {
  return {
    title: makeTranslate(resolveLocale(locale, null))(title),
    robots: { index: false, follow: false, nocache: true },
  };
}

/**
 * For the pages a business's customer opens (D358). The title, and so the preview their messages
 * app draws under the text, names the business. Ours would be a stranger's name on a request for
 * money, so its name, its words and its picture are all left out.
 */
export function customerPageMetadata(
  locale: string,
  title: Parameters<Translate>[0],
  from: { title: Parameters<Translate>[0]; business: string } | null,
): Metadata {
  const t = makeTranslate(resolveLocale(locale, null));
  return {
    title: { absolute: from ? t(from.title, { business: from.business }) : t(title) },
    description: null,
    icons: { icon: "data:," },
    manifest: null,
    appleWebApp: null,
    robots: { index: false, follow: false, nocache: true },
  };
}

import { DEFAULT_LOCALE } from '@loonext/shared';
import type { Locale } from '@loonext/shared';

import { CATALOGS } from './catalog';
import type { Catalog } from './catalog';

/**
 * The lookups that need no React, in a module with no "use client" directive.
 *
 * Every export of a "use client" module is a client reference on the server,
 * and calling one there throws "Attempted to call makeTranslate() from the
 * server". The public pay and photo pages did, so every link a customer opened
 * answered 500. A server component, a route handler or a plain module imports
 * from here; `provider.tsx` re-exports these for the components that also use
 * the hooks. `translate-is-server-safe.test.ts` keeps it that way.
 */

/**
 * `t("payments.askAction")`, and `t("payments.askFor", { amount: "$250" })`.
 *
 * The key is a dotted path and it is TYPED: a typo, a renamed section or a
 * string that only exists in one language does not compile. That is the whole
 * reason the catalogue is TypeScript — a missing key in a JSON message file is
 * a runtime fallback nobody sees until a French reader does.
 */
export type MessageKey = {
  [Section in keyof Catalog]: `${Section & string}.${keyof Catalog[Section] & string}`;
}[keyof Catalog];

/**
 * A lookup that knows which language it speaks.
 *
 * The `locale` is carried ON the function rather than passed beside it because
 * the two always travel together and a signature that takes both is a signature
 * that can be given a mismatched pair. One caller needs it: `parseErrorBody`
 * decides whether the reader can use the server's English sentence, and it
 * already receives `t`.
 */
export type Translate = ((
  key: MessageKey,
  vars?: Record<string, string | number>,
) => string) & { readonly locale: Locale };

/** A French quote mark never stands alone at the end or the start of a line. */
const keepQuotes = (text: string) => text.replaceAll("« ", "«\u00A0").replaceAll(" »", "\u00A0»");

/**
 * French puts a space inside its quotation marks, and a line must not break
 * there. Done on the catalogue's sentence, before a customer's words go in.
 */
function keepQuotesWhole(sentence: string): string {
  return sentence.replaceAll("« ", "«\u00A0").replaceAll(" »", "\u00A0»");
}

/**
 * Build the lookup for one locale.
 *
 * Exported so a server component or a test can translate without a provider —
 * and because a hook that is the ONLY way to reach the catalogue would push
 * every non-component caller back to a hardcoded string, which is the defect
 * this whole change is about.
 */
export function makeTranslate(locale: Locale): Translate {
  /*
   * The locale this translator actually SPEAKS, which is not always the one it
   * was asked for: an unrecognised locale reads the English catalogue, and it
   * has to report English. Reporting the requested one would tell
   * `parseErrorBody` the reader needs translating and then hand it English
   * generic copy — strictly worse than the specific English it replaced.
   */
  const resolved: Locale = locale in CATALOGS ? locale : DEFAULT_LOCALE;
  const catalog = CATALOGS[resolved];
  const fallback = CATALOGS[DEFAULT_LOCALE];
  const translate = (key: MessageKey, vars?: Record<string, string | number>) => {
    // Only the first dot separates: "webhooks.event.messageReceived" is the
    // name "event.messageReceived" in the section "webhooks".
    const dot = key.indexOf(".");
    const section = key.slice(0, dot) as keyof Catalog;
    const name = key.slice(dot + 1);
    const table = catalog[section] as Record<string, string> | undefined;
    /*
     * English is the fallback for a MISSING string, and only for a missing one.
     * `tsc` makes that unreachable through the typed key above; it exists for
     * the case the type cannot see — a build where the two catalogues were
     * edited in separate deploys — because a reader meeting an English sentence
     * has lost a translation, and a reader meeting `payments.askAction` has
     * lost the product.
     */
    const raw = keepQuotesWhole(
      table?.[name] ??
        (fallback[section] as Record<string, string> | undefined)?.[name] ??
        key,
    );
    if (!vars) return raw;
    return raw.replaceAll(/\{(\w+)\}/g, (match, token: string) =>
      token in vars ? String(vars[token]) : match,
    );
  };
  return Object.assign(translate, { locale: resolved });
}

/**
 * A translator that always delegates to whichever one is current.
 *
 * For the callers holding a ref rather than a value — a long-lived state
 * machine built once, whose owner re-renders in a new language. The `locale`
 * is a getter for the same reason the call is a delegation: a copy taken at
 * construction would report the language the machine was BORN in, which is the
 * bug this whole shape exists to avoid.
 */
export function forwardTranslate(current: () => Translate): Translate {
  const forward = (key: MessageKey, vars?: Record<string, string | number>) =>
    current()(key, vars);
  return Object.defineProperty(forward, "locale", {
    get: () => current().locale,
  }) as Translate;
}

/**
 * A resolver for `packages/shared`, whose keys are plain strings.
 *
 * #228: shared modules compose text out of keys and do not own a catalogue, so
 * they take a lookup. They cannot take a {@link Translate} — its key type comes
 * from this app's catalogue and the shared package cannot see it — so the key
 * widens to `string` here, at the one boundary, rather than every shared module
 * carrying a cast.
 */
export function sayWith(t: Translate): (key: string) => string {
  return (key) => t(key as MessageKey);
}

/**
 * The same lookup, forced to ENGLISH whatever the reader's language is.
 *
 * There is exactly one caller and it is deliberate: `supportSubjectFor` puts
 * this in a mail subject, and a subject line is the support inbox's index. One
 * carrier suspension reported from Montreal and from Calgary has to arrive
 * under one heading, or the pattern that matters most — five reports of one
 * failure in a morning — is the one that stops being visible.
 */
export const sayEnglish = sayWith(makeTranslate(DEFAULT_LOCALE));

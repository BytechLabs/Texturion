import { DEFAULT_LOCALE } from "@loonext/shared";

import { forwardTranslate, makeTranslate } from "./translate";
import type { Translate } from "./translate";

/**
 * The reader's language for code outside React, such as the API client, which is
 * made once when the page loads. `LocaleProvider` publishes it from the browser;
 * on the server it is never set, so one reader's language can't reach another.
 */
let current: Translate | undefined;

export function publishReaderTranslate(t: Translate): void {
  current = t;
}

/** Speaks whatever language the app is in at the moment it is called. */
export const readerTranslate = forwardTranslate(() => (current ??= makeTranslate(DEFAULT_LOCALE)));

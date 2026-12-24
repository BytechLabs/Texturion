import { DEFAULT_LOCALE, formatPhone } from "@loonext/shared";

import { makeTranslate } from '@/i18n/translate';
import type { Translate } from '@/i18n/translate';

export { formatPhone } from "@loonext/shared";

/**
 * Contact display name: name when present, formatted number otherwise (G4).
 *
 * The one word here is the case where there is NEITHER — every list row in the
 * product renders through this, so it is one of the few strings a French reader
 * would meet on every screen at once.
 */
export function contactDisplayName(
  contact: { name: string | null; phone_e164: string } | null | undefined,
  t: Translate = makeTranslate(DEFAULT_LOCALE),
): string {
  if (!contact) return t("misc.unknownContact");
  return contact.name?.trim() ? contact.name : formatPhone(contact.phone_e164);
}

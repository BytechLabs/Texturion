"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";

import { isLocale, LOCALE_LABELS, LOCALES } from '@loonext/shared';
import type { Locale } from '@loonext/shared';

import { SimpleSelect } from "@/components/ui/simple-select";
import { useT } from '@/i18n/provider';
import type { Translate } from '@/i18n/provider';
import { useCompany } from "@/lib/api/companies";
import { useUpdateContact } from "@/lib/api/contacts";
import { ApiError } from "@/lib/api/error";
import type { ContactDetail } from "@/lib/api/types";
import { sendEach } from "@/lib/api/send-each";
import { offeredBesideDefault } from "@/lib/default-choice";

/** The choice that follows the workspace: a select's values are strings, the stored one is null. */
const INHERIT = "inherit";

function workspaceDefaultLabel(companyLocale: Locale | null, t: Translate) {
  return companyLocale
    ? t("contacts.sameAsWorkspaceNamed", { language: LOCALE_LABELS[companyLocale] })
    : t("contacts.sameAsWorkspace");
}

/** The language a contact hears from us in, as the picker names it. */
export function useContactLanguageLabel(locale: string | null | undefined): string {
  const t = useT();
  const company = useCompany();
  if (isLocale(locale)) return LOCALE_LABELS[locale];
  return isLocale(company.data?.locale) ? LOCALE_LABELS[company.data.locale] : workspaceDefaultLabel(null, t);
}

/**
 * #228: the language this customer's automatic texts are written in. Following
 * the workspace is a choice of its own (stored as null), so a customer set by
 * mistake can go back to it, and it names the language it currently means.
 */
export function ContactLanguage({
  id,
  contact,
}: {
  id: string;
  contact: ContactDetail;
}) {
  const t = useT();
  const company = useCompany();
  const update = useUpdateContact(contact.id);

  // Guarded rather than read straight off the view: a workspace loaded from a
  // server without this column would otherwise render "Same as workspace
  // (undefined)".
  const companyLocale = isLocale(company.data?.locale)
    ? company.data.locale
    : null;
  // Moves at the press rather than after a round trip.
  const stored = isLocale(contact.locale) ? contact.locale : null;
  const [pending, setPending] = useState<Locale | null | undefined>(undefined);
  const current = pending === undefined ? stored : pending;
  useEffect(() => {
    if (pending !== undefined && stored === pending) setPending(undefined);
  }, [stored, pending]);

  const choices: { value: Locale | null; label: string }[] = [
    { value: null, label: workspaceDefaultLabel(companyLocale, t) },
    ...LOCALES.filter((locale) =>
      offeredBesideDefault(locale, companyLocale, stored),
    ).map((locale) => ({ value: locale, label: LOCALE_LABELS[locale] })),
  ];

  function choose(value: Locale | null) {
    if (value === current) return;
    setPending(value);
    sendEach(update,
      { locale: value },
      {
        onSuccess: () =>
          toast.success(
            t(
              value
                ? "contacts.languageSaved"
                : "contacts.languageBackToWorkspace",
            ),
          ),
        onError: (cause) => {
          // Put the chip back where it was. An optimistic move that survived a
          // failed save would show a language this customer is not set to.
          setPending(undefined);
          toast.error(
            cause instanceof ApiError
              ? cause.message
              : t("contacts.languageSaveFailed"),
          );
        },
      },
    );
  }

  return (
    <SimpleSelect
      id={id}
      wraps
      value={current ?? INHERIT}
      onValueChange={(value) => choose(isLocale(value) ? value : null)}
      options={choices.map((choice) => ({
        value: choice.value ?? INHERIT,
        label: choice.label,
      }))}
    />
  );
}

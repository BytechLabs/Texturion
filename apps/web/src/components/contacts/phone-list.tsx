"use client";

import { Phone, Plus, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { CallButton } from "@/components/calls/call-button";
import { CopyablePhoneNumber } from "@/components/ui/copyable-phone-number";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import {
  useAddContactPhone,
  useMakePrimaryContactPhone,
  useRemoveContactPhone,
} from "@/lib/api/contacts";
import type { ContactDetail } from "@/lib/api/types";
import { formatPhone } from "@/lib/format/phone";

/**
 * #291 — the other numbers this customer answers.
 *
 * Design notes, and the principles behind them:
 *
 * - **Absent until it has something to say.** Nearly every customer has one
 *   line, which the field above already holds. An empty "other numbers" list
 *   on every record would be a permanent question mark to serve the household
 *   with two people in it. *Applying: Zen of Clarity, and Prioritize Intent —
 *   complexity expands with the user's intent, not ahead of it.*
 *
 * - **It says what adding one DOES.** This is not a notes field. A number
 *   recorded here is matched against every inbound text and call, so the crew
 *   is told that in one line — otherwise the first time anyone learns it is
 *   when a message arrives under a name they did not expect.
 *
 * - **A label is optional and free text.** A fixed vocabulary is wrong for the
 *   second trade that uses it: a household labels by person, a business by
 *   which line it is, a property manager by site.
 *
 * - **Removing takes one click.** It is reversible by typing it again, and the
 *   conversations held with that number stay. *Applying: Ethical Friction, on
 *   the irreversible edge only — and this edge is not irreversible.*
 *
 * Mirrors the Android and iOS lists; `phone-parity.test.ts` keeps the words
 * the same. #228 moved this client's half of those words into
 * `i18n/sections/contacts.ts`, so the parity test reads them from the
 * catalogue for web and from the source for the phones — the sentence is still
 * pinned, it is just no longer spelled here.
 */
export function PhoneList({
  contact,
  canAdd,
}: {
  contact: ContactDetail;
  /** Offer the first one. A list that has any always offers another. */
  canAdd: boolean;
}) {
  const t = useT();
  const phones = contact.phones ?? [];
  const add = useAddContactPhone(contact.id);
  const remove = useRemoveContactPhone(contact.id);
  const makePrimary = useMakePrimaryContactPhone(contact.id);

  const [adding, setAdding] = useState(false);
  const [draftLabel, setDraftLabel] = useState("");
  const [draftPhone, setDraftPhone] = useState("");

  async function submit() {
    const phone = draftPhone.trim();
    if (!phone) return;
    try {
      await add.mutateAsync({ phone_e164: phone, label: draftLabel.trim() || null });
      setDraftLabel("");
      setDraftPhone("");
      setAdding(false);
    } catch (error) {
      // The server's words, not ours: it is the side that knows WHOSE number
      // this already is, and "couldn't add that" would send somebody looking
      // for a fault that is really a collision.
      toast.error(
        error instanceof ApiError ? error.message : t("contacts.phoneAddFailed"),
      );
    }
  }

  if (phones.length === 0 && !canAdd) return null;

  return (
    <div className="space-y-2">
      {phones.length > 0 ? (
        <ul className="space-y-1">
          {phones.map((entry) => (
            <li
              key={entry.id}
              className="flex flex-wrap items-center gap-2 rounded-app-input border border-app-line bg-app-paper px-3 py-2"
            >
              <Phone
                className="size-3.5 shrink-0 text-app-muted-2"
                strokeWidth={1.75}
                aria-hidden
              />
              <span className="flex-1 text-[13px] text-app-ink">
                {entry.label ? (
                  <span className="mr-1.5 text-app-muted-2">{entry.label}</span>
                ) : null}
                <CopyablePhoneNumber number={entry.phone_e164} label={formatPhone(entry.phone_e164)} />
                {entry.opted_out && <span className="ml-2 text-app-muted-2">{t("contacts.phoneOptedOut")}</span>}
              </span>
              {entry.opted_out ? (
                <Button variant="ghost" size="sm" disabled>{t("recordMenu.text")}</Button>
              ) : (
                <Button variant="ghost" size="sm" asChild>
                  <Link href={`/inbox/new?contact=${contact.id}&number=${encodeURIComponent(entry.phone_e164)}`}>
                    {t("recordMenu.text")}
                  </Link>
                </Button>
              )}
              <CallButton
                contactId={contact.id}
                contactPhoneE164={entry.phone_e164}
                contactName={formatPhone(entry.phone_e164)}
                disabled={entry.opted_out}
              />
              <Button variant="ghost" size="sm" disabled={makePrimary.isPending} onClick={() =>
                makePrimary.mutate(entry.id, { onError: (error) => toast.error(error.message) })}>
                {t("contacts.phoneMakeMain")}
              </Button>
              <button
                type="button"
                aria-label={t("contacts.phoneRemove", {
                  number: entry.phone_e164,
                })}
                disabled={remove.isPending}
                onClick={() => remove.mutate(entry.id)}
                className="tap-target text-app-muted-2 hover:text-app-ink"
              >
                <X className="size-3.5" strokeWidth={1.75} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {adding ? (
        <div className="space-y-2 rounded-app-input border border-app-line bg-app-paper p-3">
          <div className="space-y-1">
            <Label htmlFor="new-phone-label" className="text-[12px]">
              {t("contacts.fieldLabel")}
            </Label>
            <Input
              id="new-phone-label"
              value={draftLabel}
              maxLength={80}
              placeholder={t("contacts.phoneLabelPlaceholder")}
              autoComplete="off"
              onChange={(event) => setDraftLabel(event.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="new-phone" className="text-[12px]">
              {t("contacts.fieldNumber")}
            </Label>
            <Input
              id="new-phone"
              type="tel"
              value={draftPhone}
              maxLength={32}
              placeholder={t("contacts.phonePlaceholder")}
              autoComplete="off"
              onChange={(event) => setDraftPhone(event.target.value)}
            />
          </div>
          {/* What this actually does, said before it is done. */}
          <p className="text-[12px] text-app-muted-2">
            {t("contacts.phoneMatchNote")}
          </p>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              disabled={add.isPending || draftPhone.trim().length === 0}
              onClick={() => { void submit(); }}
            >
              {t("contacts.add")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setAdding(false);
                setDraftLabel("");
                setDraftPhone("");
              }}
            >
              {t("common.cancel")}
            </Button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="tap-target flex items-center gap-1 text-[13px] text-app-muted-2 underline-offset-2 hover:text-app-ink hover:underline"
        >
          <Plus className="size-3.5" strokeWidth={1.75} aria-hidden />
          {t("contacts.phoneAddLabel")}
        </button>
      )}
    </div>
  );
}

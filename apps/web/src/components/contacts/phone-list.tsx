"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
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

import { FormEntry } from "./form-entry";

/**
 * #291: the other numbers this customer answers. A number recorded here is matched
 * against every text and call that comes in, which is why adding one says so.
 *
 * A label is free text: a household labels by person, a business by which line it is,
 * a property manager by site. `phone-parity.test.ts` keeps the words the same as the
 * phones'.
 */
export function PhoneList({ contact }: { contact: ContactDetail }) {
  const t = useT();
  const phones = contact.phones ?? [];
  const add = useAddContactPhone(contact.id);
  const remove = useRemoveContactPhone(contact.id);
  const makePrimary = useMakePrimaryContactPhone(contact.id);

  const [adding, setAdding] = useState(false);
  const [draftLabel, setDraftLabel] = useState("");
  const [draftPhone, setDraftPhone] = useState("");

  const onError = (error: Error) =>
    toast.error(error instanceof ApiError ? error.message : t("common.saveFailed"));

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

  return (
    <div className="space-y-3">
      {phones.map((entry) => (
        <FormEntry
          key={entry.id}
          label={entry.label?.trim() || t("contacts.fieldPhone")}
          value={formatPhone(entry.phone_e164)}
          note={entry.opted_out ? t("contacts.phoneOptedOut") : undefined}
          actions={[
            {
              id: "main",
              label: t("contacts.phoneMakeMain"),
              group: "primary",
              allowed: true,
              disabled: makePrimary.isPending,
              onSelect: () => void makePrimary.mutateAsync(entry.id).catch(onError),
            },
            {
              id: "remove",
              label: t("contacts.phoneRemove", { number: formatPhone(entry.phone_e164) }),
              group: "danger",
              allowed: true,
              destructive: true,
              disabled: remove.isPending,
              onSelect: () => void remove.mutateAsync(entry.id).catch(onError),
            },
          ]}
        />
      ))}

      {adding ? (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="new-phone-label">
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
          <div className="space-y-1.5">
            <Label htmlFor="new-phone">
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
          <p className="text-xs text-muted-foreground">
            {t("contacts.phoneMatchNote")}
          </p>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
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
        <Button variant="ghost" size="sm" className="-ml-3" onClick={() => setAdding(true)}>
          <Plus strokeWidth={1.75} aria-hidden />
          {t("contacts.phoneAddLabel")}
        </Button>
      )}
    </div>
  );
}

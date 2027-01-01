"use client";

import { useEffect } from "react";
import { toast } from "sonner";

import { ContactLanguage } from "@/components/contact-panel/contact-language";
import { AddressList } from "@/components/contacts/address-list";
import { ContactTags } from "@/components/contacts/contact-tags";
import { ContactCustomFields } from "@/components/contacts/custom-fields";
import { PhoneList } from "@/components/contacts/phone-list";
import { TimezoneSelect } from "@/components/settings/timezone-select";
import { Button } from "@/components/ui/button";
import { CopyablePhoneNumber } from "@/components/ui/copyable-phone-number";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/provider";
import { useUpdateContact } from "@/lib/api/contacts";
import type { ContactPatch } from "@/lib/api/contacts";
import { ApiError } from "@/lib/api/error";
import { useMembers } from "@/lib/api/team";
import type { ContactDetail } from "@/lib/api/types";
import { formatTimestamp } from "@/lib/format/time";
import { useDebouncedAutosave } from "@/lib/hooks/use-debounced-autosave";

/**
 * Everything written down about a customer, in one form. The page itself only
 * shows what is filled in. Each field saves itself, so the one button closes it.
 */
export function EditContactDialog({
  contact,
  open,
  atTimezone,
  onOpenChange,
}: {
  contact: ContactDetail;
  open: boolean;
  /** Opened by a link that asks for their time zone. */
  atTimezone: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        aria-describedby={undefined}
        showCloseButton={false}
        bodyClassName="flex flex-col"
        // A stray key would replace the name if it opened selected.
        onOpenAutoFocus={(event) => {
          if (atTimezone) return;
          event.preventDefault();
          if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t("appShell.contactEdit")}</DialogTitle>
        </DialogHeader>
        <div className="-mx-6 min-h-0 space-y-5 overflow-y-auto overscroll-contain px-6 py-1">
          <AutosaveField
            contactId={contact.id}
            field="name"
            id="contact-name"
            value={contact.name}
            label={t("appShell.contactName")}
            maxLength={200}
          />
          <AutosaveField
            contactId={contact.id}
            field="business_name"
            id="contact-business"
            value={contact.business_name}
            label={t("appShell.contactBusiness")}
            maxLength={200}
          />
          <div>
            <p className="text-sm font-medium">{t("contacts.phoneMain")}</p>
            <CopyablePhoneNumber number={contact.phone_e164} className="text-sm tabular-nums" />
          </div>
          <PhoneList contact={contact} />
          <AutosaveField
            contactId={contact.id}
            field="address"
            id="contact-address"
            value={contact.address}
            label={t("appShell.contactAddress")}
            maxLength={500}
          />
          <AddressList contact={contact} />
          <AutosaveField
            contactId={contact.id}
            field="email"
            id="contact-email"
            type="email"
            value={contact.email}
            label={t("appShell.contactEmail")}
            maxLength={254}
          />
          <AutosaveField
            contactId={contact.id}
            field="notes"
            id="contact-notes"
            value={contact.notes}
            label={t("appShell.contactNotes")}
            placeholder={t("appShell.contactNotesPlaceholder")}
            maxLength={5000}
            multiline
          />
          <ContactCustomFields contact={contact} />
          <ContactTags contact={contact} />
          <TheirTimezone contact={contact} linkedHere={atTimezone} />
          <div className="space-y-1.5">
            <Label htmlFor="contact-language">{t("appShell.contactLanguage")}</Label>
            <ContactLanguage id="contact-language" contact={contact} />
          </div>
          <Consent contact={contact} />
        </div>
        <DialogFooter className="-mx-6 border-t border-app-line px-6 pt-4">
          <DialogClose asChild>
            <Button>{t("contacts.done")}</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Consent({ contact }: { contact: ContactDetail }) {
  const t = useT();
  const attester = useMembers().data?.data.find(
    (member) => member.user_id === contact.consent_attested_by,
  )?.display_name;
  return (
    <p className="text-xs text-muted-foreground">{consentText(contact, attester, t)}</p>
  );
}

/**
 * One detail that saves itself: a moment after the last keystroke, on blur, and
 * when you leave the page. The status sits beside the label, so it takes no
 * room while there is nothing to say, and screen readers hear it.
 */
function AutosaveField({
  contactId,
  field,
  id,
  value,
  label,
  placeholder,
  maxLength,
  type,
  multiline = false,
}: {
  contactId: string;
  field: "name" | "business_name" | "address" | "email" | "notes";
  id: string;
  value: string | null | undefined;
  label: string;
  placeholder?: string;
  maxLength: number;
  type?: "email";
  multiline?: boolean;
}) {
  const t = useT();
  const update = useUpdateContact(contactId);
  const autosave = useDebouncedAutosave({
    value: value ?? "",
    normalize: (draft) => draft.trim(),
    save: (next, was) => {
      const patch: ContactPatch = { [field]: next === "" ? null : next };
      if (field === "notes") patch.notes_was = was;
      return update.mutateAsync(patch);
    },
  });
  const input = {
    id,
    value: autosave.draft,
    maxLength,
    placeholder,
    autoComplete: "off",
    onBlur: () => autosave.onBlur(),
  };
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <Label htmlFor={id}>{label}</Label>
        <p aria-live="polite" className="text-xs text-muted-foreground">
          {autosave.state === "saving" && t("common.saving")}
          {autosave.state === "saved" && t("common.saved")}
        </p>
      </div>
      {multiline ? (
        <Textarea
          {...input}
          rows={4}
          onChange={(event) => autosave.setDraft(event.target.value)}
        />
      ) : (
        <Input
          {...input}
          type={type}
          onChange={(event) => autosave.setDraft(event.target.value)}
        />
      )}
      {autosave.state === "error" && (
        <p role="alert" className="text-xs text-destructive">
          {autosave.error instanceof ApiError
            ? autosave.error.message
            : t("appShell.contactSaveFailed")}
        </p>
      )}
    </div>
  );
}

/** How we know this customer agreed to be texted, and when. */
function consentText(
  contact: ContactDetail,
  attester: string | undefined,
  t: Translate,
): string {
  if (!contact.consent_source) return t("appShell.contactNoConsent");
  let how = attester
    ? t("appShell.contactConsentRecordedBy", { name: attester })
    : t("appShell.contactConsentRecorded");
  if (contact.consent_source === "inbound_sms") {
    how = t("appShell.contactConsentInbound");
  } else if (contact.consent_source === "inbound_call") {
    how = t("appShell.contactConsentInboundCall");
  }
  const when = contact.consent_at
    ? formatTimestamp(contact.consent_at, { style: "long", t })
    : null;
  return when ? `${how}, ${when}` : how;
}

/** #292: worked out from the area code until somebody knows better. The link above a conversation's reply box comes here. */
function TheirTimezone({ contact, linkedHere }: { contact: ContactDetail; linkedHere: boolean }) {
  const t = useT();
  const update = useUpdateContact(contact.id);

  useEffect(() => {
    if (!linkedHere) return;
    const picker = document.querySelector<HTMLElement>("#contact-timezone");
    picker?.scrollIntoView({ block: "center" });
    picker?.focus({ preventScroll: true });
  }, [linkedHere]);

  function save(next: string | null) {
    update.mutate({ timezone: next }, {
      onSuccess: () =>
        toast.success(t(next ? "appShell.contactTimezoneUpdated" : "appShell.contactTimezoneReset")),
      onError: (cause) =>
        toast.error(cause instanceof ApiError ? cause.message : t("appShell.contactTimezoneSaveFailed")),
    });
  }

  return (
    <div className="space-y-1.5">
      <Label htmlFor="contact-timezone">{t("settingsMore.timezoneLabel")}</Label>
      <TimezoneSelect
        id="contact-timezone"
        value={contact.timezone_resolved}
        onChange={save}
        disabled={update.isPending}
      />
      {contact.timezone && (
        <Button variant="link" size="sm" className="h-auto p-0" disabled={update.isPending} onClick={() => save(null)}>
          {t("appShell.contactUseAreaCode")}
        </Button>
      )}
    </div>
  );
}

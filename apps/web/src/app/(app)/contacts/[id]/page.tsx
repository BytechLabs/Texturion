"use client";

import { ChevronLeft, Plus, SquarePen } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { use, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { isCarrierEnforcedOptOut } from "@/lib/api/types";

import { useBlockedNumber } from "@/components/blocked/block-number";
import { CallButton } from "@/components/calls/call-button";
import { NewTaskButton } from "@/components/tasks/new-task";
import { ContactLanguage } from "@/components/contact-panel/contact-language";
import { AddressList } from "@/components/contacts/address-list";
import { PhoneList } from "@/components/contacts/phone-list";
import { ContactCustomFields } from "@/components/contacts/custom-fields";
import { ContactHistory } from "@/components/contacts/contact-history";
import { CustomerErasureReceipt } from "@/components/contacts/customer-erasure";
import {
  CONTACT_PANES,
  emptyDetailFields,
  paneOf,
  parseContactTab,
  PHONE_ACTIVITY_PANES,
  phoneTabOf,
} from "@/components/contacts/contact-tabs";
import type {
  ContactPane,
  ContactTab,
  DetailField,
  PhoneTab,
} from "@/components/contacts/contact-tabs";
import { ContactTags } from "@/components/contacts/contact-tags";
import { QuoteCustomerButton } from "@/components/contacts/quote-customer";
import { MergedFrom } from "@/components/contacts/merged-from";
import { SettingsCard } from "@/components/settings/section";
import { TimezoneSelect } from "@/components/settings/timezone-select";
import { LoadError } from "@/components/ui/load-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CopyablePhoneNumber } from "@/components/ui/copyable-phone-number";
import { RecordHeader } from "@/components/ui/record-header";
import { RecordOverflowMenu } from "@/components/ui/record-menu";
import { useContactActions } from "@/components/contacts/contact-record-actions";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { PageFrame } from "@/components/ui/page-frame";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/provider";
import {
  useContact,
  useCustomerErasure,
  useRevokeOptOut,
  useUpdateContact,
} from "@/lib/api/contacts";
import type { ContactPatch } from "@/lib/api/contacts";
import { useConversations } from "@/lib/api/conversations";
import { ApiError } from "@/lib/api/error";
import { flattenPages } from "@/lib/api/pagination";
import { useRecordActivity } from "@/lib/api/record-activity";
import { useMembers } from "@/lib/api/team";
import type { ContactDetail } from "@/lib/api/types";
import { contactDisplayName, formatPhone } from "@/lib/format/phone";
import { useDocumentTitle } from "@/lib/push/document-title";
import { cn } from "@/lib/utils";
import { useDebouncedAutosave } from "@/lib/hooks/use-debounced-autosave";
import { useCanDeleteRecords } from "@/lib/hooks/use-records-delete";
import { formatTimestamp } from "@/lib/format/time";
import { updateSearch } from "@/lib/url/search-state";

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
  placeholder: string;
  maxLength: number;
  type?: "email";
  multiline?: boolean;
}) {
  const t = useT();
  const update = useUpdateContact(contactId);
  const autosave = useDebouncedAutosave({
    value: value ?? "",
    normalize: (draft) => draft.trim(),
    save: (next) => {
      const patch: ContactPatch = { [field]: next === "" ? null : next };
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

/**
 * The record's small print: consent, who added the contact, and who last edited
 * it if that was someone else. The API returns no name for a contact older than
 * attribution, so those lines are left out rather than guessed at.
 */
function RecordFacts({ contact }: { contact: ContactDetail }) {
  const t = useT();
  const members = useMembers();
  const attester = members.data?.data.find(
    (member) => member.user_id === contact.consent_attested_by,
  )?.display_name;
  const addedBy = contact.created_by_name?.trim();
  const editedBy = contact.updated_by_name?.trim();
  const addedOn = new Date(contact.created_at).toLocaleDateString(t.locale, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
  return (
    <div className="space-y-1 border-t border-border-subtle pt-4 text-xs text-muted-foreground">
      <p>{consentText(contact, attester, t)}</p>
      {addedBy && (
        <p>{t("appShell.contactAddedBy", { name: addedBy, date: addedOn })}</p>
      )}
      {editedBy && editedBy !== addedBy && (
        <p>{t("appShell.contactEditedBy", { name: editedBy })}</p>
      )}
    </div>
  );
}

/**
 * #292/D49: what time it is where this customer is. The area code is right for
 * nearly everyone, so the picker stays folded until somebody knows better.
 */
function DestinationClock({ contact }: { contact: ContactDetail }) {
  const t = useT();
  // The link above a conversation's reply box asks for this setting by name.
  const linkedHere = useSearchParams().get("edit") === "timezone";
  const [editing, setEditing] = useState(linkedHere);
  const update = useUpdateContact(contact.id);

  useEffect(() => {
    if (!linkedHere) return;
    const picker = document.querySelector<HTMLElement>("#contact-timezone");
    picker?.scrollIntoView({ block: "center" });
    picker?.focus({ preventScroll: true });
  }, [linkedHere]);

  const reading = new Intl.DateTimeFormat(t.locale, {
    hour: "numeric",
    minute: "2-digit",
    timeZone: contact.timezone_resolved,
  }).format(new Date());

  const provenance =
    contact.timezone_source === "contact"
      ? t("appShell.contactClockSetByCrew")
      : (contact.timezone_source === "area_code"
        ? t("appShell.contactClockFromAreaCode")
        : t("appShell.contactClockUnknown"));

  function save(next: string | null) {
    update.mutate({ timezone: next }, {
      onSuccess: () => {
        setEditing(false);
        toast.success(
          next
            ? t("appShell.contactTimezoneUpdated")
            : t("appShell.contactTimezoneReset"),
        );
      },
      onError: (cause) =>
        toast.error(
          cause instanceof ApiError
            ? cause.message
            : t("appShell.contactTimezoneSaveFailed"),
        ),
    });
  }

  return (
    <div className="space-y-1.5">
      <Label htmlFor={editing ? "contact-timezone" : undefined}>
        {t("appShell.contactTheirTime")}
      </Label>
      <div className="flex items-center gap-2 text-sm">
        <span className="tabular-nums">{reading}</span>
        <span className="text-muted-foreground">{provenance}</span>
        <Button
          variant="link"
          size="sm"
          className="ml-auto h-auto p-0"
          onClick={() => setEditing(!editing)}
        >
          {editing ? t("common.cancel") : t("appShell.contactClockChange")}
        </Button>
      </div>
      {editing && (
        <>
          <TimezoneSelect
            id="contact-timezone"
            value={contact.timezone_resolved}
            onChange={save}
            disabled={update.isPending}
          />
          {contact.timezone && (
            <Button
              variant="link"
              size="sm"
              className="h-auto p-0"
              disabled={update.isPending}
              onClick={() => save(null)}
            >
              {t("appShell.contactUseAreaCode")}
            </Button>
          )}
        </>
      )}
    </div>
  );
}

function ContactBody({ contact }: { contact: ContactDetail }) {
  const t = useT();
  const router = useRouter();
  const revoke = useRevokeOptOut();

  // #82: the Message button is contextual — if this contact already has a
  // conversation, open it directly instead of the compose screen. (Compose
  // reuses the same thread on send, so the compose fallback is safe while this
  // loads or when there's no thread yet.)
  const conversations = useConversations({ q: contact.phone_e164 });
  const existingConversation = flattenPages(conversations.data)
    .find((row) => row.contact_id === contact.id && !row.is_spam) ?? null;
  const callPhone = existingConversation?.contact_phone_e164 ?? contact.phone_e164;

  // #740: the page's tab lives in the URL, so a link can open one. A desktop
  // shows the details beside every tab; a phone shows one tab at a time.
  const searchParams = useSearchParams();
  const tab = parseContactTab(searchParams.get("tab"));
  function selectTab(next: ContactTab) {
    updateSearch((params) => {
      if (next === "details") params.delete("tab");
      else params.set("tab", next);
    });
  }
  const paneLabel: Record<ContactPane, string> = {
    activity: t("appShell.contactTabActivity"),
    conversations: t("appShell.contactTabConversations"),
    calls: t("appShell.contactTabCalls"),
    tasks: t("appShell.contactTabTasks"),
    files: t("appShell.contactTabFiles"),
  };
  const phoneTab = phoneTabOf(tab);
  const phoneTabs: { value: PhoneTab; label: string }[] = [
    { value: "details", label: t("appShell.contactTabDetails") },
    { value: "activity", label: paneLabel.activity },
    { value: "files", label: paneLabel.files },
  ];

  // #740: fields nobody has filled in sit behind "Add details". Decided when
  // the page opens, so clearing a field you are typing in does not make it
  // vanish under your cursor.
  const initiallyEmptyRef = useRef<DetailField[] | null>(null);
  initiallyEmptyRef.current ??= emptyDetailFields(contact);
  const initiallyEmpty = initiallyEmptyRef.current;
  const [addingDetails, setAddingDetails] = useState(false);
  const emptyNow = emptyDetailFields(contact);
  const hidden = (field: DetailField) =>
    !addingDetails &&
    initiallyEmpty.includes(field) &&
    emptyNow.includes(field);
  const blockedNumber = useBlockedNumber(contact.phone_e164);
  const { actions: menuActions, dialogs: menuDialogs } = useContactActions({
    contact,
    onDeleted: () => router.push("/contacts"),
  });

  const named = Boolean(contact.name?.trim());
  return (
    // #740: who they are on the left, what happened on the right. On a phone
    // the two columns are one: the header, then a control that picks Details,
    // Activity or Files.
    <div className="space-y-6 lg:grid lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:items-start lg:gap-8 lg:space-y-0">
      <div className="min-w-0 space-y-6">
        {/* #695: only when a record was folded into this one. */}
        <MergedFrom contact={contact} />
        <RecordHeader
          title={
            // The name leads, as in every list and on the phones; a contact
            // with no name is titled by its number.
            <div className="flex flex-wrap items-center gap-2">
              {named ? (
                <p className="text-xl font-medium">{contactDisplayName(contact, t)}</p>
              ) : (
                <CopyablePhoneNumber number={contact.phone_e164} className="text-xl font-medium tabular-nums" />
              )}
              {contact.opted_out && (
                <Badge
                  variant="outline"
                  className="border-destructive text-foreground"
                >
                  {t("appShell.contactOptedOutBadge")}
                </Badge>
              )}
              {blockedNumber.blocked && (
                <Badge variant="outline">
                  {t("blockedNumbers.blockedBadge")}
                </Badge>
              )}
            </div>
          }
          meta={
            named ? (
              <CopyablePhoneNumber number={contact.phone_e164} className="text-sm text-app-muted tabular-nums" />
            ) : undefined
          }
          actions={
            <>
              {/* #73/#82: message this contact. Contextual — if a conversation already
                exists, open it; otherwise start one via the compose flow (which
                prefills the recipient from ?contact=). Opted-out contacts are gated
                honestly by the composer's own opt-out banner. */}
              <CallButton
                conversationId={existingConversation?.id}
                contactId={existingConversation ? undefined : contact.id}
                contactName={
                  contact.name?.trim() || formatPhone(contact.phone_e164)
                }
                label={t("shell.call")}
                variant="outline"
                disabled={callPhone === contact.phone_e164 && contact.opted_out}
              />
              <NewTaskButton
                context={{
                  contactId: contact.id,
                  conversationId: existingConversation?.id,
                  address: contact.address,
                  contactName:
                    contact.name?.trim() || formatPhone(contact.phone_e164),
                }}
              />
              {!contact.opted_out && (
                <QuoteCustomerButton
                  contactId={contact.id}
                  customerName={contact.name?.trim() || formatPhone(contact.phone_e164)}
                />
              )}
              <Button asChild>
                <Link
                  href={
                    existingConversation
                      ? `/inbox/${existingConversation.id}`
                      : `/inbox/new?contact=${contact.id}`
                  }
                >
                  <SquarePen strokeWidth={1.75} />
                  {existingConversation
                    ? t("appShell.contactOpenConversation")
                    : t("appShell.contactMessage")}
                </Link>
              </Button>
              <RecordOverflowMenu
                actions={menuActions}
                label={t("recordMenu.moreActionsFor", {
                  name: contact.name?.trim() || formatPhone(contact.phone_e164),
                })}
              />
            </>
          }
        />

        {contact.opted_out && (
          <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3">
            <p className="text-sm">{t("appShell.contactOptedOutNotice")}</p>
            {/* Which kind of opt-out decides whether there is anything to press.
              A carrier block is a carrier block: undoing our record would not
              lift it, and the very next send would come back rejected anyway.
              #331 added a second source with the same consequence, so this
              asks the predicate rather than naming one. */}
            {isCarrierEnforcedOptOut(contact.opt_out_source) ? (
              <p className="mt-2 text-xs text-muted-foreground">
                {t("appShell.contactCarrierOptOut")}
              </p>
            ) : (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={revoke.isPending}
                  onClick={() =>
                    revoke.mutate(contact.id, {
                      onSuccess: () =>
                        toast.success(t("appShell.contactOptedBackIn")),
                      onError: (cause) =>
                        toast.error(
                          cause instanceof ApiError
                            ? cause.message
                            : t("appShell.contactOptInFailed"),
                        ),
                    })
                  }
                >
                  {revoke.isPending
                    ? t("appShell.contactWorking")
                    : t("appShell.contactMarkOptedIn")}
                </Button>
                <p className="text-xs text-muted-foreground">
                  {t("appShell.contactManualOptOutNote")}
                </p>
              </div>
            )}
          </div>
        )}

        <SegmentedControl
          className="lg:hidden"
          fill
          ariaLabel={t("appShell.contactTabsAria")}
          value={phoneTab}
          options={phoneTabs}
          onChange={(next) =>
            selectTab(
              next === "activity" && phoneTab === "activity" ? tab : next,
            )
          }
        />

        <div
          className={cn("space-y-6 lg:block", tab !== "details" && "hidden")}
        >
          <SettingsCard title={t("appShell.contactDetailsCard")}>
            <div className="space-y-5">
              <AutosaveField
                contactId={contact.id}
                field="name"
                id="contact-name"
                value={contact.name}
                label={t("appShell.contactName")}
                placeholder={t("appShell.contactNamePlaceholder")}
                maxLength={200}
              />
              {!hidden("business") && (
                <AutosaveField
                  contactId={contact.id}
                  field="business_name"
                  id="contact-business"
                  value={contact.business_name}
                  label={t("appShell.contactBusiness")}
                  placeholder={t("appShell.contactBusinessPlaceholder")}
                  maxLength={200}
                />
              )}
              <PhoneList contact={contact} canAdd={addingDetails} />
              {!hidden("address") && (
                <AutosaveField
                  contactId={contact.id}
                  field="address"
                  id="contact-address"
                  value={contact.address}
                  label={t("appShell.contactAddress")}
                  placeholder={t("appShell.contactAddressPlaceholder")}
                  maxLength={500}
                />
              )}
              <AddressList contact={contact} canAdd={addingDetails} />
              {!hidden("email") && (
                <AutosaveField
                  contactId={contact.id}
                  field="email"
                  id="contact-email"
                  type="email"
                  value={contact.email}
                  label={t("appShell.contactEmail")}
                  placeholder={t("appShell.contactEmailPlaceholder")}
                  maxLength={254}
                />
              )}
              {!hidden("notes") && (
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
              )}
              {!addingDetails && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setAddingDetails(true)}
                >
                  <Plus strokeWidth={1.75} />
                  {t("appShell.contactAddDetails")}
                </Button>
              )}
              {/* #291: nothing here until the workspace adds a field of its own. */}
              <ContactCustomFields contact={contact} />
              <ContactTags contact={contact} />
              <DestinationClock contact={contact} />
              <div className="space-y-1.5">
                <Label htmlFor="contact-language">
                  {t("appShell.contactLanguage")}
                </Label>
                <ContactLanguage id="contact-language" contact={contact} />
              </div>
              <RecordFacts contact={contact} />
            </div>
          </SettingsCard>
        </div>
      </div>

      {/* #714/#740: ONE activity timeline for the customer (texts, calls,
          edits, tags, merges, opt-outs, blocks, assignments, mentions,
          references), the same one a job, a thread and a call show, with the
          customer's conversations, calls, tasks and files each one tap away
          behind the same control. */}
      <div
        className={cn(
          "min-w-0 space-y-4 lg:block",
          tab === "details" && "hidden",
        )}
      >
        <SegmentedControl
          className="hidden lg:flex"
          ariaLabel={t("appShell.contactTabsAria")}
          value={paneOf(tab)}
          options={CONTACT_PANES.map((pane) => ({
            value: pane,
            label: paneLabel[pane],
          }))}
          onChange={selectTab}
        />
        {phoneTab === "activity" && (
          <SegmentedControl
            className="lg:hidden"
            fill
            size="sm"
            ariaLabel={t("appShell.contactTabActivity")}
            value={paneOf(tab)}
            options={PHONE_ACTIVITY_PANES.map((pane) => ({
              value: pane,
              label:
                pane === "activity"
                  ? t("appShell.contactTabTimeline")
                  : paneLabel[pane],
            }))}
            onChange={selectTab}
          />
        )}
        <ContactHistory
          contact={contact}
          pane={paneOf(tab)}
          conversationId={existingConversation?.id ?? null}
        />
      </div>

      {menuDialogs}
    </div>
  );
}

export default function ContactDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const t = useT();
  const { id } = use(params);
  const router = useRouter();
  const contact = useContact(id);
  const canDelete = useCanDeleteRecords();
  const notFound = contact.error instanceof ApiError && contact.error.code === "not_found";
  const erasure = useCustomerErasure(id, canDelete && notFound);
  const receipt = erasure.data && (erasure.data.state === "erasing" || (notFound && erasure.data.state === "erased"))
    ? erasure.data : null;
  const resolvedId = contact.data?.id;
  const redirecting = !contact.isError && resolvedId !== undefined && resolvedId !== id;
  useDocumentTitle(
    contact.data && !contact.isError && !redirecting ? contactDisplayName(contact.data) : null,
  );
  useEffect(() => {
    if (!redirecting || contact.isFetching) return;
    const { search, hash } = window.location;
    router.replace(`/contacts/${resolvedId}${search}${hash}`);
  }, [redirecting, resolvedId, contact.isFetching, router]);
  // The timeline's default (All) read, started beside the contact's own.
  useRecordActivity("contact", id, null);

  let contactBody;
  if (receipt) {
    contactBody = <CustomerErasureReceipt status={receipt} />;
  } else if (contact.isPending || redirecting) {
    contactBody = (
      <div className="space-y-4" aria-label={t("appShell.contactLoading")}>
        <Skeleton className="h-8 w-52" />
        <Skeleton className="h-64 w-full rounded-lg" />
      </div>
    );
  } else if (contact.isError) {
    contactBody = notFound ? (
        <p className="rounded-lg border bg-card px-4 py-6 text-sm text-muted-foreground">
          {t("appShell.contactNotFound")}
        </p>
    ) : <LoadError onRetry={() => void contact.refetch()} />;
  } else {
    contactBody = (
      <>
        <h1 className="sr-only">
          {contact.data.name ?? formatPhone(contact.data.phone_e164)}
        </h1>
        <ContactBody contact={contact.data} />
      </>
    );
  }

  return (
    <PageFrame className="space-y-6">
      <Link
        href="/contacts"
        className="inline-flex min-h-[44px] items-center gap-1 text-sm text-muted-foreground transition-colors duration-150 ease-out hover:text-foreground"
      >
        <ChevronLeft className="size-4" strokeWidth={1.75} aria-hidden />
        {t("appShell.contactsTitle")}
      </Link>

      {contactBody}
    </PageFrame>
  );
}

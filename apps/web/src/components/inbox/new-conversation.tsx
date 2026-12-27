"use client";

import { SimpleSelect } from "@/components/ui/simple-select";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { pendingIdentificationSuffix, sameClock } from "@loonext/shared";
import { ArrowLeft, Clock, FileText, Paperclip, Send, X } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { DropOverlay, useFileDrop } from "@/components/attachments/use-file-drop";
import { AttachmentChips, fileToBase64, MediaErrors, MergeFieldPreview, SegmentMeterLabel, useAutoGrow, useMmsAdmission } from '@/components/thread/composer';
import type { DraftAttachment } from '@/components/thread/composer';
import { QuietHoursConfirm, SendLaterDialog, SendLaterMenuItems } from "@/components/thread/send-later-menu";
import { TemplatePicker } from "@/components/thread/template-picker";
import { ContactSigns } from "@/components/blocked/contact-signs";
import { Button } from "@/components/ui/button";
import { CopyablePhoneNumber } from "@/components/ui/copyable-phone-number";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/i18n/provider";
import { useCompany } from "@/lib/api/companies";
import { useMe } from "@/lib/api/me";
import { useActiveCompany } from "@/lib/company/provider";
import {
  clearDraft,
  flushDraftOnExit,
  loadDraft,
  NEW_CONVERSATION_DRAFT,
  saveDraft,
} from "@/lib/messaging/composer-drafts";
import { useStartConversation } from '@/lib/api/compose';
import type { ComposeInput } from '@/lib/api/compose';
import { attachmentSignature, idempotencyKeyFor } from '@/lib/api/idempotency';
import type { FailedAttempt } from '@/lib/api/idempotency';
import { useContact, useContacts } from "@/lib/api/contacts";
import { ApiError } from "@/lib/api/error";
import type { OutboundMedia } from "@/lib/api/messages";
import { scheduledQuietHour } from "@/lib/api/scheduled-messages";
import type { QuietHoursConfirmation } from "@/lib/api/scheduled-messages";
import { flattenPages } from "@/lib/api/pagination";
import type { Contact, ContactDetail } from "@/lib/api/types";
import { useUsage } from "@/lib/api/usage";
import { isFilePaste } from "@/lib/attachments/clipboard";
import { MMS_ACCEPT, MMS_MAX_MEDIA_ITEMS } from "@/lib/attachments/mms";
import { contactDisplayName, formatPhone } from "@/lib/format/phone";
import { formatTimestamp } from "@/lib/format/time";
import { inboxHref } from "@/lib/inbox/thread-href";
import { cn } from "@/lib/utils";
import { uuidOrNull } from "@/lib/uuid";

import {
  destinationCountry,
  selectComposerBanner,
  usSendApproved,
  usSuspended,
  usTextingOff,
} from "@/components/thread/composer-banner";
import { ComposerBannerCard } from "@/components/thread/composer-banners";
import {
  composeDestinationClock,
  destinationLocalClock,
  destinationLocalTimeLabel,
  formatNanpAsYouType,
  looksLikePhoneInput,
  normalizeNanpInput,
} from "./e164";
import {
  clampActiveIndex,
  nextRecipientIndex,
  recipientOptionId,
} from "./recipient-combobox";

type Recipient =
  | { kind: "contact"; contact: Contact }
  | { kind: "number"; e164: string };

/**
 * /inbox/new — the G5 outbound-first compose flow: contact search + raw
 * number, saved-reply template picker, MMS file
 * attachments (#189), segment meter, quiet-hours dialog driven by the API's
 * `quiet_hours_confirmation_required` code (409; matched structurally, never
 * by message text). Consent is attested implicitly server-side now (the visible
 * checkbox was removed).
 */
export function NewConversation() {
  const t = useT();
  const router = useRouter();
  const searchParams = useSearchParams();
  const listQuery = searchParams.toString();
  const backHref = inboxHref({ listQuery });
  const company = useCompany();
  // #274: the signed-in member, for {my_name} in the preview.
  const meQuery = useMe();
  const usage = useUsage();
  const start = useStartConversation();
  // Re-entrancy guard: submit() awaits an async media read before start.mutate,
  // so start.isPending doesn't cover that window — a double-click would create
  // two conversations + bill two SMS. This ref blocks the second entry.
  const submittingRef = useRef(false);
  /**
   * The last attempt that FAILED, with the Idempotency-Key it used. Retrying the
   * same recipient + text reuses that key, so a response that was merely lost
   * cannot send this customer their first-ever text from us twice (and bill
   * twice). Any edit to the recipient, body or attachments mints a new key.
   */
  const lastFailedComposeRef = useRef<FailedAttempt | null>(null);

  // --- Recipient -------------------------------------------------------------
  const [recipient, setRecipient] = useState<Recipient | null>(null);
  const [selectedNumber, setSelectedNumber] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  // #63 combobox active option (-1 = none): Arrow keys move it, Enter picks
  // it, aria-activedescendant announces it. Reset on typing / select / close.
  const [activeIndex, setActiveIndex] = useState(-1);
  const isPhone = looksLikePhoneInput(input);
  // A typed number is searched SERVER-side on its digits. Asking for every
  // contact and matching in the browser only ever looked at the first page, so
  // a workspace with more contacts than that could not find one by number.
  const typedDigits = isPhone ? formatNanpAsYouType(input).replaceAll(/\D/g, "") : "";
  const contacts = useContacts(isPhone ? typedDigits : input.trim());
  const contactRows = useMemo(() => {
    const rows = flattenPages(contacts.data).filter((c) => c.deleted_at === null);
    if (!isPhone) return rows.slice(0, 6);
    return rows
      .filter((c) => c.phone_e164.replaceAll(/\D/g, "").includes(typedDigits))
      .slice(0, 6);
  }, [contacts.data, isPhone, typedDigits]);

  // ?contact={id} prefill (search results, contact pages) — resolved by the
  // PrefillContact child so the hook only mounts with a real id.
  const prefillId = uuidOrNull(searchParams.get("contact"));
  const prefillNumber = searchParams.get("number");
  const prefillContactApplied = useRef(false);

  // #459 ?to={number}: the dialer's Message action, and the one prefill that
  // does NOT resolve to a contact — the whole point of dialing a stranger is
  // that we have never met them. Applied once: re-running on every render
  // would fight the person the moment they cleared the field to pick somebody
  // else.
  const prefillTo = searchParams.get("to");
  const prefillToApplied = useRef(false);
  useEffect(() => {
    if (!prefillTo || prefillToApplied.current) return;
    prefillToApplied.current = true;
    const e164 = normalizeNanpInput(prefillTo);
    // A number we cannot normalize goes into the field rather than being
    // silently dropped: the person still sees what they dialed and can fix it.
    if (e164) setRecipient({ kind: "number", e164 });
    else setInput(prefillTo);
  }, [prefillTo]);

  const typedE164 = isPhone ? normalizeNanpInput(input) : null;
  const unsupportedNumber = isPhone && !typedE164 &&
    (typedDigits.length >= 10 || /^\+(?!1)\d/.test(input.trim()));

  // #63 — combobox geometry: the listbox is the contact matches followed by
  // the optional "Text <number>" row; `active` clamps a stale index when the
  // result set shrinks under the caret.
  const listboxId = "compose-to-results";
  const optionCount = contactRows.length + (typedE164 ? 1 : 0);
  const listOpen = searchOpen && input.trim() !== "" && (!unsupportedNumber || contactRows.length > 0);
  const active = clampActiveIndex(activeIndex, optionCount);

  // --- Draft -----------------------------------------------------------------
  // Restored the way the phone apps restore theirs: a message you started and
  // navigated away from is still here when you come back.
  const [body, setBody] = useState(() => loadDraft(NEW_CONVERSATION_DRAFT));
  const bodyRef = useRef(body);
  bodyRef.current = body;
  const [pickerOpen, setPickerOpen] = useState(false);
  const [quietHours, setQuietHours] = useState<{
    localTime: string | null;
  } | null>(null);
  const [pickTimeOpen, setPickTimeOpen] = useState(false);
  const [quietSchedule, setQuietSchedule] = useState<QuietHoursConfirmation | null>(null);
  const textareaRef = useAutoGrow(body);

  // --- Attachments (§7 outbound MMS, #189: ≤3 deliverable files ≤1 MB each) --
  const [attachments, setAttachments] = useState<DraftAttachment[]>([]);
  // #189 inline rejection copy from the LAST admission attempt.
  const [mediaErrors, setMediaErrors] = useState<string[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  // Object URLs are revoked when a chip is removed or the composer unmounts —
  // a successful send navigates away (unmount), which frees the previews.
  const attachmentsRef = useRef(attachments);
  attachmentsRef.current = attachments;
  useEffect(
    () => () => {
      for (const a of attachmentsRef.current) {
        if (a.previewUrl !== null) URL.revokeObjectURL(a.previewUrl);
      }
    },
    [],
  );

  const removeAttachment = (id: string) => {
    const found = attachmentsRef.current.find((attachment) => attachment.id === id);
    if (found?.previewUrl) URL.revokeObjectURL(found.previewUrl);
    const next = attachmentsRef.current.filter((attachment) => attachment.id !== id);
    attachmentsRef.current = next;
    setAttachments(next);
  };

  const mediaAdmission = useMmsAdmission(attachmentsRef, setAttachments, setMediaErrors, t);
  const drop = useFileDrop(mediaAdmission.admit);

  // Insert a saved reply's body into the draft (one space if the draft doesn't
  // already end in one), then refocus the field. Merge tokens resolve
  // server-side at send, so the raw body is inserted as-is.
  /**
   * #475: which saved reply is in the box, and what it said when it arrived.
   * A first message to a new customer is one of the likeliest templated sends
   * there is, so this path records too.
   */
  const templateUse = useRef<{ id: string; body: string } | null>(null);

  const insertTemplate = (templateBody: string, templateId: string) => {
    setBody((current) => {
      const sep = current.length === 0 || current.endsWith(" ") ? "" : " ";
      const next = `${current}${sep}${templateBody}`;
      templateUse.current = { id: templateId, body: next };
      return next;
    });
    requestAnimationFrame(() => textareaRef.current?.focus());
  };

  // --- Sending number ----------------------------------------------------------
  const activeNumbers = (company.data?.numbers ?? []).filter(
    (n) => n.status === "active" && n.number_e164 !== null,
  );
  const [numberId, setNumberId] = useState<string | null>(null);
  useEffect(() => {
    if (numberId === null && activeNumbers.length > 0) {
      setNumberId(activeNumbers[0].id);
    }
  }, [activeNumbers, numberId]);

  // One write per idle moment rather than one per keystroke.
  useEffect(() => {
    const timer = setTimeout(() => saveDraft(NEW_CONVERSATION_DRAFT, body), 400);
    return () => clearTimeout(timer);
  }, [body]);
  useEffect(() => flushDraftOnExit(() => ({
    conversationId: NEW_CONVERSATION_DRAFT,
    text: bodyRef.current,
    mentions: [],
  })), []);

  // --- Gates preview (the API enforces independently) --------------------------
  const destinationE164 =
    recipient?.kind === "contact"
      ? selectedNumber ?? recipient.contact.phone_e164
      : (recipient?.kind === "number"
        ? recipient.e164
        : typedE164);
  /**
   * #393: the signature this particular send will carry, or null.
   *
   * Two conditions, and the recipient half is why the API exposes
   * `first_identification_sent_at`: the signature lands once per contact, so a
   * contact who has already had one gets a plain message. A raw number is
   * always a first — either the contact does not exist yet, or it exists having
   * only ever texted US, and either way it has never been signed to.
   *
   * Getting this wrong in the optimistic direction would mean a meter promising
   * one part while the send bills two, which is the whole reason the suffix is
   * server-derived rather than composed here.
   */
  /**
   * #225: the recipient's local clock, recomputed as the destination changes.
   * Deliberately not on a timer — a composer that re-rendered every minute to
   * advance a clock nobody is watching is churn, and the hour only matters at
   * the moment of sending, which the server checks again anyway.
   */
  const localClock = useMemo(
    () => (destinationE164 ? destinationLocalClock(destinationE164, undefined, t.locale) : null),
    [destinationE164, t.locale],
  );
  const sendLaterClock = destinationE164
    ? composeDestinationClock(destinationE164, recipient?.kind === "contact" ? recipient.contact.timezone : null)
    : null;
  const pendingSignature = pendingIdentificationSuffix(
    company.data?.first_message_identification_suffix,
    recipient?.kind === "contact"
      ? recipient.contact.first_identification_sent_at
      : null,
  );
  // Known opt-out state for a picked contact (raw numbers stay unknown until
  // the API answers recipient_opted_out).
  const [contactOptedOut, setContactOptedOut] = useState(false);
  useEffect(() => {
    if (recipient?.kind !== "contact") setContactOptedOut(false);
  }, [recipient]);
  const { role } = useActiveCompany();
  const banner =
    company.data && destinationE164
      ? selectComposerBanner({
          contactOptedOut,
          // #363: a new conversation has no number chosen yet, so there is no
          // per-number level to read. The API refuses a send this member may
          // not make, and the thread composer is where the explanation lands.
          viewerLevel: "text",
          // #315: composing a NEW conversation IS a send, so an observer
          // cannot start one at all. The banner names the role rather than the
          // number, because no number is chosen yet and the role is the fact
          // that would still be true once one was.
          viewerReadOnly: role === "read_only",
          // This screen never learns WHICH opt-out it is (it holds a boolean
          // the API set on a recipient_opted_out refusal), so it takes the
          // carrier-block wording: that is the case a customer-sent STOP
          // produces, and the one the reader most needs to see.
          contactOptOutSource: contactOptedOut ? "stop_keyword" : null,
          subscriptionStatus: company.data.subscription_status,
          destinationCountry: destinationCountry(destinationE164),
          usApproved: usSendApproved(company.data),
          usTextingOff: usTextingOff(company.data),
          usSuspended: usSuspended(company.data),
          usage: usage.data ?? null,
          // A brand-new conversation has no history to have asked in.
          optOutHint: false,
        })
      : null;

  const canSend =
    !start.isPending &&
    !mediaAdmission.pending &&
    destinationE164 !== null &&
    destinationE164 !== undefined &&
    body.trim() !== "" &&
    numberId !== null &&
    banner === null;

  const submit = async (quietConfirmed: boolean, sendAt?: string) => {
    if (!destinationE164 || numberId === null || mediaAdmission.pending) return;
    if (submittingRef.current) return; // one send in flight at a time
    submittingRef.current = true;
    // Read the staged files into base64 up front. Attachments are never
    // cleared here, so they survive a quiet-hours 409 — the dialog's re-submit
    // (submit(true)) carries the same media.
    let media: OutboundMedia[] | undefined;
    try {
      if (attachments.length > 0) {
        media = await Promise.all(
          attachments.map(async (a) => ({
            content_type: a.contentType,
            base64: await fileToBase64(a.file),
          })),
        );
      }
    } catch {
      submittingRef.current = false;
      toast.error(t("inbox.composeFileReadFailed"));
      return;
    }
    // Same rule as the thread composer: retrying identical content reuses the
    // key, so a lost response can't double-send. The quiet-hours re-entry
    // changes nothing here — that rejection means nothing was sent.
    const signature = [
      destinationE164,
      numberId,
      body,
      attachmentSignature(attachments),
      sendAt ?? "",
    ].join(" ");
    const idempotencyKey = idempotencyKeyFor(
      lastFailedComposeRef.current,
      signature,
    );

    const inputBody: ComposeInput = {
      ...(recipient?.kind === "contact"
        ? { contact_id: recipient.contact.id, ...(selectedNumber ? { contact_phone_e164: selectedNumber } : {}) }
        : { phone_e164: destinationE164 }),
      phone_number_id: numberId,
      body,
      ...(quietConfirmed ? { quiet_hours_confirmed: true } : {}),
      ...(media ? { media } : {}),
      ...(sendAt ? { send_at: sendAt } : {}),
      // #475/#274: compared once at send rather than watched per keystroke —
      // the question is whether this went out different from the template.
      ...(templateUse.current === null
        ? {}
        : {
            template_id: templateUse.current.id,
            template_edited: templateUse.current.body.trim() !== body.trim(),
          }),
      idempotencyKey,
    };
    start.mutate(inputBody, {
      onSuccess: ({ conversation }) => {
        lastFailedComposeRef.current = null;
        bodyRef.current = "";
        setBody("");
        clearDraft(NEW_CONVERSATION_DRAFT);
        if (sendAt) {
          toast.success(t("thread.scheduledFor", { when: formatTimestamp(sendAt, { style: "long", t }) }));
        }
        router.push(inboxHref({ conversationId: conversation.id, listQuery }));
      },
      onError: (error) => {
        lastFailedComposeRef.current = { signature, key: idempotencyKey };
        // Clear the guard so the quiet-hours dialog's submit(true) re-entry and
        // ordinary retries can proceed. (Success navigates away — no reset.)
        submittingRef.current = false;
        if (
          error instanceof ApiError &&
          error.code === "quiet_hours_confirmation_required"
        ) {
          if (sendAt) {
            setQuietSchedule({ sendAt, localHour: scheduledQuietHour(error) });
            return;
          }
          setQuietHours({
            localTime: destinationLocalTimeLabel(destinationE164, undefined, t.locale),
          });
          return;
        }
        toast.error(
          error instanceof ApiError
            ? error.message
            : t(sendAt ? "thread.scheduleFailed" : "inbox.composeSendFailed"),
        );
      },
    });
  };

  const selectContact = (contact: Contact, number: string | null = null) => {
    setRecipient({ kind: "contact", contact });
    setSelectedNumber(number);
    setInput("");
    setSearchOpen(false);
    setActiveIndex(-1);
  };

  const confirmTypedNumber = () => {
    if (typedE164) {
      setRecipient({ kind: "number", e164: typedE164 });
      setInput("");
      setSearchOpen(false);
      setActiveIndex(-1);
    }
  };

  /** #63: pick the option the active index points at (contacts, then number). */
  const selectOption = (index: number) => {
    if (index < contactRows.length) selectContact(contactRows[index]);
    else confirmTypedNumber();
  };

  return (
    <div className="relative flex h-full min-h-0 flex-col" {...drop.handlers}>
      {/* D28: dropped photos land anywhere on the panel (validated by admitFiles). */}
      <DropOverlay active={drop.active} />
      <header className="flex items-center gap-2 border-b border-border px-2 py-2 md:px-4">
        <Button
          asChild
          variant="ghost"
          size="icon-sm"
          className="md:hidden"
          aria-label={t("inbox.composeBackAria")}
        >
          <Link href={backHref}>
            <ArrowLeft className="size-4" strokeWidth={1.75} />
          </Link>
        </Button>
        <h1 className="flex-1 text-sm font-semibold text-foreground">
          {t("inbox.newTextAction")}
        </h1>
        <Button
          asChild
          variant="ghost"
          size="icon-sm"
          className="hidden md:inline-flex"
          aria-label={t("common.close")}
        >
          <Link href={backHref}>
            <X className="size-4" strokeWidth={1.75} />
          </Link>
        </Button>
      </header>

      <div className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-5 overflow-y-auto p-4 md:p-6">
        {prefillId && recipient === null && !prefillContactApplied.current && (
          <PrefillContact contactId={prefillId} onLoaded={(contact) => {
            prefillContactApplied.current = true;
            selectContact(contact, prefillNumber);
          }}
          />
        )}

        {/* Recipient */}
        <div className="space-y-1.5">
          <Label htmlFor="compose-to">{t("inbox.composeToLabel")}</Label>
          {recipient ? (
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-2 rounded-full bg-secondary px-3 py-1.5 text-sm">
                <span className="font-medium">
                  {recipient.kind === "contact"
                    ? contactDisplayName(recipient.contact)
                    : formatPhone(recipient.e164)}
                </span>
                {recipient.kind === "contact" && recipient.contact.name?.trim() && (
                  <OnlyNumber contact={recipient.contact} />
                )}
                {/* Opted out is a sentence over Send, so only the other sign is needed here. */}
                <ContactSigns
                  contact={{
                    phone_e164: recipient.kind === "contact" ? recipient.contact.phone_e164 : recipient.e164,
                  }}
                />
                <button
                  type="button"
                  onClick={() => setRecipient(null)}
                  aria-label={t("inbox.composeChangeRecipientAria")}
                  className="rounded-full p-0.5 hover:bg-background"
                >
                  <X className="size-3.5" strokeWidth={1.75} />
                </button>
              </span>
            </div>
          ) : (
            <div
              className="relative"
              // Dismiss the listbox when focus leaves the combobox entirely
              // (Tab away / click elsewhere). Clicking an option focuses that
              // option button — still inside this container — so selection's
              // onClick fires before any close.
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget)) {
                  setSearchOpen(false);
                }
              }}
            >
              <Input
                id="compose-to"
                value={input}
                autoComplete="off"
                placeholder={t("inbox.composeToPlaceholder")}
                role="combobox"
                aria-expanded={listOpen}
                aria-controls={listOpen ? listboxId : undefined}
                aria-autocomplete="list"
                aria-activedescendant={
                  listOpen && active >= 0
                    ? recipientOptionId(listboxId, active)
                    : undefined
                }
                onChange={(event) => {
                  setInput(event.target.value);
                  setSearchOpen(true);
                  // Typing changes the result set — nothing is active until
                  // the arrows say so (Enter keeps its typed-number fallback).
                  setActiveIndex(-1);
                }}
                onFocus={() => setSearchOpen(true)}
                onBlur={() => {
                  if (typedE164) setInput(formatPhone(typedE164));
                }}
                onKeyDown={(event) => {
                  // #63 WAI-ARIA combobox keyboard contract: ArrowUp/Down
                  // move the active option (opening the list if needed),
                  // Enter picks it, Escape closes. Plain typing — and
                  // Home/End, which belong to the textbox caret in an
                  // editable combobox — falls through.
                  const next = nextRecipientIndex(
                    event.key,
                    active,
                    optionCount,
                  );
                  if (next !== null) {
                    event.preventDefault();
                    setSearchOpen(true);
                    setActiveIndex(next);
                    return;
                  }
                  if (event.key === "Enter") {
                    event.preventDefault();
                    if (listOpen && active >= 0) {
                      selectOption(active);
                      return;
                    }
                    // No active option: the pre-#63 fallbacks — a complete
                    // typed number confirms; a single match selects itself.
                    if (typedE164) confirmTypedNumber();
                    else if (contactRows.length === 1)
                      {selectContact(contactRows[0]);}
                  }
                  if (event.key === "Escape") {
                    setSearchOpen(false);
                    setActiveIndex(-1);
                  }
                }}
                aria-label={t("inbox.composeToAria")}
                aria-describedby={unsupportedNumber ? "compose-to-destination" : undefined}
              />
              {unsupportedNumber && (
                <p id="compose-to-destination" role="status" className="mt-1 text-sm text-muted-foreground">
                  {t("apiRefusals.outboundDestination")}
                </p>
              )}
              {listOpen && (
                <div
                  id={listboxId}
                  role="listbox"
                  aria-label={t("inbox.composeMatchesAria")}
                  className="absolute inset-x-0 top-full z-20 mt-1 overflow-hidden rounded-md border border-border bg-popover"
                >
                  {contactRows.map((contact, index) => (
                    <div key={contact.id} className="group/phone flex items-center">
                      <button
                        type="button"
                        id={recipientOptionId(listboxId, index)}
                        role="option"
                        aria-selected={index === active}
                        tabIndex={-1}
                        onClick={() => selectContact(contact)}
                        onMouseMove={() => setActiveIndex(index)}
                        className={cn(
                          "flex min-w-0 flex-1 items-center gap-2 px-3 py-2 text-left text-sm transition-colors duration-150 ease-out hover:bg-app-hover",
                          index === active && "bg-secondary/60",
                        )}
                      >
                        <span className="truncate font-medium">
                          {contactDisplayName(contact)}
                        </span>
                        <ContactSigns contact={contact} />
                        {contact.name?.trim() && (
                          <span className="ml-auto shrink-0 text-xs tabular-nums text-muted-foreground">
                            {formatPhone(contact.phone_e164)}
                          </span>
                        )}
                      </button>
                      <CopyablePhoneNumber number={contact.phone_e164} iconOnly inRow className="p-2" />
                    </div>
                  ))}
                  {typedE164 && (
                    <button
                      type="button"
                      id={recipientOptionId(listboxId, contactRows.length)}
                      role="option"
                      aria-selected={contactRows.length === active}
                      tabIndex={-1}
                      onClick={confirmTypedNumber}
                      onMouseMove={() => setActiveIndex(contactRows.length)}
                      className={cn(
                        "flex w-full items-center gap-2 px-3 py-2 text-left text-sm font-medium text-primary transition-colors duration-150 ease-out hover:bg-app-hover",
                        contactRows.length === active && "bg-secondary/60",
                      )}
                    >
                      {t("inbox.composeTextNumber", {
                        number: formatPhone(typedE164),
                      })}
                    </button>
                  )}
                  {contactRows.length === 0 && !typedE164 && (
                    <p
                      role="presentation"
                      className="px-3 py-2 text-sm text-muted-foreground"
                    >
                      {isPhone
                        ? t("inbox.composeKeepTyping")
                        : (contacts.isPending && input.trim().length > 0
                          ? t("inbox.composeSearching")
                          : t("inbox.composeNoContacts"))}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
          {recipient?.kind === "contact" && (
            <ContactNumberChoice contactId={recipient.contact.id} selected={selectedNumber}
              onNumberChange={setSelectedNumber} onOptOutChange={setContactOptedOut} />
          )}
        </div>

        {/* From number (Pro companies can hold two). */}
        {activeNumbers.length > 1 && (
          <div className="space-y-1.5">
            <Label htmlFor="compose-from">{t("inbox.composeFromLabel")}</Label>
            <SimpleSelect
              id="compose-from"
              value={numberId ?? ""}
              onValueChange={(value) => setNumberId(value)}
              placeholder={t("inbox.composeChooseNumber")}
              copyButton={false}
              options={activeNumbers.map((number) => ({
                value: number.id,
                label: formatPhone(number.number_e164!),
                copyValue: number.number_e164,
              }))}
            />
          </div>
        )}
        {company.isPending && <Skeleton className="h-9 w-full" />}
        {company.isSuccess && activeNumbers.length === 0 && (
          <p className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
            {t("inbox.composeNumberProvisioning")}
          </p>
        )}

        {/* Message */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="compose-body">{t("inbox.composeMessageLabel")}</Label>
            <div className="flex items-center gap-1">
              {/* Attach up to 3 files (§7 outbound MMS, #189) — the shared
                  admitFiles enforces count/type/size; this is the entry point. */}
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={attachments.length >= MMS_MAX_MEDIA_ITEMS}
                aria-label={t("inbox.composeAttachAria")}
                className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-45"
              >
                <Paperclip className="size-3.5" strokeWidth={1.75} aria-hidden />
                {t("inbox.composeAttach")}
              </button>
              {/* Saved-reply (template) picker — same one as the in-thread
                  composer; also opens on "/" in an empty draft. */}
              <TemplatePicker
                open={pickerOpen}
                onOpenChange={setPickerOpen}
                onInsert={insertTemplate}
              >
                <button
                  type="button"
                  onClick={() => setPickerOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <FileText className="size-3.5" strokeWidth={1.75} aria-hidden />
                  {t("inbox.composeSavedReply")}
                </button>
              </TemplatePicker>
            </div>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept={MMS_ACCEPT}
            multiple
            hidden
            onChange={(event) => {
              if (event.target.files) mediaAdmission.admit(event.target.files);
              event.target.value = "";
            }}
          />
          <MediaErrors errors={mediaErrors} />
          <AttachmentChips attachments={attachments} onRemove={removeAttachment} resizing={mediaAdmission.resizing} />
          <textarea
            id="compose-body"
            ref={textareaRef}
            value={body}
            onChange={(event) => setBody(event.target.value)}
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                event.preventDefault();
                if (canSend) void submit(false);
              }
              // "/" in an empty draft opens the saved-reply picker (G5).
              if (event.key === "/" && body === "") {
                event.preventDefault();
                setPickerOpen(true);
              }
            }}
            onPaste={(event) => {
              // A genuine file paste (screenshot, copied image) stages the photo;
              // a rich-text/Office copy keeps its normal text paste (finding #10).
              if (!isFilePaste(event.clipboardData)) return;
              event.preventDefault();
              mediaAdmission.admit(event.clipboardData.files);
            }}
            rows={3}
            placeholder={t("inbox.composeBodyPlaceholder")}
            className="min-h-20 w-full resize-none rounded-md border border-input bg-transparent px-3 py-2 text-[16px] leading-6 outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring md:text-[15px]"
          />
          <div className="flex items-start justify-between gap-2">
            {/* #56: a new conversation can't open attachment-only — POST
                /v1/conversations requires words (unlike in-thread sends).
                Name the reason instead of leaving Send silently dead. */}
            {attachments.length > 0 && body.trim() === "" ? (
              <p className="text-xs text-muted-foreground">
                {t("inbox.composeNeedsWords")}
              </p>
            ) : (
              <span aria-hidden />
            )}
            {/* #415: the same values the preview below substitutes with — the
                meter and the preview must measure one string. #393 adds the
                signature to that string for the same reason. */}
            <SegmentMeterLabel
              text={body}
              hasMedia={attachments.length > 0}
              contactName={
                recipient?.kind === "contact" ? recipient.contact.name : null
              }
              businessName={company.data?.name}
              identificationSuffix={pendingSignature}
            />
          </div>
          <MergeFieldPreview
            text={body}
            contactName={
              recipient?.kind === "contact" ? recipient.contact.name : null
            }
            businessName={company.data?.name}
            // #274: a brand-new conversation has no visit booked yet, so those
            // two tokens genuinely have nothing to resolve to — the note the
            // preview shows is still the honest thing to say.
            contactAddress={
              recipient?.kind === "contact" ? recipient.contact.address : null
            }
            senderName={meQuery.data?.display_name}
            ourNumber={
              activeNumbers.find((n) => n.id === numberId)?.number_e164 ?? null
            }
            identificationSuffix={pendingSignature}
          />
          {/* #225: what o'clock it is for THEM, before the send rather than in
              the dialog that refuses it. Both phone apps have shown this since
              the flow shipped; web only mentioned it after the 409, which is
              the one moment the information is too late to act on.

              Two states, and the difference is the point: a late hour warns and
              says a confirm is coming, an ordinary hour states the time and
              promises nothing — because the server's per-state rule knows
              things this does not (Texas opens at noon on a Sunday), so a calm
              line here must never read as "this will send". An ordinary hour
              shows only when it isn't the reader's own. */}
          {localClock && (localClock.quiet || !sameClock(localClock.label, clockHere(t.locale))) ? (
            <p
              className={
                localClock.quiet
                  ? "text-xs text-amber-700 dark:text-warning"
                  : "text-xs text-muted-foreground"
              }
            >
              {localClock.quiet
                ? t("inbox.composeLocalTimeQuiet", { time: localClock.label })
                : t("inbox.composeLocalTime", { time: localClock.label })}
            </p>
          ) : null}
        </div>

        {banner && <ComposerBannerCard banner={banner} />}

        <div className="flex items-center justify-end gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="outline" disabled={!canSend}>
                <Clock className="size-4" strokeWidth={1.75} />
                {t("inbox.composeSendLater")}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-72">
              <SendLaterMenuItems
                clock={sendLaterClock}
                onSchedule={(sendAt) => void submit(false, sendAt)}
                onPickCustom={() => setPickTimeOpen(true)}
              />
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            onClick={() => void submit(false)}
            disabled={!canSend}
            aria-keyshortcuts="Control+Enter Meta+Enter"
          >
            <Send className="size-4" strokeWidth={1.75} />
            {start.isPending
              ? t("inbox.composeSending")
              : t("inbox.composeSend")}
          </Button>
        </div>
      </div>

      {pickTimeOpen && (
        <SendLaterDialog
          open
          clock={sendLaterClock}
          onOpenChange={setPickTimeOpen}
          onConfirm={(sendAt) => void submit(false, sendAt)}
        />
      )}
      <QuietHoursConfirm
        open={quietSchedule !== null}
        localHour={quietSchedule?.localHour ?? null}
        onOpenChange={(open) => { if (!open) setQuietSchedule(null); }}
        onConfirm={() => {
          if (quietSchedule) void submit(true, quietSchedule.sendAt);
          setQuietSchedule(null);
        }}
      />
      {/* Quiet-hours confirm (G5 / SPEC §5, driven by the API's 409). */}
      <ConfirmDialog
        open={quietHours !== null}
        onOpenChange={(open) => !open && setQuietHours(null)}
        tone="default"
        title={
          quietHours?.localTime
            ? t("inbox.composeQuietTitle", { time: quietHours.localTime })
            : t("inbox.composeQuietTitleUnknown")
        }
        description={t("inbox.composeQuietBody")}
        cancelLabel={t("inbox.composeQuietWait")}
        confirmLabel={t("inbox.composeSend")}
        pending={start.isPending}
        onConfirm={() => {
          setQuietHours(null);
          void submit(true);
        }}
      />
    </div>
  );
}

function clockHere(locale: string) {
  return new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" }).format(new Date());
}

/** The number beside the name, unless the choice of numbers below already says it. */
function OnlyNumber({ contact }: { contact: { id: string; phone_e164: string } }) {
  const { data, isPending } = useContact(contact.id);
  if (isPending || data?.phones?.length) return null;
  return <span className="tabular-nums text-muted-foreground">{formatPhone(contact.phone_e164)}</span>;
}

function ContactNumberChoice({
  contactId,
  selected,
  onOptOutChange,
  onNumberChange,
}: {
  contactId: string;
  selected: string | null;
  onOptOutChange: (optedOut: boolean) => void;
  onNumberChange: (number: string | null) => void;
}) {
  const t = useT();
  const contact = useContact(contactId);
  const phones = contact.data?.phones;
  const alternate = phones?.find((entry) => entry.phone_e164 === selected);
  const optedOut = selected === null ? contact.data?.opted_out : alternate?.opted_out;
  useEffect(() => {
    onOptOutChange(optedOut ?? false);
  }, [optedOut, onOptOutChange]);
  if (!contact.data || !phones?.length) return null;
  return (
    <SimpleSelect
      ariaLabel={t("contacts.fieldNumber")}
      value={selected ?? contact.data.phone_e164}
      onValueChange={(value) => onNumberChange(value === contact.data?.phone_e164 ? null : value)}
      copyButton={false}
      options={[
        {
          value: contact.data.phone_e164,
          label: `${t("contacts.phoneMain")}, ${formatPhone(contact.data.phone_e164)}`,
          copyValue: contact.data.phone_e164,
        },
        ...phones.map((entry) => ({
          value: entry.phone_e164,
          copyValue: entry.phone_e164,
          label: [entry.label, formatPhone(entry.phone_e164), entry.opted_out ? t("contacts.phoneOptedOut") : null]
            .filter(Boolean).join(", "),
        })),
      ]}
    />
  );
}

/** Resolve a ?contact= prefill without conditional hooks in the parent. */
function PrefillContact({
  contactId,
  onLoaded,
}: {
  contactId: string;
  onLoaded: (contact: ContactDetail) => void;
}) {
  const contact = useContact(contactId);
  const { data } = contact;
  useEffect(() => {
    if (data) onLoaded(data);
  }, [data, onLoaded]);
  if (contact.isPending) {
    return <Skeleton className="h-9 w-48 rounded-full" />;
  }
  return null;
}

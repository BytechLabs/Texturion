"use client";

import { ChevronDown, ChevronRight, Plus, Tag, Undo2, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";

import { roleHasCapability, suggestExistingTag } from "@loonext/shared";

import { SECTION_LABEL_CLASS } from "@/components/ui/section-label";
import { useMemberNames } from "@/components/inbox/member-avatar";
import { StatusPill } from "@/components/inbox/status-pill";
import { OptedOutBadge } from "@/components/blocked/blocked-badge";
import { Button } from "@/components/ui/button";
import { CopyablePhoneNumber } from "@/components/ui/copyable-phone-number";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { RecordSection } from "@/components/ui/record-header";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from '@/i18n/provider';
import type { Translate } from '@/i18n/provider';
import { useRevokeOptOut } from "@/lib/api/contacts";
import {
  useAttachTag,
  useConversations,
  useDetachTag,
} from "@/lib/api/conversations";
import { LeadSourcePicker } from "@/components/contact-panel/lead-source-picker";
import { ApiError } from "@/lib/api/error";
import { useCompany } from "@/lib/api/companies";
import { useActiveCompany } from "@/lib/company/provider";
import { activeSources, useLeadSources } from "@/lib/api/lead-sources";
import { useTags } from "@/lib/api/tags";
import { flattenPages } from "@/lib/api/pagination";
import { isCarrierEnforcedOptOut } from "@/lib/api/types";
import type { ContactDetail, ConversationDetail } from "@/lib/api/types";
import { sendEach } from "@/lib/api/send-each";
import { Timestamp } from "@/components/ui/timestamp";
import { formatTimestamp } from "@/lib/format/time";
import { cn } from "@/lib/utils";

import { ContactLanguage, useContactLanguageLabel } from "./contact-language";
import { AutoSaveNotes, InlineTextField } from "./inline-field";

function onApiError(error: unknown, fallback: string) {
  toast.error(error instanceof ApiError ? error.message : fallback);
}

/** Consent status line (D3/D4): who consented, how, when — plain language. */
function consentLine(
  contact: ContactDetail,
  memberName: (id: string | null) => string | null,
  t: Translate,
): string {
  const calledFirst = contact.consent_source === "inbound_call";
  if (calledFirst || contact.consent_source === "inbound_sms") {
    return contact.consent_at
      ? t(
          calledFirst ? "contacts.consentCalledFirstOn" : "contacts.consentTextedFirstOn",
          { date: formatTimestamp(contact.consent_at, { style: "long", t }) },
        )
      : t(calledFirst ? "contacts.consentCalledFirst" : "contacts.consentTextedFirst");
  }
  if (contact.consent_source === "attested") {
    const by = memberName(contact.consent_attested_by) ?? t("contacts.aTeammate");
    return contact.consent_at
      ? t("contacts.consentRecordedByOn", {
          name: by,
          date: formatTimestamp(contact.consent_at, { style: "long", t }),
        })
      : t("contacts.consentRecordedBy", { name: by });
  }
  return t("contacts.consentNone");
}

/**
 * Who the customer is (#717): their name, number, address and notes, then
 * tags, consent and other conversations, the rarely changed settings folded
 * into Preferences, and the way to their page. Calling and opting them out are
 * in the header above; their money, tasks and notes are the panel before this
 * one (D245).
 */
export function ContactPanel({
  conversation,
  contact,
  contactPending,
  nameAsked = false,
  onNameAsked,
}: {
  conversation: ConversationDetail;
  contact: ContactDetail | undefined;
  contactPending: boolean;
  /** Opened by "Add a name": the name is ready to type. */
  nameAsked?: boolean;
  onNameAsked?: () => void;
}) {
  const t = useT();
  const memberNames = useMemberNames();
  const revoke = useRevokeOptOut();
  const leadSources = useLeadSources();

  if (contactPending) {
    return (
      <div className="space-y-4 p-5" aria-hidden>
        <Skeleton className="h-5 w-32" />
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-3 w-48" />
        <Skeleton className="h-20 w-full" />
      </div>
    );
  }

  if (!contact) {
    return (
      <div className="p-5">
        <p className="text-sm text-muted-foreground">
          {t("contacts.contactLoadFailed")}
        </p>
      </div>
    );
  }

  const memberName = (id: string | null) =>
    id ? memberNames.get(id) ?? t("contacts.aTeammate") : null;
  // #301: an unanswered source stays out in the open as the one-tap ask; once
  // answered it is a setting, and joins Preferences.
  const asksForSource =
    activeSources(leadSources.data?.data).length > 0 &&
    conversation.lead_source_id === null;

  return (
    <div className="pb-2">
      <div className="space-y-5 px-2 py-3">
        <div className="space-y-1">
          <InlineTextField
            contactId={contact.id}
            field="name"
            value={contact.name}
            label={t("contacts.contactNameLabel")}
            placeholder={t("contacts.addName")}
            className="text-[15px] font-semibold"
            asked={nameAsked}
            onAsked={onNameAsked}
          />
          <CopyablePhoneNumber number={contact.phone_e164} className="whitespace-nowrap px-2 text-sm tabular-nums text-muted-foreground" />
          <InlineTextField
            contactId={contact.id}
            field="address"
            value={contact.address}
            label={t("contacts.contactAddressLabel")}
            placeholder={t("contacts.addAddress")}
            wrap
          />
          <AutoSaveNotes contactId={contact.id} value={contact.notes} />
        </div>

        <RecordSection label={t("contacts.tagsGroup")}>
          <ConversationTags conversation={conversation} />
        </RecordSection>

        {asksForSource && (
          <RecordSection label={t("contacts.leadSourceGroup")}>
            <div className="px-2">
              <LeadSourcePicker conversation={conversation} />
            </div>
          </RecordSection>
        )}

        {/* Consent history (D3/D4), actionable only when they are opted out. */}
        <RecordSection label={t("contacts.consentGroup")}>
          <p className="px-2 text-[13px] text-muted-foreground">
            {consentLine(contact, memberName, t)}
          </p>
          {contact.opted_out && (
            <div className="flex flex-wrap items-center gap-2 px-2 pt-1.5">
              <OptedOutBadge />
              {/* #407: a STOP the customer sent is a carrier block that only
                  they can lift, so it gets an explanation instead of a
                  button. */}
              {isCarrierEnforcedOptOut(contact.opt_out_source) ? (
                <p className="basis-full text-xs text-muted-foreground">
                  {t("contacts.carrierOptOutNote")}
                </p>
              ) : (contact.can_opt_in !== false && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={revoke.isPending}
                  onClick={() =>
                    sendEach(revoke, contact.id, {
                      onSuccess: () =>
                        toast.success(t("contacts.optedInAgain")),
                      onError: (e) =>
                        onApiError(e, t("contacts.optOutUpdateFailed")),
                    })
                  }
                >
                  <Undo2 strokeWidth={1.75} aria-hidden />
                  {revoke.isPending
                    ? t("contacts.working")
                    : t("contacts.markOptedIn")}
                </Button>
              ))}
            </div>
          )}
        </RecordSection>

        <PriorConversations phoneE164={contact.phone_e164} currentConversationId={conversation.id} />

        <Preferences
          contact={contact}
          conversation={conversation}
          withSource={!asksForSource}
        />
      </div>

      <Link
        href={`/contacts/${contact.id}`}
        className="flex min-h-11 items-center justify-between gap-3 px-4 text-[14px] transition-colors hover:bg-app-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        {t("contacts.openContact")}
        <ChevronRight className="size-4 shrink-0 text-app-muted-2" strokeWidth={1.75} aria-hidden />
      </Link>
    </div>
  );
}

/**
 * #717: the settings a crew sets once per customer, if ever, folded into one
 * row that says what they are set to and opens on demand.
 */
function Preferences({
  contact,
  conversation,
  withSource,
}: {
  contact: ContactDetail;
  conversation: ConversationDetail;
  /** The source is answered, so it is a setting rather than an ask. */
  withSource: boolean;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const language = useContactLanguageLabel(contact.locale);
  const sources = useLeadSources();
  const source = withSource
    ? (sources.data?.data ?? []).find(
        (row) => row.id === conversation.lead_source_id,
      )?.name
    : undefined;
  const summary = [language, source].filter(Boolean).join(", ");

  return (
    <section aria-label={t("contacts.preferencesGroup")} className="space-y-1.5">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((was) => !was)}
        className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left transition-colors duration-150 ease-out hover:bg-app-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className={cn(SECTION_LABEL_CLASS, "shrink-0")}>
          {t("contacts.preferencesGroup")}
        </span>
        <span className="min-w-0 flex-1 truncate text-right text-[12px] text-muted-foreground">
          {summary}
        </span>
        <ChevronDown
          className={cn(
            "size-3.5 shrink-0 text-app-muted-2 transition-transform duration-150",
            open && "rotate-180",
          )}
          strokeWidth={1.75}
          aria-hidden
        />
      </button>
      {open && (
        <div className="space-y-4 px-2 pt-1">
          <div className="space-y-1.5">
            <Label htmlFor="panel-language" className="text-[12px]">
              {t("contacts.languageGroup")}
            </Label>
            <ContactLanguage id="panel-language" contact={contact} />
          </div>
          {withSource && (
            <div className="space-y-1.5">
              <p className="text-[12px] font-medium text-app-ink">
                {t("contacts.leadSourceGroup")}
              </p>
              <LeadSourcePicker conversation={conversation} />
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function ConversationTags({
  conversation,
}: {
  conversation: ConversationDetail;
}) {
  const t = useT();
  const attach = useAttachTag(conversation.id);
  const detach = useDetachTag(conversation.id);
  const tags = useTags();
  const company = useCompany();
  const { role } = useActiveCompany();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const attached = conversation.tags;
  const available = (tags.data?.data ?? []).filter(
    (tag) => !attached.some((attachedTag) => attachedTag.id === tag.id),
  );
  const trimmed = query.trim();
  /**
   * #298 — the tag this typing probably means, if one already exists.
   *
   * Catching a near-duplicate at CREATION is worth more than any amount of
   * cleanup afterwards, because sprawl is invisible while it happens: each act
   * is reasonable on its own, a tech typing "warranty" instead of "Warranty",
   * and it only becomes visible once a filter has been quietly under-returning
   * for months.
   *
   * The list above is filtered by cmdk's own matcher, which does not know that
   * "quote-sent" and "Quote sent" are the same idea, or that "warrenty" is a
   * typo. This does.
   */
  const suggestion = suggestExistingTag(trimmed, tags.data?.data ?? []);
  const suggested =
    suggestion && !attached.some((attachedTag) => attachedTag.id === suggestion.tag.id)
      ? suggestion
      : null;
  // An EXACT normalised match cannot be created: the find-or-create RPC keys on
  // lower(name) and would hand back the existing tag anyway. Offering "Create"
  // there is offering something that does not happen.
  const exactExists = suggestion?.exact === true;
  /**
   * #298 — a locked workspace hides Create rather than failing it.
   *
   * The server refuses either way (api_find_or_create_tag holds the lock and
   * the existence check in one statement), so this is not the gate. It is the
   * difference between an affordance that is absent and one that says no after
   * you have typed the name — and being told no is exactly what sends somebody
   * to the notes field instead. Every existing tag is still one tap away.
   */
  const mayCreate =
    company.data?.tags_locked !== true ||
    roleHasCapability(role, "settings.manage");

  return (
    <div className="flex flex-wrap items-center gap-1.5 px-2">
      {attached.map((tag) => (
        <span
          key={tag.id}
          className="inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-[11px] font-medium text-secondary-foreground"
        >
          {tag.name}
          <button
            type="button"
            onClick={() =>
              sendEach(detach, tag.id, {
                onError: (e) => onApiError(e, t("contacts.tagRemoveFailed")),
              })
            }
            aria-label={t("contacts.removeTag", { name: tag.name })}
            className="rounded-full p-0.5 hover:bg-background"
          >
            <X className="size-3" strokeWidth={1.75} />
          </button>
        </span>
      ))}
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setQuery("");
        }}
      >
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={t("contacts.addTag")}
            className="inline-flex items-center gap-1 rounded-full border border-dashed border-border px-2 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors duration-150 ease-out hover:text-foreground"
          >
            <Plus className="size-3" strokeWidth={1.75} aria-hidden />
            {t("contacts.tagChip")}
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-56 p-0">
          <Command>
            <CommandInput
              placeholder={t("contacts.tagSearchPlaceholder")}
              value={query}
              onValueChange={setQuery}
            />
            <CommandList>
              <CommandEmpty>
                {/* #298: the placeholder has to be true. A locked workspace
                    can search this list but not add to it, and inviting a
                    member to "create" one is an offer we would then refuse. */}
                {trimmed === ""
                  ? t(
                      mayCreate
                        ? "contacts.typeToCreateTag"
                        : "contacts.typeToFindTag",
                    )
                  : (mayCreate
                    ? null
                    : t("contacts.noTagAskAdmin"))}
              </CommandEmpty>
              <CommandGroup>
                {available.map((tag) => (
                  <CommandItem
                    key={tag.id}
                    value={tag.name}
                    onSelect={() => {
                      sendEach(attach,
                        { tag_id: tag.id },
                        {
                          onError: (e) =>
                            onApiError(e, t("contacts.tagAddFailed")),
                        },
                      );
                      setOpen(false);
                    }}
                  >
                    {/* #298: what it means, under what it is called. This is
                        the moment somebody picks between two similar tags, and
                        a description written anywhere else is a description
                        nobody reads. */}
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate">{tag.name}</span>
                      {tag.description != null && tag.description !== "" && (
                        <span className="truncate text-[11px] text-muted-foreground">
                          {tag.description}
                        </span>
                      )}
                    </span>
                  </CommandItem>
                ))}
                {/* #298: the existing tag comes FIRST, and it says why it is
                    being offered. A prompt that just reorders the list teaches
                    nothing; one that names the near-duplicate is how somebody
                    stops making it. */}
                {suggested && !suggested.exact && (
                  <CommandItem
                    value={`suggest-${suggested.tag.id}`}
                    onSelect={() => {
                      sendEach(attach,
                        { tag_id: suggested.tag.id },
                        {
                          onError: (e) =>
                            onApiError(e, t("contacts.tagAddFailed")),
                        },
                      );
                      setOpen(false);
                    }}
                  >
                    <Tag className="size-3.5" strokeWidth={1.75} />
                    {t("contacts.didYouMean", { name: suggested.tag.name })}
                  </CommandItem>
                )}
                {trimmed !== "" && !exactExists && mayCreate && (
                  <CommandItem
                    value={`create-${trimmed}`}
                    onSelect={() => {
                      sendEach(attach,
                        { name: trimmed },
                        {
                          onError: (e) =>
                            onApiError(e, t("contacts.tagCreateFailed")),
                        },
                      );
                      setOpen(false);
                    }}
                  >
                    <Plus className="size-3.5" strokeWidth={1.75} />
                    {t("contacts.createTag", { name: trimmed })}
                  </CommandItem>
                )}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
}

/**
 * Prior conversations for the contact (G6): the list endpoint's `q` matches
 * the contact's phone exactly (api_list_conversations trgm ilike), which is
 * unique per company — an honest "conversations with this number" query.
 */
function PriorConversations({
  phoneE164,
  currentConversationId,
}: {
  phoneE164: string;
  currentConversationId: string;
}) {
  const t = useT();
  const conversations = useConversations({ q: phoneE164, snoozed: "all" });
  const rows = flattenPages(conversations.data).filter(
    (row) => row.id !== currentConversationId,
  );

  if (conversations.isError) {
    return (
      <p className="px-2 text-[13px] text-muted-foreground">
        {t("contacts.priorConversationsFailed")}
      </p>
    );
  }
  if (rows.length === 0) return null;

  return (
    <RecordSection label={t("contacts.otherConversationsGroup")}>
    <ul className="space-y-0.5">
      {rows.map((row) => (
        <li key={row.id}>
          <Link
            href={`/inbox/${row.id}`}
            className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 transition-colors duration-150 ease-out hover:bg-app-hover"
          >
            <span className="flex items-center gap-2">
              <StatusPill status={row.status} />
              <Timestamp
                at={row.last_message_at}
                style="short"
                className="text-[13px] text-muted-foreground"
              />
            </span>
          </Link>
        </li>
      ))}
    </ul>
    </RecordSection>
  );
}

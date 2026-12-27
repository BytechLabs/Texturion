"use client";

import { ChevronLeft, SquarePen } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { use, useEffect } from "react";
import { toast } from "sonner";

import { useBlockedNumber } from "@/components/blocked/block-number";
import { BlockedBadge } from "@/components/blocked/blocked-badge";
import { CallButton } from "@/components/calls/call-button";
import { ContactDetails, useClockThere } from "@/components/contacts/contact-details";
import { ContactFolds } from "@/components/contacts/contact-folds";
import { useContactActions } from "@/components/contacts/contact-record-actions";
import { ContactTasks } from "@/components/contacts/contact-tasks";
import { CustomerErasureReceipt } from "@/components/contacts/customer-erasure";
import { MergedFrom } from "@/components/contacts/merged-from";
import { NewForCustomer } from "@/components/contacts/quote-customer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CopyablePhoneNumber } from "@/components/ui/copyable-phone-number";
import { LoadError } from "@/components/ui/load-error";
import { PageFrame } from "@/components/ui/page-frame";
import { RecordHeader } from "@/components/ui/record-header";
import { RecordOverflowMenu } from "@/components/ui/record-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/i18n/provider";
import {
  useContact,
  useCustomerErasure,
  useRevokeOptOut,
} from "@/lib/api/contacts";
import { useConversations } from "@/lib/api/conversations";
import { ApiError } from "@/lib/api/error";
import { flattenPages } from "@/lib/api/pagination";
import { useRecordActivity } from "@/lib/api/record-activity";
import { isCarrierEnforcedOptOut } from "@/lib/api/types";
import type { ContactDetail } from "@/lib/api/types";
import { contactDisplayName, formatPhone } from "@/lib/format/phone";
import { useCanDeleteRecords } from "@/lib/hooks/use-records-delete";
import { useDocumentTitle } from "@/lib/push/document-title";
import { updateSearch } from "@/lib/url/search-state";

/** What can be done about an opt-out. The sign by their name already says there is one. */
function OptOutNotice({ contact }: { contact: ContactDetail }) {
  const t = useT();
  const revoke = useRevokeOptOut();
  // Undoing our record would not lift a block their carrier holds.
  if (isCarrierEnforcedOptOut(contact.opt_out_source)) {
    return <p className="text-sm text-muted-foreground">{t("appShell.contactCarrierOptOut")}</p>;
  }
  if (contact.can_opt_in === false) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <p className="text-sm text-muted-foreground">{t("appShell.contactManualOptOutNote")}</p>
      <Button
        variant="outline"
        size="sm"
        disabled={revoke.isPending}
        onClick={() =>
          revoke.mutate(contact.id, {
            onSuccess: () => toast.success(t("appShell.contactOptedBackIn")),
            onError: (cause) =>
              toast.error(
                cause instanceof ApiError ? cause.message : t("appShell.contactOptInFailed"),
              ),
          })
        }
      >
        {revoke.isPending ? t("appShell.contactWorking") : t("appShell.contactMarkOptedIn")}
      </Button>
    </div>
  );
}

function ContactBody({ contact }: { contact: ContactDetail }) {
  const t = useT();
  const router = useRouter();

  // #82: the Message button is contextual — if this contact already has a
  // conversation, open it directly instead of the compose screen. (Compose
  // reuses the same thread on send, so the compose fallback is safe while this
  // loads or when there's no thread yet.)
  const conversations = useConversations({ q: contact.phone_e164 });
  const existingConversation = flattenPages(conversations.data)
    .find((row) => row.contact_id === contact.id && !row.is_spam) ?? null;
  const callPhone = existingConversation?.contact_phone_e164 ?? contact.phone_e164;

  // In the URL, so the link above a conversation's reply box can ask for their time zone.
  const editing = useSearchParams().get("edit");
  const setEditing = (open: boolean) =>
    updateSearch((params) => {
      if (open) params.set("edit", "details");
      else params.delete("edit");
    });
  const blockedNumber = useBlockedNumber(contact.phone_e164);
  const { actions: menuActions, dialogs: menuDialogs } = useContactActions({
    contact,
    onDeleted: () => router.push("/contacts"),
  });

  const named = Boolean(contact.name?.trim());
  const clockThere = useClockThere(contact);
  return (
    // Who they are on the left, what there is about them on the right. On a phone
    // it is one page to scroll.
    <div className="space-y-8 lg:grid lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:items-start lg:gap-12 lg:space-y-0">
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
              {blockedNumber.blocked && <BlockedBadge />}
            </div>
          }
          meta={
            named || clockThere ? (
              <p className="flex flex-wrap gap-x-2 text-sm text-app-muted tabular-nums">
                {named && <CopyablePhoneNumber number={contact.phone_e164} />}
                {clockThere && <span>{t("appShell.contactClockThere", { time: clockThere })}</span>}
              </p>
            ) : undefined
          }
          trailing={
            <RecordOverflowMenu
              actions={menuActions}
              label={t("recordMenu.moreActionsFor", {
                name: contact.name?.trim() || formatPhone(contact.phone_e164),
              })}
            />
          }
          actions={
            // Without their pictures the three buttons share one row on a phone, in French too.
            <div className="flex flex-wrap gap-1.5 sm:gap-2 max-sm:[&_svg]:hidden max-sm:[&>*]:px-2!">
              {/* #73/#82: message this contact. Contextual — if a conversation already
                exists, open it; otherwise start one via the compose flow (which
                prefills the recipient from ?contact=). Opted-out contacts are gated
                honestly by the composer's own opt-out banner. */}
              <Button asChild size="sm">
                <Link
                  href={
                    existingConversation
                      ? `/inbox/${existingConversation.id}`
                      : `/inbox/new?contact=${contact.id}`
                  }
                >
                  <SquarePen strokeWidth={1.75} aria-hidden />
                  {existingConversation
                    ? t("appShell.contactOpenConversation")
                    : t("appShell.contactMessage")}
                </Link>
              </Button>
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
              <NewForCustomer
                contactId={contact.id}
                customerName={contact.name?.trim() || formatPhone(contact.phone_e164)}
                optedOut={contact.opted_out}
                task={{
                  contactId: contact.id,
                  conversationId: existingConversation?.id,
                  address: contact.address,
                  contactName:
                    contact.name?.trim() || formatPhone(contact.phone_e164),
                }}
              />
            </div>
          }
        />

        {contact.opted_out && <OptOutNotice contact={contact} />}

        <ContactDetails contact={contact} editing={editing} onEditingChange={setEditing} />
      </div>

      <div className="min-w-0 space-y-6">
        <ContactTasks key={contact.id} contactId={contact.id} />
        <ContactFolds contact={contact} />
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
    <PageFrame className="space-y-3">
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

"use client";

import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import type { ReactNode } from "react";

import { ActivityTimeline } from "@/components/activity/activity-timeline";
import { CallRow } from "@/components/calls/call-row";
import { ConversationRow } from "@/components/inbox/conversation-row";
import {
  AttachmentsGallery,
  GalleryFileRow,
  GalleryItemViewer,
  GalleryThumb,
} from "@/components/thread/attachments-gallery";
import { itemsForTab } from "@/components/thread/gallery-grouping";
import { Button } from "@/components/ui/button";
import { ItemRow } from "@/components/ui/item-row";
import { LoadError } from "@/components/ui/load-error";
import { useT } from "@/i18n/provider";
import { useCalls } from "@/lib/api/calls";
import { useConversations } from "@/lib/api/conversations";
import { useAttachmentGallery } from "@/lib/api/gallery";
import { flattenPages } from "@/lib/api/pagination";
import type { ContactDetail, GalleryItem } from "@/lib/api/types";
import { callsToReturn, foldCalls } from "@/lib/format/call";
import { contactDisplayName } from "@/lib/format/phone";

import { CONTACT_LIST_CAP } from "./contact-tasks";

/** Photos shown before "See all": two rows of three on a phone. */
const CONTACT_PHOTO_CAP = 6;

/**
 * Everything else there is about a customer, one line each until it is opened. A
 * line with nothing behind it isn't drawn. `?tab=` in the URL opens one of them.
 */
export function ContactFolds({ contact }: { contact: ContactDetail }) {
  const t = useT();
  const asked = useSearchParams().get("tab");
  const gallery = useAttachmentGallery({ contactId: contact.id });
  const files = useMemo(() => flattenPages(gallery.data), [gallery.data]);
  const calls = useCalls(undefined, undefined, contact.id);
  const callRows = useMemo(() => flattenPages(calls.data), [calls.data]);
  const foldedCalls = useMemo(() => foldCalls(callRows), [callRows]);
  const toReturn = useMemo(() => callsToReturn(callRows), [callRows]);
  const conversations = useConversations({ q: contact.phone_e164, snoozed: "all" });
  const conversationRows = useMemo(() => flattenPages(conversations.data), [conversations.data]);

  const failed = [gallery, calls, conversations].filter((list) => list.isError);
  return (
    <div>
      {failed.length > 0 && (
        <LoadError
          variant="inline"
          onRetry={() => {
            for (const list of failed) void list.refetch();
          }}
        />
      )}
      {files.length > 0 && (
        <Fold label={t("thread.photosAndFiles")} opensAtFirst={asked === "files"}>
          <Files contact={contact} items={files} hasMore={gallery.hasNextPage} />
        </Fold>
      )}
      {callRows.length > 0 && (
        <Fold label={t("appShell.contactTabCalls")} opensAtFirst={asked === "calls"}>
          <Capped
            rows={foldedCalls}
            more={calls}
            render={({ call, times }) => (
              <li key={call.id}>
                <CallRow call={call} waits={toReturn.has(call.id)} times={times} />
              </li>
            )}
          />
        </Fold>
      )}
      {conversationRows.length > 1 && (
        <Fold label={t("appShell.contactTabConversations")} opensAtFirst={asked === "conversations"}>
          <Capped
            rows={conversationRows}
            more={conversations}
            render={(conversation) => (
              <li key={conversation.id}>
                <ConversationRow conversation={conversation} active={false} spamView={false} />
              </li>
            )}
          />
        </Fold>
      )}
      <Fold label={t("thread.whatHappened")} opensAtFirst={asked === "activity"}>
        <ActivityTimeline recordType="contact" recordId={contact.id} compact hideHeading />
      </Fold>
    </div>
  );
}

function Fold({ label, opensAtFirst, children }: { label: string; opensAtFirst: boolean; children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(opensAtFirst);
  return (
    <section>
      <h2>
        <ItemRow
          className="-mx-2 w-[calc(100%+1rem)] rounded-md px-2"
          title={label}
          isExpanded={isOpen}
          onOpen={() => setIsOpen(!isOpen)}
        />
      </h2>
      {isOpen && <div className="pb-4">{children}</div>}
    </section>
  );
}

/** The first rows of a list, and a "Show all" for the rest. */
function Capped<T>({
  rows,
  render,
  more,
}: {
  rows: T[];
  render: (row: T) => ReactNode;
  more: { hasNextPage: boolean; isFetchingNextPage: boolean; fetchNextPage: () => unknown };
}) {
  const t = useT();
  const [all, setAll] = useState(false);
  const isCapped = !all && rows.length > CONTACT_LIST_CAP;
  return (
    <>
      <ul className="-mx-2">{(all ? rows : rows.slice(0, CONTACT_LIST_CAP)).map(render)}</ul>
      {(isCapped || (all && more.hasNextPage)) && (
        <Button
          variant="ghost"
          size="sm"
          className="-ml-3"
          disabled={more.isFetchingNextPage}
          onClick={() => (isCapped ? setAll(true) : void more.fetchNextPage())}
        >
          {isCapped ? t("appShell.contactShowAll", { count: rows.length }) : t("activity.showEarlier")}
        </Button>
      )}
    </>
  );
}

/** Their newest photos and files, from every conversation and task. The gallery holds the rest. */
function Files({ contact, items, hasMore }: { contact: ContactDetail; items: GalleryItem[]; hasMore: boolean }) {
  const t = useT();
  const [viewing, setViewing] = useState<GalleryItem | null>(null);
  const [allOpen, setAllOpen] = useState(false);
  const photos = itemsForTab(items, "images").slice(0, CONTACT_PHOTO_CAP);
  const files = itemsForTab(items, "files").slice(0, CONTACT_LIST_CAP);
  return (
    <div className="space-y-3">
      {photos.length > 0 && (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {photos.map((item) => <GalleryThumb key={item.id} item={item} onOpen={() => setViewing(item)} />)}
        </div>
      )}
      {files.length > 0 && (
        <ul className="space-y-1">
          {files.map((item) => <GalleryFileRow key={item.id} item={item} onOpen={() => setViewing(item)} />)}
        </ul>
      )}
      {(hasMore || photos.length + files.length < items.length) && (
        <Button variant="ghost" size="sm" className="-ml-3" onClick={() => setAllOpen(true)}>
          {t("appShell.contactSeeAllFiles")}
        </Button>
      )}
      {viewing && <GalleryItemViewer item={viewing} onClose={() => setViewing(null)} />}
      <AttachmentsGallery
        scope={{ contactId: contact.id }}
        open={allOpen}
        onOpenChange={setAllOpen}
        contactName={contactDisplayName(contact)}
      />
    </div>
  );
}

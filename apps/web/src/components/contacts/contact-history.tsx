"use client";

import {
  Image as ImageIcon,
  ListChecks,
  MessageSquare,
  Phone,
} from "lucide-react";
import { useMemo, useState } from "react";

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
import { LinkedTasks } from "@/components/tasks/linked-tasks";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ListSkeleton } from "@/components/ui/list-skeleton";
import { LoadError } from "@/components/ui/load-error";
import { useT } from "@/i18n/provider";
import { useCalls } from "@/lib/api/calls";
import { useConversations } from "@/lib/api/conversations";
import { useAttachmentGallery } from "@/lib/api/gallery";
import { flattenPages } from "@/lib/api/pagination";
import type { ContactDetail, GalleryItem } from "@/lib/api/types";
import { contactDisplayName } from "@/lib/format/phone";

import type { ContactPane } from "./contact-tabs";

/** Rows a list shows before "Show all". */
export const CONTACT_LIST_CAP = 5;

/**
 * #740: one list of what happened with this customer, picked by the segmented
 * control above it so a long history is one list at a time rather than five
 * stacked. Every list is capped, with "Show all" for the rest.
 */
export function ContactHistory({
  contact,
  pane,
}: {
  contact: ContactDetail;
  pane: ContactPane;
}) {
  switch (pane) {
    case "activity": {
      return (
        <ActivityTimeline
          recordType="contact"
          recordId={contact.id}
          hideHeading
        />
      );
    }
    case "conversations": {
      return <ConversationsList contact={contact} />;
    }
    case "calls": {
      return <CallsList contact={contact} />;
    }
    case "tasks": {
      return (
        <LinkedTasks
          kind="contact"
          id={contact.id}
          limit={CONTACT_LIST_CAP}
          empty={<ListEmpty kind="tasks" icon={<ListChecks />} />}
        />
      );
    }
    case "files": {
      return <FilesList contact={contact} />;
    }
  }
}

function ListEmpty({
  kind,
  icon,
}: {
  kind: "conversations" | "calls" | "tasks" | "files";
  icon: React.ReactNode;
}) {
  const t = useT();
  const text = {
    conversations: [
      t("appShell.contactNoConversations"),
      t("appShell.contactNoConversationsDetail"),
    ],
    calls: [t("appShell.contactNoCalls"), t("appShell.contactNoCallsDetail")],
    tasks: [t("appShell.contactNoTasks"), t("appShell.contactNoTasksDetail")],
    files: [t("appShell.contactNoFiles"), t("appShell.contactNoFilesDetail")],
  }[kind];
  return (
    <EmptyState
      size="panel"
      icon={icon}
      title={text[0]}
      description={text[1]}
    />
  );
}

function ListLoading() {
  const t = useT();
  return (
    <ListSkeleton
      rows={3}
      avatar
      lines={2}
      label={t("activity.loading")}
      className="p-3"
    />
  );
}

/** The first rows of a list and a "Show all" for the rest. */
function Capped<T>({
  rows,
  render,
  hasMore,
  fetchMore,
  fetching,
}: {
  rows: T[];
  render: (row: T) => React.ReactNode;
  hasMore: boolean;
  fetchMore: () => void;
  fetching: boolean;
}) {
  const t = useT();
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, CONTACT_LIST_CAP);
  const capped = !all && rows.length > CONTACT_LIST_CAP;
  return (
    <div className="overflow-hidden rounded-app-card border border-app-line bg-app-paper">
      <ul className="divide-y divide-app-line-soft">{shown.map(render)}</ul>
      {capped || (all && hasMore) ? (
        <div className="border-t border-app-line-soft p-2 text-center">
          <Button
            variant="ghost"
            size="sm"
            disabled={fetching}
            onClick={() => {
              if (capped) setAll(true);
              else fetchMore();
            }}
          >
            {capped
              ? t("appShell.contactShowAll", { count: rows.length })
              : t("activity.showEarlier")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function ConversationsList({ contact }: { contact: ContactDetail }) {
  const conversations = useConversations({ q: contact.phone_e164 });
  const rows = useMemo(
    () => flattenPages(conversations.data),
    [conversations.data],
  );
  if (conversations.isPending) return <ListLoading />;
  if (conversations.isError) {
    return <LoadError onRetry={() => void conversations.refetch()} />;
  }
  if (rows.length === 0) {
    return <ListEmpty kind="conversations" icon={<MessageSquare />} />;
  }
  return (
    <Capped
      rows={rows}
      hasMore={conversations.hasNextPage ?? false}
      fetching={conversations.isFetchingNextPage}
      fetchMore={() => void conversations.fetchNextPage()}
      render={(conversation) => (
        <li key={conversation.id}>
          <ConversationRow
            conversation={conversation}
            active={false}
            spamView={false}
          />
        </li>
      )}
    />
  );
}

function CallsList({ contact }: { contact: ContactDetail }) {
  const calls = useCalls(undefined, undefined, contact.id);
  const rows = useMemo(() => flattenPages(calls.data), [calls.data]);
  if (calls.isPending) return <ListLoading />;
  if (calls.isError) return <LoadError onRetry={() => void calls.refetch()} />;
  if (rows.length === 0) return <ListEmpty kind="calls" icon={<Phone />} />;
  return (
    <Capped
      rows={rows}
      hasMore={calls.hasNextPage ?? false}
      fetching={calls.isFetchingNextPage}
      fetchMore={() => void calls.fetchNextPage()}
      render={(call) => (
        <li key={call.id}>
          <CallRow call={call} />
        </li>
      )}
    />
  );
}

/** Photos the Files tab shows before "See all": two rows of three on a phone. */
const CONTACT_PHOTO_CAP = 6;

/**
 * The customer's newest photos and files, from every conversation and task.
 * The gallery holds the rest.
 */
function FilesList({ contact }: { contact: ContactDetail }) {
  const t = useT();
  const scope = { contactId: contact.id };
  const gallery = useAttachmentGallery(scope);
  const items = useMemo(() => flattenPages(gallery.data), [gallery.data]);
  const [viewing, setViewing] = useState<GalleryItem | null>(null);
  const [allOpen, setAllOpen] = useState(false);
  if (gallery.isPending) return <ListLoading />;
  if (gallery.isError) {
    return <LoadError onRetry={() => void gallery.refetch()} />;
  }
  if (items.length === 0) return <ListEmpty kind="files" icon={<ImageIcon />} />;

  const photos = itemsForTab(items, "images").slice(0, CONTACT_PHOTO_CAP);
  const files = itemsForTab(items, "files").slice(0, CONTACT_LIST_CAP);
  const more =
    (gallery.hasNextPage ?? false) || photos.length + files.length < items.length;
  return (
    <div className="space-y-3">
      {photos.length > 0 ? (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {photos.map((item) => (
            <GalleryThumb key={item.id} item={item} onOpen={() => setViewing(item)} />
          ))}
        </div>
      ) : null}
      {files.length > 0 ? (
        <ul className="space-y-1">
          {files.map((item) => (
            <GalleryFileRow key={item.id} item={item} onOpen={() => setViewing(item)} />
          ))}
        </ul>
      ) : null}
      {more ? (
        <Button type="button" variant="outline" size="sm" onClick={() => setAllOpen(true)}>
          {t("appShell.contactSeeAllFiles")}
        </Button>
      ) : null}
      {viewing ? (
        <GalleryItemViewer item={viewing} onClose={() => setViewing(null)} />
      ) : null}
      <AttachmentsGallery
        scope={scope}
        open={allOpen}
        onOpenChange={setAllOpen}
        contactName={contactDisplayName(contact)}
      />
    </div>
  );
}

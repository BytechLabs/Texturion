"use client";

import { Pencil, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { toast } from "sonner";

import { AttachmentItem } from "@/components/attachments/attachment-item";
import { isImageAttachment, isVideoAttachment } from "@/components/attachments/derived-attachments";
import { NoteUploads } from "@/components/attachments/note-uploads";
import { MemberAvatar } from "@/components/inbox/member-avatar";
import { EditNoteDialog } from "@/components/thread/edit-note-dialog";
import { Button } from "@/components/ui/button";
import { LoadError } from "@/components/ui/load-error";
import { RecordHoverMenu, RecordPressMenu } from "@/components/ui/record-menu";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/i18n/provider";
import { useDeleteTaskComment, useEditTaskComment, useTaskActivity } from "@/lib/api/task-activity";
import { useDeleteMessage } from "@/lib/api/trash";
import type { TaskCommentFile, TaskFeedItem } from "@/lib/api/types";
import { useDeletedToast } from "@/lib/hooks/use-records-delete";
import { reducedMotionScrollBehavior } from "@/lib/motion";
import type { RecordAction } from "@/lib/record-actions/types";
import { Timestamp } from "@/components/ui/timestamp";

import { ReferenceText } from "./reference-text";

type CommentItem = Extract<TaskFeedItem, { kind: "comment" }>;
type NoteItem = Extract<TaskFeedItem, { kind: "note" }>;

const COMMENT_MAX_LENGTH = 4000;
/** More than this, and the older ones fold so the photos under them stay in reach. */
const NOTES_SHOWN = 4;

/**
 * What the crew wrote on a task, oldest first, with the note its text was made
 * from. They come before the photos, because a gate code is what somebody at the
 * gate opens the task for. Nothing is said until somebody writes one.
 */
export function TaskNotes({
  taskId,
  userId,
  canModerate,
  postedId,
  taskFileIds,
}: {
  taskId: string;
  userId: string | undefined;
  /** An owner or admin may delete anyone's comment. */
  canModerate: boolean;
  /** What this person just posted, which is scrolled to once it is in the list. */
  postedId: string | null;
  /** The files the task shows itself, so a note only says that it added them. */
  taskFileIds: readonly string[];
}) {
  const t = useT();
  const activity = useTaskActivity(taskId);
  const [showsEarlier, setShowsEarlier] = useState(false);
  const notes = activity.items.filter((item) => item.kind === "comment" || item.kind === "note");

  const isFolded = !showsEarlier && notes.length > NOTES_SHOWN + 1;
  const showEarlier = () => {
    setShowsEarlier(true);
    if (!isFolded) void activity.fetchNextPage();
  };

  if (activity.isLoadingError) {
    return <LoadError variant="inline" onRetry={() => void activity.refetch()} />;
  }
  if (notes.length === 0 && !activity.hasNextPage) return null;
  return (
    <section className="space-y-3">
      <h2 className="text-sm font-semibold text-app-ink">{t("thread.workNotes")}</h2>
      {(isFolded || activity.hasNextPage) && (
        <Button type="button" variant="ghost" size="sm" disabled={activity.isFetchingNextPage} onClick={showEarlier}>
          {t(activity.isFetchingNextPage ? "activity.loadingMore" : "activity.showEarlier")}
        </Button>
      )}
      <ul className="space-y-4">
        {(isFolded ? notes.slice(-NOTES_SHOWN) : notes).map((item) => {
          const isOwn = item.author?.user_id === userId;
          const shared = { isJustPosted: item.id === postedId, taskFileIds, canDelete: isOwn || canModerate, canEdit: isOwn };
          return (
            <li key={item.id}>
              {item.kind === "comment" ? <Comment taskId={taskId} item={item} {...shared} /> : <Note item={item} {...shared} />}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Scrolls to a note its author just posted, and again when its files arrive. */
function useScrollToPosted(isJustPosted: boolean, fileCount: number, taskFileCount: number) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!isJustPosted) return;
    ref.current?.scrollIntoView({ behavior: reducedMotionScrollBehavior(), block: "nearest" });
  }, [isJustPosted, fileCount, taskFileCount]);
  return ref;
}

/** What was added, in words. The task shows the files themselves. */
function Files({ files, taskFileIds }: { files: TaskCommentFile[]; taskFileIds: readonly string[] }) {
  const t = useT();
  const listed = files.filter((file) => taskFileIds.includes(file.id));
  const others = files.filter((file) => !taskFileIds.includes(file.id));
  const [one, many] = listed.every(isImageAttachment)
    ? (["tasks.addedPhoto", "tasks.addedPhotos"] as const)
    : (listed.every(isVideoAttachment)
      ? (["tasks.addedVideo", "tasks.addedVideos"] as const)
      : (["tasks.addedFile", "tasks.addedFiles"] as const));
  return (
    <>
      {listed.length > 0 && (
        <p className="mt-0.5 text-[13px] text-app-muted">
          {listed.length === 1 ? t(one) : t(many, { count: listed.length })}
        </p>
      )}
      {others.length > 0 && (
        <div className="mt-2 space-y-2">
          {others.map((file) => (
            <AttachmentItem key={file.id} attachment={file} />
          ))}
        </div>
      )}
    </>
  );
}

/** What somebody can do to an entry they wrote, or that they look after. */
function useEntryActions(onEdit?: () => void, onDelete?: () => void): RecordAction[] {
  const t = useT();
  return [
    { id: "edit", label: t("tasks.commentEdit"), icon: Pencil, group: "primary", allowed: onEdit !== undefined, onSelect: onEdit },
    { id: "delete", label: t("tasks.commentDelete"), icon: Trash2, group: "danger", destructive: true, allowed: onDelete !== undefined, onSelect: onDelete },
  ];
}

interface EntryProps {
  canEdit: boolean;
  canDelete: boolean;
  isJustPosted: boolean;
  taskFileIds: readonly string[];
}

/** One note: who wrote it and when, over what they wrote. */
function Entry({ item, actions, isJustPosted, taskFileIds, children }: Pick<EntryProps, "isJustPosted" | "taskFileIds"> & {
  item: CommentItem | NoteItem;
  actions: RecordAction[];
  children: ReactNode;
}) {
  const t = useT();
  const ref = useScrollToPosted(isJustPosted, item.attachments.length, taskFileIds.length);
  const name = item.author?.display_name ?? t("tasks.aTeammate");
  return (
    <div ref={ref} className="group/message flex scroll-mb-5 gap-4">
      <MemberAvatar name={name} className="mt-0.5 size-6" />
      <RecordPressMenu actions={actions}>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <span className="text-[13px] font-semibold text-app-ink">{name}</span>
            <span className="text-[13px] tabular-nums text-app-muted">
              <Timestamp at={item.created_at} style="long" />
              {item.edited_at !== null && `, ${t("tasks.commentEdited")}`}
            </span>
            <span className="ml-auto"><RecordHoverMenu actions={actions} label={t("tasks.commentActionsAria")} /></span>
          </div>
          {children}
          <Files files={item.attachments} taskFileIds={taskFileIds} />
          <NoteUploads noteId={item.id} />
        </div>
      </RecordPressMenu>
    </div>
  );
}

function Words({ body }: { body: string }) {
  if (body === "") return null;
  return (
    <p className="mt-0.5 text-[14px] text-app-ink">
      <ReferenceText text={body} />
    </p>
  );
}

/** A note from the conversation the task was made in. It is changed there, and here. */
function Note({ item, canEdit, canDelete, ...entry }: EntryProps & { item: NoteItem }) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const remove = useDeleteMessage();
  const announceDeleted = useDeletedToast();
  const deleteNote = () => remove.mutate({ id: item.id, includeTasks: false }, {
    onSuccess: () => announceDeleted(t("trash.noteDeleted"), [{ kind: "message", id: item.id }]),
    onError: () => toast.error(t("trash.messageDeleteFailed")),
  });
  const actions = useEntryActions(canEdit ? () => setEditing(true) : undefined, canDelete ? deleteNote : undefined);
  return (
    <>
      <Entry item={item} actions={actions} {...entry}><Words body={item.body} /></Entry>
      {editing && (
        <EditNoteDialog note={{ id: item.id, body: item.body, hasFiles: item.attachments.length > 0 }}
          onClose={() => setEditing(false)} />
      )}
    </>
  );
}

function Comment({ taskId, item, canEdit, canDelete, ...entry }: EntryProps & { taskId: string; item: CommentItem }) {
  const t = useT();
  const edit = useEditTaskComment(taskId);
  const remove = useDeleteTaskComment(taskId);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.body);
  const isEmpty = draft.trim() === "" && item.attachments.length === 0;

  const save = () => {
    const body = draft.trim();
    if (isEmpty || edit.isPending) return;
    if (body === item.body) {
      setEditing(false);
      return;
    }
    edit.mutate(
      { commentId: item.id, body },
      {
        onSuccess: () => setEditing(false),
        onError: () => toast.error(t("tasks.commentSaveFailed")),
      },
    );
  };

  const actions = useEntryActions(
    canEdit && !editing ? () => {
      setDraft(item.body);
      setEditing(true);
    } : undefined,
    canDelete && !editing ? () => remove.mutate({ commentId: item.id }, {
      onError: () => toast.error(t("tasks.commentDeleteFailed")),
    }) : undefined,
  );

  return (
    <Entry item={item} actions={actions} {...entry}>
      {editing ? (
        <div className="mt-1 space-y-2">
          <Textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={2}
            maxLength={COMMENT_MAX_LENGTH}
            aria-label={t("tasks.commentAria")}
            className="resize-none"
          />
          <div className="flex gap-2">
            <Button type="button" size="sm" onClick={save} disabled={edit.isPending || isEmpty}>{t("tasks.commentSave")}</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>{t("common.cancel")}</Button>
          </div>
        </div>
      ) : <Words body={item.body} />}
    </Entry>
  );
}

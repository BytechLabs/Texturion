"use client";

import { Pencil, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { ActivityTimeline } from '@/components/activity/activity-timeline';
import type { ActivityExtraItem } from '@/components/activity/activity-timeline';
import { AttachmentItem, isImageAttachment } from "@/components/attachments/attachment-item";
import { MemberAvatar } from "@/components/inbox/member-avatar";
import { EditNoteDialog } from "@/components/thread/edit-note-dialog";
import { Button } from "@/components/ui/button";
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
import { cn } from "@/lib/utils";

import { ReferenceText } from "./reference-text";

type CommentItem = Extract<TaskFeedItem, { kind: "comment" }>;
type NoteItem = Extract<TaskFeedItem, { kind: "note" }>;

const COMMENT_MAX_LENGTH = 4000;

/**
 * A task's activity is the shared timeline (#714): what changed, who was
 * mentioned, what points at it, and the texts and calls on its thread, with the
 * crew's comments and the thread note it came from folded in by time, oldest
 * first. `TaskCommentComposer` is pinned under it.
 */
export function TaskFeed({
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
  /** The files shown above the activity. They push it down when one is added, and aren't shown twice. */
  taskFileIds: readonly string[];
}) {
  const activity = useTaskActivity(taskId);

  // The #689 feed still carries what only it holds: the comments (editable,
  // with files) and the note. Its events and references are the timeline's now.
  const extraItems = useMemo<ActivityExtraItem[]>(
    () =>
      activity.items.flatMap((item) => {
        if (item.kind === "comment") {
          return [
            {
              id: item.id,
              occurred_at: item.created_at,
              node: (
                <Comment
                  taskId={taskId}
                  item={item}
                  canEdit={item.author?.user_id === userId}
                  canDelete={canModerate || item.author?.user_id === userId}
                  isJustPosted={item.id === postedId}
                  taskFileIds={taskFileIds}
                />
              ),
            },
          ];
        }
        if (item.kind === "note") {
          return [
            {
              id: item.id,
              occurred_at: item.created_at,
              node: (
                <Note item={item} isOwn={item.author?.user_id === userId} canModerate={canModerate}
                  isJustPosted={item.id === postedId} taskFileIds={taskFileIds} />
              ),
            },
          ];
        }
        return [];
      }),
    [activity.items, taskId, userId, canModerate, postedId, taskFileIds],
  );

  return (
    <ActivityTimeline
      recordType="task"
      recordId={taskId}
      extraItems={extraItems}
      extraMore={{
        hasMore: activity.hasNextPage,
        fetching: activity.isFetchingNextPage,
        fetch: () => void activity.fetchNextPage(),
      }}
      oldestFirst
      compact
      hideHeading
    />
  );
}

/** Scrolls to a note its author just posted, and again when its files move it. */
function useScrollToPosted(isJustPosted: boolean, fileCount: number, taskFileCount: number) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!isJustPosted) return;
    ref.current?.scrollIntoView({ behavior: reducedMotionScrollBehavior(), block: "nearest" });
  }, [isJustPosted, fileCount, taskFileCount]);
  return ref;
}

/** What was added, in words. The task shows the files themselves above. */
function Files({ files, taskFileIds, className }: { files: TaskCommentFile[]; taskFileIds: readonly string[]; className?: string }) {
  const t = useT();
  const listed = files.filter((file) => taskFileIds.includes(file.id));
  const others = files.filter((file) => !taskFileIds.includes(file.id));
  const arePhotos = listed.every(isImageAttachment);
  const one = arePhotos ? "tasks.addedPhoto" : "tasks.addedFile";
  const many = arePhotos ? "tasks.addedPhotos" : "tasks.addedFiles";
  return (
    <>
      {listed.length > 0 && (
        <p className={cn("mt-0.5 text-[13px] text-app-muted", className)}>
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

function Note({
  item,
  isOwn,
  canModerate,
  isJustPosted,
  taskFileIds,
}: {
  item: NoteItem;
  isOwn: boolean;
  canModerate: boolean;
  isJustPosted: boolean;
  taskFileIds: readonly string[];
}) {
  const t = useT();
  const ref = useScrollToPosted(isJustPosted, item.attachments.length, taskFileIds.length);
  const name = item.author?.display_name ?? t("tasks.aTeammate");
  const [editing, setEditing] = useState(false);
  const remove = useDeleteMessage();
  const announceDeleted = useDeletedToast();
  const deleteNote = () => remove.mutate({ id: item.id, includeTasks: false }, {
    onSuccess: () => announceDeleted(t("trash.noteDeleted"), [{ kind: "message", id: item.id }]),
    onError: () => toast.error(t("trash.messageDeleteFailed")),
  });
  const actions = useEntryActions(
    isOwn ? () => setEditing(true) : undefined,
    isOwn || canModerate ? deleteNote : undefined,
  );
  return (
    <div ref={ref} className="group/message flex scroll-mb-5 gap-2.5">
      <MemberAvatar name={name} className="mt-0.5 size-6" />
      <RecordPressMenu actions={actions}>
        <div className="min-w-0 flex-1 rounded-app-card border border-app-amber-line bg-app-amber-bg px-3 py-2">
          <div className="flex items-baseline gap-2">
            <span className="text-[12px] font-semibold text-app-amber-ink">{name}</span>
            <span className="ml-auto shrink-0 text-[11px] text-app-amber-ink/70">
              <Timestamp at={item.created_at} style="long" />
              {item.edited_at && `, ${t("tasks.commentEdited")}`}
            </span>
            <RecordHoverMenu actions={actions} label={t("tasks.commentActionsAria")} />
          </div>
          {item.body !== "" && (
            <p className="mt-0.5 text-[13px] text-app-amber-ink">
              <ReferenceText text={item.body} />
            </p>
          )}
          <Files files={item.attachments} taskFileIds={taskFileIds} className="text-app-amber-ink" />
        </div>
      </RecordPressMenu>
      {editing && (
        <EditNoteDialog note={{ id: item.id, body: item.body, hasFiles: item.attachments.length > 0 }}
          onClose={() => setEditing(false)} />
      )}
    </div>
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

function Comment({
  taskId,
  item,
  canEdit,
  canDelete,
  isJustPosted,
  taskFileIds,
}: {
  taskId: string;
  item: CommentItem;
  canEdit: boolean;
  canDelete: boolean;
  isJustPosted: boolean;
  taskFileIds: readonly string[];
}) {
  const t = useT();
  const edit = useEditTaskComment(taskId);
  const remove = useDeleteTaskComment(taskId);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.body);
  const ref = useScrollToPosted(isJustPosted, item.attachments.length, taskFileIds.length);
  const name = item.author?.display_name ?? t("tasks.aTeammate");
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
    <div ref={ref} className="group/message flex scroll-mb-5 gap-2.5">
      <MemberAvatar name={name} className="mt-0.5 size-6" />
      <RecordPressMenu actions={actions}>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <span className="text-[12px] font-semibold text-app-ink">{name}</span>
            <span className="text-[11px] tabular-nums text-app-muted-2">
              <Timestamp at={item.created_at} style="long" />
              {item.edited_at !== null && `, ${t("tasks.commentEdited")}`}
            </span>
            <span className="ml-auto"><RecordHoverMenu actions={actions} label={t("tasks.commentActionsAria")} /></span>
          </div>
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
                <Button
                  type="button"
                  size="sm"
                  onClick={save}
                  disabled={edit.isPending || isEmpty}
                >
                  {t("tasks.commentSave")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setEditing(false)}
                >
                  {t("common.cancel")}
                </Button>
              </div>
            </div>
          ) : (
            item.body !== "" && (
              <p className="mt-0.5 text-[13px] text-app-ink">
                <ReferenceText text={item.body} />
              </p>
            )
          )}
          <Files files={item.attachments} taskFileIds={taskFileIds} />
        </div>
      </RecordPressMenu>
    </div>
  );
}

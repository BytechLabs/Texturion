"use client";

import { MoreHorizontal } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { ActivityTimeline } from '@/components/activity/activity-timeline';
import type { ActivityExtraItem } from '@/components/activity/activity-timeline';
import { AttachmentItem } from "@/components/attachments/attachment-item";
import { MemberAvatar } from "@/components/inbox/member-avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/i18n/provider";
import { useDeleteTaskComment, useEditTaskComment, useTaskActivity } from "@/lib/api/task-activity";
import type { TaskFeedItem } from "@/lib/api/types";
import { Timestamp } from "@/components/ui/timestamp";

import { ReferenceText } from "./reference-text";

type CommentItem = Extract<TaskFeedItem, { kind: "comment" }>;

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
}: {
  taskId: string;
  userId: string | undefined;
  /** An owner or admin may delete anyone's comment. */
  canModerate: boolean;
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
                />
              ),
            },
          ];
        }
        if (item.kind === "note") {
          return [{ id: item.id, occurred_at: item.created_at, node: <Note item={item} /> }];
        }
        return [];
      }),
    [activity.items, taskId, userId, canModerate],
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

function Note({ item }: { item: Extract<TaskFeedItem, { kind: "note" }> }) {
  const t = useT();
  const name = item.author?.display_name ?? t("tasks.aTeammate");
  return (
    <div className="flex gap-2.5">
      <MemberAvatar name={name} className="mt-0.5 size-6" />
      <div className="min-w-0 flex-1 rounded-app-card border border-app-amber-line bg-app-amber-bg px-3 py-2">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-[12px] font-semibold text-app-amber-ink">{name}</span>
          <Timestamp
            at={item.created_at}
            style="long"
            className="shrink-0 text-[11px] text-app-amber-ink/70"
          />
        </div>
        <p className="mt-0.5 text-[13px] text-app-amber-ink">
          <ReferenceText text={item.body} />
        </p>
      </div>
    </div>
  );
}

function Comment({
  taskId,
  item,
  canEdit,
  canDelete,
}: {
  taskId: string;
  item: CommentItem;
  canEdit: boolean;
  canDelete: boolean;
}) {
  const t = useT();
  const edit = useEditTaskComment(taskId);
  const remove = useDeleteTaskComment(taskId);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.body);
  const name = item.author?.display_name ?? t("tasks.aTeammate");

  const save = () => {
    const body = draft.trim();
    if (body === "" || edit.isPending) return;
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

  return (
    <div className="flex gap-2.5">
      <MemberAvatar name={name} className="mt-0.5 size-6" />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className="text-[12px] font-semibold text-app-ink">{name}</span>
          <span className="text-[11px] tabular-nums text-app-muted-2">
            <Timestamp at={item.created_at} style="long" />
            {item.edited_at !== null && `, ${t("tasks.commentEdited")}`}
          </span>
          {(canEdit || canDelete) && !editing && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t("tasks.commentActionsAria")}
                  className="ml-auto size-6 text-app-muted"
                >
                  <MoreHorizontal className="size-4" strokeWidth={1.75} />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {canEdit && (
                  <DropdownMenuItem
                    onSelect={() => {
                      setDraft(item.body);
                      setEditing(true);
                    }}
                  >
                    {t("tasks.commentEdit")}
                  </DropdownMenuItem>
                )}
                {canDelete && (
                  <DropdownMenuItem
                    onSelect={() =>
                      remove.mutate(
                        { commentId: item.id },
                        {
                          onError: () => toast.error(t("tasks.commentDeleteFailed")),
                        },
                      )
                    }
                  >
                    {t("tasks.commentDelete")}
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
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
                disabled={edit.isPending || draft.trim() === ""}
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
          <p className="mt-0.5 text-[13px] text-app-ink">
            <ReferenceText text={item.body} />
          </p>
        )}
        {item.attachments.length > 0 && (
          <div className="mt-2 space-y-2">
            {item.attachments.map((file) => (
              <AttachmentItem key={file.id} attachment={file} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

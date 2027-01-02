import { queryOptions, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { InfiniteData, QueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef } from "react";

import type { WorkPhase } from "@loonext/shared";

import { useCompanyId } from "@/lib/company/provider";

import { apiFetch } from "./client";
import { detailPatchMessage, doneMutationPatch, threadPatchMessage, threadUpsertMessages } from './cache';
import type { ThreadData } from './cache';
import { ApiError } from "./error";
import { idempotencyKeyFor } from "./idempotency";
import type { FailedAttempt } from "./idempotency";
import { keys, moneyLeftKeys, taskMetadataInvalidationKeys } from "./keys";
import { nextCursorParam } from "./pagination";
import type { TaskListFilters } from "./task-filters";
import { taskListKeyFilters, taskSearchParams } from './task-params';
import type { TaskListRequest } from './task-params';
import { refreshAfterRecordChange } from "./trash";
import type { RepeatRequest, TaskScope } from "@/components/tasks/task-planning";
import type {
  AddressProvenance,
  ChecklistLine,
  ChecklistTask,
  ConversationDetail,
  Me,
  Message,
  Page,
  Task,
  TaskAddress,
  TaskDetail,
  TaskLabel,
  TaskPriority,
  TextOffer,
} from "./types";

/** #214 a task address in a create/update body — the fields + their provenance. */
export type TaskAddressInput = TaskAddress & {
  provenance: AddressProvenance | null;
};

/**
 * Tasks API hooks (D17 / TASKS.md). A task is metadata over a real message;
 * **completion is DERIVED** from the source message's `messages.done_at` (T2),
 * so there is no task-side done write here — checking a task's box goes through
 * the existing `PATCH /v1/messages/:id {done}` on `task.message_id`
 * (`useToggleTaskDone` below), and the derived `done`/`status` flip on the next
 * read. These are the shared hooks the /tasks page (list/board/calendar/map),
 * the conversation checklist, and the create-from-message affordance all
 * consume — the single typed surface over the real /v1 routes.
 *
 * Realtime: task metadata mutations (create/assign/due/delete) emit the ID-only
 * `task.changed {conversation_id}` broadcast (T1.3); done rides the existing
 * `message.status` broadcast. The realtime layer invalidates the checklist +
 * lists keys off those; these hooks additionally patch/invalidate optimistically
 * so the acting client never waits for the round-trip.
 */

// ---------------------------------------------------------------------------
// List filters (the /tasks page query surface — T6.1 / D25)
// ---------------------------------------------------------------------------

// The filter shape + the pure query-param serializer live in dependency-free
// sibling modules (task-filters / task-params) so they are unit-testable
// without importing this hook chain. Re-exported here so existing consumers
// (`import { TaskListFilters, taskSearchParams } from "@/lib/api/tasks"`) are
// unaffected.
export type { TaskListFilters } from "./task-filters";
export type { TaskListRequest } from "./task-params";

// ---------------------------------------------------------------------------
// Fetchers (pure — reused by prefetch/tests)
// ---------------------------------------------------------------------------

export function fetchTasksPage(
  companyId: string,
  filters: TaskListRequest,
  cursor?: string,
  signal?: AbortSignal,
): Promise<Page<Task>> {
  return apiFetch<Page<Task>>("/v1/tasks", {
    companyId,
    searchParams: taskSearchParams(filters, cursor),
    signal,
  });
}

export function fetchConversationTasks(
  companyId: string,
  conversationId: string,
): Promise<{ data: ChecklistTask[] }> {
  return apiFetch<{ data: ChecklistTask[] }>(
    `/v1/conversations/${conversationId}/tasks`,
    { companyId },
  );
}

export function fetchTask(
  companyId: string,
  taskId: string,
  signal?: AbortSignal,
): Promise<TaskDetail> {
  return apiFetch<TaskDetail>(`/v1/tasks/${taskId}`, { companyId, signal });
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

/**
 * #478 — one action, every task matching either explicit ids or the CURRENT
 * filter.
 *
 * The body deliberately mirrors `BulkConversationsBody`: the same selection
 * primitives in `lib/inbox/bulk-selection.ts` produce both, and the same
 * `bulkResultMessage` reads both results. A second selection implementation for
 * tasks would be a second set of rules about what "select all" means, and the
 * one that matters — never invent a count — is exactly the kind that drifts.
 *
 * There is no send action, and there never can be: the enum here is the third
 * gate after the route's zod enum and the SQL one.
 */
export interface BulkTasksBody {
  action:
    | "mark_done"
    | "mark_undone"
    | "assign"
    | "delete"
    | "set_priority"
    | "add_label"
    | "remove_label";
  /** Omit to act on everything matching `filter`. */
  ids?: string[];
  filter?: Omit<TaskListFilters, "sort">;
  target_user_id?: string | null;
  /** #689 C: for `assign`. These people are ADDED to every selected task. */
  assignee_ids?: string[];
  /** #693: for `set_priority`. */
  priority?: TaskPriority;
  /** #693: for `add_label` and `remove_label`. */
  tag_id?: string;
}

/** Identical in shape to the conversations result, so one renderer reads both. */
export interface BulkTasksResult {
  action: string;
  matched: number;
  applied: { id: string; previous: Record<string, unknown> }[];
  failed: { id: string; reason: string }[];
  capped: boolean;
  /** Texts for the customers whose visit was deleted. */
  offers?: TextOffer[];
}

/**
 * POST /v1/tasks/bulk.
 *
 * Every task list is invalidated rather than patched. A bulk action can move
 * hundreds of rows across filters at once — marking done removes them from the
 * Open view, assigning moves them out of Unassigned — and hand-reconciling that
 * in the cache is how a list ends up showing a task the server no longer puts
 * there.
 */
export function useBulkTasks() {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: BulkTasksBody) =>
      apiFetch<BulkTasksResult>("/v1/tasks/bulk", {
        method: "POST",
        companyId,
        body,
      }),
    onSuccess: (_result, { action }) => {
      if (action === "delete") {
        refreshAfterRecordChange(queryClient, companyId);
        return;
      }
      void queryClient.invalidateQueries({
        queryKey: keys.tasks.lists(companyId),
        refetchType: "active",
      });
    },
  });
}

export interface TaskListOptions {
  enabled?: boolean;
  /**
   * Show the last answer, marked `isPlaceholderData`, while a changed filter
   * loads. Off by default: a caller that acts on the rows, like "is there a
   * job today" in a thread, must never read another request's answer.
   */
  keepPrevious?: boolean;
}

/**
 * GET /v1/tasks — the /tasks page's filtered, cursor-paginated list (T6.1).
 * Due-sorted views (overdue / due-range) key on (due_at NULLS LAST, id);
 * created-sorted otherwise — the route mints the matching cursor shape, so the
 * page just follows `next_cursor`.
 */
export function useTasks(
  filters: TaskListRequest = {},
  options?: TaskListOptions,
) {
  const companyId = useCompanyId();
  const request = taskListKeyFilters(filters);
  return useInfiniteQuery({
    queryKey: keys.tasks.list(companyId, request),
    queryFn: ({ pageParam, signal }) =>
      fetchTasksPage(companyId, request, pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: nextCursorParam,
    enabled: options?.enabled ?? true,
    // Never another workspace's rows.
    placeholderData: options?.keepPrevious
      ? (previous, previousQuery) =>
          previousQuery?.queryKey[0] === companyId ? previous : undefined
      : undefined,
  });
}

/** The page size every whole-set view asks for: the most the route serves. */
export const TASK_PAGE_LIMIT = 100;

/**
 * `useTasks` that reads every remaining page: the open list is grouped by day,
 * and a group cannot be right until all of it is here. The previous rows stay
 * up while a changed filter loads.
 */
const MAX_TASK_PAGES = 10; // 10 × 100 = 1000 tasks; a hard upper bound.

export function useAllTasks(
  filters: TaskListRequest = {},
  options?: { enabled?: boolean },
) {
  const enabled = options?.enabled ?? true;
  const query = useTasks(
    { ...filters, limit: filters.limit ?? TASK_PAGE_LIMIT },
    { enabled, keepPrevious: true },
  );
  const {
    hasNextPage,
    isFetchingNextPage,
    isFetching,
    fetchNextPage,
    data,
  } = query;
  const pageCount = data?.pages.length ?? 0;

  useEffect(() => {
    // fetchNextPage ignores `enabled`: a disabled reader of a live key must not page it.
    if (!enabled) return;
    if (
      hasNextPage &&
      !isFetchingNextPage &&
      !isFetching &&
      pageCount < MAX_TASK_PAGES
    ) {
      void fetchNextPage({ cancelRefetch: false });
    }
  }, [enabled, hasNextPage, isFetchingNextPage, isFetching, pageCount, fetchNextPage]);

  return query;
}

/**
 * The /tasks list row for `taskId` from any cached list, so the detail can
 * paint its header before GET /v1/tasks/:id answers. Undefined when no list
 * holds it.
 */
export function findCachedTaskRow(
  queryClient: QueryClient,
  companyId: string,
  taskId: string,
): Task | undefined {
  const lists = queryClient.getQueriesData<InfiniteData<Page<Task>>>({
    queryKey: keys.tasks.lists(companyId),
  });
  for (const [, data] of lists) {
    for (const page of data?.pages ?? []) {
      const row = page.data.find((task) => task.id === taskId);
      if (row) return row;
    }
  }
  return undefined;
}

/**
 * GET /v1/conversations/:id/tasks — the conversation checklist (T5.2). No
 * cursor (a thread's task count is small). `enabled` gates the fetch to when
 * the context panel is actually open.
 */
export function useConversationTasks(
  conversationId: string,
  options?: { enabled?: boolean },
) {
  const companyId = useCompanyId();
  return useQuery({
    queryKey: keys.tasks.checklist(companyId, conversationId),
    queryFn: () => fetchConversationTasks(companyId, conversationId),
    enabled: options?.enabled ?? true,
  });
}

/** GET /v1/tasks/:id — one task's full detail (T6.2), for `useTask` and prefetches. */
export function taskDetailQueryOptions(companyId: string, taskId: string) {
  return queryOptions({
    queryKey: keys.tasks.detail(companyId, taskId),
    queryFn: ({ signal }) => fetchTask(companyId, taskId, signal),
  });
}

export function useTask(taskId: string, options?: { enabled?: boolean }) {
  const companyId = useCompanyId();
  return useQuery({
    ...taskDetailQueryOptions(companyId, taskId),
    enabled: options?.enabled ?? true,
  });
}

/** Warm a task's detail before it is opened; a fresh cached one is left alone. */
export function usePrefetchTask(): (taskId: string) => void {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useCallback(
    (taskId: string) => {
      void queryClient.query(taskDetailQueryOptions(companyId, taskId)).catch(() => undefined);
    },
    [queryClient, companyId],
  );
}

/** Changes the open task's own copy, for a change whose answer says all there is to know. */
function usePatchTaskDetail(taskId: string) {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useCallback(
    (change: (detail: TaskDetail) => Partial<TaskDetail>) =>
      queryClient.setQueryData<TaskDetail>(
        keys.tasks.detail(companyId, taskId),
        (detail) => detail && { ...detail, ...change(detail) },
      ),
    [companyId, queryClient, taskId],
  );
}

/** #294: a link to the task's photos. The address is answered once and never again (D75). */
export function useShareJobPhotos(taskId: string) {
  const companyId = useCompanyId();
  const patch = usePatchTaskDetail(taskId);
  return useMutation({
    mutationFn: () =>
      apiFetch<{ url: string; expires_at: string }>(
        `/v1/tasks/${taskId}/photos/share`,
        { method: "POST", companyId },
      ),
    onSuccess: ({ expires_at }) => patch(({ photo_share }) => ({ photo_share: { expires_at, text: photo_share?.text } })),
  });
}

/** D224: texts the customer their photos. */
export function useSendJobPhotos(taskId: string) {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  const patch = usePatchTaskDetail(taskId);
  return useMutation({
    mutationFn: () =>
      apiFetch<{ expires_at: string }>(`/v1/tasks/${taskId}/photos/send`, { method: "POST", companyId }),
    onSuccess: ({ expires_at }) => patch(() => ({ photo_share: { expires_at, text: "sent" } })),
    // A text the carrier turned away keeps its link, for the retry in the conversation.
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: keys.tasks.detail(companyId, taskId), exact: true });
    },
  });
}

/** #294: every link to the task's photos stops opening. */
export function useRevokeJobPhotos(taskId: string) {
  const companyId = useCompanyId();
  const patch = usePatchTaskDetail(taskId);
  return useMutation({
    mutationFn: () =>
      apiFetch<{ revoked: number }>(`/v1/tasks/${taskId}/photos/share`, {
        method: "DELETE",
        companyId,
      }),
    onSuccess: () => patch(() => ({ photo_share: null })),
  });
}

/** D224: says whether one visit's photos are before or after. The label shows at once. */
export function useLabelJobPhotos(taskId: string) {
  const companyId = useCompanyId();
  const patch = usePatchTaskDetail(taskId);
  const show = (noteId: string, phase: WorkPhase | null) =>
    patch(({ attachments }) => ({
      attachments: attachments.map((item) => item.note_id === noteId ? { ...item, work_phase: phase } : item),
    }));
  return useMutation({
    mutationFn: ({ noteId, phase }: { noteId: string; phase: WorkPhase | null; was: WorkPhase | null }) =>
      apiFetch<{ work_phase: WorkPhase | null }>(`/v1/tasks/${taskId}/photos/${noteId}`, {
        method: "PATCH",
        companyId,
        body: { work_phase: phase },
      }),
    onMutate: ({ noteId, phase }) => show(noteId, phase),
    onError: (_error, { noteId, was }) => show(noteId, was),
  });
}

export type ChecklistChange =
  /** `at` puts a line back where it was. */
  | { add: ChecklistLine[]; at?: number }
  | { id: string; text: string }
  | { id: string; done: boolean }
  | { remove: string };

export function changeChecklist(list: readonly ChecklistLine[], change: ChecklistChange): ChecklistLine[] {
  if ("add" in change) return list.toSpliced(change.at ?? list.length, 0, ...change.add);
  if ("remove" in change) return list.filter((line) => line.id !== change.remove);
  return list.map((line) => (line.id === change.id ? { ...line, ...change } : line));
}

/** D236: one change to the task's checklist. It shows at once, and changes made quickly go out in order. */
export function useChangeChecklist(taskId: string) {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  const patch = usePatchTaskDetail(taskId);
  const mutationKey = ["task-checklist", companyId, taskId];
  return useMutation({
    mutationKey,
    scope: { id: mutationKey.join(":") },
    mutationFn: (change: ChecklistChange) => {
      const path = `/v1/tasks/${taskId}/checklist`;
      if ("add" in change) {
        return apiFetch<{ checklist: ChecklistLine[] }>(path, {
          method: "POST", companyId, body: { items: change.add, at: change.at },
        });
      }
      if ("remove" in change) {
        return apiFetch<{ checklist: ChecklistLine[] }>(`${path}/${change.remove}`, { method: "DELETE", companyId });
      }
      const { id, ...body } = change;
      return apiFetch<{ checklist: ChecklistLine[] }>(`${path}/${id}`, { method: "PATCH", companyId, body });
    },
    onMutate: async (change) => {
      await queryClient.cancelQueries({ queryKey: keys.tasks.detail(companyId, taskId), exact: true });
      patch(({ checklist = [] }) => ({ checklist: changeChecklist(checklist, change) }));
    },
    onSettled: (answer) => {
      // An answer from before the newest change would undo it on screen.
      if (queryClient.isMutating({ mutationKey }) > 1) return;
      if (answer) patch(() => ({ checklist: answer.checklist }));
      else void queryClient.invalidateQueries({ queryKey: keys.tasks.detail(companyId, taskId), exact: true });
      void queryClient.invalidateQueries({ queryKey: keys.tasks.lists(companyId) });
    },
  });
}

// ---------------------------------------------------------------------------
// Metadata mutations (create / assign / set-due / update / delete)
//
// All emit `task.changed` server-side; the acting client invalidates the
// affected conversation's checklist + the /tasks lists root so both re-read the
// derived state without waiting for the broadcast.
// ---------------------------------------------------------------------------

/** Invalidate every task read touched by a metadata change. */
function invalidateTasks(queryClient: QueryClient, companyId: string) {
  for (const queryKey of taskMetadataInvalidationKeys(companyId)) {
    void queryClient.invalidateQueries({ queryKey });
  }
}

export interface CreateTaskInput {
  /** The message being promoted. Exactly one of this and `source_call_id`. */
  message_id?: string;
  /** The answered call being promoted (D64). */
  source_call_id?: string;
  /** Optional overrides; an absent title lets the RPC seed the body snippet. */
  title?: string;
  description?: string;
  assigned_user_id?: string | null;
  /** #689 C: the whole crew (up to ten). Wins over `assigned_user_id`. */
  assignee_ids?: string[];
  due_at?: string | null;
  due_on?: string;
  /** #214 confirmed enriched / hand-entered job address (null = none). */
  address?: TaskAddressInput | null;
  /** A standalone task (#689) may link to a contact and/or a conversation. */
  contact_id?: string;
  conversation_id?: string;
  /** #693. Absent means normal. */
  priority?: TaskPriority;
  label_ids?: string[];
  repeat?: RepeatRequest;
}

/**
 * POST /v1/tasks. Making a second task from the same text or call can answer
 * 409 `conflict`. `conversationId` is the thread to refetch when the new row
 * names none. Pressing Create again after an answer that never came keeps the
 * key, so the server answers with the task it already made.
 */
export function useCreateTask(conversationId: string) {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  const unanswered = useRef<FailedAttempt | null>(null);
  return useMutation({
    mutationFn: async (input: CreateTaskInput) => {
      const body = {
        ...(input.message_id !== undefined || input.source_call_id !== undefined ? { independent_source: true } : {}),
        ...(input.message_id === undefined
          ? {}
          : { message_id: input.message_id }),
        ...(input.source_call_id === undefined
          ? {}
          : { source_call_id: input.source_call_id }),
        ...(input.title === undefined ? {} : { title: input.title }),
        ...(input.description === undefined
          ? {}
          : { description: input.description }),
        ...(input.assigned_user_id === undefined
          ? {}
          : { assigned_user_id: input.assigned_user_id }),
        ...(input.assignee_ids === undefined
          ? {}
          : { assignee_ids: input.assignee_ids }),
        ...(input.due_at === undefined ? {} : { due_at: input.due_at }),
        ...(input.due_on === undefined ? {} : { due_on: input.due_on }),
        ...(input.address === undefined ? {} : { address: input.address }),
        ...(input.contact_id === undefined
          ? {}
          : { contact_id: input.contact_id }),
        ...(input.conversation_id === undefined
          ? {}
          : { conversation_id: input.conversation_id }),
        ...(input.priority === undefined ? {} : { priority: input.priority }),
        ...(input.label_ids !== undefined && input.label_ids.length > 0
          ? { label_ids: input.label_ids }
          : {}),
        ...(input.repeat === undefined ? {} : { repeat: input.repeat }),
      };
      const signature = JSON.stringify(body);
      const key = idempotencyKeyFor(unanswered.current, signature);
      unanswered.current = { signature, key };
      try {
        const task = await apiFetch<Task>("/v1/tasks", { method: "POST", companyId, idempotencyKey: key, body });
        unanswered.current = null;
        return task;
      } catch (error) {
        // A key the server turned down would be turned down again.
        if (error instanceof ApiError && error.code === "conflict") unanswered.current = null;
        throw error;
      }
    },
    onSuccess: (task) => {
      invalidateTasks(queryClient, companyId);
      void queryClient.invalidateQueries({ queryKey: ["source-tasks", companyId, task.conversation_id ?? conversationId] });
      // The `task_created` line lands in the open timeline (§4.3).
      void queryClient.invalidateQueries({
        queryKey: keys.conversations.events(companyId, conversationId),
      });
      // #81: the source message's Task chip (has_task / promoted_task) rides the
      // thread + conversation-detail reads (attached by loadMessageTaskFlags), so
      // refetch them or the chip only appears after a manual page refresh.
      void queryClient.invalidateQueries({
        queryKey: keys.thread(companyId, conversationId),
      });
      void queryClient.invalidateQueries({
        queryKey: keys.conversations.detail(companyId, conversationId),
      });
    },
  });
}

export function useSourceTasks(conversationId: string, messageId?: string, callId?: string) {
  const companyId = useCompanyId();
  return useQuery({
    queryKey: ["source-tasks", companyId, conversationId, messageId ?? callId],
    enabled: messageId !== undefined || callId !== undefined,
    queryFn: ({ signal }) => apiFetch<{ data: { id: string; title: string; done: boolean }[] }>(
      `/v1/conversations/${conversationId}/tasks/source`, {
        companyId, signal, searchParams: { message_id: messageId, call_id: callId },
      },
    ),
    staleTime: 0,
  });
}

/** The metadata PATCH body (T4) — no `done` field (that's the message route). */
export interface UpdateTaskInput {
  title?: string;
  description?: string;
  /** What the description was written over. What a colleague added since then stays. */
  description_was?: string;
  /** One person, exactly: the shorthand for a crew of one (null = nobody). */
  assigned_user_id?: string | null;
  /** #689 C: replace the whole crew. An empty list unassigns everyone. */
  assignee_ids?: string[];
  due_at?: string | null;
  due_on?: string | null;
  contact_id?: string | null;
  conversation_id?: string | null;
  /** #214 replace the whole address block (null clears it). */
  address?: TaskAddressInput | null;
  /** #693. */
  priority?: TaskPriority;
  /** #693: an object sets or changes the rule, null clears it. Always this and future. */
  repeat?: RepeatRequest | null;
  /** #693: on a repeating task, whether the edit reaches later occurrences. */
  scope?: TaskScope;
}

/**
 * PATCH /v1/tasks/:id — metadata only (T4). Assign / set-due / rename all flow
 * through here; an assignee change writes `task_assigned`, a due change
 * `task_due_set`. OPTIMISTIC: the edited fields patch the detail cache at the
 * click (so the drawer's fields never flicker back), roll back on error, and
 * the server row replaces the optimistic one on success. The checklist + lists
 * are invalidated so their derived views re-read. The detail cache is also
 * invalidated on settle so the `activity` timeline picks up the new
 * `task_assigned` / `task_due_set` line.
 */
export function useUpdateTask() {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { taskId: string } & UpdateTaskInput) => {
      const { taskId, ...body } = input;
      return apiFetch<Task>(`/v1/tasks/${taskId}`, {
        method: "PATCH",
        companyId,
        body,
      });
    },
    onMutate: async (input) => {
      // `scope` is a request flag, and `repeat` goes in as a request rule but
      // is stored as a row; neither belongs in the cached row.
      const { taskId, scope, repeat, description_was, ...patch } = input;
      void scope;
      void description_was;
      void repeat;
      const detailKey = keys.tasks.detail(companyId, taskId);
      await queryClient.cancelQueries({ queryKey: detailKey });
      const previousDetail = queryClient.getQueryData<TaskDetail>(detailKey);
      if (previousDetail) {
        queryClient.setQueryData<TaskDetail>(detailKey, {
          ...previousDetail,
          ...patch,
          // A task has a due day or a due time, so setting one clears the other.
          ...("due_at" in patch ? { due_on: null } : {}),
          ...("due_on" in patch ? { due_at: null } : {}),
          // The first assignee follows the crew, as the server keeps it.
          ...(patch.assignee_ids === undefined
            ? {}
            : { assigned_user_id: patch.assignee_ids[0] ?? null }),
        });
      }
      return { previousDetail, detailKey };
    },
    onError: (_error, _input, context) => {
      if (context?.previousDetail) {
        queryClient.setQueryData(context.detailKey, context.previousDetail);
      }
    },
    onSuccess: (task) => {
      queryClient.setQueryData<TaskDetail>(
        keys.tasks.detail(companyId, task.id),
        (detail) => (detail ? { ...detail, ...task } : detail),
      );
      invalidateTasks(queryClient, companyId);
    },
    onSettled: (_data, _error, input) => {
      // Pull the fresh task_assigned / task_due_set line into the drawer's
      // activity timeline (the detail carries `activity`).
      void queryClient.invalidateQueries({
        queryKey: keys.tasks.detail(companyId, input.taskId),
      });
    },
  });
}

export function useTaskConfirmation() {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ taskId, confirmed }: { taskId: string; confirmed: boolean }) =>
      apiFetch<Pick<Task, "confirmed_at" | "confirmed_by">>(`/v1/tasks/${taskId}/confirmation`, {
        method: "PUT", companyId, body: { confirmed },
      }),
    onSuccess: (result, { taskId }) => {
      const key = keys.tasks.detail(companyId, taskId);
      queryClient.setQueryData<TaskDetail>(key, (detail) => detail ? { ...detail, ...result } : detail);
      void queryClient.invalidateQueries({ queryKey: key });
      invalidateTasks(queryClient, companyId);
    },
  });
}

/**
 * #693: add a workspace tag to a task, by id or by name (a new name creates
 * the tag). Returns the task's labels after the change.
 */
export function useAddTaskLabel() {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      taskId: string;
      tag_id?: string;
      name?: string;
      scope?: TaskScope;
    }) => {
      const { taskId, ...body } = input;
      return apiFetch<{ tag: TaskLabel; labels: TaskLabel[] }>(
        `/v1/tasks/${taskId}/tags`,
        { method: "POST", companyId, body },
      );
    },
    onSuccess: (result, input) => {
      queryClient.setQueryData<TaskDetail>(
        keys.tasks.detail(companyId, input.taskId),
        (detail) => (detail ? { ...detail, labels: result.labels } : detail),
      );
      // A name that did not exist yet made a new tag.
      void queryClient.invalidateQueries({ queryKey: keys.tags(companyId) });
      invalidateTasks(queryClient, companyId);
    },
    onSettled: (_data, _error, input) => {
      void queryClient.invalidateQueries({
        queryKey: keys.tasks.detail(companyId, input.taskId),
      });
    },
  });
}

/** #693: take a tag off a task. */
export function useRemoveTaskLabel() {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { taskId: string; tagId: string; scope?: TaskScope }) =>
      apiFetch<undefined>(`/v1/tasks/${input.taskId}/tags/${input.tagId}`, {
        method: "DELETE",
        companyId,
        searchParams: { scope: input.scope },
      }),
    onSuccess: (_result, input) => {
      queryClient.setQueryData<TaskDetail>(
        keys.tasks.detail(companyId, input.taskId),
        (detail) =>
          detail
            ? {
                ...detail,
                labels: (detail.labels ?? []).filter((l) => l.id !== input.tagId),
              }
            : detail,
      );
      invalidateTasks(queryClient, companyId);
    },
    onSettled: (_data, _error, input) => {
      void queryClient.invalidateQueries({
        queryKey: keys.tasks.detail(companyId, input.taskId),
      });
    },
  });
}

/**
 * POST /v1/conversations/:id/notes { body, task_id } — the task drawer's note
 * composer (TASKS-V2 D-D). One primitive: the note is an internal note that
 * interweaves in the conversation thread AND collects in the task's activity
 * timeline. On success it upserts the note into the open thread cache (so it
 * shows immediately in the thread with its "on: <task title>" chip) and
 * invalidates the task detail (so the drawer's activity picks it up) plus the
 * conversation events (belt-and-braces). `taskId` scopes the invalidation.
 */
export function useCreateTaskNote(conversationId: string) {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { taskId: string; body: string }) =>
      apiFetch<Message>(`/v1/conversations/${conversationId}/notes`, {
        method: "POST",
        companyId,
        body: { body: input.body, task_id: input.taskId },
      }),
    onSuccess: (note, input) => {
      queryClient.setQueryData<ThreadData>(
        keys.thread(companyId, conversationId),
        (thread) =>
          threadUpsertMessages(thread, [
            { ...note, attachments: note.attachments ?? [] },
          ]),
      );
      void queryClient.invalidateQueries({
        queryKey: keys.tasks.detail(companyId, input.taskId),
      });
      void queryClient.invalidateQueries({
        queryKey: keys.conversations.detail(companyId, conversationId),
      });
    },
  });
}

/**
 * DELETE /v1/tasks/:id — soft-delete (T4, creator or owner/admin). Does NOT
 * touch the source message's done state (removing the promotion leaves the D14
 * done mark intact). Optimistically drops the row from the conversation
 * checklist, rolls back on error, and invalidates the /tasks lists.
 */
export function useDeleteTask(conversationId: string) {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  const checklistKey = keys.tasks.checklist(companyId, conversationId);
  return useMutation({
    mutationFn: (input: string | { taskId: string; scope?: TaskScope }) => {
      const { taskId, scope } =
        typeof input === "string" ? { taskId: input, scope: undefined } : input;
      return apiFetch<{ offers?: TextOffer[] } | undefined>(`/v1/tasks/${taskId}`, {
        method: "DELETE",
        companyId,
        searchParams: { scope },
      });
    },
    onMutate: async (input) => {
      const taskId = typeof input === "string" ? input : input.taskId;
      await queryClient.cancelQueries({ queryKey: checklistKey });
      const previous =
        queryClient.getQueryData<{ data: ChecklistTask[] }>(checklistKey);
      if (previous) {
        queryClient.setQueryData<{ data: ChecklistTask[] }>(checklistKey, {
          data: previous.data.filter((t) => t.id !== taskId),
        });
      }
      return { previous };
    },
    onError: (_error, _taskId, context) => {
      if (context?.previous) {
        queryClient.setQueryData(checklistKey, context.previous);
      }
    },
    onSettled: () => {
      invalidateTasks(queryClient, companyId);
      void queryClient.invalidateQueries({ queryKey: [companyId, "trash"] });
      // #81: clear the source message's Task chip (has_task / promoted_task) in
      // the actor's own thread immediately — otherwise an archived task's chip
      // lingers and re-opens a now-removed task. Mirrors the create path.
      void queryClient.invalidateQueries({
        queryKey: keys.thread(companyId, conversationId),
      });
      void queryClient.invalidateQueries({
        queryKey: keys.conversations.detail(companyId, conversationId),
      });
    },
  });
}

// ---------------------------------------------------------------------------
// Completion — the DERIVED done toggle (T2)
//
// A task's box is a SECOND entry point to the existing message done PATCH; there
// is no task-side write. This patches the checklist (derived done), the thread,
// and the detail caches optimistically off the source message id — exactly the
// same column the in-thread D14 toggle writes, so both surfaces stay in lockstep
// via the one `message.status` broadcast.
// ---------------------------------------------------------------------------

/** Patch a task's derived done state inside the cached conversation checklist. */
function checklistPatchDone(
  data: { data: ChecklistTask[] } | undefined,
  match: { messageId: string | null; taskId: string },
  done: Pick<Message, "done_at" | "done_by_user_id">,
): { data: ChecklistTask[] } | undefined {
  if (!data) return data;
  let changed = false;
  const next = data.data.map<ChecklistTask>((task) => {
    const same =
      match.messageId === null
        ? task.id === match.taskId
        : task.message_id === match.messageId;
    if (!same) return task;
    changed = true;
    const isDone = done.done_at !== null;
    return { ...task, ...done, done: isDone, status: isDone ? "done" : "open" };
  });
  if (!changed) return data;
  return { data: next };
}

/**
 * Toggle a promoted task's completion (T2). Calls the EXISTING
 * `PATCH /v1/messages/:id {done}` on the task's source message — the checkbox
 * is a second UI entry to that one write. A task promoted from a call has no
 * message (D64), so it writes `PATCH /v1/tasks/:id {done}` and there is no
 * thread message to flip. Optimistically flips the checklist's
 * derived done AND the source message's done state in the thread/detail caches
 * (so an open conversation strikes the message through at the same instant),
 * rolls back on error, and pulls the fresh `message_done`/`message_undone`
 * audit line into the open timeline.
 *
 * `conversationId` scopes the caches to the checklist's thread.
 */
export function useToggleTaskDone(conversationId: string) {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  const checklistKey = keys.tasks.checklist(companyId, conversationId);
  const threadKey = keys.thread(companyId, conversationId);
  const detailKey = keys.conversations.detail(companyId, conversationId);

  return useMutation({
    mutationFn: (input: {
      taskId: string;
      messageId: string | null;
      done: boolean;
    }) =>
      apiFetch<Message | Task>(
        input.messageId === null
          ? `/v1/tasks/${input.taskId}`
          : `/v1/messages/${input.messageId}`,
        {
          method: "PATCH",
          companyId,
          body: { done: input.done },
        },
      ),
    onMutate: async (input) => {
      await queryClient.cancelQueries({ queryKey: checklistKey });
      await queryClient.cancelQueries({ queryKey: threadKey });

      const previousChecklist =
        queryClient.getQueryData<{ data: ChecklistTask[] }>(checklistKey);
      const previousThread = queryClient.getQueryData<ThreadData>(threadKey);
      const previousDetail =
        queryClient.getQueryData<ConversationDetail>(detailKey);

      // The viewer is the actor — the me cache is warm (the shell loads it).
      const userId = queryClient.getQueryData<Me>(keys.me)?.user_id ?? null;
      const messagePatch = doneMutationPatch(input.done, userId);

      queryClient.setQueryData<{ data: ChecklistTask[] }>(
        checklistKey,
        (data) => checklistPatchDone(data, input, messagePatch),
      );
      if (input.messageId !== null) {
        if (previousThread) {
          queryClient.setQueryData<ThreadData>(
            threadKey,
            threadPatchMessage(previousThread, input.messageId, messagePatch),
          );
        }
        if (previousDetail) {
          queryClient.setQueryData<ConversationDetail>(
            detailKey,
            detailPatchMessage(previousDetail, input.messageId, messagePatch),
          );
        }
      }
      return { previousChecklist, previousThread, previousDetail };
    },
    onError: (_error, _input, context) => {
      if (context?.previousChecklist) {
        queryClient.setQueryData(checklistKey, context.previousChecklist);
      }
      if (context?.previousThread) {
        queryClient.setQueryData(threadKey, context.previousThread);
      }
      if (context?.previousDetail) {
        queryClient.setQueryData(detailKey, context.previousDetail);
      }
    },
    onSuccess: (result, input) => {
      // Finished work asks for its money (D338).
      for (const queryKey of moneyLeftKeys(companyId)) void queryClient.invalidateQueries({ queryKey });
      // A call task answered with the task row: the checklist was already
      // patched optimistically and there is no thread message to reconcile.
      if (input.messageId === null) return;
      const message = result as Message;
      // Replace the optimistic message row with the server's authoritative one
      // (done_at) in the thread/detail caches; the checklist's derived done was
      // already patched and matches.
      queryClient.setQueryData<ThreadData>(threadKey, (thread) =>
        thread ? threadPatchMessage(thread, message.id, message) : thread,
      );
      queryClient.setQueryData<ConversationDetail>(detailKey, (detail) =>
        detailPatchMessage(detail, message.id, message),
      );
      queryClient.setQueryData<{ data: ChecklistTask[] }>(
        checklistKey,
        (data) =>
          checklistPatchDone(
            data,
            { messageId: message.id, taskId: input.taskId },
            { done_at: message.done_at, done_by_user_id: message.done_by_user_id },
          ),
      );
      // Surface the message_done / message_undone line in the open timeline.
      void queryClient.invalidateQueries({
        queryKey: keys.conversations.events(companyId, conversationId),
        refetchType: "active",
      });
    },
  });
}

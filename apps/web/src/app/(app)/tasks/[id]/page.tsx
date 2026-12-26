import { notFound } from "next/navigation";

import { TaskRoutePanel } from "@/components/tasks/task-route-panel";
import { isUuid } from "@/lib/uuid";

export const metadata = {
  title: "Task",
};

// The router keeps this page for five minutes, so Back and a reopen paint at once.
export const unstable_dynamicStaleTime = 300;

/**
 * /tasks/[id] — the deep-linkable task detail (TASKS-V2 D-A). Renders the SAME
 * TaskDetailPanel the drawer uses, but as a standalone page for a hard refresh
 * or a shared link. A "Back to tasks" affordance returns to the list; the panel
 * body is identical (editable metadata, source message, attachments, activity +
 * note composer).
 */
export default async function TaskDetailRoute({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  return <TaskRoutePanel taskId={id} />;
}

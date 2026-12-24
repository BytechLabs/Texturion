import { Suspense } from "react";

import { ListSkeleton } from "@/components/ui/list-skeleton";
import { TasksPage } from "@/components/tasks/tasks-page";
import { PageFrame } from "@/components/ui/page-frame";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata = {
  title: "Tasks",
};

export default function TasksRoute() {
  return (
    <Suspense fallback={<TasksLoading />}>
      <TasksPage />
    </Suspense>
  );
}

function TasksLoading() {
  return (
    <PageFrame className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <Skeleton className="h-8 w-24" />
        <Skeleton className="h-9 w-28" />
      </div>
      <Skeleton className="h-9 w-full sm:w-72" />
      <ListSkeleton rows={5} className="pt-2" />
    </PageFrame>
  );
}

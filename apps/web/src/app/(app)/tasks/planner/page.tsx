import { Suspense } from "react";

import { Planner } from "@/components/tasks/planner";
import { ListSkeleton } from "@/components/ui/list-skeleton";

export const metadata = { title: "Planner" };

export default function PlannerPage() {
  return (
    <Suspense fallback={<ListSkeleton rows={6} />}>
      <Planner />
    </Suspense>
  );
}

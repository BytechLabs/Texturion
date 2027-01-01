import { useT } from "@/i18n/provider";
import { useMe } from "@/lib/api/me";
import { useHasTeammates } from "@/lib/api/team";
import type { TaskVisit } from "@/lib/api/types";

import { lowerFirst } from "./task-when";
import { useCrewNames } from "./use-crew-names";
import { crewsDiffer, crewsNameEverybody } from "./visits-ahead";
import type { BookedTask } from "./visits-ahead";

/** How a visit says who goes. Without `text` it doesn't: everybody on the task goes every time. */
export function useVisitCrews(task: BookedTask, visits: readonly TaskVisit[]): {
  text?: (ids: readonly string[]) => string;
  /** The visits name everybody, so the task needn't say it again. */
  coverAll: boolean;
} {
  const t = useT();
  const me = useMe().data?.user_id;
  const names = useCrewNames();
  const hasTeammates = useHasTeammates();
  if (!hasTeammates || !crewsDiffer(task, visits)) return { coverAll: false };
  return {
    text: (ids) => (ids.length > 0
      ? new Intl.ListFormat(t.locale).format(names(ids).map((name, at) => (ids[at] === me ? t("thread.you") : name)))
      : lowerFirst(t("tasks.planNobody"))),
    coverAll: crewsNameEverybody(task, visits),
  };
}

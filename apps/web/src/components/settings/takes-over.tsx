"use client";

import { roleHasCapability } from "@loonext/shared";

import { Label } from "@/components/ui/label";
import { SimpleSelect } from "@/components/ui/simple-select";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/i18n/provider";
import type { useMemberHoldings } from "@/lib/api/team";
import type { Member, MemberHoldings } from "@/lib/api/types";
import { useActiveCompany } from "@/lib/company/provider";

/** A Select can't hold null. */
const NOBODY = "nobody";

export const hasOpenWork = (holdings: MemberHoldings | undefined) =>
  (holdings?.conversations ?? 0) + (holdings?.tasks ?? 0) > 0;

/** "Who takes over 1 conversation and 3 tasks?" Nothing for somebody without open work. */
export function TakesOver({ holdings, teammates, value, onChange }: {
  holdings: Pick<ReturnType<typeof useMemberHoldings>, "data" | "isPending">;
  /** Everybody else still on the team. */
  teammates: Member[];
  /** Null leaves the work with nobody. */
  value: string | null;
  onChange: (userId: string | null) => void;
}) {
  const t = useT();
  const { userId } = useActiveCompany();
  if (holdings.isPending) return <Skeleton className="h-[62px] w-full" />;
  if (!hasOpenWork(holdings.data)) return null;

  const nameOf = (mate: Member) => mate.display_name || t("appShell.teamFallbackName");
  const { conversations = 0, tasks = 0 } = holdings.data ?? {};
  const work = [
    { count: conversations, one: t("appShell.countConversationOne"), many: t("appShell.countConversationMany") },
    { count: tasks, one: t("appShell.countTaskOne"), many: t("appShell.countTaskMany") },
  ].filter(({ count }) => count > 0).map(({ count, one, many }) => `${count} ${count === 1 ? one : many}`);

  return (
    <div className="space-y-1.5">
      <Label htmlFor="takes-over">
        {t("appShell.teamTakesOver", { work: new Intl.ListFormat(t.locale).format(work) })}
      </Label>
      <SimpleSelect
        id="takes-over"
        value={value ?? NOBODY}
        onValueChange={(next) => onChange(next === NOBODY ? null : next)}
        options={[
          ...teammates.filter((mate) => roleHasCapability(mate.role, "conversations.note")).map((mate) => ({
            value: mate.user_id,
            label: mate.user_id === userId ? `${nameOf(mate)} ${t("appShell.teamYouSuffix")}` : nameOf(mate),
          })),
          { value: NOBODY, label: t("appShell.teamNobodyYet") },
        ]}
      />
    </div>
  );
}

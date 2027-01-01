import { useMemberNames } from "@/components/inbox/member-avatar";
import { useT } from "@/i18n/provider";
import { useMe } from "@/lib/api/me";

/** Turns ids into names. The viewer's own is known before everyone else's. */
export function useCrewNames(): (ids: readonly string[]) => string[] {
  const t = useT();
  const me = useMe();
  const roster = useMemberNames();
  const ownName = (id: string) => (id === me.data?.user_id ? me.data.display_name : "");
  return (ids) => ids.map((id) => (roster.get(id) ?? ownName(id)) || t("tasks.teammate"));
}

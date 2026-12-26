"use client";

import { Check } from "lucide-react";
import { useState } from "react";
import type { ReactElement } from "react";

import { MemberAvatar, useMemberNames } from "@/components/inbox/member-avatar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useLocale, useT } from "@/i18n/provider";
import { useMe } from "@/lib/api/me";
import { useActiveMembers } from "@/lib/api/team";
import { cn } from "@/lib/utils";

import { FieldButton } from "./field-row";
import {
  MAX_ASSIGNEES,
  sameCrew,
  STACK_LIMIT,
  toggleAssignee,
} from "./task-assignees";

/**
 * Up to three overlapping avatars, then "+N". The whole stack is one image to
 * a screen reader that says who is on the task, so the letters are never read.
 */
export function AssigneeStack({
  names,
  memberIds,
  className,
}: {
  names: readonly string[];
  memberIds: readonly string[];
  className?: string;
}) {
  const t = useT();
  const { locale } = useLocale();
  if (names.length === 0) return null;
  const shown = names.slice(0, STACK_LIMIT);
  const extra = names.length - shown.length;
  const spoken = new Intl.ListFormat(locale, {
    style: "long",
    type: "conjunction",
  }).format(names);
  return (
    <span
      role="img"
      aria-label={t("tasks.assigneesAria", { names: spoken })}
      className={cn("flex shrink-0 items-center gap-0.5", className)}
    >
      {shown.map((name, index) => (
        <MemberAvatar
          key={memberIds[index]}
          name={name}
          memberId={memberIds[index]}
        />
      ))}
      {extra > 0 && (
        <span
          aria-hidden
          className="flex size-[18px] shrink-0 select-none items-center justify-center rounded-full bg-primary/10 text-[9px] font-medium text-primary"
        >
          {t("tasks.assigneeMoreChip", { count: extra })}
        </span>
      )}
    </span>
  );
}

/** "Ana", or "Ana and 2 more". */
export function assigneeSummary(
  names: readonly string[],
  t: ReturnType<typeof useT>,
): string {
  if (names.length === 0) return t("tasks.unassigned");
  if (names.length === 1) return names[0];
  return t("tasks.assigneesNameAndMore", {
    name: names[0],
    count: names.length - 1,
  });
}

/**
 * The multi-select the task form, the drawer and the list rows share: a
 * trigger showing who is on the task, and a checklist of members in a popover.
 * Closing the popover commits the change, so ticking three people is one save
 * and one history line each, not three round trips.
 */
export function AssigneeField({
  value,
  onCommit,
  ariaLabel,
  compact = false,
  children,
}: {
  value: readonly string[];
  onCommit: (ids: string[]) => void;
  ariaLabel: string;
  /** Just the initials, for a list row. */
  compact?: boolean;
  /** What opens it, in place of the names. */
  children?: ReactElement;
}) {
  const t = useT();
  const me = useMe();
  const members = useActiveMembers();
  const roster = useMemberNames();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string[]>([...value]);

  // The viewer's own name is known before everyone else's.
  const ownName = (userId: string) => (userId === me.data?.user_id ? me.data.display_name : "");
  const names = value.map((userId) => (roster.get(userId) ?? ownName(userId)) || t("tasks.teammate"));
  const summary = assigneeSummary(names, t);
  const atMax = draft.length >= MAX_ASSIGNEES;

  function onOpenChange(next: boolean) {
    if (next) setDraft([...value]);
    else if (!sameCrew(draft, value)) onCommit(draft);
    setOpen(next);
  }

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        {children ?? (compact ? (
          <button
            type="button"
            aria-label={`${ariaLabel}, ${summary}`}
            title={summary}
            aria-haspopup="listbox"
            onClick={(event) => event.stopPropagation()}
            className="tap-target flex min-h-6 items-center gap-1.5 rounded-md px-1.5 text-[13px] hover:bg-app-hover focus-visible:ring-2 focus-visible:ring-ring"
          >
            <AssigneeStack names={names} memberIds={value} />
            {names.length === 0 && <span className="text-app-muted">{t("tasks.assign")}</span>}
          </button>
        ) : (
          <FieldButton empty={names.length === 0} aria-haspopup="listbox">
            {names.length === 0 ? t("tasks.assignSomeone") : names.join(", ")}
          </FieldButton>
        ))}
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-64 p-1"
        onClick={(event) => event.stopPropagation()}
      >
        <div role="listbox" aria-multiselectable aria-label={ariaLabel} className="max-h-64 overflow-y-auto">
          {members.map((member) => {
            const selected = draft.includes(member.user_id);
            const blocked = !selected && atMax;
            const name =
              member.display_name.trim() === ""
                ? t("tasks.teammate")
                : member.display_name;
            return (
              <div key={member.id} role="presentation">
                <button
                  type="button"
                  role="option"
                  aria-selected={selected}
                  disabled={blocked}
                  onClick={() =>
                    setDraft((ids) => toggleAssignee(ids, member.user_id))
                  }
                  className="tap-target flex min-h-9 w-full items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-app-hover focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                >
                  <MemberAvatar name={name} memberId={member.user_id} />
                  <span className="flex-1 truncate">
                    {name}
                    {me.data?.user_id === member.user_id
                      ? t("tasks.youSuffix")
                      : ""}
                  </span>
                  {selected && <Check className="size-4 text-primary" aria-hidden />}
                </button>
              </div>
            );
          })}
        </div>
        {atMax && (
          <p className="px-2 pb-1 pt-2 text-xs text-muted-foreground">
            {t("tasks.assigneesMax", { max: MAX_ASSIGNEES })}
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}

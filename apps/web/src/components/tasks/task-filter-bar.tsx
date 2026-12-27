"use client";

import { Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FilterButton } from "@/components/ui/filter-button";
import { SearchField } from "@/components/ui/search-field";
import { SimpleSelect } from "@/components/ui/simple-select";
import { useT } from "@/i18n/provider";
import { useMe } from "@/lib/api/me";
import { useTags } from "@/lib/api/tags";
import { useActiveMembers, useHasTeammates } from "@/lib/api/team";
import { useIsBelowMd } from "@/lib/use-is-below-md";
import { cn } from "@/lib/utils";

import { priorityLabelKey } from "./task-planning";
import { FLAGGED_PRIORITIES } from "./task-view-url";
import type { TaskPageState } from "./task-view-url";

const SEARCH_DELAY_MS = 250;

interface FilterProps {
  state: TaskPageState;
  onChange: (next: TaskPageState) => void;
}

export function TaskFilterBar({ state, onChange }: FilterProps) {
  const t = useT();
  const hasTeammates = useHasTeammates();
  const isPhone = useIsBelowMd();
  const [searchOpen, setSearchOpen] = useState(false);
  // A search that is on can't be hidden: the list would be short for no reason on screen.
  const showsSearch = !isPhone || searchOpen || Boolean(state.q);
  const search = showsSearch && <TaskSearch state={state} onChange={onChange} takesFocus={searchOpen} />;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {!isPhone && search}
      {hasTeammates && <PersonSelect state={state} onChange={onChange} />}
      {isPhone && (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className={cn("ml-auto text-muted-foreground", showsSearch && "bg-accent text-app-ink")}
          aria-label={t("tasks.searchPlaceholder")}
          aria-expanded={showsSearch}
          onClick={() => {
            setSearchOpen(!showsSearch);
            if (state.q) onChange({ ...state, q: undefined });
          }}
        >
          <Search strokeWidth={1.75} aria-hidden />
        </Button>
      )}
      <TaskFilterMenu state={state} onChange={onChange} compact={isPhone} />
      {isPhone && search}
    </div>
  );
}

function TaskSearch({ state, onChange, takesFocus }: FilterProps & { takesFocus: boolean }) {
  const t = useT();
  const urlQuery = state.q ?? "";
  const [text, setText] = useState(urlQuery);
  const sent = useRef(urlQuery);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef(state);
  latest.current = state;

  // The address can change under the field: Back, or "Show all tasks".
  useEffect(() => {
    if (urlQuery === sent.current) return;
    sent.current = urlQuery;
    setText(urlQuery);
  }, [urlQuery]);
  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <SearchField
      containerClassName="w-full md:w-72"
      // oxlint-disable-next-line jsx-a11y/no-autofocus -- The search button opens this field.
      autoFocus={takesFocus}
      value={text}
      onValueChange={(value) => {
        setText(value);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => {
          sent.current = value;
          onChange({ ...latest.current, q: value });
        }, SEARCH_DELAY_MS);
      }}
      placeholder={t("tasks.searchPlaceholder")}
      aria-label={t("tasks.searchPlaceholder")}
      clearLabel={t("tasks.clearSearch")}
    />
  );
}

function PersonSelect({ state, onChange }: FilterProps) {
  const t = useT();
  const me = useMe().data?.user_id;
  const people = useActiveMembers().filter((person) => person.user_id !== me);
  const assignee = state.assignee === me ? "me" : state.assignee;
  return (
    <SimpleSelect
      ariaLabel={t("tasks.assignee")}
      className="w-auto"
      value={state.unassigned ? "unassigned" : (assignee ?? "everyone")}
      onValueChange={(value) => {
        const { assignee: _assignee, unassigned: _unassigned, ...rest } = state;
        if (value === "unassigned") onChange({ ...rest, unassigned: true });
        else onChange(value === "everyone" ? rest : { ...rest, assignee: value });
      }}
      options={[
        { value: "everyone", label: t("tasks.everyone") },
        { value: "me", label: t("tasks.justMe") },
        ...people.map((person) => ({
          value: person.user_id,
          label: person.display_name || t("tasks.teammate"),
        })),
        { value: "unassigned", label: t("tasks.unassigned") },
      ]}
    />
  );
}

function TaskFilterMenu({ state, onChange, compact }: FilterProps & { compact: boolean }) {
  const t = useT();
  const tags = useTags().data?.data ?? [];
  const priorities = state.priority ?? [];
  const count = priorities.length + (state.tag ? 1 : 0);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <FilterButton compact={compact} count={count} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align={compact ? "end" : "start"} className="max-h-80 w-56 overflow-y-auto">
        <DropdownMenuLabel>{t("tasks.priority")}</DropdownMenuLabel>
        {FLAGGED_PRIORITIES.map((priority) => (
          <DropdownMenuCheckboxItem
            key={priority}
            checked={priorities.includes(priority)}
            onCheckedChange={(checked) => onChange({
              ...state,
              priority: checked ? [...priorities, priority] : priorities.filter((value) => value !== priority),
            })}
          >
            {t(priorityLabelKey(priority))}
          </DropdownMenuCheckboxItem>
        ))}
        {tags.length > 0 && <DropdownMenuLabel>{t("tasks.labels")}</DropdownMenuLabel>}
        {tags.map((tag) => (
          <DropdownMenuCheckboxItem
            key={tag.id}
            checked={state.tag === tag.id}
            onCheckedChange={(checked) => onChange({ ...state, tag: checked ? tag.id : undefined })}
          >
            <span className="truncate">{tag.name}</span>
          </DropdownMenuCheckboxItem>
        ))}
        {count > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => onChange({ ...state, priority: undefined, tag: undefined })}>
              {t("tasks.clearFilters")}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

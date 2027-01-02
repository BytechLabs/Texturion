import { shiftDay } from "@/components/tasks/day-keys";
import { draftFromRepeat, firstRepeatDay } from "@/components/tasks/task-planning";
import type { RepeatRequest } from "@/components/tasks/task-planning";
import type { Task, TaskFeedItem, TaskFeedPerson, TaskLink, TaskRelation, TaskRepeat } from "@/lib/api/types";

import { minutesAgo, today } from "./clock";

const OTHER_SIDE: Record<TaskRelation, TaskRelation> = { blocked_by: "blocks", blocks: "blocked_by", parent: "sub_task", sub_task: "parent" };
const MONTHS = { month: 1, year: 12 } as const;

/** The same day of the month, that many months on, or the last day of a shorter month. */
function monthsOn(day: string, count: number): string {
  const [year, month, date] = day.split("-").map(Number);
  const last = new Date(Date.UTC(year, month + count, 0));
  return new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth(), Math.min(date, last.getUTCDate()))).toISOString().slice(0, 10);
}

/** The rule the way the server keeps it. */
export function repeatOf(id: string, { ends, ...rule }: RepeatRequest): TaskRepeat {
  return {
    id, kind: rule.kind, unit: rule.unit, every: rule.every, weekdays: rule.weekdays ?? null, month_day: rule.month_day ?? null,
    nth: rule.nth ?? null, nth_weekday: rule.nth_weekday ?? null, ends: { kind: ends.kind, on: ends.on ?? null, after: ends.after ?? null },
    paused: rule.paused ?? false, remind_customer: rule.remind_customer, stopped: false,
  };
}

/** The day a repeating task comes back, once it is done. Null when it doesn't. */
export function comesBackOn(repeat: TaskRepeat | null | undefined, due: string | null): string | null {
  if (!repeat || repeat.paused || repeat.stopped) return null;
  const from = repeat.kind === "after_done" ? today() : (due ?? today());
  let day: string;
  if (repeat.unit === "month" || repeat.unit === "year") day = monthsOn(from, repeat.every * MONTHS[repeat.unit]);
  else if (repeat.unit === "week" && repeat.weekdays?.length) day = firstRepeatDay(draftFromRepeat(repeat), shiftDay(from, 1)) ?? from;
  else day = shiftDay(from, repeat.every * (repeat.unit === "week" ? 7 : 1));
  return repeat.ends.on && day > repeat.ends.on ? null : day;
}

/** What belongs to a task and isn't on its row: its notes, its history, its links and who hears about it. */
export class TaskExtras {
  private readonly muted = new Set<string>();
  private readonly feeds = new Map<string, TaskFeedItem[]>();
  private links: { from: string; relation: TaskRelation; to: string }[] = [];

  hears(id: string, on: boolean) {
    if (on) this.muted.delete(id);
    else this.muted.add(id);
    return { subscribed: on };
  }

  isHeard = (id: string): boolean => !this.muted.has(id);

  add(taskId: string, item: TaskFeedItem): TaskFeedItem {
    this.feeds.set(taskId, [item, ...this.feed(taskId)]);
    return item;
  }

  event(taskId: string, id: string, event: "done" | "reopened", actor: TaskFeedPerson | null, created_at = minutesAgo(0)) {
    this.add(taskId, { kind: "event", id, event, from: null, to: null, from_user: null, to_user: null, actor, created_at });
  }

  /** Newest first. */
  feed = (taskId: string): TaskFeedItem[] => this.feeds.get(taskId) ?? [];

  editNote(taskId: string, noteId: string, body: string): TaskFeedItem | undefined {
    const items = this.feed(taskId).map((item) => (item.id === noteId ? { ...item, body, edited_at: minutesAgo(0) } : item)) as TaskFeedItem[];
    this.feeds.set(taskId, items);
    return items.find(({ id }) => id === noteId);
  }

  dropNote(taskId: string, noteId: string) {
    this.feeds.set(taskId, this.feed(taskId).filter(({ id }) => id !== noteId));
  }

  link(from: string, relation: TaskRelation, to: string) {
    this.unlink(from, relation, to);
    this.links.push({ from, relation, to });
  }

  unlink(from: string, relation: TaskRelation, to: string) {
    this.links = this.links.filter((one) =>
      !(one.from === from && one.to === to && one.relation === relation) &&
      !(one.from === to && one.to === from && one.relation === OTHER_SIDE[relation]));
  }

  linksOf(taskId: string, tasks: Task[]): { data: TaskLink[] } {
    const mine = this.links.flatMap(({ from, relation, to }) => {
      if (from === taskId) return [{ relation, other: to }];
      return to === taskId ? [{ relation: OTHER_SIDE[relation], other: from }] : [];
    });
    return {
      data: mine.flatMap(({ relation, other }) => {
        const task = tasks.find(({ id }) => id === other);
        return task ? [{ relation, task_id: task.id, number: task.number ?? 0, title: task.title, done: task.done_at !== null }] : [];
      }),
    };
  }
}

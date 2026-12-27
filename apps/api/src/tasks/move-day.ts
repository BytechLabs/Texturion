import type { StoredPlan } from "./dispatch";
import { hearsAbout, hoursOn, instantAt, plannerWeek, USUAL_END, USUAL_START, wallClock, wallTime } from "./planner";
import type { BookingToSave, PlannerWarning } from "./planner";

type Block = StoredPlan["blocks"][number];

export interface DayMove {
  /** The day the visits go to, picked here when nobody has picked one. */
  to: string;
  visits: {
    task_id: string;
    title: string;
    date: string;
    start: string;
    end: string;
    assignee_ids: string[];
    warning: PlannerWarning | null;
  }[];
  /** What to send to save it. */
  save: BookingToSave[];
  remove: string[];
  /** Tasks whose customer is told about the change. */
  texts: string[];
  /** Days with no room for any of them, so nobody chooses one. */
  full: string[];
}

const QUARTER_HOUR = 15 * 60_000;
const ms = Date.parse;

/** Two parts of the calendar as one. */
export function joinedPlans(first: StoredPlan, second: StoredPlan): StoredPlan {
  const byId = <T extends { id: string }>(rows: T[]) => [...new Map(rows.map((row) => [row.id, row])).values()];
  const otherDays = new Map(second.members.map((member) => [member.id, member.availability]));
  return {
    ...first,
    days: [...new Map([...first.days, ...second.days].map((day) => [day.date, day])).values()]
      .toSorted((a, b) => a.date.localeCompare(b.date)),
    members: first.members.map((member) => ({
      ...member, availability: { ...otherDays.get(member.id), ...member.availability },
    })),
    tasks: byId([...first.tasks, ...second.tasks]),
    blocks: byId([...first.blocks, ...second.blocks]).toSorted((a, b) => ms(a.starts_at) - ms(b.starts_at)),
  };
}

/**
 * Where a day's visits land when the day is moved, or one person's day is given to somebody else.
 * A visit keeps its time and its crew. When that time is taken it goes in the next gap, on the next day if it has to.
 */
export function dayMove(plan: StoredPlan, ask: {
  from: string;
  to?: string;
  /** Only this person's visits. */
  person?: string;
  /** Who goes in their place. */
  giveTo?: string;
}, now: number): DayMove {
  const { from, person, giveTo } = ask;
  const tasks = new Map(plan.tasks.map((task) => [task.id, task]));
  const dateOf = (block: Block) => wallClock(ms(block.starts_at), plan.timezone).date;

  const visits = new Map<string, Block[]>();
  for (const block of plan.blocks) {
    const task = tasks.get(block.task_id);
    if (!task || task.done || dateOf(block) !== from || ms(block.ends_at) <= now) continue;
    const key = block.assignee_id === null ? block.id : `${block.task_id}/${ms(block.starts_at)}/${ms(block.ends_at)}`;
    visits.set(key, [...visits.get(key) ?? [], block]);
  }
  const moving = [...visits.values()].filter((crew) => !person || crew.some((block) => block.assignee_id === person));
  const busy = plan.blocks.filter((block) => block.assignee_id !== null && !moving.flat().includes(block))
    .map((block) => ({ ...block, date: dateOf(block) }));

  const isOff = (day: StoredPlan["days"][number], people: string[]) =>
    people.length === 0 ? day.closed : people.some((id) => hoursOn(plan, day, id).off);
  const going = (crew: Block[]) => [...new Set(crew.flatMap(({ assignee_id }) =>
    giveTo && assignee_id === person ? [giveTo] : assignee_id ?? []))];
  const today = wallClock(now, plan.timezone).date;
  const everybody = [...new Set(moving.flatMap(going))];
  const later = plan.days.filter((day) => day.date > from && day.date >= today);
  const to = ask.to ?? (giveTo ? from : (later.find((day) => everybody.length === 0
    ? !day.closed : everybody.some((id) => !hoursOn(plan, day, id).off)) ?? later[0])?.date ?? from);

  const isTaken = (people: string[], start: number, end: number) => busy.some((block) =>
    people.includes(block.assignee_id ?? "") && ms(block.starts_at) < end && ms(block.ends_at) > start);
  /** When everybody going has started, and when the first of them stops. */
  const workday = (day: StoredPlan["days"][number], people: string[]) => {
    const hours = people.length > 0 ? people.map((id) => hoursOn(plan, day, id)) : [{ opens: day.opens_at, closes: day.closes_at }];
    const usual = (time: string, otherwise: string) => instantAt(day.date, time, plan.timezone) ?? ms(otherwise);
    return {
      opens: Math.max(...hours.map(({ opens }) => opens ? ms(opens) : usual(USUAL_START, day.start))),
      closes: Math.min(...hours.map(({ closes }) => closes ? ms(closes) : usual(USUAL_END, day.end))),
    };
  };
  const staying = [...busy];
  const isAsked = (day: StoredPlan["days"][number]) => day.date === (ask.to ?? (giveTo && from));
  /** Not on a day off, unless that day was asked for, and not twice on the same task in one day. */
  const canGo = (day: StoredPlan["days"][number], crew: Block[], asked: boolean) => {
    const people = going(crew);
    return (asked || !isOff(day, people)) && (day.date === from || !staying.some((block) =>
      block.task_id === crew[0].task_id && block.date === day.date && people.includes(block.assignee_id ?? "")));
  };
  const lengthOf = ([{ starts_at, ends_at }]: Block[]) => ms(ends_at) - ms(starts_at);
  const sameTime = (date: string, [{ starts_at }]: Block[]) => date === from
    ? ms(starts_at)
    : instantAt(date, wallClock(ms(starts_at), plan.timezone).time, plan.timezone) ?? ms(starts_at);

  const atSameTime = (day: StoredPlan["days"][number], crew: Block[], asked = isAsked(day)): number | null => {
    const people = going(crew);
    const start = sameTime(day.date, crew);
    const end = start + lengthOf(crew);
    if (!canGo(day, crew, asked) || (day.date !== from && start < now) || isTaken(people, start, end)) return null;
    const { opens, closes } = workday(day, people);
    const source = plan.days.find(({ date }) => date === from);
    const before = source && workday(source, crew.flatMap(({ assignee_id }) => assignee_id ?? []));
    // Evening work stays in the evening.
    const wasOutside = !before || before.opens > ms(crew[0].starts_at) || before.closes < ms(crew[0].ends_at);
    return people.length === 0 || wasOutside || (start >= opens && end <= closes) ? start : null;
  };
  const inNextGap = (day: StoredPlan["days"][number], crew: Block[], asked = isAsked(day)): number | null => {
    if (!canGo(day, crew, asked)) return null;
    const people = going(crew);
    const { opens, closes } = workday(day, people);
    const first = Math.max(opens, Math.ceil(now / QUARTER_HOUR) * QUARTER_HOUR);
    const ends = busy.flatMap((block) => people.includes(block.assignee_id ?? "") && ms(block.ends_at) > first ? [ms(block.ends_at)] : []);
    return [first, ...ends.toSorted((a, b) => a - b)].find((start) =>
      start + lengthOf(crew) <= closes && !isTaken(people, start, start + lengthOf(crew))) ?? null;
  };

  // Before anything is placed, and as if each day was asked for.
  const full = plan.days.filter((day) => day.date >= today && moving.length > 0
    && moving.every((crew) => (atSameTime(day, crew, true) ?? inNextGap(day, crew, true)) === null)).map(({ date }) => date);

  const placed = new Map<Block[], Pick<Block, "starts_at" | "ends_at">>();
  const place = (crew: Block[], start: number) => {
    const times = { starts_at: new Date(start).toISOString(), ends_at: new Date(start + lengthOf(crew)).toISOString() };
    placed.set(crew, times);
    for (const id of going(crew)) {
      busy.push({ ...crew[0], ...times, assignee_id: id, date: wallClock(start, plan.timezone).date });
    }
  };
  const [asked, ...following] = plan.days.filter((day) => day.date >= to);
  // Visits that can keep their time go first, so nothing else takes it.
  for (const crew of moving) {
    const start = asked && atSameTime(asked, crew);
    if (typeof start === "number") place(crew, start);
  }
  for (const crew of moving) {
    if (placed.has(crew)) continue;
    let start = asked ? inNextGap(asked, crew) : null;
    for (const day of following) start ??= atSameTime(day, crew) ?? inNextGap(day, crew);
    // With no room anywhere it still goes where it was asked to, and the warning says what is wrong.
    place(crew, start ?? sameTime(to, crew));
  }

  const remove: string[] = [];
  const moved = new Map<string, Block>();
  for (const [crew, times] of placed) {
    const isThere = crew.some(({ assignee_id }) => assignee_id === giveTo);
    for (const block of crew) {
      const isGiven = giveTo !== undefined && block.assignee_id === person;
      if (isGiven && isThere) remove.push(block.id);
      else moved.set(block.id, { ...block, ...times, assignee_id: isGiven ? giveTo : block.assignee_id });
    }
  }
  const week = plannerWeek({
    ...plan,
    blocks: plan.blocks.filter((block) => !remove.includes(block.id)).map((block) => moved.get(block.id) ?? block)
      .toSorted((a, b) => ms(a.starts_at) - ms(b.starts_at)),
  }, now);
  const booked = new Map(week.bookings.map((booking) => [booking.id, booking]));
  const textable = new Map(week.tasks.map(({ id, customer_text }) => [id, customer_text?.on ? customer_text : null]));
  const texts = new Set<string>();
  const save = plan.blocks.flatMap((block) => {
    const booking = booked.get(block.id);
    const after = moved.get(block.id);
    if (!booking || !after) return [];
    const isLater = ms(after.starts_at) !== ms(block.starts_at);
    const text = textable.get(block.task_id);
    if (isLater && text && hearsAbout(text, `${booking.date}T${booking.start}`, wallTime(wallClock(ms(block.starts_at), plan.timezone)))) {
      texts.add(block.task_id);
    }
    const { warning: _, ...rest } = booking;
    return isLater || after.assignee_id !== block.assignee_id ? [rest] : [];
  });
  const landed = [...placed.keys()].map((crew) => {
    const kept = crew.flatMap(({ id }) => booked.get(id) ?? []);
    const [{ task_id, date, start, end }] = kept;
    return {
      task_id, title: tasks.get(task_id)?.title ?? "", date, start, end,
      assignee_ids: kept.flatMap(({ assignee_id }) => assignee_id ?? []),
      warning: kept.find(({ warning }) => warning)?.warning ?? null,
    };
  }).toSorted((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
  // With no day asked for, it is the first one there was room on.
  const day = ask.to ?? landed.at(0)?.date ?? to;
  return { to: day, visits: landed, save, remove, texts: [...texts], full: full.filter((date) => date !== day) };
}

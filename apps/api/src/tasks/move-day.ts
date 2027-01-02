import type { StoredPlan } from "./dispatch";
import { canBeLateFor, hearsAbout, hoursOn, instantAt, plannerWeek, USUAL_END, USUAL_START, wallClock, wallTime } from "./planner";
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
    /** The time it had, when it has to change on its own day. */
    was: { start: string; end: string } | null;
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

export interface LateDay extends DayMove {
  /** With the customer's name, when there is one, and whether no text reaches them, so that somebody calls. */
  visits: (DayMove["visits"][number] & { customer: string | null; untold: boolean })[];
}

const MINUTE = 60_000;
const QUARTER_HOUR = 15 * MINUTE;
/** What stays free for the road when a delay takes up the time between two visits. */
const ROAD = 30 * MINUTE;
const ms = Date.parse;

type Times = Pick<Block, "starts_at" | "ends_at">;

const lengthOf = ([{ starts_at, ends_at }]: Block[]) => ms(ends_at) - ms(starts_at);
const timesFrom = (start: number, crew: Block[]): Times =>
  ({ starts_at: new Date(start).toISOString(), ends_at: new Date(start + lengthOf(crew)).toISOString() });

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

/** The visits of a day that can still move, each with everybody who goes to it. */
function visitsOn(plan: StoredPlan, date: string, person: string | undefined, canMove: (block: Block) => boolean): Block[][] {
  const open = new Set(plan.tasks.flatMap((task) => (task.done ? [] : [task.id])));
  const visits = new Map<string, Block[]>();
  for (const block of plan.blocks) {
    if (!open.has(block.task_id) || wallClock(ms(block.starts_at), plan.timezone).date !== date || !canMove(block)) continue;
    const key = block.assignee_id === null ? block.id : `${block.task_id}/${ms(block.starts_at)}/${ms(block.ends_at)}`;
    visits.set(key, [...visits.get(key) ?? [], block]);
  }
  return [...visits.values()].filter((crew) => !person || crew.some((block) => block.assignee_id === person));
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
  const dateOf = (block: Block) => wallClock(ms(block.starts_at), plan.timezone).date;
  const moving = visitsOn(plan, from, person, (block) => ms(block.ends_at) > now);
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

  const placed = new Map<Block[], Times>();
  const place = (crew: Block[], start: number) => {
    const times = timesFrom(start, crew);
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

  const landed = landing(plan, placed, now, giveTo ? { from: person, to: giveTo } : undefined);
  // With no day asked for, it is the first one there was room on.
  const day = ask.to ?? landed.visits.at(0)?.date ?? to;
  return { ...landed, to: day, full: full.filter((date) => date !== day) };
}

/**
 * Where somebody's visits land when they run late. The next one moves by all of it, counted from when its customer
 * was told that they'd be there, if that is later than its time. After that, free time between two visits takes up
 * the delay, so one far enough away stays where it is. Work that is under way stays too.
 */
export function dayLater(
  plan: StoredPlan, ask: { date: string; person: string; minutes: number; promised?: number | null }, now: number,
): LateDay {
  const visits = visitsToBeLateFor(plan, ask, now);
  const placed = new Map<Block[], Times>();
  let delay = ask.minutes * MINUTE;
  let free: number | null = null;
  for (const crew of visits) {
    const start = ms(crew[0].starts_at);
    if (free === null && ask.promised) {
      delay += Math.ceil(Math.max(ask.promised - start, 0) / QUARTER_HOUR) * QUARTER_HOUR;
    } else if (free !== null) {
      const left = Math.max(delay - Math.max(start - free - ROAD, 0), 0);
      delay = Math.min(Math.ceil(left / QUARTER_HOUR) * QUARTER_HOUR, delay);
    }
    placed.set(crew, timesFrom(start + delay, crew));
    free = Math.max(free ?? 0, start + lengthOf(crew));
  }
  const { visits: landed, ...change } = landing(plan, placed, now);
  // One that keeps its time would only be read as one that moves.
  const moved = landed.filter((visit) => visit.was).map((visit) => {
    const task = plan.tasks.find(({ id }) => id === visit.task_id);
    const customer = task?.customer ?? null;
    return { ...visit, customer, untold: !task?.customer_text && Boolean(customer ?? task?.conversation_id) };
  });
  return { ...change, visits: moved, to: ask.date, full: [] };
}

/** What somebody still has that day, soonest first. */
function visitsToBeLateFor(plan: StoredPlan, { date, person }: { date: string; person: string }, now: number): Block[][] {
  return visitsOn(plan, date, person, (block) => canBeLateFor(block, now))
    .toSorted(([a], [b]) => ms(a.starts_at) - ms(b.starts_at));
}

/** The conversation with the customer somebody is late for first. */
export function firstToHearOfIt(plan: StoredPlan, ask: { date: string; person: string }, now: number): string | null {
  const taskId = visitsToBeLateFor(plan, ask, now).at(0)?.[0].task_id;
  return plan.tasks.find(({ id }) => id === taskId)?.conversation_id ?? null;
}

/** What the visits look like where they were placed, and what to send to save it. */
function landing(
  plan: StoredPlan, placed: ReadonlyMap<Block[], Times>, now: number,
  given?: { from?: string; to: string },
): Pick<DayMove, "visits" | "save" | "remove" | "texts"> {
  const remove: string[] = [];
  const moved = new Map<string, Block>();
  for (const [crew, times] of placed) {
    const isThere = crew.some(({ assignee_id }) => assignee_id === given?.to);
    for (const block of crew) {
      const isGiven = given !== undefined && block.assignee_id === given.from;
      if (isGiven && isThere) remove.push(block.id);
      else moved.set(block.id, { ...block, ...times, assignee_id: isGiven ? given.to : block.assignee_id });
    }
  }
  const week = plannerWeek({
    ...plan,
    blocks: plan.blocks.filter((block) => !remove.includes(block.id)).map((block) => moved.get(block.id) ?? block)
      .toSorted((a, b) => ms(a.starts_at) - ms(b.starts_at)),
  }, now);
  const booked = new Map(week.bookings.map((booking) => [booking.id, booking]));
  const textable = new Map(week.tasks.map(({ id, customer_text }) => [id, customer_text]));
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
  const titles = new Map(plan.tasks.map(({ id, title }) => [id, title]));
  const visits = [...placed.keys()].map((crew) => {
    const kept = crew.flatMap(({ id }) => booked.get(id) ?? []);
    const [{ task_id, date, start, end }] = kept;
    const [was, until] = [crew[0].starts_at, crew[0].ends_at].map((time) => wallClock(ms(time), plan.timezone));
    return {
      task_id, title: titles.get(task_id) ?? "", date, start, end,
      was: was.time === start && until.time === end ? null : { start: was.time, end: until.time },
      assignee_ids: kept.flatMap(({ assignee_id }) => assignee_id ?? []),
      warning: kept.find(({ warning }) => warning)?.warning ?? null,
    };
  }).toSorted((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
  return { visits, save, remove, texts: [...texts] };
}

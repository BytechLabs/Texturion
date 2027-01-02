import type { StoredPlan } from "./dispatch";
import {
  canBeLateFor, hearsAbout, hoursOn, instantAt, plannerWeek, USUAL_END, USUAL_START, wallClock, wallTime, withOfferedTimes,
} from "./planner";
import type { BookingToSave, PlannerWarning } from "./planner";

type Block = StoredPlan["blocks"][number];

export interface DayMove {
  /** The day the visits go to, picked here when nobody has picked one. */
  to: string;
  visits: {
    /** The bookings it is made of, one for each person, so an app knows which visit of the day this was. */
    ids: string[];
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
 * With `share`, each visit goes to whoever is free at its time. Only on a later day can it be the person themselves.
 */
export function dayMove(plan: StoredPlan, ask: {
  from: string;
  to?: string;
  /** Only this person's visits. */
  person?: string;
  /** Who goes in their place. */
  giveTo?: string;
  /** Everybody who could, so that each visit gets whoever is free. */
  share?: readonly string[];
  /** Bookings whose visits stay where they are. */
  keep?: string[];
}, now: number): DayMove {
  const { from, person, giveTo, share, keep = [] } = ask;
  const dateOf = (block: Block) => wallClock(ms(block.starts_at), plan.timezone).date;
  const moving = visitsOn(plan, from, person, (block) => ms(block.ends_at) > now)
    .filter((crew) => !crew.some(({ id }) => keep.includes(id)));
  // Somebody whose time is out with a customer isn't free then.
  const busy = (share ? withOfferedTimes(plan) : plan).blocks
    .filter((block) => block.assignee_id !== null && !moving.flat().some(({ id }) => id === block.id))
    .map((block) => ({ ...block, date: dateOf(block) }));

  const isOff = (day: StoredPlan["days"][number], people: string[]) =>
    people.length === 0 ? day.closed : people.some((id) => hoursOn(plan, day, id).off);
  /** Who goes in their place, for each visit that has its place. */
  const covered = new Map<Block[], string | undefined>();
  const going = (crew: Block[], instead = covered.has(crew) ? covered.get(crew) : giveTo) => [...new Set(crew.flatMap(({ assignee_id }) =>
    instead && assignee_id === person ? [instead] : assignee_id ?? []))];
  const today = wallClock(now, plan.timezone).date;
  const everybody = [...new Set(moving.flatMap((crew) => going(crew)))];
  const later = plan.days.filter((day) => day.date > from && day.date >= today);
  const to = ask.to ?? (giveTo || share ? from : (later.find((day) => everybody.length === 0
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
  const isAsked = (day: StoredPlan["days"][number]) => !share && day.date === (ask.to ?? (giveTo && from));
  /** Not on a day off, unless that day was asked for, and not twice on the same task in one day. */
  const canGo = (day: StoredPlan["days"][number], crew: Block[], people: string[], asked: boolean) =>
    (asked || !isOff(day, people)) && (day.date === from || !staying.some((block) =>
      block.task_id === crew[0].task_id && block.date === day.date && people.includes(block.assignee_id ?? "")));
  const sameTime = (date: string, [{ starts_at }]: Block[]) => date === from
    ? ms(starts_at)
    : instantAt(date, wallClock(ms(starts_at), plan.timezone).time, plan.timezone) ?? ms(starts_at);

  const atSameTime = (day: StoredPlan["days"][number], crew: Block[], instead = giveTo, asked = isAsked(day)): number | null => {
    const people = going(crew, instead);
    const start = sameTime(day.date, crew);
    const end = start + lengthOf(crew);
    if (!canGo(day, crew, people, asked) || (day.date !== from && start < now) || isTaken(people, start, end)) return null;
    const { opens, closes } = workday(day, people);
    const source = plan.days.find(({ date }) => date === from);
    const before = source && workday(source, crew.flatMap(({ assignee_id }) => assignee_id ?? []));
    // Evening work stays in the evening.
    const wasOutside = !before || before.opens > ms(crew[0].starts_at) || before.closes < ms(crew[0].ends_at);
    return people.length === 0 || wasOutside || (start >= opens && end <= closes) ? start : null;
  };
  const inNextGap = (day: StoredPlan["days"][number], crew: Block[], instead = giveTo, asked = isAsked(day)): number | null => {
    const people = going(crew, instead);
    if (!canGo(day, crew, people, asked)) return null;
    const { opens, closes } = workday(day, people);
    const first = Math.max(opens, Math.ceil(now / QUARTER_HOUR) * QUARTER_HOUR);
    const ends = busy.flatMap((block) => people.includes(block.assignee_id ?? "") && ms(block.ends_at) > first ? [ms(block.ends_at)] : []);
    return [first, ...ends.toSorted((a, b) => a - b)].find((start) =>
      start + lengthOf(crew) <= closes && !isTaken(people, start, start + lengthOf(crew))) ?? null;
  };

  /** How much somebody has that day, with what they were given just now. */
  const workOn = (date: string, id: string) => busy.filter((block) => block.assignee_id === id && block.date === date)
    .reduce((sum, block) => sum + ms(block.ends_at) - ms(block.starts_at), 0);
  /**
   * Who can go instead, the best first: whoever got another visit of this task, or is on it, then whoever has the least
   * that day. On the day they can't come, the person themselves isn't one of them.
   */
  const standIns = (date: string, crew: Block[]): (string | undefined)[] => {
    if (!share) return [giveTo];
    const [{ task_id }] = crew;
    const onIt = plan.tasks.find((task) => task.id === task_id)?.assignee_ids ?? [];
    const rank = (id: string) => [
      [...covered].some(([other, instead]) => instead === id && other[0].task_id === task_id), onIt.includes(id),
    ].filter(Boolean).length;
    return [...(date === from ? [] : [person]), ...share.filter((id) => id !== person && !crew.some(({ assignee_id }) => assignee_id === id))
      .toSorted((a, b) => rank(b) - rank(a) || workOn(date, a) - workOn(date, b))];
  };
  const placed = new Map<Block[], Times>();
  const place = (crew: Block[], start: number, instead: string | undefined) => {
    const times = timesFrom(start, crew);
    placed.set(crew, times);
    covered.set(crew, instead === person ? undefined : instead);
    for (const id of going(crew)) {
      busy.push({ ...crew[0], ...times, assignee_id: id, date: wallClock(start, plan.timezone).date });
    }
  };
  type Placing = (day: StoredPlan["days"][number], crew: Block[], instead: string | undefined, asked?: boolean) => number | null;
  /** The best of those who can, or whoever can soonest. */
  const find = (day: StoredPlan["days"][number], crew: Block[], how: Placing, asked?: boolean) => standIns(day.date, crew)
    .flatMap((instead) => {
      const start = how(day, crew, instead, asked);
      return start === null ? [] : [{ start, instead }];
    }).toSorted((a, b) => a.start - b.start).at(0);

  // Before anything is placed, and as if each day was asked for. Nobody is given a visit on their own day off.
  const full = plan.days.filter((day) => day.date >= today && moving.length > 0
    && moving.every((crew) => !(find(day, crew, atSameTime, !share) ?? find(day, crew, inNextGap, !share)))).map(({ date }) => date);

  const [asked, ...following] = plan.days.filter((day) => day.date >= to);
  // Visits that can keep their time go first, so nothing else takes it.
  for (const crew of moving) {
    const same = asked && find(asked, crew, atSameTime);
    if (same) place(crew, same.start, same.instead);
  }
  for (const crew of moving) {
    if (placed.has(crew)) continue;
    let found = asked && find(asked, crew, inNextGap);
    for (const day of following) found ??= find(day, crew, atSameTime) ?? find(day, crew, inNextGap);
    // With no room anywhere it still goes where it was asked to, and the warning says what is wrong.
    place(crew, found?.start ?? sameTime(to, crew), found ? found.instead : giveTo);
  }

  const landed = landing(plan, placed, now, { given: person && (giveTo || share) ? { from: person, to: covered } : undefined });
  // With no day asked for, it is the one most of them go to, and the first of those.
  const landedOn = (date: string) => landed.visits.filter((visit) => visit.date === date).length;
  const [most] = landed.visits.map(({ date }) => date).toSorted((a, b) => landedOn(b) - landedOn(a) || a.localeCompare(b));
  const day = ask.to ?? most ?? to;
  return { ...landed, to: day, full: full.filter((date) => date !== day) };
}

/** When a customer was told that somebody would be there, and whether they are still on the road. */
export interface Promised {
  at: number;
  driving: boolean;
}

interface Late {
  date: string;
  person: string;
  /** By the customer's conversation. */
  promised?: ReadonlyMap<string, Promised>;
}

/**
 * Where somebody's visits land when they run late. The next one moves by all of it. When its customer was told a
 * later time than the one it is booked for, that is the time they know, so it counts from there and is what it was.
 * After that, free time between two visits takes up the delay, so one far enough away stays where it is. Work that
 * is under way stays too.
 */
export function dayLater(plan: StoredPlan, ask: Late & { minutes: number }, now: number): LateDay {
  const visits = visitsToBeLateFor(plan, ask, now);
  const placed = new Map<Block[], Times>();
  const known = new Map<Block[], Times>();
  let delay = ask.minutes * MINUTE;
  let free: number | null = null;
  for (const crew of visits) {
    const start = ms(crew[0].starts_at);
    if (free === null) {
      const told = Math.max(ask.promised?.get(conversationOf(plan, crew) ?? "")?.at ?? start, start);
      delay += told - start;
      known.set(crew, timesFrom(told, crew));
    } else {
      const left = Math.max(delay - Math.max(start - free - ROAD, 0), 0);
      delay = Math.min(Math.ceil(left / QUARTER_HOUR) * QUARTER_HOUR, delay);
    }
    placed.set(crew, timesFrom(start + delay, crew));
    free = Math.max(free ?? 0, start + lengthOf(crew));
  }
  const { visits: landed, ...change } = landing(plan, placed, now, { known });
  // One that keeps its time would only be read as one that moves.
  const moved = landed.filter((visit) => visit.was).map((visit) => {
    const task = plan.tasks.find(({ id }) => id === visit.task_id);
    const customer = task?.customer ?? null;
    return { ...visit, customer, untold: !task?.customer_text && Boolean(customer ?? task?.conversation_id) };
  });
  return { ...change, visits: moved, to: ask.date, full: [] };
}

const conversationOf = (plan: StoredPlan, [{ task_id }]: Block[]) =>
  plan.tasks.find(({ id }) => id === task_id)?.conversation_id ?? null;

/** What somebody has that day, soonest first: what should have begun a while ago, and what they can still be late for. */
function visitsByTheClock(plan: StoredPlan, { date, person }: Late, now: number): [begun: Block[][], ahead: Block[][]] {
  const visits = visitsOn(plan, date, person, () => true).toSorted(([a], [b]) => ms(a.starts_at) - ms(b.starts_at));
  return [visits.filter(([block]) => !canBeLateFor(block, now)), visits.filter(([block]) => canBeLateFor(block, now))];
}

/** Whoever is still driving to the one that should have begun last hasn't started there, whatever the calendar says. */
function visitsToBeLateFor(plan: StoredPlan, ask: Late, now: number): Block[][] {
  const [begun, ahead] = visitsByTheClock(plan, ask, now);
  const last = begun.at(-1);
  const conversation = last && conversationOf(plan, last);
  const isOnTheRoad = conversation && ask.promised?.get(conversation)?.driving
    && !ahead.some((crew) => conversationOf(plan, crew) === conversation);
  return last && isOnTheRoad ? [last, ...ahead] : ahead;
}

/** The conversations with the customers somebody may have told when they'd come, before running late for them. */
export function mayExpectThem(plan: StoredPlan, ask: Late, now: number): string[] {
  const [begun, ahead] = visitsByTheClock(plan, ask, now);
  return [...new Set([begun.at(-1), ahead.at(0)].flatMap((crew) => (crew && conversationOf(plan, crew)) ?? []))];
}

/** What the visits look like where they were placed, and what to send to save it. */
function landing(
  plan: StoredPlan, placed: ReadonlyMap<Block[], Times>, now: number,
  { given, known }: {
    /** Who goes instead of this person, for each visit that goes to somebody else. */
    given?: { from: string; to: ReadonlyMap<Block[], string | undefined> };
    /** The time a customer knows, where that isn't the one in the calendar. */
    known?: ReadonlyMap<Block[], Times>;
  },
): Pick<DayMove, "visits" | "save" | "remove" | "texts"> {
  const remove: string[] = [];
  const moved = new Map<string, Block>();
  for (const [crew, times] of placed) {
    const instead = given?.to.get(crew);
    const isThere = crew.some(({ assignee_id }) => assignee_id === instead);
    for (const block of crew) {
      const isGiven = instead !== undefined && block.assignee_id === given?.from;
      if (isGiven && isThere) remove.push(block.id);
      else moved.set(block.id, { ...block, ...times, assignee_id: isGiven ? instead : block.assignee_id });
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
    const before = known?.get(crew) ?? crew[0];
    const [was, until] = [before.starts_at, before.ends_at].map((time) => wallClock(ms(time), plan.timezone));
    return {
      ids: crew.map(({ id }) => id), task_id, title: titles.get(task_id) ?? "", date, start, end,
      was: was.time === start && until.time === end ? null : { start: was.time, end: until.time },
      assignee_ids: kept.flatMap(({ assignee_id }) => assignee_id ?? []),
      warning: kept.find(({ warning }) => warning)?.warning ?? null,
    };
  }).toSorted((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
  return { visits, save, remove, texts: [...texts] };
}

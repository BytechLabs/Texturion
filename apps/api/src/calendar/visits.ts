/**
 * D221 - booked visits in a connected Google or Outlook calendar.
 *
 * Visits go one way, unlike a due date (D137): moving one can text the
 * customer, so that happens in Planner. The database compares the bookings with
 * what was last written (`api_calendar_visit_changes`) and this makes the
 * calendar match. An event dragged to another time goes back to the booked
 * one. An event its person deleted stays deleted until the visit changes.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { addressLine } from "../tasks/address-line";
import type { TaskAddress } from "../tasks/address-line";
import {
  hashCalendarDescription,
  normalizeCalendarText,
  taskLinkUrl,
} from "./providers/normalize";
import { CalendarProviderError } from "./providers/types";
import type {
  CalendarChangeNotice,
  CalendarProvider,
  CalendarRemoteEvent,
} from "./providers/types";
import type { CalendarScheduleSnapshot } from "./sync";

const CONNECTIONS_PER_RUN = 25;
const CHANGES_PER_PASS = 25;
const LEASE_SECONDS = 180;
/** Stop starting new writes well before the lease runs out. */
const PASS_MS = 120_000;

export interface CalendarVisitSync {
  connection_id: string;
  generation: number;
  attempts: number;
}

export interface CalendarVisitChange extends TaskAddress {
  /** `recover`: the create was asked for and its answer never recorded. */
  action: "recover" | "create" | "replace" | "update" | "check" | "delete";
  event_id: string | null;
  booking_id: string;
  task_id: string;
  provider_event_id: string | null;
  /** Null, like every other detail but the times, once nobody wants the visit. */
  title: string | null;
  description: string | null;
  starts_at: string;
  ends_at: string;
  content_hash: string | null;
}

export interface CalendarVisitStore {
  claim(workerId: string, leaseSeconds: number): Promise<CalendarVisitSync | null>;
  changes(connectionId: string, limit: number): Promise<CalendarVisitChange[]>;
  /** The new row's id, or null when the booking already has one. */
  begin(connectionId: string, change: CalendarVisitChange): Promise<string | null>;
  record(input: {
    eventId: string;
    providerEventId: string;
    version: string | null;
    contentHash: string | null;
    change: CalendarVisitChange;
    letGo?: boolean;
  }): Promise<void>;
  forget(eventId: string, leftBehind?: boolean): Promise<void>;
  finish(input: {
    sync: CalendarVisitSync;
    workerId: string;
    more: boolean;
    retrySeconds: number | null;
    errorCode: string | null;
  }): Promise<void>;
  noteChanges(connectionId: string, notices: CalendarChangeNotice[]): Promise<void>;
}

export interface CalendarVisitConnection {
  id: string;
  provider_account_id: string;
  selected_calendar_id: string;
  selected_calendar_timezone: string;
}

interface VisitPass {
  store: CalendarVisitStore;
  connection: CalendarVisitConnection;
  provider: CalendarProvider;
  accessToken: string;
  appOrigin: string;
}

const isKind = (error: unknown, kind: CalendarProviderError["kind"]) =>
  error instanceof CalendarProviderError && error.kind === kind;

async function visitWrite(pass: VisitPass, change: CalendarVisitChange) {
  const description = normalizeCalendarText(change.description ?? "");
  const schedule: CalendarScheduleSnapshot = {
    start: new Date(change.starts_at).toISOString(),
    end: new Date(change.ends_at).toISOString(),
    timeZone: pass.connection.selected_calendar_timezone,
    // A visit that is recovered only to be deleted has no title any more.
    title: normalizeCalendarText(change.title ?? "Loonext"),
    descriptionHash: await hashCalendarDescription(description),
  };
  return {
    accessToken: pass.accessToken,
    calendarId: pass.connection.selected_calendar_id,
    schedule,
    description,
    taskUrl: taskLinkUrl(pass.appOrigin, change.task_id),
    location: addressLine(change) ?? "",
    connectedAccountEmail: pass.connection.provider_account_id,
  };
}

async function createVisit(
  pass: VisitPass,
  change: CalendarVisitChange,
  eventId: string,
  recovering: boolean,
): Promise<void> {
  let remote: CalendarRemoteEvent;
  try {
    remote = await pass.provider.createEvent({
      ...(await visitWrite(pass, change)),
      idempotencyKey: `visit:${eventId}`,
    });
  } catch (error) {
    // Refused outright, so there is no event to keep track of.
    if (
      error instanceof CalendarProviderError &&
      error.operation === "create event" &&
      error.kind !== "precondition" &&
      error.status !== null &&
      error.status >= 400 &&
      error.status < 500
    ) {
      await pass.store.forget(eventId);
    }
    throw error;
  }
  await pass.store.record({
    eventId,
    providerEventId: remote.instanceId,
    version: remote.version,
    // A recovered event may say what the visit was then, so it is written again.
    contentHash: recovering ? null : change.content_hash,
    change,
    letGo: remote.inbound.kind === "removed",
  });
}

async function readVisit(
  pass: VisitPass,
  providerEventId: string,
): Promise<CalendarRemoteEvent | null> {
  try {
    const event = await pass.provider.getEvent({
      accessToken: pass.accessToken,
      calendarId: pass.connection.selected_calendar_id,
      instanceId: providerEventId,
      calendarTimeZone: pass.connection.selected_calendar_timezone,
      connectedAccountEmail: pass.connection.provider_account_id,
    });
    return event.inbound.kind === "removed" ? null : event;
  } catch (error) {
    if (isKind(error, "not_found")) return null;
    throw error;
  }
}

async function updateVisit(pass: VisitPass, change: CalendarVisitChange): Promise<void> {
  const eventId = change.event_id!;
  const providerEventId = change.provider_event_id!;
  const current = await readVisit(pass, providerEventId);
  const record = (version: string | null, letGo = false) =>
    pass.store.record({
      eventId,
      providerEventId,
      version,
      contentHash: change.content_hash,
      change,
      letGo,
    });

  if (!current) {
    // Deleted there. A visit that has since changed is news, so it comes back.
    await (change.action === "update" ? replaceVisit(pass, change) : record(null, true));
    return;
  }
  // Writing to an event with guests can email them (D137).
  if (current.hasAttendees || current.hasOnlineMeeting) {
    await record(current.version, true);
    return;
  }
  // Made all-day, or repeating. No partial write turns that back into a visit.
  if (current.inbound.kind !== "scheduled") {
    await deleteVisit(pass, change);
    await startVisit(pass, change);
    return;
  }
  const write = await visitWrite(pass, change);
  if (change.action === "check") {
    const { schedule } = current.inbound;
    if (
      Date.parse(schedule.start) === Date.parse(write.schedule.start) &&
      Date.parse(schedule.end) === Date.parse(write.schedule.end) &&
      schedule.title === write.schedule.title
    ) {
      await record(current.version);
      return;
    }
  }
  if (!current.version) throw new Error("calendar visit has no provider version");
  const remote = await pass.provider.patchEvent({
    ...write,
    instanceId: providerEventId,
    version: current.version,
  });
  await record(remote.version);
}

async function deleteVisit(pass: VisitPass, change: CalendarVisitChange): Promise<void> {
  const eventId = change.event_id!;
  const current = await readVisit(pass, change.provider_event_id!);
  if (!current) {
    await pass.store.forget(eventId);
    return;
  }
  if (!current.version) throw new Error("calendar visit has no provider version");
  const write = {
    accessToken: pass.accessToken,
    calendarId: pass.connection.selected_calendar_id,
    instanceId: change.provider_event_id!,
    version: current.version,
    calendarTimeZone: pass.connection.selected_calendar_timezone,
    connectedAccountEmail: pass.connection.provider_account_id,
  };
  const shared =
    current.hasAttendees || current.hasOnlineMeeting || !current.organizerIsConnectedAccount;
  if (!shared) {
    await pass.provider.deleteEvent(write);
    await pass.store.forget(eventId);
  } else if (pass.provider.name === "google") {
    // Its guests keep their meeting, without the customer's details.
    await pass.provider.scrubEvent(write);
    await pass.store.forget(eventId);
  } else {
    await pass.store.forget(eventId, true);
  }
}

async function startVisit(pass: VisitPass, change: CalendarVisitChange): Promise<void> {
  const eventId = await pass.store.begin(pass.connection.id, change);
  if (eventId) await createVisit(pass, change, eventId, false);
}

/** A new row, because a deleted event's id can never be used again. */
async function replaceVisit(pass: VisitPass, change: CalendarVisitChange): Promise<void> {
  await pass.store.forget(change.event_id!);
  await startVisit(pass, change);
}

async function applyVisitChange(pass: VisitPass, change: CalendarVisitChange): Promise<void> {
  switch (change.action) {
    case "create": {
      return startVisit(pass, change);
    }
    case "recover": {
      return createVisit(pass, change, change.event_id!, true);
    }
    case "replace": {
      return replaceVisit(pass, change);
    }
    case "delete": {
      return deleteVisit(pass, change);
    }
    default: {
      return updateVisit(pass, change);
    }
  }
}

/** Bring due calendars up to date. Returns how many were compared. */
export async function syncCalendarVisits<Connection extends CalendarVisitConnection>(deps: {
  store: CalendarVisitStore;
  connection(id: string): Promise<Connection | null>;
  authorize(
    connection: Connection,
  ): Promise<{ provider: CalendarProvider; accessToken: string }>;
  appOrigin: string;
  workerId: string;
  retrySeconds(error: unknown, attempts: number): number;
  errorCode(error: unknown): string;
  /** Whether the run has no time left for another calendar. */
  outOfTime(): boolean;
}): Promise<number> {
  let compared = 0;
  while (compared < CONNECTIONS_PER_RUN && !deps.outOfTime()) {
    const sync = await deps.store.claim(deps.workerId, LEASE_SECONDS);
    if (!sync) break;
    compared += 1;
    const stopAt = Date.now() + PASS_MS;
    let failure: unknown = null;
    let more = false;
    try {
      const changes = await deps.store.changes(sync.connection_id, CHANGES_PER_PASS);
      // A recovered event still has to be checked against its booking.
      more =
        changes.length === CHANGES_PER_PASS ||
        changes.some((change) => change.action === "recover");
      // Reaching a provider costs a token, so only when there is something to say.
      const connection = changes.length > 0 ? await deps.connection(sync.connection_id) : null;
      if (connection) {
        const pass: VisitPass = {
          store: deps.store,
          connection,
          appOrigin: deps.appOrigin,
          ...(await deps.authorize(connection)),
        };
        for (const change of changes) {
          if (Date.now() > stopAt) {
            more = true;
            break;
          }
          try {
            await applyVisitChange(pass, change);
          } catch (error) {
            // One visit the calendar refuses must not hold up the others.
            failure = error;
            if (isKind(error, "reauth") || isKind(error, "retry")) break;
          }
        }
      }
    } catch (error) {
      failure = error;
    }
    await deps.store.finish({
      sync,
      workerId: deps.workerId,
      more,
      retrySeconds: failure === null ? null : deps.retrySeconds(failure, sync.attempts),
      errorCode: failure === null ? null : deps.errorCode(failure),
    });
  }
  return compared;
}

export function createCalendarVisitStore(db: SupabaseClient): CalendarVisitStore {
  async function rpc(name: string, args: Record<string, unknown>): Promise<unknown> {
    const { data, error } = await db.rpc(name, args);
    if (error) throw new Error(`${name} failed: ${error.message}`);
    return data;
  }
  return {
    async claim(workerId, leaseSeconds) {
      const rows = await rpc("api_claim_calendar_visit_syncs", {
        p_worker_id: workerId,
        p_limit: 1,
        p_lease_seconds: leaseSeconds,
      });
      return ((rows ?? []) as CalendarVisitSync[])[0] ?? null;
    },
    async changes(connectionId, limit) {
      const rows = await rpc("api_calendar_visit_changes", {
        p_connection_id: connectionId,
        p_limit: limit,
      });
      return (rows ?? []) as CalendarVisitChange[];
    },
    async begin(connectionId, change) {
      const id = await rpc("api_begin_calendar_visit", {
        p_connection_id: connectionId,
        p_booking_id: change.booking_id,
        p_task_id: change.task_id,
        p_starts_at: change.starts_at,
        p_ends_at: change.ends_at,
      });
      return (id as string | null) ?? null;
    },
    async record({ eventId, providerEventId, version, contentHash, change, letGo }) {
      await rpc("api_record_calendar_visit", {
        p_event_id: eventId,
        p_provider_event_id: providerEventId,
        p_provider_version: version,
        p_content_hash: contentHash,
        p_starts_at: change.starts_at,
        p_ends_at: change.ends_at,
        p_let_go: letGo ?? false,
      });
    },
    async forget(eventId, leftBehind = false) {
      await rpc("api_forget_calendar_visit", {
        p_event_id: eventId,
        p_left_behind: leftBehind,
      });
    },
    async finish({ sync, workerId, more, retrySeconds, errorCode }) {
      await rpc("api_finish_calendar_visit_sync", {
        p_connection_id: sync.connection_id,
        p_worker_id: workerId,
        p_generation: sync.generation,
        p_more: more,
        p_retry_seconds: retrySeconds,
        p_error_code: errorCode,
      });
    },
    async noteChanges(connectionId, notices) {
      if (notices.length === 0) return;
      await rpc("api_note_calendar_visit_changes", {
        p_connection_id: connectionId,
        p_notices: notices.map((notice) => ({
          id: notice.instanceId,
          version: notice.version,
          removed: notice.removed,
        })),
      });
    },
  };
}

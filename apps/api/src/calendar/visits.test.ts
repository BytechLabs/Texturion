import { describe, expect, it, vi } from "vitest";

import { hashCalendarDescription } from "./providers/normalize";
import { CalendarEventNotFoundError, CalendarProviderError } from "./providers/types";
import type { CalendarProvider, CalendarRemoteEvent } from "./providers/types";
import { syncCalendarVisits } from "./visits";
import type { CalendarVisitChange, CalendarVisitStore } from "./visits";

const CONNECTION = {
  id: "connection-1",
  provider_account_id: "crew@example.test",
  selected_calendar_id: "primary",
  selected_calendar_timezone: "America/Toronto",
};

const VISIT: CalendarVisitChange = {
  action: "create",
  event_id: null,
  booking_id: "booking-1",
  task_id: "task-1",
  provider_event_id: null,
  title: "Paint the porch",
  description: "White",
  starts_at: "2020-01-11T14:00:00+00:00",
  ends_at: "2020-01-11T18:00:00+00:00",
  addr_street: "12 Oak Street",
  addr_unit: null,
  addr_city: "Toronto",
  addr_state: "ON",
  addr_postal_code: null,
  content_hash: "hash-now",
};
const WRITTEN = { ...VISIT, event_id: "row-1", provider_event_id: "event-1" };

async function remote(overrides: Partial<CalendarRemoteEvent> = {}): Promise<CalendarRemoteEvent> {
  return {
    instanceId: "event-1",
    version: "v2",
    inbound: {
      kind: "scheduled",
      schedule: {
        start: "2020-01-11T14:00:00.000Z",
        end: "2020-01-11T18:00:00.000Z",
        timeZone: "America/Toronto",
        title: "Paint the porch",
        descriptionHash: await hashCalendarDescription("White"),
      },
    },
    description: "White",
    hasTaskLink: true,
    descriptionFormat: "text",
    hasAttendees: false,
    hasOnlineMeeting: false,
    organizerEmail: "crew@example.test",
    organizerIsConnectedAccount: true,
    webUrl: null,
    ...overrides,
  };
}

async function run(
  changes: CalendarVisitChange[],
  calendar: Partial<CalendarProvider> = {},
  outOfTime = () => false,
) {
  const store = {
    claim: vi
      .fn()
      .mockResolvedValueOnce({ connection_id: CONNECTION.id, generation: 3, attempts: 1 })
      .mockResolvedValue(null),
    changes: vi.fn().mockResolvedValue(changes),
    begin: vi.fn().mockResolvedValue("row-new"),
    record: vi.fn().mockResolvedValue(undefined),
    forget: vi.fn().mockResolvedValue(undefined),
    finish: vi.fn().mockResolvedValue(undefined),
    noteChanges: vi.fn().mockResolvedValue(undefined),
  } satisfies CalendarVisitStore;
  const provider = {
    name: "google",
    createEvent: vi.fn(async () => remote({ version: "v1" })),
    getEvent: vi.fn(async () => remote()),
    patchEvent: vi.fn(async () => remote({ version: "v3" })),
    deleteEvent: vi.fn(async () => undefined),
    scrubEvent: vi.fn(async () => remote()),
    ...calendar,
  } as unknown as CalendarProvider;
  const authorize = vi.fn().mockResolvedValue({ provider, accessToken: "token" });
  await syncCalendarVisits({
    store,
    connection: async () => CONNECTION,
    authorize,
    appOrigin: "https://app.example.test",
    workerId: "worker-1",
    retrySeconds: () => 60,
    errorCode: () => "failed",
    outOfTime,
  });
  return { store, provider, authorize };
}

describe("booked visits in a connected calendar (D221)", () => {
  it("writes the booked hours, the address and the link", async () => {
    const { store, provider } = await run([VISIT]);
    expect(provider.createEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        idempotencyKey: "visit:row-new",
        location: "12 Oak Street, Toronto, ON",
        taskUrl: expect.stringContaining("task-1"),
        schedule: expect.objectContaining({
          start: "2020-01-11T14:00:00.000Z",
          end: "2020-01-11T18:00:00.000Z",
          title: "Paint the porch",
        }),
      }),
    );
    expect(store.record).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: "row-new", version: "v1", contentHash: "hash-now" }),
    );
    expect(store.finish).toHaveBeenCalledWith(
      expect.objectContaining({ more: false, retrySeconds: null }),
    );
  });

  it("does not sign in to a calendar that is up to date", async () => {
    const { authorize, store } = await run([]);
    expect(authorize).not.toHaveBeenCalled();
    expect(store.finish).toHaveBeenCalled();
  });

  it("asks again under the same id when an answer was lost, then compares", async () => {
    const { store, provider } = await run([
      { ...WRITTEN, action: "recover", provider_event_id: null },
    ]);
    expect(store.begin).not.toHaveBeenCalled();
    expect(provider.createEvent).toHaveBeenCalledWith(
      expect.objectContaining({ idempotencyKey: "visit:row-1" }),
    );
    expect(store.record).toHaveBeenCalledWith(expect.objectContaining({ contentHash: null }));
    expect(store.finish).toHaveBeenCalledWith(expect.objectContaining({ more: true }));
  });

  it("puts an event dragged to another time back", async () => {
    const moved = await remote();
    if (moved.inbound.kind === "scheduled") moved.inbound.schedule.start = "2020-01-12T14:00:00.000Z";
    const { store, provider } = await run([{ ...WRITTEN, action: "check" }], {
      getEvent: vi.fn(async () => moved),
    });
    expect(provider.patchEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        version: "v2",
        schedule: expect.objectContaining({ start: "2020-01-11T14:00:00.000Z" }),
      }),
    );
    expect(store.record).toHaveBeenCalledWith(expect.objectContaining({ version: "v3" }));
  });

  it("leaves an event alone when only a color or an alert changed", async () => {
    const { store, provider } = await run([{ ...WRITTEN, action: "check" }]);
    expect(provider.patchEvent).not.toHaveBeenCalled();
    expect(store.record).toHaveBeenCalledWith(
      expect.objectContaining({ version: "v2", letGo: false }),
    );
  });

  it("writes an all-day event again from the start", async () => {
    const { store, provider } = await run([{ ...WRITTEN, action: "check" }], {
      getEvent: vi.fn(async () =>
        remote({ inbound: { kind: "all_day" } }),
      ),
    });
    expect(provider.deleteEvent).toHaveBeenCalled();
    expect(store.forget).toHaveBeenCalledWith("row-1");
    expect(provider.createEvent).toHaveBeenCalled();
  });

  const gone = {
    getEvent: vi.fn(async () => {
      throw new CalendarEventNotFoundError("google", "get event", 404);
    }),
  };

  it("leaves a deleted event deleted until the visit changes", async () => {
    const same = await run([{ ...WRITTEN, action: "check" }], gone);
    expect(same.provider.createEvent).not.toHaveBeenCalled();
    expect(same.store.record).toHaveBeenCalledWith(expect.objectContaining({ letGo: true }));

    const changed = await run([{ ...WRITTEN, action: "update" }], gone);
    expect(changed.store.forget).toHaveBeenCalledWith("row-1");
    expect(changed.provider.createEvent).toHaveBeenCalledWith(
      expect.objectContaining({ idempotencyKey: "visit:row-new" }),
    );
  });

  it("never writes to or deletes an event with guests", async () => {
    const meeting = { getEvent: vi.fn(async () => remote({ hasAttendees: true })) };
    const update = await run([{ ...WRITTEN, action: "update" }], meeting);
    expect(update.provider.patchEvent).not.toHaveBeenCalled();
    expect(update.store.record).toHaveBeenCalledWith(expect.objectContaining({ letGo: true }));

    const google = await run([{ ...WRITTEN, action: "delete" }], meeting);
    expect(google.provider.deleteEvent).not.toHaveBeenCalled();
    expect(google.provider.scrubEvent).toHaveBeenCalled();

    const outlook = await run([{ ...WRITTEN, action: "delete" }], { ...meeting, name: "microsoft" });
    expect(outlook.provider.deleteEvent).not.toHaveBeenCalled();
    expect(outlook.provider.scrubEvent).not.toHaveBeenCalled();
    expect(outlook.store.forget).toHaveBeenCalledWith("row-1", true);
  });

  it("takes a cancelled visit out, even one already gone", async () => {
    const { store, provider } = await run([{ ...WRITTEN, action: "delete" }]);
    expect(provider.deleteEvent).toHaveBeenCalledWith(
      expect.objectContaining({ instanceId: "event-1", version: "v2" }),
    );
    expect(store.forget).toHaveBeenCalledWith("row-1");
    const again = await run([{ ...WRITTEN, action: "delete" }], gone);
    expect(again.provider.deleteEvent).not.toHaveBeenCalled();
    expect(again.store.forget).toHaveBeenCalledWith("row-1");
  });

  const refusal = (kind: "response" | "retry", status: number) =>
    new CalendarProviderError("no", "google", kind, "create event", status);

  it("carries on past a visit the calendar refuses, and tries it again later", async () => {
    const createEvent = vi
      .fn()
      .mockRejectedValueOnce(refusal("response", 400))
      .mockResolvedValueOnce(await remote());
    const { store } = await run([VISIT, { ...VISIT, booking_id: "booking-2" }], { createEvent });
    expect(createEvent).toHaveBeenCalledTimes(2);
    expect(store.forget).toHaveBeenCalledOnce();
    expect(store.record).toHaveBeenCalledOnce();
    expect(store.finish).toHaveBeenCalledWith(
      expect.objectContaining({ retrySeconds: 60, errorCode: "failed" }),
    );
  });

  it("stops at once when the calendar is unavailable, and keeps the row", async () => {
    const createEvent = vi.fn().mockRejectedValue(refusal("retry", 503));
    const { store } = await run([VISIT, { ...VISIT, booking_id: "booking-2" }], { createEvent });
    expect(createEvent).toHaveBeenCalledOnce();
    expect(store.forget).not.toHaveBeenCalled();
  });

  it("leaves the calendars for the next run when this one is out of time", async () => {
    const { store } = await run([VISIT], {}, () => true);
    expect(store.claim).not.toHaveBeenCalled();
  });
});

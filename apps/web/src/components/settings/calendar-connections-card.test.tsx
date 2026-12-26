/** @vitest-environment happy-dom */
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  CalendarAttentionItem,
  CalendarConnection,
  CalendarConnectionsView,
} from "@/lib/api/calendar";
import { LocaleProvider } from "@/i18n/provider";
import { TZDATA_ERA, TZDATA_RELEASE } from "@/test/tzdata-era";
import { CalendarConnectionsCard } from "./calendar-connections-card";

const mocks = vi.hoisted(() => ({
  authorize: vi.fn(),
  disconnect: vi.fn(),
  finish: vi.fn(),
  finishing: false,
  resolveAttention: vi.fn(),
  refetch: vi.fn(),
  attentionRefetch: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
  view: {
    data: undefined as CalendarConnectionsView | undefined,
    isLoading: false,
    isError: false,
  },
  attentionView: {
    data: { attention: [] as CalendarAttentionItem[] },
    isLoading: false,
    isError: false,
  },
}));

vi.mock("@/lib/api/calendar", () => ({
  useCalendarConnections: () => ({
    ...mocks.view,
    refetch: mocks.refetch,
  }),
  useAuthorizeCalendarConnection: () => ({
    isPending: false,
    variables: undefined,
    mutate: mocks.authorize,
  }),
  useDisconnectCalendarConnection: () => ({
    isPending: false,
    variables: undefined,
    mutate: mocks.disconnect,
  }),
  useFinishCalendarConnection: () => ({
    isPending: mocks.finishing,
    variables: { provider: "google" },
    mutate: mocks.finish,
  }),
  useCalendarAttention: () => ({
    ...mocks.attentionView,
    refetch: mocks.attentionRefetch,
  }),
  useResolveCalendarAttention: () => ({
    isPending: false,
    variables: undefined,
    mutate: mocks.resolveAttention,
  }),
}));

vi.mock("sonner", () => ({
  toast: { error: mocks.toastError, success: mocks.toastSuccess },
}));



function connection(
  patch: Partial<CalendarConnection> = {},
): CalendarConnection {
  return {
    id: "calendar-1",
    provider: "google",
    status: "active",
    account_label: "maria@example.com",
    calendar_label: "Field crew",
    last_verified_at: "2026-08-25T15:00:00.000Z",
    last_sync_at: "2026-08-25T14:58:00.000Z",
    last_error_key: null,
    conflict_count: 0,
    ...patch,
  };
}

function setView(
  connections: CalendarConnection[] = [],
  configured?: CalendarConnectionsView["configured"],
) {
  mocks.view.data = {
    connections,
    disclosures: [],
    configured: configured ?? { google: true, microsoft: true },
  };
}

function attentionItem(
  patch: Partial<CalendarAttentionItem> = {},
): CalendarAttentionItem {
  return {
    id: "link-1",
    state: "conflict",
    provider_condition: "conflict",
    task: {
      id: "task-1",
      title: "Furnace tune-up",
      due_at: "2026-11-01T14:00:00.000Z",
    },
    connection: {
      id: "calendar-1",
      provider: "google",
      calendar_label: "Field crew",
      time_zone: "America/Edmonton",
    },
    ours: {
      start: "2026-11-01T14:00:00.000Z",
      end: "2026-11-01T15:00:00.000Z",
      time_zone: "America/Toronto",
      title: "Furnace tune-up",
    },
    theirs: {
      start: "2026-11-01T16:00:00.000Z",
      end: "2026-11-01T17:00:00.000Z",
      time_zone: "America/Toronto",
      title: "Furnace tune-up",
    },
    differences: {
      start: true,
      end: true,
      time_zone: false,
      title: false,
      description: false,
    },
    display_timestamps: {
      ours_changed_at: "2026-08-25T14:00:00.000Z",
      provider_observed_at: "2026-08-25T14:01:00.000Z",
      attention_at: "2026-08-25T14:01:00.000Z",
    },
    ours_changed_by: null,
    refusal: null,
    ...patch,
  };
}

function renderCard(locale: "en" | "fr-CA" = "en") {
  return render(
    <LocaleProvider userLocale={locale} deviceLocale="en" companyLocale="en">
      <CalendarConnectionsCard />
    </LocaleProvider>,
  );
}

function submitMovedTime(timeZone: string, value: string) {
  setView([connection()]);
  mocks.attentionView.data = {
    attention: [
      attentionItem({
        state: "event_removed",
        ours: {
          start: "2026-11-01T16:00:00.000Z",
          end: "2026-11-01T17:00:00.000Z",
          time_zone: timeZone,
          title: "Furnace tune-up",
        },
        theirs: null,
      }),
    ],
  };
  renderCard();

  fireEvent.click(screen.getByRole("button", { name: "The task was moved" }));
  fireEvent.change(screen.getByLabelText("New date and time"), {
    target: { value },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save new time" }));
}

function expectMovedTo(newDueAt: string) {
  expect(mocks.resolveAttention).toHaveBeenCalledWith(
    {
      id: "link-1",
      resolution: { action: "moved", new_due_at: newDueAt },
    },
    expect.anything(),
  );
}

function expectRefused(message: RegExp) {
  expect(mocks.resolveAttention).not.toHaveBeenCalled();
  expect(mocks.toastError).toHaveBeenCalledWith(expect.stringMatching(message));
}

const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

const DST_GAP = /does not exist because daylight saving time starts/i;
const DST_FOLD = /happens twice because daylight saving time ends/i;

beforeEach(() => {
  window.history.replaceState({}, "", "/settings/account");
  mocks.authorize.mockReset();
  mocks.disconnect.mockReset();
  mocks.finish.mockReset();
  mocks.finishing = false;
  mocks.resolveAttention.mockReset();
  mocks.refetch.mockReset();
  mocks.attentionRefetch.mockReset();
  mocks.toastError.mockReset();
  mocks.toastSuccess.mockReset();
  mocks.view.data = undefined;
  mocks.view.isLoading = false;
  mocks.view.isError = false;
  mocks.attentionView.data = { attention: [] };
  mocks.attentionView.isLoading = false;
  mocks.attentionView.isError = false;
});

afterEach(cleanup);

describe("#245 two-way calendar settings", () => {
  it("offers each calendar that can be connected, and none of it as a filled button", () => {
    setView();
    renderCard();
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual([
      "Google CalendarOff",
      "Microsoft 365Off",
    ]);
  });

  it.each([
    ["Google Calendar Off", "Connect Google Calendar"],
    ["Microsoft 365 Off", "Connect Microsoft 365"],
  ])("states what connecting does beside the button that does it: %s", (row, connect) => {
    setView();
    renderCard();
    press(row);

    const dialog = screen.getByRole("dialog");
    const disclosure = within(dialog).getByText(/due date in either place/i);
    expect(disclosure.textContent).toMatch(/move booked visits in Planner/i);
    expect(disclosure.textContent).toMatch(/never imports other events/i);
    expect(disclosure.textContent).toMatch(/never.*invites customers/i);
    expect(disclosure.textContent).toMatch(/turns off your calendar link/i);
    expect(dialog.getAttribute("aria-describedby")).toBe(disclosure.id);
    expect(mocks.authorize).not.toHaveBeenCalled();
    expect(within(dialog).getByRole("button", { name: connect })).toBeInstanceOf(Element);
  });

  it("starts authorization only for a configured provider", () => {
    setView([], { google: true, microsoft: false });
    renderCard();

    expect(screen.queryByText(/Microsoft/)).toBeNull();
    press("Google Calendar Off");
    press("Connect Google Calendar");
    expect(mocks.authorize).toHaveBeenCalledWith(
      { provider: "google" },
      expect.objectContaining({
        onSuccess: expect.any(Function),
        onError: expect.any(Function),
      }),
    );
  });

  it("shows nothing where neither calendar can be connected", () => {
    setView([], { google: false, microsoft: false });
    const { container } = renderCard();
    expect(container.textContent).toBe("");
  });

  it("announces a successful OAuth return and removes only its one-time result", async () => {
    window.history.replaceState(
      {},
      "",
      "/settings/account?calendar=connected&tab=personal#calendar",
    );
    setView();
    renderCard("fr-CA");

    await waitFor(() =>
      expect(mocks.toastSuccess).toHaveBeenCalledWith("Calendrier connecté."),
    );
    expect(window.location.search).toBe("?tab=personal");
    expect(window.location.hash).toBe("#calendar");
  });

  describe("coming back from the provider", () => {
    const RETURN =
      "/settings/account?calendar=finish&tab=personal#calendar_provider=google&calendar_state=state-1&calendar_code=code%2F1";

    it("finishes as the person signed in here, and clears the address first", () => {
      window.history.replaceState({}, "", RETURN);
      mocks.finish.mockImplementation(() => {
        expect(window.location.href).not.toContain("code");
      });
      setView();
      const { rerender } = renderCard();
      rerender(
        <LocaleProvider userLocale="en" deviceLocale="en" companyLocale="en">
          <CalendarConnectionsCard />
        </LocaleProvider>,
      );

      expect(mocks.finish).toHaveBeenCalledExactlyOnceWith(
        { provider: "google", state: "state-1", code: "code/1" },
        expect.anything(),
      );
      expect(window.location.search).toBe("?tab=personal");
      expect(window.location.hash).toBe("#calendar");
      expect(mocks.toastSuccess).not.toHaveBeenCalled();
    });

    it.each([
      ["connected", "success", "Calendar connected."],
      ["replacement_requires_disconnect", "error", "A different calendar is already connected. Disconnect it before connecting this one."],
      ["disconnect_in_progress", "error", "Calendar cleanup is still in progress. Wait for it to finish before reconnecting."],
    ] as const)("says how it went when it is %s", (outcome, kind, words) => {
      window.history.replaceState({}, "", RETURN);
      mocks.finish.mockImplementation((_input, options) => options.onSuccess({ outcome }));
      setView();
      renderCard();
      expect(kind === "success" ? mocks.toastSuccess : mocks.toastError).toHaveBeenCalledWith(words);
    });

    it.each([
      ["the server refuses it", RETURN],
      ["the address is incomplete", "/settings/account?calendar=finish"],
    ])("says to try again when %s", (_why, address) => {
      window.history.replaceState({}, "", address);
      mocks.finish.mockImplementation((_input, options) => options.onError());
      setView();
      renderCard();
      expect(mocks.toastError).toHaveBeenCalledExactlyOnceWith(
        "Calendar sign-in could not be completed. Try again.",
      );
    });

    it("shows only the calendar being connected until it is done", () => {
      mocks.finishing = true;
      setView();
      render(
        <LocaleProvider userLocale="fr-CA" deviceLocale="en" companyLocale="en">
          <CalendarConnectionsCard>
            <button type="button">Another way</button>
          </CalendarConnectionsCard>
        </LocaleProvider>,
      );
      expect(screen.getByRole("status").textContent).toBe(
        "Google AgendaConnexion de votre calendrier…",
      );
      expect(screen.queryByRole("button")).toBeNull();
      expect(screen.queryByText(/Microsoft/)).toBeNull();
    });
  });

  it("announces a failed OAuth return and removes the one-time result", async () => {
    window.history.replaceState({}, "", "/settings/account?calendar=failed");
    setView();
    renderCard();

    await waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith(
        "Calendar sign-in could not be completed. Try again.",
      ),
    );
    expect(window.location.search).toBe("");
  });

  it("explains that a different calendar must be disconnected first", async () => {
    window.history.replaceState(
      {},
      "",
      "/settings/account?calendar=replacement_requires_disconnect&tab=personal",
    );
    setView();
    renderCard();

    await waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith(
        "A different calendar is already connected. Disconnect it before connecting this one.",
      ),
    );
    expect(window.location.search).toBe("?tab=personal");
  });

  it("explains that disconnect cleanup must finish before reconnecting", async () => {
    window.history.replaceState(
      {},
      "",
      "/settings/account?calendar=disconnect_in_progress&tab=personal",
    );
    setView();
    renderCard();

    await waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith(
        "Calendar cleanup is still in progress. Wait for it to finish before reconnecting.",
      ),
    );
    expect(window.location.search).toBe("?tab=personal");
  });

  it("is one row with the account once connected, and asks before disconnecting", () => {
    setView([connection()]);
    renderCard();

    // The other one would be refused while this one is connected.
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual([
      "Google Calendarmaria@example.com",
    ]);

    press(/^Google Calendar/);
    // What connecting does was said before it was connected.
    expect(screen.queryByText(/never imports other events/i)).toBeNull();
    expect(screen.queryByRole("button", { name: "Reconnect" })).toBeNull();
    press("Disconnect");
    expect(mocks.disconnect).not.toHaveBeenCalled();
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "Disconnect this calendar?" })).getByRole(
        "button",
        { name: "Disconnect" },
      ),
    );
    expect(mocks.disconnect).toHaveBeenCalledWith(
      "calendar-1",
      expect.objectContaining({
        onSuccess: expect.any(Function),
        onError: expect.any(Function),
      }),
    );
  });

  it("offers reauthorization when the sign-in has expired", () => {
    setView([
      connection({
        status: "reauth_required",
        last_verified_at: null,
        last_sync_at: null,
        last_error_key: "calendar.authorization_expired",
      }),
    ]);
    renderCard();

    press("Google Calendar Action needed maria@example.com");
    expect(screen.getByText(/could not verify this calendar/i)).toBeInstanceOf(Element);
    expect(screen.queryByText(/never imports other events/i)).toBeNull();
    press("Reconnect");
    expect(mocks.authorize).toHaveBeenCalledWith(
      { provider: "google" },
      expect.anything(),
    );
  });

  it("offers only what the server allows", () => {
    setView([connection({ status: "reauth_required", allowed_actions: ["disconnect"] })]);
    renderCard();
    press(/^Google Calendar/);
    expect(screen.queryByRole("button", { name: "Reconnect" })).toBeNull();
    expect(screen.getByRole("button", { name: "Disconnect" })).toBeInstanceOf(Element);
  });

  it("says when syncing has stopped", () => {
    setView([connection()]);
    mocks.view.data!.disclosures = [
      {
        connection_id: "calendar-1",
        provider: "google",
        reason: "sync_stale",
        occurred_at: "2026-08-25T12:00:00.000Z",
        push_delivered_at: null,
      },
    ];
    renderCard();
    press("Google Calendar Action needed maria@example.com");
    expect(screen.getByText(/Reminders stay paused/i)).toBeInstanceOf(Element);
  });

  it("asks nobody to do anything about a failure that is retried", () => {
    setView([
      connection({
        status: "active",
        last_error_key: "calendar.provider_unavailable",
      }),
    ]);
    renderCard();

    expect(screen.getByText(/retry automatically/i)).toBeInstanceOf(Element);
    expect(screen.queryByText("Action needed")).toBeNull();
  });

  it("keeps a content-free cleanup warning visible even without a live connection", () => {
    setView();
    mocks.view.data!.disclosures = [
      {
        connection_id: "old-connection",
        provider: "google",
        reason: "cleanup_failed",
        occurred_at: "2026-08-25T12:00:00.000Z",
        push_delivered_at: null,
      },
    ];
    renderCard();

    expect(screen.getByRole("button", { name: "Google Calendar Off" })).toBeInstanceOf(Element);
    press("Google Calendar Action needed Disconnected");
    const warning = screen.getByRole("dialog").textContent ?? "";
    expect(warning).toMatch(
      /disconnected.*could not confirm removal/i,
    );
    expect(warning).not.toMatch(/customer|task|address/i);
  });

  it("does not offer reconnect or disconnect while durable cleanup is running", () => {
    setView([connection({ status: "disconnected" })]);
    renderCard();

    expect(screen.getByRole("status").textContent).toMatch(/connect again once this is done/i);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("keeps every promise and action in French Canadian", () => {
    setView([], { google: true, microsoft: false });
    renderCard("fr-CA");
    press("Google Agenda Désactivé");

    const disclosure = screen.getByText(/l'échéance d'une tâche d'un côté ou de l'autre/i);
    expect(disclosure.textContent).toMatch(/visites réservées dans le Planificateur/i);
    expect(disclosure.textContent).toMatch(/n'importe jamais d'autres événements/i);
    expect(disclosure.textContent).toMatch(/n'invite jamais de clients/i);
    expect(disclosure.textContent).toMatch(/désactive.*lien de calendrier/i);
    expect(
      screen.getByRole("button", { name: "Connecter Google Agenda" }),
    ).toBeInstanceOf(Element);
  });

  it("announces a load failure and lets the reader retry", () => {
    mocks.view.isError = true;
    renderCard();

    expect(screen.getByRole("alert").textContent).toMatch(/could not be loaded/i);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(mocks.refetch).toHaveBeenCalledOnce();
  });

  it("gives the loading skeleton an accessible status", () => {
    mocks.view.isLoading = true;
    renderCard();

    expect(screen.getByRole("status").textContent).toMatch(
      /Loading calendar connections/i,
    );
  });

  it("does not leak an unknown server state into visible copy", () => {
    setView([connection({ status: "future_state" as never })]);
    renderCard();

    expect(screen.getByText("Action needed")).toBeInstanceOf(Element);
    expect(screen.queryByText("future_state")).toBeNull();
  });

  it("shows both sides of a conflict and submits an explicit winner", () => {
    setView([connection({ conflict_count: 1 })]);
    mocks.attentionView.data = {
      attention: [
        attentionItem({
          theirs: {
            start: "2026-11-01T16:00:00.000Z",
            end: "2026-11-01T18:00:00.000Z",
            time_zone: "Europe/Paris",
            title: "Boiler tune-up",
          },
          differences: {
            start: true,
            end: true,
            time_zone: true,
            title: true,
            description: true,
          },
          ours_changed_by: { id: "member-1", name: "Maria Chen" },
        }),
      ],
    };
    renderCard();

    expect(screen.getByText("This task moved in two places")).toBeInstanceOf(Element);
    expect(screen.getByText("What differs")).toBeInstanceOf(Element);
    expect(screen.getByText("Different start time")).toBeInstanceOf(Element);
    expect(screen.getByText("Different end time")).toBeInstanceOf(Element);
    expect(screen.getByText("Different time zone")).toBeInstanceOf(Element);
    expect(screen.getByText("Different task title")).toBeInstanceOf(Element);
    expect(screen.getByText(/task notes differ too/i).textContent).toMatch(
      /choice also keeps that copy's notes/i,
    );
    expect(screen.getAllByText("Starts")).toHaveLength(2);
    expect(screen.getAllByText("Ends")).toHaveLength(2);
    expect(screen.getAllByText("Time zone")).toHaveLength(2);
    expect(screen.getByText("America/Toronto")).toBeInstanceOf(Element);
    expect(screen.getByText("Europe/Paris")).toBeInstanceOf(Element);
    expect(screen.getByText("Loonext schedule")).toBeInstanceOf(Element);
    expect(screen.getByText("Google Calendar schedule")).toBeInstanceOf(Element);
    expect(screen.getByText(/Maria Chen changed the Loonext schedule/i)).toBeInstanceOf(Element);
    expect(screen.getByText(/observed the Google Calendar schedule/i)).toBeInstanceOf(Element);
    expect(screen.getByText(/Conflict detected on/i)).toBeInstanceOf(Element);
    expect(screen.getByRole("link", { name: "Open task" }).getAttribute("href"))
      .toBe("/tasks?task=task-1");

    fireEvent.click(
      screen.getByRole("button", { name: "Keep calendar schedule" }),
    );
    expect(mocks.resolveAttention).toHaveBeenCalledWith(
      {
        id: "link-1",
        resolution: { action: "use_calendar" },
      },
      expect.objectContaining({
        onSuccess: expect.any(Function),
        onError: expect.any(Function),
      }),
    );
  });

  it.each([
    ["event_removed", /calendar event has since been removed/i],
    ["refused", /no longer has a usable schedule/i],
  ] as const)(
    "keeps conflict evidence but removes stale provider choice after %s",
    (providerCondition, explanation) => {
      setView([connection({ conflict_count: 1 })]);
      mocks.attentionView.data = {
        attention: [
          attentionItem({
            provider_condition: providerCondition,
            refusal:
              providerCondition === "refused"
                ? { code: "all_day", detail: null }
                : null,
          }),
        ],
      };
      renderCard();

      expect(screen.getByText(explanation)).toBeInstanceOf(Element);
      expect(
        screen.getByRole("button", { name: "Keep Loonext schedule" }),
      ).toBeInstanceOf(Element);
      expect(
        screen.queryByRole("button", { name: "Keep calendar schedule" }),
      ).toBeNull();
      expect(screen.getByRole("button", { name: "Not sure yet" })).toBeInstanceOf(Element);

      fireEvent.click(
        screen.getByRole("button", { name: "Keep Loonext schedule" }),
      );
      expect(mocks.resolveAttention).toHaveBeenCalledWith(
        {
          id: "link-1",
          resolution: { action: "use_app" },
        },
        expect.anything(),
      );
    },
  );

  it("requires and submits a new instant when a removed event was moved", () => {
    // Etc/GMT+6 is UTC-6 by definition (POSIX sign), so no tzdata release can
    // move the instant this test expects.
    submitMovedTime("Etc/GMT+6", "2026-11-03T09:30");

    expectMovedTo("2026-11-03T15:30:00.000Z");
    expect(screen.getByText("This time is in Etc/GMT+6.")).toBeInstanceOf(Element);
  });

  // Every tzdata release in use agrees on these zones' 2026 transitions.
  // Alberta does not, which is why it has its own era-aware block below.
  it.each([
    ["America/New_York", "2026-03-01T09:30", "2026-03-01T14:30:00.000Z"],
    ["America/New_York", "2026-07-01T09:30", "2026-07-01T13:30:00.000Z"],
    ["America/Toronto", "2026-03-01T09:30", "2026-03-01T14:30:00.000Z"],
    ["America/Toronto", "2026-07-01T09:30", "2026-07-01T13:30:00.000Z"],
  ])("submits a moved time at the offset in force on that date in %s (%s)", (zone, value, instant) => {
    submitMovedTime(zone, value);

    expectMovedTo(instant);
  });

  it.each([
    ["America/New_York", "2026-03-08T02:30", DST_GAP],
    ["America/New_York", "2026-11-01T01:30", DST_FOLD],
    ["America/Toronto", "2026-03-08T02:30", DST_GAP],
    ["America/Toronto", "2026-11-01T01:30", DST_FOLD],
  ])("refuses a DST-invalid moved wall clock in %s (%s)", (zone, value, message) => {
    submitMovedTime(zone, value);

    expectRefused(message);
  });

  describe(`Alberta (America/Edmonton) on tzdata ${TZDATA_RELEASE ?? "unknown"}, era ${TZDATA_ERA ?? "unclassified"}`, () => {
    const zone = "America/Edmonton";

    it("runs on a tzdata release whose Alberta rules this suite knows", () => {
      expect(
        TZDATA_ERA,
        `process.versions.tz is ${String(TZDATA_RELEASE)}`,
      ).not.toBeNull();
    });

    it("refuses 2026-03-08T02:30, which spring-forward skipped in every era", () => {
      submitMovedTime(zone, "2026-03-08T02:30");

      expectRefused(DST_GAP);
    });

    it.runIf(TZDATA_ERA === "pre-2026c")("pre-2026c: refuses 2026-11-01T01:30, which fall-back repeats", () => {
      submitMovedTime(zone, "2026-11-01T01:30");

      expectRefused(DST_FOLD);
    });

    it.runIf(TZDATA_ERA === "pre-2026c")("pre-2026c: submits a January 2027 time at UTC-7", () => {
      submitMovedTime(zone, "2027-01-15T09:30");

      expectMovedTo("2027-01-15T16:30:00.000Z");
    });

    it.runIf(TZDATA_ERA === "2026c+")("2026c+: submits 2026-11-01T01:30 as its only instant, as Alberta no longer falls back", () => {
      submitMovedTime(zone, "2026-11-01T01:30");

      expectMovedTo("2026-11-01T07:30:00.000Z");
    });

    it.runIf(TZDATA_ERA === "2026c+")("2026c+: submits a January 2027 time at UTC-6", () => {
      submitMovedTime(zone, "2027-01-15T09:30");

      expectMovedTo("2027-01-15T15:30:00.000Z");
    });
  });

  it("explains a refused all-day event without offering a destructive guess", () => {
    setView([connection()]);
    mocks.attentionView.data = {
      attention: [
        attentionItem({
          state: "refused",
          ours: null,
          theirs: null,
          refusal: { code: "all_day", detail: null },
        }),
      ],
    };
    renderCard();

    expect(screen.getByText("This task became an all-day event")).toBeInstanceOf(Element);
    expect(screen.getByText(/needs a real start time/i)).toBeInstanceOf(Element);
    expect(screen.queryByRole("button", { name: /keep/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /cancelled/i })).toBeNull();
  });

  it("explains an invalid provider title without stalling the other events", () => {
    setView([connection()]);
    mocks.attentionView.data = {
      attention: [
        attentionItem({
          state: "refused",
          ours: null,
          theirs: null,
          refusal: { code: "invalid_title", detail: "empty" },
        }),
      ],
    };
    renderCard();

    expect(
      screen.getByText("This calendar event needs a valid task title"),
    ).toBeInstanceOf(Element);
    expect(screen.getByText(/500 characters or fewer/i)).toBeInstanceOf(Element);
  });

  it.each([
    ["description_too_long", /5,000 characters or fewer/i],
    ["outside_sync_window", /90 days ago through 365 days ahead/i],
    ["unsafe_meeting", /cannot notify guests or damage meeting details/i],
    ["recurrence", /will not guess which occurrence/i],
    ["future_provider_code", /could not handle the provider change safely/i],
  ])("gives an honest refusal instruction for %s", (code, instruction) => {
    setView([connection()]);
    mocks.attentionView.data = {
      attention: [
        attentionItem({
          state: "refused",
          provider_condition: "refused",
          ours: null,
          theirs: null,
          refusal: { code, detail: null },
        }),
      ],
    };

    renderCard();

    expect(screen.getByText(instruction)).toBeInstanceOf(Element);
    expect(screen.queryByText(/time zone is not supported/i)).toBeNull();
  });
});

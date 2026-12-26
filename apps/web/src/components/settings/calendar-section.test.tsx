/** @vitest-environment happy-dom */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MemberRole } from "@loonext/shared";
import { LocaleProvider } from "@/i18n/provider";
import { useCalendarConnections, useCalendarFeed } from "@/lib/api/calendar";
import { CalendarSection } from "./calendar-section";

const mocks = vi.hoisted(() => ({
  role: "owner" as MemberRole,
  canConnect: false,
  feedActive: false,
  feedFailed: false,
  createUrl: "https://api.example.com/calendar/tok/schedule.ics",
  created: vi.fn(),
  revoke: vi.fn(),
  retry: vi.fn(),
  check: vi.fn(),
}));

vi.mock("@/lib/company/provider", () => ({
  useActiveCompany: () => ({ role: mocks.role }),
}));

vi.mock("@/lib/api/calendar", () => ({
  useCalendarConnections: vi.fn(() => ({
    data: {
      connections: [],
      disclosures: [],
      configured: { google: mocks.canConnect, microsoft: mocks.canConnect },
    },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  })),
  useAuthorizeCalendarConnection: () => ({ isPending: false, mutate: vi.fn() }),
  useDisconnectCalendarConnection: () => ({ isPending: false, mutate: vi.fn() }),
  useFinishCalendarConnection: () => ({ isPending: false, mutate: vi.fn() }),
  useCalendarAttention: () => ({
    data: { attention: [] },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useResolveCalendarAttention: () => ({ isPending: false, mutate: vi.fn() }),
  useCalendarFeed: vi.fn(() => ({
    data: mocks.feedFailed ? undefined : { active: mocks.feedActive, last_read_at: null },
    isLoading: false,
    isError: mocks.feedFailed,
    refetch: mocks.retry,
  })),
  useCreateCalendarFeed: () => ({
    isPending: false,
    mutate: (_: unknown, options: { onSuccess: (feed: { url: string }) => void }) => {
      mocks.created();
      options.onSuccess({ url: mocks.createUrl });
    },
  }),
  useRevokeCalendarFeed: () => ({ isPending: false, mutate: mocks.revoke }),
}));

vi.mock("@/lib/calendar/check-feed-link", () => ({
  checkFeedLink: (url: string) => mocks.check(url),
}));

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

function renderSection(locale: "en" | "fr-CA" = "en") {
  return render(
    <LocaleProvider userLocale={locale} deviceLocale="en" companyLocale="en">
      <CalendarSection />
    </LocaleProvider>,
  );
}

const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

function setUp() {
  press("Calendar link Off");
  press("Set up my calendar");
}

beforeEach(() => {
  mocks.role = "owner";
  mocks.canConnect = false;
  mocks.feedActive = false;
  mocks.feedFailed = false;
  vi.mocked(useCalendarConnections).mockClear();
  vi.mocked(useCalendarFeed).mockClear();
  mocks.created.mockReset();
  mocks.revoke.mockReset();
  mocks.retry.mockReset();
  mocks.check.mockReset().mockResolvedValue({ state: "working" });
});
afterEach(cleanup);

describe("#744 the one Calendar section", () => {
  it("shows nothing and starts no calendar reads for a bookkeeper", () => {
    mocks.role = "bookkeeper";
    const { container } = renderSection();
    expect(container.querySelector("#calendar")).toBeNull();
    expect(useCalendarConnections).not.toHaveBeenCalled();
    expect(useCalendarFeed).not.toHaveBeenCalled();
  });

  it("is one row where no calendar can be connected", () => {
    renderSection();
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual([
      "Calendar linkOff",
    ]);
  });

  it("keeps the link as a second choice where a calendar can be connected", () => {
    mocks.canConnect = true;
    renderSection();
    expect(screen.getByRole("button", { name: "Connect Google Calendar" })).toBeInstanceOf(Element);
    expect(screen.queryByRole("button", { name: "Set up my calendar" })).toBeNull();
    press("Calendar link Off");
    expect(screen.getByRole("button", { name: "Set up my calendar" })).toBeInstanceOf(Element);
  });

  it("says that a link is in use, and keeps what can be done with it behind the row", () => {
    mocks.feedActive = true;
    renderSection();
    expect(screen.queryByRole("button", { name: "Turn it off" })).toBeNull();
    press("Calendar link On");
    expect(screen.queryByText(/hasn't picked it up yet/)).not.toBeNull();
    expect(screen.getByRole("button", { name: "Get a new link" })).toBeInstanceOf(Element);
    expect(screen.getByRole("button", { name: "Turn it off" })).toBeInstanceOf(Element);
  });

  it("says the status couldn't load instead of offering to set it up again", () => {
    mocks.feedFailed = true;
    renderSection();
    expect(screen.queryByRole("button", { name: /^Calendar link/ })).toBeNull();
    press("Try again");
    expect(mocks.retry).toHaveBeenCalledOnce();
  });

  it("speaks French", () => {
    renderSection("fr-CA");
    expect(screen.getByRole("heading", { name: "Calendrier" })).toBeInstanceOf(Element);
    expect(screen.getByRole("button", { name: "Lien de calendrier Désactivé" })).toBeInstanceOf(Element);
  });
});

describe("a new calendar link", () => {
  it("can be added to Google with one press", async () => {
    renderSection();
    setUp();
    await waitFor(() => expect(mocks.check).toHaveBeenCalledWith(mocks.createUrl));
    expect(screen.getByRole("link", { name: "Add to Google Calendar" }).getAttribute("href")).toContain(
      encodeURIComponent("webcal://api.example.com/calendar/tok/schedule.ics"),
    );
    expect(screen.getByLabelText<HTMLInputElement>("Link for other calendar apps").value).toBe(
      mocks.createUrl,
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("asks first when it would stop the one in use", () => {
    mocks.feedActive = true;
    renderSection();
    press("Calendar link On");
    press("Get a new link");
    expect(mocks.created).not.toHaveBeenCalled();
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Get a new link" }),
    );
    expect(mocks.created).toHaveBeenCalledOnce();
    expect(screen.getByLabelText("Link for other calendar apps")).toBeInstanceOf(Element);
  });

  it("says when it doesn't answer, and can be checked again", async () => {
    mocks.check.mockResolvedValueOnce({ state: "error", status: 404 });
    renderSection();
    setUp();
    await waitFor(() => expect(screen.queryByText(/error 404/)).not.toBeNull());

    press("Check again");
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(mocks.check).toHaveBeenCalledTimes(2);
  });

  it("says when it can't be reached at all", async () => {
    mocks.check.mockResolvedValueOnce({ state: "unreachable" });
    renderSection();
    setUp();
    await waitFor(() => expect(screen.queryByText(/Could not reach this link/)).not.toBeNull());
  });
});

describe("turning the calendar off", () => {
  it("asks first", () => {
    mocks.feedActive = true;
    renderSection();
    press("Calendar link On");
    press("Turn it off");
    expect(mocks.revoke).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Turn it off" }));
    expect(mocks.revoke).toHaveBeenCalledOnce();
  });
});

/** @vitest-environment happy-dom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { RunningLateDialog } from "./running-late-dialog";

const { apiFetch, askToText } = vi.hoisted(() => ({
  apiFetch: vi.fn<(path: string, options?: { searchParams?: { by: string }; body?: unknown }) => Promise<unknown>>(),
  askToText: vi.fn<(asked: { tasks: string[]; offers: unknown[]; done: { message: string } }) => void>(),
}));

vi.mock("@/lib/api/client", () => ({ apiFetch }));
vi.mock("./ask-to-text", () => ({ askToText }));
vi.mock("@/lib/company/provider", () => ({ useCompanyId: () => "c-1", useActiveCompany: () => ({ companyId: "c-1", userId: "sam", role: "member" }) }));
vi.mock("@/components/inbox/member-avatar", () => ({ useMemberNames: () => new Map([["sam", "Sam Rivera"], ["dana", "Dana Brightside"]]) }));

const SAVE = [{ id: "b1", task_id: "sink", assignee_id: "sam", date: "2027-01-05", start: "14:00", end: "15:00" }];
/** The text the customer would get, for somebody to read first. */
const OFFER = { id: "text-1", task_id: "sink", conversation_id: "c1", body: "Running late. Your new time is 2 PM.", recipient: "Maria Alvarez", phone_e164: null, sends_at: null };
const visit = { task_id: "sink", title: "Fix the sink", date: "2027-01-05", assignee_ids: ["sam"], warning: null };

/** The next visit moves by what was asked for, and the one after it is far enough away to stay. */
function late(by: string) {
  const start = by === "120" ? "15:00" : "14:00";
  return {
    to: "2027-01-05", save: SAVE, remove: [], texts: ["sink"],
    visits: [
      { ...visit, start, end: "16:00", was: { start: "13:00", end: "14:00" } },
      { ...visit, task_id: "roof", title: "Look at the roof", start: "18:00", end: "19:00", was: { start: "17:30", end: "18:30" }, assignee_ids: ["sam", "dana"] },
    ],
  };
}

function open(people = ["sam"]) {
  const onClose = vi.fn<() => void>();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RunningLateDialog people={people} onClose={onClose} />
    </QueryClientProvider>,
  );
  return onClose;
}
const saved = () => apiFetch.mock.calls.find(([path]) => path === "/v1/planner/bookings")?.[1]?.body;
const rows = () => screen.getAllByRole("listitem").map((row) => [...row.querySelectorAll(":scope > div > span")].map((line) => line.textContent?.replaceAll(/\s/g, " ")).join("; "));

beforeEach(() => {
  askToText.mockReset();
  apiFetch.mockReset();
  apiFetch.mockImplementation((path, options) => {
    if (path === "/v1/planner/late") return Promise.resolve(late(options?.searchParams?.by ?? ""));
    if (path === "/v1/planner/bookings") return Promise.resolve({ week: {}, offers: [OFFER], repeated: false, undo: { save: [], remove: [] } });
    return Promise.resolve({ timezone: "America/Toronto" });
  });
});
afterEach(cleanup);

it("shows the new times before anything is saved", async () => {
  const onClose = open();
  await screen.findByText("Fix the sink");
  expect(rows()).toEqual(["Fix the sink; 2 – 4 PMWas 1 – 2 PM", "Look at the roof; 6 – 7 PMWas 5:30 – 6:30 PM; Sam Rivera, Dana Brightside"]);
  fireEvent.click(screen.getByRole("radio", { name: "2 hours" }));
  await screen.findByText("3 – 4 PM");
  expect(saved()).toBeUndefined();

  fireEvent.click(screen.getByRole("button", { name: "Push back visits" }));
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(saved()).toMatchObject({ save: SAVE, remove: [], texts: ["sink"], late: true });
  // Nothing has gone to a customer: the text is asked about first.
  const [[{ tasks, offers, done }]] = askToText.mock.calls;
  expect({ tasks, offers, message: done.message }).toEqual({ tasks: ["sink"], offers: [OFFER], message: "2 visits pushed back." });
});

it("says on a visit that no text reaches its customer, so somebody calls them", async () => {
  const { visits: [sink, roof], ...move } = late("30");
  apiFetch.mockResolvedValue({ ...move, visits: [{ ...sink, customer: "Maria Alvarez", untold: true }, { ...roof, customer: null, untold: true }] });
  open();
  await screen.findByText("Maria Alvarez can’t be texted");
  expect(rows().map((row) => row.split("; ").at(-1))).toEqual(["Maria Alvarez can’t be texted", "The customer can’t be texted"]);
});

it("names whoever is late when that is somebody else", async () => {
  open(["dana"]);
  await expect(screen.findByText("Dana Brightside")).resolves.toBeInstanceOf(Element);
});

it("says so when nothing is left to move, or it couldn't be worked out", async () => {
  apiFetch.mockResolvedValue({ to: "2027-01-05", visits: [], save: [], remove: [], texts: [] });
  open();
  await expect(screen.findByText("No visits left to push back today.")).resolves.toBeInstanceOf(Element);
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Push back visits" }).disabled).toBe(true);
  cleanup();
  apiFetch.mockRejectedValue(new Error("offline"));
  open();
  await expect(screen.findByRole("button", { name: "Try again" })).resolves.toBeInstanceOf(Element);
});

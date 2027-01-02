/** @vitest-environment happy-dom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { useTask } from "@/lib/api/tasks";
import type { TaskOnMyWay } from "@/lib/api/types";

import { OnMyWayButton, OnMyWayLine } from "./task-on-my-way";

const { apiFetch, toastError } = vi.hoisted(() => ({
  apiFetch: vi.fn<(path: string, request?: { body?: unknown; idempotencyKey?: string }) => Promise<unknown>>(),
  toastError: vi.fn<(words: string) => void>(),
}));

vi.mock("@/lib/api/client", () => ({ apiFetch }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn<() => void>() }) }));
vi.mock("sonner", () => ({ toast: { error: toastError } }));
vi.mock("@/lib/company/provider", () => ({
  useCompanyId: () => "c-1",
  useActiveCompany: () => ({ companyId: "c-1", userId: "sam", role: "member" }),
}));
vi.mock("@/components/inbox/member-avatar", () => ({ useMemberNames: () => new Map([["dana", "Dana Brightside"]]) }));

const offer: TaskOnMyWay = {
  coming: null,
  failed: false,
  choices: [{ minutes: 10, text: "En route - environ 10 minutes." }, { minutes: 20, text: "En route - environ 20 minutes." }],
  conversation_id: "conv-1",
};
const clock = { now: new Date("2027-01-05T16:30:00Z"), timeZone: "America/New_York" };

/** What the server says about the task. */
let task: { id: string; on_my_way: TaskOnMyWay | null };

function Page() {
  const said = useTask("t1").data?.on_my_way;
  return said && (
    <>
      <OnMyWayButton taskId="t1" offer={said} />
      <OnMyWayLine said={said} clock={clock} />
    </>
  );
}

function open(answer: () => Promise<unknown>, said = offer) {
  task = { id: "t1", on_my_way: said };
  apiFetch.mockImplementation((path) => (path === "/v1/tasks/t1" ? Promise.resolve(task) : answer()));
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><Page /></QueryClientProvider>);
}
const sends = () => apiFetch.mock.calls.filter(([path]) => path === "/v1/messages/send").map(([, request]) => request);

async function say(minutes: string) {
  const button = await screen.findByRole("button", { name: "On my way" });
  await waitFor(() => expect(button.hasAttribute("disabled")).toBe(false));
  fireEvent.keyDown(button, { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: minutes }));
}

beforeEach(() => {
  apiFetch.mockReset();
  toastError.mockReset();
});
afterEach(cleanup);

it("sends the customer the words the server gave, and then says who is coming", async () => {
  open(() => {
    task = { id: "t1", on_my_way: { ...offer, choices: [], coming: { by: "sam", there_at: "2027-01-05T16:50:00Z" } } };
    return Promise.resolve({ id: "m1", attachments: [] });
  });
  await say("20 min");
  expect((await screen.findByText(/^You arrive about/)).tagName).toBe("P");
  expect(screen.queryByRole("button")).toBeNull();
  expect(sends()).toEqual([expect.objectContaining({ body: { conversation_id: "conv-1", body: "En route - environ 20 minutes." } })]);
});

it("goes once the text went out, also when the task can't be read again", async () => {
  open(() => {
    apiFetch.mockRejectedValue(new Error("No signal"));
    return Promise.resolve({ id: "m1", attachments: [] });
  });
  await say("10 min");
  await waitFor(() => expect(screen.queryByRole("button")).toBeNull());
});

it("never sends the same words twice when the answer was lost", async () => {
  open(() => Promise.reject(new Error("No signal")));
  await say("20 min");
  await waitFor(() => expect(toastError).toHaveBeenCalledOnce());
  await say("20 min");
  await waitFor(() => expect(toastError).toHaveBeenCalledTimes(2));
  await say("10 min");
  await waitFor(() => expect(sends()).toHaveLength(3));
  const [first, second, third] = sends();
  expect(second?.idempotencyKey).toBe(first?.idempotencyKey);
  expect(third?.idempotencyKey).not.toBe(first?.idempotencyKey);
});

it("comes back when that text never arrived", async () => {
  open(() => {
    task = { id: "t1", on_my_way: { ...offer, failed: true } };
    return Promise.resolve({ id: "m1", attachments: [] });
  });
  await say("10 min");
  expect((await screen.findByText("Text not delivered")).tagName).toBe("P");
  expect(screen.getByRole("button", { name: "On my way" }).tagName).toBe("BUTTON");
});

it("says who is coming and about when, on the clock of the business", () => {
  const coming = { by: "dana", there_at: "2027-01-05T16:50:00Z" };
  render(<OnMyWayLine said={{ ...offer, choices: [], coming }} clock={clock} />);
  expect(screen.getByText(/^Dana Brightside arrives about 11:50\sAM/).tagName).toBe("P");
  cleanup();
  render(<OnMyWayLine said={{ ...offer, choices: [], coming: { ...coming, by: "sam" } }} clock={clock} />);
  expect(screen.getByText(/^You arrive about 11:50\sAM/).tagName).toBe("P");
  cleanup();
  // A quarter of an hour after they said they'd be there, nobody is on the road.
  const later = { ...clock, now: new Date("2027-01-05T17:06:00Z") };
  expect(render(<OnMyWayLine said={{ ...offer, choices: [], coming }} clock={later} />).container.textContent).toBe("");
});

it("says that the customer still expects somebody when the visit moved and nobody told them", () => {
  const expected = { by: "dana", there_at: "2027-01-05T16:50:00Z" };
  // However long ago that was.
  const later = { ...clock, now: new Date("2027-01-05T19:00:00Z") };
  render(<OnMyWayLine said={{ ...offer, expected }} clock={later} />);
  expect(screen.getByText(/^Still expects Dana Brightside about 11:50\sAM/).className).toContain("text-warning");
  cleanup();
  render(<OnMyWayLine said={{ ...offer, expected: { ...expected, by: "sam" } }} clock={later} />);
  expect(screen.getByText(/^Still expects you about 11:50\sAM/).tagName).toBe("P");
  cleanup();
  render(<OnMyWayLine said={{ ...offer, expected: { ...expected, by: "gone" } }} clock={later} />);
  expect(screen.getByText(/^Still expects a teammate about 11:50\sAM/).tagName).toBe("P");
});

it("opens the new times instead when they run late, and only for a visit of theirs", async () => {
  open(() => Promise.resolve({ to: "2027-01-05", visits: [], save: [], remove: [], texts: [] }));
  const button = await screen.findByRole("button", { name: "On my way" });
  fireEvent.keyDown(button, { key: "Enter" });
  await screen.findByRole("menuitem", { name: "20 min" });
  expect(screen.queryByRole("menuitem", { name: "Running late" })).toBeNull();
  cleanup();

  open(() => Promise.resolve({ to: "2027-01-05", visits: [], save: [], remove: [], texts: [] }), { ...offer, late: true });
  await say("Running late");
  await expect(screen.findByRole("dialog", { name: "Running late" })).resolves.toBeInstanceOf(Element);
  expect(sends()).toHaveLength(0);
});

it("leaves running late in its place for somebody who is on the road", async () => {
  const onTheRoad = { ...offer, late: true, choices: [], coming: { by: "sam", there_at: "2027-01-05T16:50:00Z" } };
  open((): Promise<unknown> => {
    task = { id: "t1", on_my_way: onTheRoad };
    return Promise.resolve({ id: "m1", attachments: [] });
  }, { ...offer, late: true });
  await say("20 min");
  const late = await screen.findByRole("button", { name: "Running late" });
  apiFetch.mockResolvedValue({ to: "2027-01-05", visits: [], save: [], remove: [], texts: [] });
  fireEvent.click(late);
  await expect(screen.findByRole("dialog", { name: "Running late" })).resolves.toBeInstanceOf(Element);
  expect(screen.queryByRole("menuitem")).toBeNull();
});

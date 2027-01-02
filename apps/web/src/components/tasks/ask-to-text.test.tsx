/** @vitest-environment happy-dom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { makeTranslate } from "@/i18n/translate";
import { Toaster } from "@/components/ui/sonner";
import { keys } from "@/lib/api/keys";
import type { TextOffer } from "@/lib/api/types";

import { askToText } from "./ask-to-text";

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/api/client", () => ({ apiFetch }));
vi.mock("@/lib/company/provider", () => ({ useCompanyId: () => "co-1" }));

const offer = (id: string, recipient: string | null, extra: Partial<TextOffer> = {}): TextOffer => ({
  id, task_id: `task-${id}`, conversation_id: `cv-${id}`, body: `Your appointment is now Thu 9 AM, ${id}.`, recipient,
  phone_e164: "+14165550142", visit: null, sends_at: null, ...extra,
});
const maria = offer("a", "Maria Lopez");
const onUndo = vi.fn();
const done = { message: "Moved to Thu, Jan 7.", undoLabel: "Undo", onUndo };
const ask = (question: Omit<Parameters<typeof askToText>[0], "t">) => act(async () => {
  askToText({ ...question, t: makeTranslate("en") });
  await new Promise((resolve) => { setTimeout(resolve, 30); });
});
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const asked = () => apiFetch.mock.calls.map(([path, { body }]) => [path, body]);

let client: QueryClient;

beforeEach(() => {
  client = new QueryClient();
  onUndo.mockReset();
  apiFetch.mockReset().mockImplementation(async (path: string, { body }: { body: { texts?: { id: string }[] } }) =>
    (path.endsWith("/send") ? { sent: body.texts?.map(({ id }) => ({ id, sends_at: null })) } : undefined));
  render(<QueryClientProvider client={client}><Toaster /></QueryClientProvider>);
});
afterEach(async () => {
  await act(async () => { toast.dismiss(); });
  await vi.waitUntil(() => document.querySelector("[data-sonner-toast]") === null);
  cleanup();
});

it("shows the text and who gets it, and sends nothing until Send is pressed", async () => {
  await ask({ tasks: ["task-a"], offers: [maria], done });
  expect(screen.queryByText("Text Maria Lopez about it?")).not.toBeNull();
  expect(screen.queryByText("Moved to Thu, Jan 7.")).not.toBeNull();
  expect(screen.getByRole<HTMLTextAreaElement>("textbox").value).toBe(maria.body);
  expect(apiFetch).not.toHaveBeenCalled();

  press("Send");
  await waitFor(() => expect(screen.queryByText("Sending to Maria Lopez.")).not.toBeNull());
  expect(asked()).toEqual([["/v1/scheduled-messages/send", { texts: [{ id: "a", body: undefined }] }]]);
});

it("lets a task say at once that its customer is being told", async () => {
  const told = (id: string) => client.getQueryData<{ on_my_way: { sending?: boolean } }>(keys.tasks.detail("co-1", id))?.on_my_way.sending;
  for (const id of ["task-a", "task-b"]) client.setQueryData(keys.tasks.detail("co-1", id), { id, on_my_way: {} });
  await ask({ tasks: ["task-a", "task-b"], offers: [maria, offer("b", "Ana Whitfield")] });
  fireEvent.click(screen.getByRole("checkbox", { name: /^Ana Whitfield/ }));
  press("Send");
  await waitFor(() => expect(told("task-a")).toBe(true));
  expect(told("task-b")).toBeUndefined();
});

it("sends it with the words somebody changed", async () => {
  await ask({ tasks: ["task-a"], offers: [maria] });
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "We come at ten instead." } });
  press("Send");
  await waitFor(() => expect(asked()).toEqual([["/v1/scheduled-messages/send", { texts: [{ id: "a", body: "We come at ten instead." }] }]]));
});

it("drops it on Don't send", async () => {
  await ask({ tasks: ["task-a"], offers: [maria] });
  press("Don't send");
  await waitFor(() => expect(screen.queryByText("Text Maria Lopez about it?")).toBeNull());
  expect(asked()).toEqual([["/v1/scheduled-messages/drop", { ids: ["a"] }]]);
});

it("asks once about several customers, and leaves out who is unticked", async () => {
  await ask({ tasks: [], offers: [maria, offer("b", null), offer("c", "Ana")] });
  expect(screen.queryByText("Text 3 customers about it?")).not.toBeNull();
  fireEvent.click(screen.getByRole("checkbox", { name: /^\(416\) 555-0142/ }));
  press("Send");
  await waitFor(() => expect(asked()).toEqual([
    ["/v1/scheduled-messages/send", { texts: [{ id: "a", body: undefined }, { id: "c", body: undefined }] }],
    ["/v1/scheduled-messages/drop", { ids: ["b"] }],
  ]));
  await waitFor(() => expect(screen.queryByText("Sending to 2 customers.")).not.toBeNull());
});

it("says the new time of each customer, and shows a text to read and change on a press", async () => {
  const visit = { at: null, on: null, timezone: "America/Toronto" };
  await ask({ tasks: [], offers: [
    offer("a", "Maria Lopez", { visit: { ...visit, at: "2030-01-09T14:00:00Z" } }),
    offer("b", "Ana", { visit: { ...visit, on: "2030-01-10" } }), offer("c", "Leo", { visit }),
  ] });
  expect(screen.getAllByRole("checkbox").map((tick) => tick.closest("label")?.textContent))
    .toEqual(["Maria LopezJan 9, 2030, 9 AM EST", "AnaJan 10, 2030", "LeoCanceled"]);
  expect(screen.queryByRole("textbox")).toBeNull();
  press("Text to Ana");
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "We come on Thursday." } });
  press("Send");
  await waitFor(() => expect(asked()).toEqual([["/v1/scheduled-messages/send",
    { texts: [{ id: "a", body: undefined }, { id: "b", body: "We come on Thursday." }, { id: "c", body: undefined }] }]]));
});

it("gathers two changes into one question, with only the newest text about each task", async () => {
  await ask({ tasks: ["task-a"], offers: [maria] });
  await ask({ tasks: ["task-b"], offers: [offer("b", "Ana")] });
  expect(screen.queryByText("Text 2 customers about it?")).not.toBeNull();
  await ask({ tasks: ["task-a"], offers: [offer("a2", "Maria Lopez", { task_id: "task-a" })] });
  expect(screen.getAllByRole("checkbox")).toHaveLength(2);
  expect(screen.queryByText(maria.body)).toBeNull();
});

it("goes away when the change is taken back", async () => {
  await ask({ tasks: ["task-a"], offers: [maria], done });
  press("Undo");
  expect(onUndo).toHaveBeenCalledOnce();
  await waitFor(() => expect(screen.queryByText("Text Maria Lopez about it?")).toBeNull());
  expect(apiFetch).not.toHaveBeenCalled();
});

it("stays when it couldn't be sent", async () => {
  apiFetch.mockRejectedValue(new Error("Network lost"));
  await ask({ tasks: ["task-a"], offers: [maria] });
  press("Send");
  await waitFor(() => expect(screen.queryByText("That text wasn’t sent. Try again.")).not.toBeNull());
  expect(screen.queryByText("Text Maria Lopez about it?")).not.toBeNull();
});

it("says a change that concerns no customer with Undo alone", async () => {
  await ask({ tasks: ["task-a"], offers: [], done });
  expect(screen.queryByText("Moved to Thu, Jan 7.")).not.toBeNull();
  expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
});

it("names who opted out, and asks about the others alone", async () => {
  await ask({ tasks: ["task-a", "task-b"], offers: [maria, offer("b", "Ana Whitfield", { opted_out: true })], done });
  expect(screen.queryByText("Text Maria Lopez about it?")).not.toBeNull();
  expect(screen.queryByText("Ana Whitfield opted out and can’t be texted.")).not.toBeNull();
  press("Send");
  await waitFor(() => expect(asked()).toEqual([["/v1/scheduled-messages/send", { texts: [{ id: "a", body: undefined }] }]]));
});

it("asks nothing when only customers who opted out were affected, and says so with Undo", async () => {
  await ask({ tasks: ["task-b"], offers: [offer("b", "Ana Whitfield", { opted_out: true })], done });
  expect(screen.queryByText("Moved to Thu, Jan 7. Ana Whitfield opted out and can’t be texted.")).not.toBeNull();
  expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Undo" })).not.toBeNull();
});

// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/error";
import { keys } from "@/lib/api/keys";
import { changeChecklist, useTask } from "@/lib/api/tasks";
import type { ChecklistChange } from "@/lib/api/tasks";
import type { ChecklistLine } from "@/lib/api/types";
import { TaskChecklist } from "./task-checklist";

/** D236: lines are added, ticked, reworded and removed in place, and show at once. */

const { apiFetch, toast, undoableToast } = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
  undoableToast: vi.fn(),
}));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/lib/api/client", () => ({ apiFetch }));
vi.mock("@/components/ui/optimistic-undo", () => ({ undoableToast }));
vi.mock("@/lib/company/provider", () => ({ useCompanyId: () => "c-1" }));

const PATH = "/v1/tasks/t-1/checklist";
const MOP = { id: "l-1", text: "Mop the hall", done: false };
const BINS = { id: "l-2", text: "Empty the bins", done: true };

/** Answers each request the way the server does. */
let list: ChecklistLine[];

function show(lines: ChecklistLine[], readOnly = false) {
  list = lines;
  const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  queryClient.setQueryData(keys.tasks.detail("c-1", "t-1"), { id: "t-1", checklist: lines });
  function Shown() {
    const { data } = useTask("t-1");
    return data ? <TaskChecklist task={data} readOnly={readOnly} /> : null;
  }
  return render(<QueryClientProvider client={queryClient}><Shown /></QueryClientProvider>);
}

const texts = () => screen.getAllByRole("checkbox").map((box) => `${box.getAttribute("aria-checked") === "true" ? "x " : ""}${box.getAttribute("aria-label")}`);
const input = () => screen.getByRole("textbox", { name: "Add an item" });

beforeEach(() => {
  apiFetch.mockImplementation((path: string, { method, body }: { method: string; body?: Record<string, unknown> }) => {
    const id = path.slice(PATH.length + 1);
    let change: unknown = { id, ...body };
    if (method === "POST") change = { add: body?.items, at: body?.at };
    if (method === "DELETE") change = { remove: id };
    list = changeChecklist(list, change as ChecklistChange);
    return Promise.resolve({ checklist: list });
  });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("a task's checklist", () => {
  it("offers to remove a line only beside the one being written or pointed at", () => {
    show([MOP]);
    const { className } = screen.getByRole("button", { name: "Remove Mop the hall" });
    expect(className).toContain("invisible");
    expect(className).toContain("group-focus-within:visible");
  });

  it("adds a line on Enter and waits for the next one", async () => {
    show([]);
    fireEvent.change(input(), { target: { value: "Mop the hall\n" } });
    fireEvent.change(input(), { target: { value: "Empty the bins\n" } });
    await waitFor(() => expect(texts()).toEqual(["Mop the hall", "Empty the bins"]));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(2));
    expect(screen.getByText("0 of 2 done").isConnected).toBe(true);
    expect(input()).toHaveProperty("value", "");
  });

  it("makes a pasted list one line each", async () => {
    show([]);
    fireEvent.change(input(), { target: { value: "Mop\n\n  Bins  \nKeys" } });
    await waitFor(() => expect(texts()).toEqual(["Mop", "Bins", "Keys"]));
    expect(apiFetch).toHaveBeenCalledOnce();
  });

  it("keeps a line still being written when the task closes", async () => {
    const view = show([]);
    fireEvent.change(input(), { target: { value: "Return the keys" } });
    view.unmount();
    await waitFor(() => expect(list.map((line) => line.text)).toEqual(["Return the keys"]));
  });

  it("ticks lines pressed quickly one after the other", async () => {
    show([MOP, { ...BINS, done: false }]);
    fireEvent.click(screen.getByRole("checkbox", { name: "Mop the hall" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Empty the bins" }));
    await waitFor(() => expect(texts()).toEqual(["x Mop the hall", "x Empty the bins"]));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(2));
    expect(apiFetch).toHaveBeenCalledWith(`${PATH}/l-1`, { method: "PATCH", companyId: "c-1", body: { done: true } });
    expect(texts()).toEqual(["x Mop the hall", "x Empty the bins"]);
  });

  it("removes a line, and Undo puts it back where it was", async () => {
    show([MOP, BINS]);
    fireEvent.click(screen.getByRole("button", { name: "Remove Mop the hall" }));
    await waitFor(() => expect(texts()).toEqual(["x Empty the bins"]));
    undoableToast.mock.calls[0][0].onUndo();
    await waitFor(() => expect(texts()).toEqual(["Mop the hall", "x Empty the bins"]));
    expect(apiFetch).toHaveBeenLastCalledWith(PATH, { method: "POST", companyId: "c-1", body: { items: [MOP], at: 0 } });
  });

  it("rewords a line where it stands, and an emptied one is removed", async () => {
    show([MOP, BINS]);
    const line = screen.getByRole("textbox", { name: "Mop the hall" });
    fireEvent.change(line, { target: { value: "Mop both halls" } });
    fireEvent.blur(line);
    await waitFor(() => expect(texts()).toEqual(["Mop both halls", "x Empty the bins"]));
    const bins = screen.getByRole("textbox", { name: "Empty the bins" });
    fireEvent.change(bins, { target: { value: "" } });
    fireEvent.blur(bins);
    await waitFor(() => expect(texts()).toEqual(["Mop both halls"]));
  });

  it("says when the list is full", async () => {
    show([MOP]);
    apiFetch.mockRejectedValueOnce(new ApiError("conflict", "Full", 409));
    fireEvent.change(input(), { target: { value: "One more\n" } });
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("A checklist can have up to 50 items."));
  });

  it("says a tick didn't save when another came after it, or the task was closed", async () => {
    const view = show([MOP, { ...BINS, done: false }]);
    const refuse = () => {
      let answer = () => {};
      apiFetch.mockImplementationOnce(() => new Promise((_resolve, reject) => { answer = () => reject(new Error("no signal")); }));
      return () => answer();
    };
    const first = refuse();
    fireEvent.click(screen.getByRole("checkbox", { name: "Mop the hall" }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledOnce());
    fireEvent.click(screen.getByRole("checkbox", { name: "Empty the bins" }));
    first();
    await waitFor(() => expect(toast.error).toHaveBeenCalledOnce());

    const last = refuse();
    fireEvent.click(screen.getByRole("checkbox", { name: "Mop the hall" }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(3));
    view.unmount();
    last();
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(2));
  });

  it("only shows the list to somebody who can't change the task", () => {
    show([MOP, BINS], true);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getAllByRole("checkbox").every((box) => box.hasAttribute("disabled"))).toBe(true);
  });
});

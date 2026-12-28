/**
 * @vitest-environment happy-dom
 *
 * The one New task form. The title is the only thing asked for: the assignee is
 * me, and what the title says about when and who fills in the rows.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/error";
import { NewTaskDialog, openNewTask } from "./new-task";

const { mutateAsync, toastSuccess, toastError } = vi.hoisted(() => ({
  mutateAsync: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

const { addLabel, aiSettings, enrichTaskFromMessage, reportAiOutcome } = vi.hoisted(() => ({
  addLabel: vi.fn(),
  aiSettings: { current: { enrich_task_due: false, enrich_task_address: false } },
  enrichTaskFromMessage: vi.fn(),
  reportAiOutcome: vi.fn(),
}));

vi.mock("@/lib/api/tasks", () => ({
  useCreateTask: () => ({ isPending: false, mutateAsync }),
  useSourceTasks: () => ({ data: undefined }),
  useAddTaskLabel: () => ({ isPending: false, mutateAsync: addLabel }),
}));
vi.mock("@/lib/api/tags", () => ({
  useTags: () => ({
    data: { data: [{ id: "tag-1", name: "Warranty", color: null }] },
  }),
}));
vi.mock("@/lib/api/me", () => ({
  useMe: () => ({ data: { user_id: "me-1" } }),
}));
vi.mock("@/lib/api/contacts", () => ({ useContacts: () => ({ data: undefined }) }));
vi.mock("@/lib/api/conversations", () => ({ fetchConversationPage: vi.fn(), reportAiOutcome }));
vi.mock("@/lib/api/calls", () => ({ useCall: () => ({ data: undefined }) }));
vi.mock("@/lib/api/ai-settings", () => ({
  enrichTaskFromMessage,
  useAiSettings: () => ({ data: aiSettings.current }),
}));
vi.mock("@/lib/api/task-enrichment", () => ({ enrichTaskFromVoicemail: vi.fn() }));
vi.mock("./reference-picker", () => ({ ReferencePicker: () => null }));
vi.mock("@/lib/api/team", () => ({
  useActiveMembers: () => members,
  useHasTeammates: () => members.length > 1,
  useMembers: () => ({ data: { data: members } }),
}));
vi.mock("@/lib/api/companies", () => ({ useCompany: () => ({ data: undefined }) }));
vi.mock("@/lib/company/provider", () => ({
  useCompanyId: () => "company-1",
}));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("sonner", () => ({
  toast: { success: toastSuccess, error: toastError },
}));


const members = [
  { id: "m1", user_id: "me-1", display_name: "Sam" },
  { id: "m2", user_id: "u2", display_name: "Ben" },
];

beforeEach(() => {
  aiSettings.current = { enrich_task_due: false, enrich_task_address: false };
  enrichTaskFromMessage.mockReset();
  reportAiOutcome.mockReset();
  addLabel.mockReset();
  addLabel.mockResolvedValue({ labels: [] });
  mutateAsync.mockReset();
  mutateAsync.mockResolvedValue({ id: "t1" });
  toastSuccess.mockReset();
  toastError.mockReset();
});

afterEach(cleanup);

function openWith(context = {}) {
  render(<NewTaskDialog />);
  act(() => openNewTask(context));
}

/** What few tasks need is behind "More". */
async function addDetail(name: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: "More" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name }));
}

function typeTitle(value: string) {
  fireEvent.change(screen.getByLabelText("What needs doing?"), {
    target: { value },
  });
}

describe("#689 New task", () => {
  it("fills in the rows from what the title says, and takes those words out of it", async () => {
    openWith();
    typeTitle("Fix Maria's sink tomorrow 9am @Ben #high");
    expect(screen.getByRole("button", { name: /^Due tomorrow 9/ })).toBeInstanceOf(Element);
    expect(screen.getByRole("button", { name: "Ben" })).toBeInstanceOf(Element);
    expect(screen.getByRole("button", { name: "High" })).toBeInstanceOf(Element);
    fireEvent.click(screen.getByRole("button", { name: "Create task" }));
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledOnce());
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(9, 0, 0, 0);
    expect(mutateAsync).toHaveBeenCalledWith({
      title: "Fix Maria's sink",
      assignee_ids: ["u2"],
      due_at: tomorrow.toISOString(),
      priority: "high",
    });
  });

  it("keeps a date that was picked over one typed later", async () => {
    openWith();
    fireEvent.click(screen.getByRole("button", { name: "Add a due date" }));
    fireEvent.click(await screen.findByRole("button", { name: "Today" }));
    typeTitle("Fix the sink tomorrow");
    expect(screen.getByRole("button", { name: "Due today" })).toBeInstanceOf(Element);
  });

  it("sends an address in its parts", async () => {
    openWith();
    typeTitle("Quote");
    await addDetail("Add an address");
    const address = await screen.findByLabelText("Address");
    fireEvent.change(address, { target: { value: "14 Birch Lane, Napa, CA 94559" } });
    fireEvent.blur(address);
    fireEvent.click(screen.getByRole("button", { name: "Create task" }));
    await waitFor(() => expect(mutateAsync).toHaveBeenCalled());
    expect(mutateAsync.mock.calls[0][0].address).toMatchObject({
      street: "14 Birch Lane", city: "Napa", state: "CA", postal_code: "94559", provenance: "manual",
    });
  });

  it("creates from the title alone: assigned to me, no due, no link", async () => {
    openWith();
    typeTitle("  Order a furnace filter ");
    fireEvent.click(screen.getByRole("button", { name: "Create task" }));
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledOnce());
    expect(mutateAsync).toHaveBeenCalledWith({
      title: "Order a furnace filter",
      assignee_ids: ["me-1"],
    });
    // #724: the toast goes to the task it announces.
    expect(toastSuccess).toHaveBeenCalledWith(
      "Task created.",
      expect.objectContaining({ action: expect.objectContaining({ label: "Open" }) }),
    );
    toastSuccess.mock.calls[0][1].action.onClick();
    expect(push).toHaveBeenCalledWith("/tasks?task=t1");
  });

  it("takes more than one assignee, me first (#689 C)", async () => {
    openWith();
    typeTitle("Two-person install");
    fireEvent.click(screen.getByRole("button", { name: "Sam" }));
    expect(screen.getByRole("option", { name: /Sam/ }).getAttribute("aria-selected")).toBe("true");
    fireEvent.click(screen.getByRole("option", { name: "Ben" }));
    fireEvent.keyDown(screen.getByRole("listbox"), { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Create task" }));
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledOnce());
    expect(mutateAsync).toHaveBeenCalledWith({
      title: "Two-person install",
      assignee_ids: ["me-1", "u2"],
    });
  });

  it("refuses an empty title without calling the server", async () => {
    openWith();
    fireEvent.click(screen.getByRole("button", { name: "Create task" }));
    expect(mutateAsync).not.toHaveBeenCalled();
    expect(toastError).toHaveBeenCalledWith("Give the task a title.");
  });

  it("links a contact when opened from a contact", async () => {
    openWith({ contactId: "c1", contactName: "Pat Plumber" });
    expect(screen.getByText("Pat Plumber")).toBeInstanceOf(Element);
    typeTitle("Quote the boiler");
    fireEvent.click(screen.getByRole("button", { name: "Create task" }));
    await waitFor(() => expect(mutateAsync).toHaveBeenCalled());
    expect(mutateAsync.mock.calls[0][0]).toMatchObject({ contact_id: "c1" });
    expect(mutateAsync.mock.calls[0][0]).not.toHaveProperty("conversation_id");
  });

  it("links the conversation, and only it, when opened from a conversation", async () => {
    openWith({ conversationId: "v1", contactId: "c1" });
    typeTitle("Call back");
    fireEvent.click(screen.getByRole("button", { name: "Create task" }));
    await waitFor(() => expect(mutateAsync).toHaveBeenCalled());
    const [[body]] = mutateAsync.mock.calls;
    expect(body).toMatchObject({ conversation_id: "v1" });
    expect(body).not.toHaveProperty("contact_id");
  });

  it("says so when the server refuses", async () => {
    mutateAsync.mockRejectedValue(new Error("nope"));
    openWith();
    typeTitle("Anything");
    fireEvent.click(screen.getByRole("button", { name: "Create task" }));
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith("Couldn't create the task. Try again."),
    );
  });

  it("sends a picked label, and no priority nobody chose (#693)", async () => {
    openWith();
    typeTitle("Fix the boiler");
    await addDetail("Tag");
    fireEvent.click(await screen.findByText("Warranty"));
    fireEvent.click(screen.getByRole("button", { name: "Create task" }));
    await waitFor(() => expect(mutateAsync).toHaveBeenCalled());
    expect(mutateAsync.mock.calls[0][0]).toMatchObject({
      label_ids: ["tag-1"],
    });
    expect(mutateAsync.mock.calls[0][0]).not.toHaveProperty("priority");
  });

  it("starts a repeat today when the task has no due date (#693)", async () => {
    openWith();
    typeTitle("Monthly filter");
    fireEvent.keyDown(screen.getByRole("button", { name: "Repeat" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Every month" }));
    expect(screen.getByRole("button", { name: "Due today" })).toBeInstanceOf(Element);
    fireEvent.click(screen.getByRole("button", { name: "Create task" }));
    await waitFor(() => expect(mutateAsync).toHaveBeenCalled());
    const [[body]] = mutateAsync.mock.calls;
    expect(body.repeat).toMatchObject({ kind: "schedule", unit: "month", every: 1 });
    expect(body.due_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("keeps the date a repeat counts from when the title stops saying it", async () => {
    openWith();
    typeTitle("Monthly filter tomorrow");
    fireEvent.keyDown(screen.getByRole("button", { name: "Repeat" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Every month" }));
    typeTitle("Monthly filter");
    expect(screen.getByRole("button", { name: /^Due tomorrow/i })).toBeInstanceOf(Element);
  });
});

describe("New task from a text", () => {
  const message = { id: "msg-1", body: "Can you come Friday at 9? 14 Birch Lane" };
  const source = { conversationId: "v1", message, title: "Can you come Friday at 9?" };

  it("leaves the customer's text out when the name already says it", () => {
    openWith({ conversationId: "v1", message: { id: "msg-1", body: "Hi, no hot water!" }, title: "No hot water" });
    expect(screen.getByDisplayValue("No hot water")).toBeInstanceOf(Element);
    expect(screen.queryByText("Hi, no hot water!")).toBeNull();
  });

  it("shows the text, reads nothing into its words and sends only the text as the link", async () => {
    openWith(source);
    expect(screen.getByText(message.body)).toBeInstanceOf(Element);
    expect(screen.getByRole("button", { name: "Add a due date" })).toBeInstanceOf(Element);
    fireEvent.click(screen.getByRole("button", { name: "Create task" }));
    await waitFor(() => expect(mutateAsync).toHaveBeenCalled());
    expect(mutateAsync.mock.calls[0][0]).toEqual({
      message_id: "msg-1",
      title: "Can you come Friday at 9?",
      assignee_ids: ["me-1"],
    });
  });

  it("fills in the date and address Lou found, and says where the address came from", async () => {
    aiSettings.current = { enrich_task_due: true, enrich_task_address: true };
    enrichTaskFromMessage.mockResolvedValue({
      address: { street: "14 Birch Lane", unit: null, city: null, state: null, postal_code: null, country: null },
      address_provenance: "message",
      due_at: "2099-11-27T14:00:00.000Z",
    });
    openWith(source);
    await waitFor(() => expect(screen.getByLabelText<HTMLTextAreaElement>("Address").value).toBe("14 Birch Lane"));
    expect(screen.getByText("From the message")).toBeInstanceOf(Element);
    fireEvent.click(screen.getByRole("button", { name: "Create task" }));
    await waitFor(() => expect(mutateAsync).toHaveBeenCalled());
    expect(mutateAsync.mock.calls[0][0]).toMatchObject({
      due_at: "2099-11-27T14:00:00.000Z",
      address: { street: "14 Birch Lane", provenance: "message" },
    });
    await waitFor(() => expect(reportAiOutcome).toHaveBeenCalledWith("company-1", "enrich", "used"));
  });

  it("says when the text is already a task", async () => {
    mutateAsync.mockRejectedValue(new ApiError("conflict", "taken", 409));
    openWith(source);
    fireEvent.click(screen.getByRole("button", { name: "Create task" }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("This is already a task."));
  });
});

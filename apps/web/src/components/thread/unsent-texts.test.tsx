/** @vitest-environment happy-dom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";
import { ApiError } from "@/lib/api/error";
import { keys } from "@/lib/api/keys";
import type { Message } from "@/lib/api/types";
import { addUnsavedNote, closeComposerDrafts, markTextFailed, openComposerDraftsFor, saveDraft } from "@/lib/messaging/composer-drafts";
import { Composer } from "./composer";
import { UnsentTexts, useUnsentTexts } from "./unsent-texts";

const { apiFetch, toast, undoable } = vi.hoisted(() => ({
  undoable: vi.fn(),
  apiFetch: vi.fn(),
  toast: { error: vi.fn(), info: vi.fn(), success: vi.fn() },
}));

vi.mock("@/lib/api/client", () => ({ apiFetch }));
vi.mock("@/components/ui/optimistic-undo", () => ({ undoableToast: undoable }));
vi.mock("sonner", () => ({ toast }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/lib/company/provider", () => ({
  useCompanyId: () => "company-1",
  useActiveCompany: () => ({ companyId: "company-1", userId: "user-1", role: "owner" }),
}));

const ID = "conversation-1";
const onSent = vi.fn();
/** One for each text sent, in order, answered by the test. */
let sends: PromiseWithResolvers<Message>[] = [];

function Thread({ canSend = true }: { canSend?: boolean }) {
  const unsent = useUnsentTexts(ID);
  return (
    <>
      <section aria-label="Conversation">
        {unsent.texts.length > 0 && <UnsentTexts conversationId={ID} {...unsent} canSend={canSend} />}
      </section>
      <Composer conversationId={ID} onSent={onSent} />
    </>
  );
}

let client: QueryClient;

function openThread(canSend?: boolean) {
  client = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <TooltipProvider><Thread canSend={canSend} /></TooltipProvider>
    </QueryClientProvider>,
  );
}

const conversation = () => within(screen.getByRole("region", { name: "Conversation" }));
const box = () => screen.getByRole<HTMLTextAreaElement>("textbox");
const type = (value: string) => fireEvent.change(box(), { target: { value } });
const sent = () => apiFetch.mock.calls
  .filter(([path]) => path === "/v1/messages/send")
  .map(([, request]) => ({ body: request.body.body as string, key: request.idempotencyKey as string }));

async function pressSend(count: number) {
  fireEvent.click(screen.getByRole("button", { name: "Send message" }));
  await waitFor(() => expect(sent()).toHaveLength(count));
}

/** From the menu that a press on the text opens, as on every other one. */
async function remove(body: string) {
  fireEvent.contextMenu(conversation().getByText(body));
  fireEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
}

const answer = (index: number, body: string) => act(async () => sends[index].resolve({
  id: `message-${index}`, body, status: "queued", direction: "outbound", created_at: "2026-12-01T15:00:00Z",
} as Message));
const fail = (index: number, error: Error) => act(async () => sends[index].reject(error));

/** The first text fails while the second is being typed. */
async function failWhileTypingTheNext(error: Error = new Error("Network lost")) {
  type("On my way.");
  await pressSend(1);
  await waitFor(() => expect(box().value).toBe(""));
  type("Do you have a dog?");
  await fail(0, error);
}

const scrollIntoView = vi.fn();

beforeEach(() => {
  Element.prototype.scrollIntoView = scrollIntoView;
  sends = [];
  openComposerDraftsFor("user-1");
  apiFetch.mockImplementation((path: string) => {
    if (path !== "/v1/messages/send") return Promise.resolve({ data: [], next_cursor: null });
    const request = Promise.withResolvers<Message>();
    sends.push(request);
    return request.promise;
  });
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.clearAllMocks();
});

it("keeps a text that failed in the conversation while the next one is written and sent", async () => {
  openThread();
  await failWhileTypingTheNext();
  expect(box().value).toBe("Do you have a dog?");
  expect(conversation().getByText("On my way.")).toBeInstanceOf(Element);
  expect(conversation().getByRole("alert").textContent).toBe("Not sent");
  expect(toast.error).not.toHaveBeenCalled();

  await pressSend(2);
  await answer(1, "Do you have a dog?");
  expect(conversation().getByText("On my way.")).toBeInstanceOf(Element);
  expect(sent()[1].key).not.toBe(sent()[0].key);
});

it("takes the next text while the first is on its way, and sends them in order", async () => {
  openThread();
  type("On my way.");
  await pressSend(1);
  type("Do you have a dog?");
  fireEvent.click(screen.getByRole("button", { name: "Send message" }));
  await waitFor(() => expect(box().value).toBe(""));
  expect(conversation().getByText("On my way.")).toBeInstanceOf(Element);
  expect(conversation().getByText("Do you have a dog?")).toBeInstanceOf(Element);
  expect(conversation().getByRole("status").textContent).toBe("Sending…");
  expect(sent().map(({ body }) => body)).toEqual(["On my way."]);

  await fail(0, new Error("Network lost"));
  await waitFor(() => expect(sent().map(({ body }) => body)).toEqual(["On my way.", "Do you have a dog?"]));
  expect(conversation().getByRole("alert").textContent).toBe("Not sent");
});

it("tries once more by itself when the connection drops, with the same key", async () => {
  openThread();
  await failWhileTypingTheNext(new TypeError("Failed to fetch"));
  expect(conversation().getByRole("status").textContent).toBe("Sending…");
  await waitFor(() => expect(sent()).toHaveLength(2), { timeout: 3000 });
  expect(sent()[1]).toEqual(sent()[0]);
  await fail(1, new TypeError("Failed to fetch"));
  expect(conversation().getByRole("alert").textContent).toBe("Not sent");
});

it("sends it again with the key it had, so the customer never gets two", async () => {
  openThread();
  await failWhileTypingTheNext();
  fireEvent.click(conversation().getByRole("button", { name: "Send again" }));
  await waitFor(() => expect(sent()).toHaveLength(2));
  expect(sent()[1]).toEqual(sent()[0]);
  expect(conversation().getByRole("status").textContent).toBe("Sending…");
  expect(conversation().queryByRole("button")).toBeNull();

  await answer(1, "On my way.");
  expect(conversation().queryByText("On my way.")).toBeNull();
  expect(box().value).toBe("Do you have a dog?");
});

it("says why the server refused it, and stays when it is refused again", async () => {
  openThread();
  await failWhileTypingTheNext(new ApiError("forbidden", "You can't text from this number.", 403));
  expect(conversation().getByText("You can't text from this number.")).toBeInstanceOf(Element);
  fireEvent.click(conversation().getByRole("button", { name: "Send again" }));
  await waitFor(() => expect(sent()).toHaveLength(2));
  await fail(1, new Error("Network lost"));
  expect(conversation().queryByText("You can't text from this number.")).toBeNull();
  expect(conversation().getByRole("alert").textContent).toBe("Not sent");
  expect(box().value).toBe("Do you have a dog?");
});

it("is still there after a reload, and gone for good once deleted", async () => {
  const first = openThread();
  await failWhileTypingTheNext();
  first.unmount();

  const second = openThread();
  expect(box().value).toBe("Do you have a dog?");
  await remove("On my way.");
  expect(conversation().queryByText("On my way.")).toBeNull();
  second.unmount();

  openThread();
  expect(conversation().queryByText("On my way.")).toBeNull();
  expect(sent()).toHaveLength(1);
});

it("brings a deleted one back with Undo", async () => {
  openThread();
  await failWhileTypingTheNext();
  await remove("On my way.");
  expect(undoable).toHaveBeenCalledOnce();
  act(() => { undoable.mock.lastCall?.[0].onUndo(); });
  expect(conversation().getByText("On my way.")).toBeInstanceOf(Element);
});

describe("several that did not go out", () => {
  async function failTwo() {
    openThread();
    await failWhileTypingTheNext();
    await pressSend(2);
    type("See you soon.");
    await fail(1, new Error("Network lost"));
    expect(conversation().getAllByRole("listitem").map((row) => row.textContent)).toEqual(["On my way.", "Do you have a dog?"]);
    fireEvent.click(conversation().getByRole("button", { name: "Send again" }));
    await waitFor(() => expect(sent()).toHaveLength(3));
  }

  it("go out again with one press, in the order they were written", async () => {
    await failTwo();
    await answer(2, "On my way.");
    await waitFor(() => expect(sent()).toHaveLength(4));
    await answer(3, "Do you have a dog?");
    expect(sent().slice(2)).toEqual(sent().slice(0, 2));
    expect(conversation().queryByRole("listitem")).toBeNull();
  });

  it("wait together while there is still no signal", async () => {
    await failTwo();
    await fail(2, new Error("Network lost"));
    expect(sent()).toHaveLength(3);
    expect(conversation().getAllByRole("listitem")).toHaveLength(2);
  });

  it("don't wait for one the server refuses", async () => {
    await failTwo();
    await fail(2, new ApiError("forbidden", "You can't send that.", 403));
    await waitFor(() => expect(sent()).toHaveLength(4));
    await answer(3, "Do you have a dog?");
    expect(conversation().getAllByRole("listitem")).toHaveLength(1);
  });
});

it("says so in a notice once the conversation was left", async () => {
  const first = openThread();
  type("On my way.");
  await pressSend(1);
  await waitFor(() => expect(box().value).toBe(""));
  type("Do you have a dog?");
  first.unmount();
  await fail(0, new Error("Network lost"));
  expect(toast.error).toHaveBeenCalledOnce();
  scrollIntoView.mockClear();

  openThread();
  expect(conversation().getByRole("status").textContent).toBe("Not sent");
  expect(scrollIntoView).not.toHaveBeenCalled();
});

it("shows a text whose answer never came when the page opens on another draft", async () => {
  const first = openThread();
  type("On my way.");
  await pressSend(1);
  await waitFor(() => expect(box().value).toBe(""));
  type("Do you have a dog?");
  first.unmount();

  openThread();
  expect(box().value).toBe("Do you have a dog?");
  expect(conversation().getByText("On my way.")).toBeInstanceOf(Element);
  expect(conversation().queryByText("Not sent")).toBeNull();
  await conversation().findByText("Not sent");
});

it("asks the server before it says that a text wasn't sent", async () => {
  const arrived = new Set<string>();
  const answerSends = apiFetch.getMockImplementation()!;
  apiFetch.mockImplementation((path: string) => {
    const [, asked] = path.split("/arrived?keys=");
    if (asked === undefined) return answerSends(path);
    return Promise.resolve({ data: decodeURIComponent(asked).split(",").filter((key) => arrived.has(key)) });
  });
  const first = openThread();
  type("On my way.");
  await pressSend(1);
  type("Do you have a dog?");
  arrived.add(sent()[0].key);
  first.unmount();

  openThread();
  await waitFor(() => expect(conversation().queryByText("On my way.")).toBeNull());

  await pressSend(2);
  await fail(1, new Error("Network lost"));
  expect(conversation().getByText("Not sent")).toBeInstanceOf(Element);
  arrived.add(sent()[1].key);
  act(() => { window.dispatchEvent(new Event("online")); });
  await waitFor(() => expect(conversation().queryByText("Do you have a dog?")).toBeNull());
  expect(sent()).toHaveLength(2);
});

it("can only be deleted while this customer can't be texted", async () => {
  openThread(false);
  await failWhileTypingTheNext();
  expect(conversation().queryByRole("button", { name: "Send again" })).toBeNull();
  await remove("On my way.");
  expect(conversation().queryByText("On my way.")).toBeNull();
});

it("shows a text in the conversation from the moment it is sent", async () => {
  openThread();
  type("On my way.");
  await pressSend(1);
  expect(box().value).toBe("");
  expect(conversation().getByText("On my way.")).toBeInstanceOf(Element);
  expect(conversation().getByRole("status").textContent).toBe("Sending…");
  expect(onSent).toHaveBeenCalledOnce();
  await answer(0, "On my way.");
  expect(conversation().queryByText("On my way.")).toBeNull();
});

it("keeps a text that failed in the conversation, not in the box", async () => {
  openThread();
  type("On my way.");
  await pressSend(1);
  await fail(0, new Error("Network lost"));
  expect(box().value).toBe("");
  expect(conversation().getByRole("alert").textContent).toBe("Not sent");
  expect(scrollIntoView).toHaveBeenCalled();
});

it("shows it once when the conversation has it before the answer comes", async () => {
  openThread();
  type("On my way.");
  await pressSend(1);
  const arrived = { id: "message-0", body: "On my way.", status: "queued", direction: "outbound", sent_by_user_id: "user-1", created_at: "2026-12-01T15:00:00Z", attachments: [] };
  act(() => {
    client.setQueryData(keys.thread("company-1", ID), { pages: [{ data: [arrived], next_cursor: null }], pageParams: [undefined] });
  });
  await waitFor(() => expect(conversation().queryByText("On my way.")).toBeNull());
});

it("shows one that is on its way beside one that did not go out", async () => {
  openThread();
  await failWhileTypingTheNext();
  await pressSend(2);
  expect(conversation().getByRole("alert").textContent).toBe("Not sent");
  expect(conversation().getByRole("status").textContent).toBe("Sending…");
  expect(conversation().getAllByRole("listitem").map((row) => row.textContent)).toEqual(["On my way.", "Do you have a dog?"]);
});

it("goes back into the box to be changed, unless something is written there", async () => {
  openThread();
  await failWhileTypingTheNext();
  const edit = async () => {
    fireEvent.contextMenu(conversation().getByText("On my way."));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Edit" }));
  };
  await edit();
  await waitFor(() => expect(toast.info).toHaveBeenCalledOnce());
  expect(box().value).toBe("Do you have a dog?");
  type("");
  await edit();
  await waitFor(() => expect(box().value).toBe("On my way."));
  expect(conversation().queryByText("On my way.")).toBeNull();
  await pressSend(2);
  expect(sent()[1].key).not.toBe(sent()[0].key);
});

it("doesn't leave the words of an older version's sent text in the box too", () => {
  saveDraft(ID, "On my way.", "sms");
  localStorage.setItem(`loonext:composer-send-attempt:user-1:${ID}`, JSON.stringify({ key: "k", signature: "s", body: "On my way.", media: [] }));
  openThread();
  expect(box().value).toBe("");
  expect(conversation().getByText("On my way.")).toBeInstanceOf(Element);
});

it("sends a photo again as it was", async () => {
  const view = openThread();
  type("The part.");
  fireEvent.change(view.container.querySelector('input[type="file"]')!, {
    target: { files: [new File(["Report"], "service-report.txt", { type: "text/plain" })] },
  });
  await screen.findByText("service-report.txt");
  await pressSend(1);
  view.unmount();

  openThread();
  expect(box().value).toBe("");
  fireEvent.click(await conversation().findByRole("button", { name: "Send again" }));
  await waitFor(() => expect(sent()).toHaveLength(2));
  const requests = apiFetch.mock.calls.filter(([path]) => path === "/v1/messages/send").map(([, request]) => request);
  expect(requests[1].body).toEqual(requests[0].body);
  expect(requests[1].idempotencyKey).toBe(requests[0].idempotencyKey);
});

describe("a note for the crew", () => {
  let notes: PromiseWithResolvers<unknown>[];
  const saved = () => apiFetch.mock.calls
    .filter(([path]) => path === `/v1/conversations/${ID}/notes`)
    .map(([, request]) => ({ body: request.body.body as string, key: request.idempotencyKey as string }));

  async function save(body: string, count: number) {
    type(body);
    fireEvent.click(screen.getByRole("button", { name: "Save note" }));
    await waitFor(() => expect(saved()).toHaveLength(count));
  }
  const refuse = (index: number, error = new Error("Network lost")) => act(async () => notes[index].reject(error));
  const accept = (index: number) => act(async () => notes[index].resolve({
    id: `note-${index}`, body: "Dog in the yard", direction: "note", created_at: "2026-12-01T15:00:00Z",
  }));

  beforeEach(() => {
    notes = [];
    apiFetch.mockImplementation((path: string) => {
      if (!path.endsWith("/notes")) return Promise.resolve({ data: [], next_cursor: null });
      const request = Promise.withResolvers();
      notes.push(request);
      return request.promise;
    });
  });

  async function openNote(canSend?: boolean) {
    const page = openThread(canSend);
    fireEvent.keyDown(screen.getByRole("button", { name: "Add to message" }), { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Note for the crew" }));
    return page;
  }

  it("stays in the conversation until it is saved, and is never sent to the customer", async () => {
    await openNote(false);
    await save("Dog in the yard", 1);
    expect(box().value).toBe("");
    expect(conversation().getByRole("status").textContent).toBe("Saving…");
    type("Gate code is on the door");
    await refuse(0);
    expect(box().value).toBe("Gate code is on the door");
    expect(conversation().getByRole("alert").textContent).toBe("Not saved");
    expect(conversation().queryByRole("button", { name: "Send again" })).toBeNull();

    fireEvent.click(conversation().getByRole("button", { name: "Save again" }));
    await waitFor(() => expect(saved()).toHaveLength(2));
    expect(saved()[1]).toEqual(saved()[0]);
    await accept(1);
    expect(conversation().queryByText("Dog in the yard")).toBeNull();
    expect(sent()).toEqual([]);
  });

  it("says why it was refused, and goes back into an empty box as a note", async () => {
    await openNote();
    await save("Ask the office", 1);
    await refuse(0, new ApiError("validation_failed", "Too long.", 422));
    expect(conversation().getByRole("alert").textContent).toBe("Too long.");
    expect(conversation().queryByRole("button", { name: "Save again" })).toBeNull();
    fireEvent.click(conversation().getByRole("button", { name: "Edit" }));
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Internal note" }).value).toBe("Ask the office");
    expect(conversation().queryByText("Ask the office")).toBeNull();
  });

  it("brings its photos back into the box, and leaves them out of what is saved again", async () => {
    const photo = new File(["x"], "dog.jpg", { type: "image/jpeg" });
    addUnsavedNote("user-1", ID, { key: "key-1", body: "Dog in the yard", mentions: [], workPhase: null, files: [photo] });
    addUnsavedNote("user-1", ID, { key: "key-2", body: "Gate is open", mentions: [], workPhase: null, files: [] });
    markTextFailed("user-1", ID, "key-1", "Too long.", true);
    markTextFailed("user-1", ID, "key-2");
    openThread();

    fireEvent.click(await conversation().findByRole("button", { name: "Save again" }));
    await waitFor(() => expect(saved()).toEqual([{ body: "Gate is open", key: "key-2" }]));
    fireEvent.click(conversation().getByRole("button", { name: "Edit" }));
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Internal note" }).value).toBe("Dog in the yard");
    expect(screen.getByRole("button", { name: "Draw on dog.jpg" })).toBeInstanceOf(Element);
    expect(screen.getByRole("button", { name: "Before" })).toBeInstanceOf(Element);
    expect(toast.info).not.toHaveBeenCalled();
  });

  it("is still a note after a reload, and says when its photos are gone", async () => {
    addUnsavedNote("user-1", ID, { key: "key-1", body: "Dog in the yard", mentions: [], workPhase: null, files: [new File(["x"], "dog.jpg")] });
    const kept = Object.entries(localStorage).filter(([key]) => key.includes("send-attempt"));
    closeComposerDrafts();
    openComposerDraftsFor("user-1");
    for (const [key, value] of kept) localStorage.setItem(key, value);

    openThread();
    fireEvent.click(await conversation().findByRole("button", { name: "Save again" }));
    await waitFor(() => expect(saved()).toHaveLength(1));
    await accept(0);
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("its files didn't upload"));
  });
});

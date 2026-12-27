/** @vitest-environment happy-dom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";
import { ApiError } from "@/lib/api/error";
import type { Message } from "@/lib/api/types";
import { openComposerDraftsFor } from "@/lib/messaging/composer-drafts";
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

function openThread(canSend?: boolean) {
  const client = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } });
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
  expect(scrollIntoView).toHaveBeenCalledOnce();

  await pressSend(2);
  await answer(1, "Do you have a dog?");
  expect(conversation().getByText("On my way.")).toBeInstanceOf(Element);
  expect(sent()[1].key).not.toBe(sent()[0].key);
});

it("sends it again with the key it had, so the customer never gets two", async () => {
  openThread();
  await failWhileTypingTheNext();
  fireEvent.click(conversation().getByRole("button", { name: "Send again" }));
  await waitFor(() => expect(sent()).toHaveLength(2));
  expect(sent()[1]).toEqual(sent()[0]);
  expect(conversation().getByRole("status").textContent).toBe("Sending…");
  expect(conversation().queryByRole("button", { name: "Send again" })).toBeNull();
  expect(conversation().getByRole<HTMLButtonElement>("button", { name: "Delete: On my way." }).disabled).toBe(true);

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
  fireEvent.click(conversation().getByRole("button", { name: "Delete: On my way." }));
  expect(conversation().queryByText("On my way.")).toBeNull();
  second.unmount();

  openThread();
  expect(conversation().queryByText("On my way.")).toBeNull();
  expect(sent()).toHaveLength(1);
});

it("brings a deleted one back with Undo", async () => {
  openThread();
  await failWhileTypingTheNext();
  fireEvent.click(conversation().getByRole("button", { name: "Delete: On my way." }));
  expect(undoable).toHaveBeenCalledOnce();
  act(() => undoable.mock.lastCall?.[0].onUndo());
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
});

it("can only be deleted while this customer can't be texted", async () => {
  openThread(false);
  await failWhileTypingTheNext();
  expect(conversation().queryByRole("button", { name: "Send again" })).toBeNull();
  expect(conversation().getByRole("button", { name: "Delete: On my way." })).toBeInstanceOf(Element);
});

it("goes to the end of the conversation once a text has gone out", async () => {
  openThread();
  type("On my way.");
  await pressSend(1);
  expect(onSent).not.toHaveBeenCalled();
  await answer(0, "On my way.");
  await waitFor(() => expect(onSent).toHaveBeenCalledOnce());
});

/** A text that failed goes back into the empty box. */
async function failInTheBox() {
  type("On my way.");
  await pressSend(1);
  await fail(0, new Error("Network lost"));
  await waitFor(() => expect(box().value).toBe("On my way."));
}

it("doesn't bring a failed text back after it was scheduled", async () => {
  const first = openThread();
  await failInTheBox();
  fireEvent.keyDown(screen.getByRole("button", { name: "Send later" }), { key: "ArrowDown" });
  fireEvent.click((await screen.findAllByRole("menuitem"))[0]);
  await waitFor(() => expect(toast.success).toHaveBeenCalledOnce());
  await waitFor(() => expect(box().value).toBe(""));
  first.unmount();

  openThread();
  expect(box().value).toBe("");
  expect(conversation().queryByText("On my way.")).toBeNull();
});

it("doesn't bring a failed text back after it was deleted from the box", async () => {
  const first = openThread();
  await failInTheBox();
  type("");
  first.unmount();

  openThread();
  expect(box().value).toBe("");
});

it("keeps a text on its way when the empty box is typed in and cleared", async () => {
  const first = openThread();
  type("On my way.");
  await pressSend(1);
  await waitFor(() => expect(box().value).toBe(""));
  type("D");
  type("");
  first.unmount();

  openThread();
  expect(box().value).toBe("On my way.");
});

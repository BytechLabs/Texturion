/** @vitest-environment happy-dom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

import { TooltipProvider } from "@/components/ui/tooltip";
import { ApiError } from "@/lib/api/error";
import type { Message } from "@/lib/api/types";
import { loadDraft, openComposerDraftsFor } from "@/lib/messaging/composer-drafts";
import { Composer } from "./composer";
import { DeliveryState } from "./message-bubble";

const { apiFetch, toastError, toastInfo, toastCustom, toastDismiss } = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  toastError: vi.fn(),
  toastInfo: vi.fn(),
  toastCustom: vi.fn(),
  toastDismiss: vi.fn(),
}));

vi.mock("@/lib/api/client", () => ({ apiFetch }));
vi.mock("sonner", () => ({ toast: { error: toastError, info: toastInfo, custom: toastCustom, dismiss: toastDismiss } }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/lib/company/provider", () => ({
  useCompanyId: () => "company-1",
  useActiveCompany: () => ({
    companyId: "company-1",
    userId: "user-1",
    role: "owner",
  }),
}));

const CONVERSATION_ID = "conversation-1";

const REFUSED_MESSAGE = {
  id: "message-1",
  body: "I can come by tomorrow.",
  status: "failed",
  error_reason: "content_blocked",
  error_code: "40009",
} as Message;

function renderComposer(delivery?: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { enabled: false, retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        {delivery}
        <Composer conversationId={CONVERSATION_ID} />
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

async function openNoteEditor() {
  fireEvent.keyDown(screen.getByRole("button", { name: "Add to message" }), { key: "ArrowDown" });
  fireEvent.click(await screen.findByRole("menuitem", { name: "Note for the crew" }));
}

beforeEach(() => {
  openComposerDraftsFor("user-1");
  apiFetch.mockResolvedValue({ data: [], next_cursor: null });
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  apiFetch.mockReset();
  toastError.mockClear();
  toastInfo.mockClear();
  toastCustom.mockClear();
  toastDismiss.mockClear();
});

it("reopens a private draft in Note mode with Save note", async () => {
  const first = renderComposer();
  await openNoteEditor();
  fireEvent.change(screen.getByRole("textbox", { name: "Internal note" }), {
    target: { value: "Keep the price private." },
  });
  first.unmount();

  renderComposer();
  expect(screen.getByRole("button", { name: "Back to texting" })).toBeInstanceOf(Element);
  const note = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Internal note" });
  expect(note.value).toBe("Keep the price private.");
  expect(screen.getByRole("button", { name: "Save note" })).toBeInstanceOf(Element);
});

it("sends a failed quote again as it was, since its link can't be typed", async () => {
  const quote = { ...REFUSED_MESSAGE, body: "Your quote: https://app.loonext.com/q/[private link]", public_link_ids: ["link-1"] };
  renderComposer(<DeliveryState message={quote} conversationId={CONVERSATION_ID} allowFailureActions />);
  fireEvent.click(screen.getByRole("button", { name: "Send again" }));
  await waitFor(() => expect(apiFetch.mock.calls.map(([path]) => path)).toContain(`/v1/messages/${quote.id}/retry`));
  expect(loadDraft(CONVERSATION_ID)).toBe("");
});

it("opens failed text as a draft without sending or overwriting a private note", async () => {
  renderComposer(
    <DeliveryState message={REFUSED_MESSAGE} conversationId={CONVERSATION_ID} allowFailureActions />,
  );
  await openNoteEditor();
  const note = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Internal note" });
  fireEvent.change(note, { target: { value: "Private details" } });
  fireEvent.click(screen.getByRole("button", { name: "Send again" }));
  expect(toastInfo).toHaveBeenCalledOnce();
  expect(note.value).toBe("Private details");

  fireEvent.change(note, { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: "Send again" }));
  expect(screen.getByRole<HTMLTextAreaElement>("textbox").value).toBe(REFUSED_MESSAGE.body);
  expect(loadDraft(CONVERSATION_ID)).toBe(REFUSED_MESSAGE.body);
  expect(apiFetch.mock.calls.filter(
    ([path]) => path === "/v1/messages/send",
  )).toHaveLength(0);
});

describe("a note that didn't save", () => {
  const noteBox = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Internal note" });
  const saves = () => apiFetch.mock.calls
    .filter(([path]) => path === `/v1/conversations/${CONVERSATION_ID}/notes`)
    .map(([, request]) => ({ body: request.body.body as string, key: request.idempotencyKey as string }));
  let answer: PromiseWithResolvers<unknown>;

  async function save(body: string, count: number) {
    fireEvent.change(noteBox(), { target: { value: body } });
    fireEvent.click(screen.getByRole("button", { name: "Save note" }));
    await waitFor(() => expect(saves()).toHaveLength(count));
  }
  const refuse = (error = new Error("down")) => act(async () => answer.reject(error));

  beforeEach(async () => {
    apiFetch.mockImplementation((path: string) => {
      if (!path.endsWith("/notes")) return Promise.resolve({ data: [], next_cursor: null });
      answer = Promise.withResolvers();
      return answer.promise;
    });
    renderComposer();
    await openNoteEditor();
  });

  it("comes back into an empty box, and is never saved twice", async () => {
    await save("Dog in the yard", 1);
    expect(noteBox().value).toBe("");
    await refuse();
    expect(noteBox().value).toBe("Dog in the yard");
    await save("Dog in the yard", 2);
    expect(saves()[1]).toEqual(saves()[0]);
    await refuse();
    await save("Dog in the front yard", 3);
    expect(saves()[2].key).not.toBe(saves()[0].key);
  });

  it("stays in the notice when the next one is being written, and is saved from there", async () => {
    await save("Dog in the yard", 1);
    fireEvent.change(noteBox(), { target: { value: "Gate code is on the door" } });
    await refuse();
    expect(noteBox().value).toBe("Gate code is on the door");
    const notice = render(toastCustom.mock.lastCall?.[0](1));
    expect(notice.getByRole("alert").textContent).toContain("Dog in the yard");
    fireEvent.click(notice.getByRole("button", { name: "Try again" }));
    expect(toastDismiss).toHaveBeenCalledOnce();
    await waitFor(() => expect(saves()).toHaveLength(2));
    expect(saves()[1]).toEqual(saves()[0]);
  });

  it("offers its words instead when the server refuses it", async () => {
    await save("Ask @Sam", 1);
    fireEvent.change(noteBox(), { target: { value: "Gate code is on the door" } });
    await refuse(new ApiError("validation_failed", "Sam can't see this conversation.", 422));
    const notice = render(toastCustom.mock.lastCall?.[0](1));
    expect(notice.getByRole("alert").textContent).toContain("Sam can't see this conversation.");
    expect(notice.getByRole("button", { name: "Copy text" })).toBeInstanceOf(Element);
    expect(notice.queryByRole("button", { name: "Try again" })).toBeNull();
  });
});

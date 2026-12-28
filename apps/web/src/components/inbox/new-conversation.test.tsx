/** @vitest-environment happy-dom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";
import { ApiError } from "@/lib/api/error";
import { loadDraft, NEW_CONVERSATION_DRAFT, openComposerDraftsFor, saveDraft } from "@/lib/messaging/composer-drafts";

import { NewConversation } from "./new-conversation";

const { apiFetch, push, toast } = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  push: vi.fn(),
  toast: { error: vi.fn(), info: vi.fn(), success: vi.fn() },
}));

vi.mock("@/lib/api/client", () => ({ apiFetch }));
vi.mock("sonner", () => ({ toast }));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams("to=4165550123"),
  useRouter: () => ({ push }),
}));
vi.mock("@/lib/company/provider", () => ({
  useCompanyId: () => "company-1",
  useActiveCompany: () => ({ companyId: "company-1", userId: "user-1", role: "owner" }),
}));
vi.mock("@/lib/api/companies", () => ({
  useCompany: () => ({
    data: {
      name: "Riverside Plumbing",
      subscription_status: "active",
      us_texting_enabled: true,
      registration: { brand: null, campaign: null },
      numbers: [{ id: "number-1", status: "active", number_e164: "+14165550100" }],
    },
  }),
}));
vi.mock("@/lib/api/me", () => ({ useMe: () => ({ data: undefined }) }));
vi.mock("@/lib/api/usage", () => ({ useUsage: () => ({ data: undefined }) }));
vi.mock("@/lib/api/contacts", () => ({
  useContact: () => ({ data: undefined }),
  useContacts: () => ({ data: undefined }),
}));

let request: PromiseWithResolvers<object>;

function openNewText() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <TooltipProvider><NewConversation /></TooltipProvider>
    </QueryClientProvider>,
  );
}

const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Message" });
const sent = () => apiFetch.mock.calls.filter(([path]) => path === "/v1/conversations");

async function sendAndLeave() {
  const screenShown = openNewText();
  fireEvent.change(box(), { target: { value: "Can we come at nine?" } });
  await pressSend(1);
  screenShown.unmount();
}

async function pressSend(count: number) {
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  await waitFor(() => expect(sent()).toHaveLength(count));
}

beforeEach(() => {
  openComposerDraftsFor("user-1");
  request = Promise.withResolvers();
  apiFetch.mockImplementation((path: string) =>
    path === "/v1/conversations" ? request.promise : Promise.resolve({ data: [], next_cursor: null }));
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.clearAllMocks();
});

it("says so when a new text fails after the screen was left, and keeps the words", async () => {
  await sendAndLeave();
  await act(async () => request.reject(new ApiError("forbidden", "You can't text from this number.", 403)));
  expect(toast.error).toHaveBeenCalledExactlyOnceWith("You can't text from this number.");
  expect(loadDraft(NEW_CONVERSATION_DRAFT)).toBe("Can we come at nine?");
});

it("leaves no draft of a new text that went out after the screen was left", async () => {
  await sendAndLeave();
  await act(async () => request.resolve({ conversation: { id: "conversation-1" }, message: null }));
  expect(loadDraft(NEW_CONVERSATION_DRAFT)).toBe("");
  expect(push).not.toHaveBeenCalled();
});

it("leaves the next text alone when the one before it went out", async () => {
  await sendAndLeave();
  saveDraft(NEW_CONVERSATION_DRAFT, "Hi Dana, it's about the boiler.");
  await act(async () => request.resolve({ conversation: { id: "conversation-1" }, message: null }));
  expect(loadDraft(NEW_CONVERSATION_DRAFT)).toBe("Hi Dana, it's about the boiler.");
});

it("sends it again with the same key after the screen was left, so it can't go out twice", async () => {
  await sendAndLeave();
  await act(async () => request.reject(new Error("Network lost")));
  openNewText();
  expect(box().value).toBe("Can we come at nine?");
  await pressSend(2);
  expect(sent()[1][1].idempotencyKey).toBe(sent()[0][1].idempotencyKey);
});

it("asks about a late hour instead of failing while the screen is open", async () => {
  openNewText();
  fireEvent.change(box(), { target: { value: "Can we come at nine?" } });
  await pressSend(1);
  const late = new ApiError("quiet_hours_confirmation_required", "It's 21:00 where this customer is.", 409);
  await act(async () => request.reject(late));
  expect(screen.getByRole("dialog")).toBeInstanceOf(Element);
  expect(toast.error).not.toHaveBeenCalled();
});

it("says once that it failed while the screen is open", async () => {
  openNewText();
  fireEvent.change(box(), { target: { value: "Can we come at nine?" } });
  await pressSend(1);
  await act(async () => request.reject(new Error("Network lost")));
  expect(toast.error).toHaveBeenCalledOnce();
});

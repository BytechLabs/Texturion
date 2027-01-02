/** @vitest-environment happy-dom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ReceiptText } from "lucide-react";
import { afterEach, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";
import { keys } from "@/lib/api/keys";

import { Composer } from "./composer";

vi.mock("@/lib/company/provider", () => ({
  useCompanyId: () => "workspace",
  useActiveCompany: () => ({ companyId: "workspace", userId: "author", role: "owner" }),
}));

vi.mock("@/lib/api/client", () => ({
  apiFetch: () => Promise.resolve({ data: [] }),
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn() }),
}));

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

function showComposer(props: Partial<Parameters<typeof Composer>[0]> = {}, people = 2) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { enabled: false } } });
  queryClient.setQueryData(keys.me, { memberships: [{ company_id: "workspace", role: "owner" }] });
  queryClient.setQueryData(keys.members("workspace"), {
    data: ["author", "sam"].slice(0, people).map((id) => ({ user_id: id, display_name: id, deactivated_at: null })),
  });

  render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Composer conversationId="thread" {...props} />
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

async function openMenu(name: string) {
  fireEvent.keyDown(screen.getByRole("button", { name }), { key: "ArrowDown" });
  return screen.findByRole("menu");
}

it("keeps what a text and a note can carry under one plus, and the text while a note is written", async () => {
  showComposer({ moneyActions: [{ id: "quote", label: "New quote", icon: ReceiptText, afterClose: true, onSelect: vi.fn() }] });
  expect(screen.queryByText("New quote")).toBeNull();
  fireEvent.change(screen.getByRole("textbox", { name: "Message" }), { target: { value: "Ready to review" } });

  await openMenu("Add to message");
  expect(screen.getByRole("menuitem", { name: "New quote" })).toBeInstanceOf(Element);
  fireEvent.click(screen.getByRole("menuitem", { name: "Note for the crew" }));
  await waitFor(() => {
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Internal note" }));
  });
  expect(screen.getByText("Note, only your crew sees it")).toBeInstanceOf(Element);
  expect(screen.getByRole("button", { name: "Attach files to this note" })).toBeInstanceOf(Element);

  fireEvent.click(screen.getByRole("button", { name: "Back to texting" }));
  const input = screen.getByRole("textbox", { name: "Message" });
  expect(input).toHaveProperty("value", "Ready to review");
  await waitFor(() => { expect(document.activeElement).toBe(input); });
});

it("says who sees a note of somebody who works alone", async () => {
  showComposer({}, 1);
  await openMenu("Add to message");
  fireEvent.click(screen.getByRole("menuitem", { name: "Note to yourself" }));
  await expect(screen.findByText("Note, the customer doesn't see it")).resolves.toBeInstanceOf(Element);
});

it("says how late it is there once there is a text to send, and never over a note", async () => {
  showComposer({ theirTime: { clock: { timezone: "America/Toronto", source: "contact", local_hour: 23, quiet: true }, contactId: null } });
  expect(screen.queryByText("It's about 11 PM where they are.")).toBeNull();
  fireEvent.change(screen.getByRole("textbox", { name: "Message" }), { target: { value: "On it" } });
  expect(screen.getByText("It's about 11 PM where they are.")).toBeInstanceOf(Element);
  await openMenu("Add to message");
  fireEvent.click(screen.getByRole("menuitem", { name: "Note for the crew" }));
  expect(screen.queryByText("It's about 11 PM where they are.")).toBeNull();
});

it("provides attachments without a mode switch for a note-only member", () => {
  showComposer({ noteOnly: true });
  expect(screen.queryByRole("button", { name: "Attach files to this note" })).not.toBeNull();
  expect(screen.queryByRole("button", { name: "Add to message" })).toBeNull();
  expect(screen.queryByRole("textbox", { name: "Message" })).toBeNull();
});

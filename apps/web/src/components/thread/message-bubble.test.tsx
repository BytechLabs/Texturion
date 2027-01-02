/** @vitest-environment happy-dom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { LocaleProvider } from "@/i18n/provider";
import type { Message } from "@/lib/api/types";

import { MessageBubble } from "./message-bubble";

const message: Message = {
  id: "m1",
  conversation_id: "c1",
  direction: "inbound",
  body: "Is Tuesday free?",
  status: "received",
  segments: 1,
  encoding: "GSM-7",
  sent_by_user_id: null,
  error_code: null,
  error_detail: null,
  telnyx_message_id: null,
  done_at: null,
  done_by_user_id: null,
  pinned_at: null,
  pinned_by_user_id: null,
  created_at: "2026-11-17T15:00:00.000Z",
  attachments: [],
};

vi.mock("@/lib/api/messages", () => ({
  useEditNote: () => ({ mutate: vi.fn(), isPending: false }),
  useRetryMessage: () => ({ mutate: vi.fn(), isPending: false }),
  useSetMessageDone: () => ({ mutate: vi.fn() }),
  useSetMessagePinned: () => ({ mutate: vi.fn() }),
}));
vi.mock("@/lib/api/me", () => ({ useMe: () => ({ data: { user_id: "u1" } }) }));
vi.mock("@/lib/api/trash", () => ({
  useDeleteMessage: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/lib/hooks/use-records-delete", () => ({
  useCanDeleteRecords: () => false,
  useDeletedToast: () => vi.fn(),
}));

vi.mock("@/lib/company/provider", () => ({
  useActiveCompany: () => ({ role: "member" }),
  useCompanyId: () => "co1",
}));
vi.mock("@/lib/api/attachments", () => ({
  openWithFreshUrl: vi.fn(),
  useAttachmentUrl: (id: string) => ({ data: { url: `https://files.test/${id}`, variant: "original" }, isError: false }),
}));
vi.mock("@/lib/api/task-links", () => ({
  useResolvedReferences: () => ({ data: [] }),
}));

vi.mock("@/components/tasks/use-task-drawer", () => ({ useTaskDrawer: () => ({ openTask: vi.fn() }) }));

afterEach(cleanup);

it("shows a note's photo and file inside the note, by name", () => {
  render(
    <MessageBubble
      message={{
        ...message,
        direction: "note",
        status: null,
        body: "Pressure is high",
        attachments: [
          { id: "f1", file_name: "gauge.jpg", content_type: "image/jpeg", size_bytes: 9 },
          { id: "f2", file_name: "heater-spec.pdf", content_type: "application/pdf", size_bytes: 9 },
        ],
      }}
      conversationId="c1"
      contactName="Maria"
      senderName="Dana"
    />,
  );
  const card = screen.getByText("Pressure is high").closest("div");
  const photo = screen.getByAltText("gauge.jpg");
  expect(card?.contains(photo)).toBe(true);
  const file = screen.getByRole("link", { name: "Open heater-spec.pdf" });
  expect(card?.contains(file)).toBe(true);
  expect(screen.getByRole("link", { name: "Download" }).getAttribute("href")).toContain("download=heater-spec.pdf");
});

it("describes each repeated action with that message's sender and text", () => {
  const { container } = render(
    <>
      <MessageBubble
        message={message}
        conversationId="c1"
        contactName="Maria"
        reaction="👍"
      />
      <MessageBubble
        message={{
          ...message,
          id: "m2",
          direction: "outbound",
          body: "Tuesday works.",
          status: "delivered",
        }}
          conversationId="c1"
        contactName="Maria"
        senderName="Dana"
      />
    </>,
  );
  expect(screen.getByRole("button", {
    name: "More actions",
    description: "Maria: Is Tuesday free?",
  })).toBeInstanceOf(Element);
  expect(screen.getByRole("button", {
    name: "More actions",
    description: "Dana: Tuesday works.",
  })).toBeInstanceOf(Element);
  expect(screen.getByText("👍").textContent).toBe("👍");
  expect(container.querySelector("time.sr-only")?.getAttribute("datetime")).toBe(message.created_at);
});

it("speaks the automated sender in French", () => {
  render(
    <LocaleProvider userLocale="fr-CA">
      <MessageBubble
        message={{ ...message, direction: "outbound", status: "sent", body: "À bientôt." }}
          conversationId="c1"
        contactName="Maria"
        senderName="Envoyé automatiquement"
      />
    </LocaleProvider>,
  );
  expect(screen.getByRole("button", {
    name: "Plus d'actions",
    description: "Envoyé automatiquement : À bientôt.",
  })).toBeInstanceOf(Element);
});

const bubble = (over: Partial<Message>, props: Partial<Parameters<typeof MessageBubble>[0]> = {}) => render(
  <MessageBubble message={{ ...message, ...over }} conversationId="c1" contactName="Maria" {...props} />,
);

it("says nothing beside a text but its words", () => {
  const { container } = bubble({});
  expect(screen.queryByRole("button", { name: "Task" })).toBeNull();
  expect(container.textContent).not.toMatch(/Delivered|Task/);
});

it("says whether our text arrived only under the last thing said", () => {
  const ours = { direction: "outbound", status: "delivered", body: "On my way." } as const;
  bubble(ours, { senderName: "Dana" });
  expect(screen.queryByText("Delivered")).toBeNull();
  cleanup();
  bubble(ours, { senderName: "Dana", showsArrival: true });
  expect(screen.getByText("Delivered")).toBeInstanceOf(Element);
});

it("always says a text didn't go", () => {
  bubble({ direction: "outbound", status: "failed", body: "On my way." }, { senderName: "Dana" });
  expect(screen.getByText(/Not delivered/)).toBeInstanceOf(Element);
});

it("says a text became a task in one quiet line, until that is done", () => {
  const promoted: Partial<Message> = { promoted_task: { id: "t1", title: "Fix the tap" } };
  bubble(promoted);
  expect(screen.getByRole("button", { name: "Open the task: Fix the tap" }).textContent).toBe("Task");
  cleanup();
  bubble({ ...promoted, done_at: "2026-11-18T10:00:00Z" });
  expect(screen.queryByText("Task")).toBeNull();
});

it("crosses out what is done", () => {
  const { container } = bubble({ done_at: "2026-11-18T10:00:00Z" });
  expect(container.querySelector(".line-through")?.textContent).toBe("Is Tuesday free?");
  expect(screen.getByRole("button", { name: "Mark not done", pressed: true })).toBeInstanceOf(Element);
});

it("names the author of a note, and of a teammate's text", () => {
  bubble({ direction: "note", status: null }, { senderName: "Sam" });
  expect(screen.getAllByText("Note from Sam").length).toBeGreaterThan(0);
  cleanup();
  // The only person here knows who wrote it (D336).
  bubble({ direction: "note", status: null }, { senderName: "Sam", ownNote: true });
  expect(screen.getAllByText("Note").length).toBeGreaterThan(0);
  expect(screen.queryByText(/Sam/)).toBeNull();
  cleanup();
  bubble({ direction: "outbound", status: "sent" }, { senderName: "Sam", namesSender: true });
  expect(screen.getByText("Sam")).toBeInstanceOf(Element);
});

it("says once who else a text went to, and lets them be pressed", () => {
  const others = [
    { phone_e164: "+14155550101", contact_id: "k2", name: "Dana Sample" },
    { phone_e164: "+14155550102", contact_id: null, name: null },
    { phone_e164: "+442079460018", contact_id: null, name: null },
    { phone_e164: "+14155550103", contact_id: null, name: null },
  ];
  const onSelectPhone = vi.fn();
  const { container } = bubble({ also_to: others }, { showsOthers: true, allowFailureActions: true, onSelectPhone });
  expect(container.textContent).toContain("Also sent to Dana Sample and 3 others. Only Maria gets your reply.");
  fireEvent.click(screen.getByRole("button", { name: "3 others" }));
  expect(container.textContent).toContain("Also sent to Dana Sample, (415) 555-0102, +442079460018, and (415) 555-0103. Only");
  expect(screen.getByRole("link", { name: "Dana Sample" }).getAttribute("href")).toBe("/contacts/k2");
  fireEvent.click(screen.getByRole("button", { name: "(415) 555-0102" }));
  expect(onSelectPhone).toHaveBeenCalledWith("+14155550102");
  // We can't call or text there, so it isn't a button.
  expect(screen.queryByRole("button", { name: "+442079460018" })).toBeNull();
  cleanup();

  // Somebody who can't reply isn't told who gets a reply, and another text to them says nothing.
  expect(bubble({ also_to: others }, { showsOthers: true }).container.textContent).not.toContain("gets your reply");
  cleanup();
  expect(bubble({ also_to: others }, { allowFailureActions: true }).container.textContent).not.toContain("Also sent to");
});

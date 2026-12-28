/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Call } from "@/lib/api/types";
import { CallActionsMenu, callWantsCallBack, useCallActions } from "./call-actions";

afterEach(cleanup);

const state = { canDelete: true, blocked: [] as { id: string; phone_e164: string }[] };
const { place, block, unblock } = vi.hoisted(() => ({
  place: vi.fn<(target: unknown) => void>(), block: vi.fn<(phone: string) => void>(), unblock: vi.fn<(id: string) => void>(),
}));
const deleteCall = vi.fn();
const deleteVoicemail = vi.fn();

vi.mock("@/lib/hooks/use-records-delete", () => ({
  useCanDeleteRecords: () => state.canDelete,
  useDeletedToast: () => vi.fn(),
}));
vi.mock("@/lib/api/trash", () => ({
  useDeleteCall: () => ({ mutateAsync: deleteCall, isPending: false }),
  useDeleteVoicemail: () => ({ mutateAsync: deleteVoicemail, isPending: false }),
  useTrashSourceTasks: () => ({ data: [{ id: "job", number: 123, trashed: false }] }),
}));
vi.mock("@/lib/api/blocked-senders", () => ({
  useBlockedSenders: () => ({ data: { data: state.blocked } }),
  useBlockSender: () => ({ mutate: block, isPending: false }),
  useUnblockSender: () => ({ mutate: unblock, isPending: false }),
}));
vi.mock("@/lib/company/provider", () => ({ useActiveCompany: () => ({ role: "member" }), useCompanyId: () => "co-1" }));
vi.mock("@/components/calls/call-button", () => ({ usePlaceCall: () => ({ place, busy: false }) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));


const CALL = {
  id: "k-1", call_session_id: "s-1", direction: "inbound", outcome: "voicemail", voicemail_seconds: 12,
  caller_e164: "+14165550133", caller_name: null, contact_id: null, contact_name: null, conversation_id: null,
} as unknown as Call;

function CallActions({ call = CALL }: { call?: Call }) {
  const { actions, dialogs } = useCallActions(call);
  return (
    <>
      <CallActionsMenu actions={actions} callerName="Dana" />
      {dialogs}
    </>
  );
}

beforeEach(() => {
  state.canDelete = true;
  state.blocked = [];
  place.mockReset();
  deleteCall.mockReset().mockResolvedValue({});
  deleteVoicemail.mockReset().mockResolvedValue({});
});

function open() {
  const trigger = screen.getByRole("button", {
    name: "Actions for the call from Dana",
  });
  fireEvent.keyDown(trigger, { key: "Enter" });
}

describe("CallActions (#691)", () => {
  it("offers no delete to a member without records.delete", () => {
    state.canDelete = false;
    render(<CallActions />);
    open();
    expect(screen.queryByText("Delete call")).toBeNull();
    expect(screen.queryByText("Delete voicemail")).toBeNull();
  });

  it("calls back a number nobody has saved", () => {
    render(<CallActions />);
    open();
    fireEvent.click(screen.getByText("Call back"));
    expect(place).toHaveBeenCalledExactlyOnceWith({ to: "+14165550133", contactName: "(416) 555-0133" });
  });

  it("calls again, and not back, after a call we made", () => {
    render(<CallActions call={{ ...CALL, direction: "outbound" }} />);
    open();
    fireEvent.click(screen.getByText("Call"));
    expect(place).toHaveBeenCalledOnce();
    expect(screen.queryByText("Call back")).toBeNull();
  });

  it("wants a call back only until somebody has talked to them (D262)", () => {
    const missed = { direction: "inbound", outcome: "missed", conversation_id: null, contact_id: null, caller_e164: "+14155550101" };
    expect(callWantsCallBack(missed)).toBe(true);
    expect(callWantsCallBack({ ...missed, returned: true })).toBe(false);
  });

  it("blocks the number after saying what that does, and offers to unblock it", async () => {
    const view = render(<CallActions />);
    open();
    fireEvent.click(screen.getByText("Block number"));
    fireEvent.click(await screen.findByRole("button", { name: "Block" }));
    expect(block.mock.calls[0][0]).toBe("+14165550133");
    view.unmount();
    state.blocked = [{ id: "b-1", phone_e164: "+14165550133" }];
    render(<CallActions />);
    open();
    fireEvent.click(screen.getByText("Unblock number"));
    expect(unblock.mock.calls[0][0]).toBe("b-1");
  });

  it("offers voicemail-only delete only when there is a voicemail", () => {
    render(<CallActions call={{ ...CALL, voicemail_seconds: 0 }} />);
    open();
    expect(screen.queryByText("Delete voicemail")).toBeNull();
    expect(screen.getByText("Delete call")).toBeInstanceOf(Element);
  });

  it("deletes by the call-log row id", () => {
    render(<CallActions />);
    open();
    fireEvent.click(screen.getByText("Delete voicemail"));
    expect(deleteVoicemail.mock.calls[0][0]).toBe("k-1");
    expect(deleteCall).not.toHaveBeenCalled();
  });

  it("lets the caller choose whether to trash the linked task", async () => {
    render(<CallActions />);
    open();
    fireEvent.click(screen.getByText("Delete call"));
    const both = await screen.findByRole("radio", { name: "Delete call and task" });
    expect(screen.getByRole("radio", { name: "Delete call only" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText(/Task #123 is linked/)).toBeDefined();
    fireEvent.click(both);
    fireEvent.click(screen.getByRole("button", { name: "Move to Trash" }));
    expect(deleteCall.mock.calls[0][0]).toEqual({ id: "k-1", includeTasks: true });
  });
});

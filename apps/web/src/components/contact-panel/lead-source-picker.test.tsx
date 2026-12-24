/**
 * @vitest-environment happy-dom
 *
 * #301 — "how did you hear about us?", as one tap.
 *
 * LP-2 is the one that decides whether this earns its place on the panel.
 * When the LINE already attributed the conversation there is nothing to ask,
 * and asking anyway is how a crew learns to ignore this control — which costs
 * more than the answers it would have collected. The whole value of
 * per-number attribution is that nobody has to do anything.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LeadSourcePicker } from "./lead-source-picker";
import type * as LeadSources from "@/lib/api/lead-sources";

const { updateMutate, createSource, sourceRows, companyRole } = vi.hoisted(() => ({
  updateMutate: vi.fn(),
  createSource: vi.fn(),
  sourceRows: { current: [] as Record<string, unknown>[] },
  companyRole: { current: "member" },
}));

vi.mock("@/lib/api/conversations", () => ({
  useUpdateConversation: () => ({ isPending: false, mutate: updateMutate }),
}));
vi.mock("@/lib/api/lead-sources", async () => {
  const actual =
    await vi.importActual<typeof LeadSources>(
      "@/lib/api/lead-sources",
    );
  return {
    ...actual,
    useLeadSources: () => ({ data: { data: sourceRows.current } }),
    useCreateLeadSource: () => ({ mutateAsync: createSource }),
  };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/company/provider", () => ({
  useActiveCompany: () => ({ role: companyRole.current }),
}));


const TRUCK = "s-truck";
const NEIGHBOUR = "s-neighbour";

beforeEach(() => {
  updateMutate.mockReset();
  sourceRows.current = [
    { id: TRUCK, name: "Truck", archived_at: null },
    { id: NEIGHBOUR, name: "Neighbour", archived_at: null },
  ];
});
afterEach(cleanup);

function conversation(over: Record<string, unknown> = {}) {
  return {
    id: "c1",
    lead_source_id: null,
    lead_source_origin: null,
    ...over,
  } as never;
}

describe("#301 how did you hear about us", () => {
  it("LP-1: an unattributed thread asks, in chips", () => {
    // Chips and not a dropdown: if it is not one tap it will not happen, and
    // a source field empty 80% of the time is a misleading report.
    render(<LeadSourcePicker conversation={conversation()} />);
    expect(screen.getByText(/ask them how they heard about you/i)).toBeInstanceOf(Element);
    expect(screen.getByRole("button", { name: "Truck" })).toBeInstanceOf(Element);
    expect(screen.getByRole("button", { name: "Neighbour" })).toBeInstanceOf(Element);
  });

  it("LP-2: a thread the LINE attributed is told, not asked", () => {
    // THE ONE THAT MATTERS. Asking a question we already know the answer to
    // is how a crew learns to dismiss this control.
    render(
      <LeadSourcePicker
        conversation={conversation({
          lead_source_id: TRUCK,
          lead_source_origin: "number",
        })}
      />,
    );
    expect(screen.queryByText(/how did you hear about us/i)).toBeNull();
    expect(screen.getByText(/the number they called/i)).toBeInstanceOf(Element);
  });

  it("LP-3: a person's answer reads as a person's answer", () => {
    // "The truck rang" and "a tech says a neighbour sent them" are different
    // kinds of claim, and the panel has to be able to say which this is.
    render(
      <LeadSourcePicker
        conversation={conversation({
          lead_source_id: NEIGHBOUR,
          lead_source_origin: "manual",
        })}
      />,
    );
    expect(screen.getByText(/somebody said so/i)).toBeInstanceOf(Element);
    expect(screen.queryByText(/the number they called/i)).toBeNull();
  });

  it("LP-4: one tap sends the source, and never anything else", () => {
    render(<LeadSourcePicker conversation={conversation()} />);
    fireEvent.click(screen.getByRole("button", { name: "Neighbour" }));
    expect(updateMutate).toHaveBeenCalledWith(
      { lead_source_id: NEIGHBOUR },
      expect.anything(),
    );
  });

  it("LP-5: there is always a way back to not knowing", () => {
    // A tech who picked the wrong chip must be able to say "actually I don't
    // know" — and clearing means UNKNOWN, never a silent fall back to the
    // line's own source, which would dress a guess up as a fact again.
    render(
      <LeadSourcePicker
        conversation={conversation({
          lead_source_id: NEIGHBOUR,
          lead_source_origin: "manual",
        })}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /don't know/i }));
    expect(updateMutate).toHaveBeenCalledWith(
      { lead_source_id: null },
      expect.anything(),
    );
  });

  it("LP-5b: re-tapping the chosen chip clears it too", () => {
    // The fastest way back from a mistap is the control you just used.
    render(
      <LeadSourcePicker
        conversation={conversation({
          lead_source_id: TRUCK,
          lead_source_origin: "manual",
        })}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Truck" }));
    expect(updateMutate).toHaveBeenCalledWith(
      { lead_source_id: null },
      expect.anything(),
    );
  });

  it("LP-6: no vocabulary means no prompt at all", () => {
    // A question with no answers on offer is worse than silence.
    sourceRows.current = [];
    const { container } = render(
      <LeadSourcePicker conversation={conversation()} />,
    );
    expect(container.textContent).toBe("");
  });

  it("LP-7: an archived source still names the thread it attributed", () => {
    // The whole reason archiving exists instead of deleting: this
    // conversation genuinely came from the yard sign, even after it came down.
    sourceRows.current = [
      { id: TRUCK, name: "Truck", archived_at: null },
      { id: "s-old", name: "Yard sign", archived_at: "2026-08-01T00:00:00Z" },
    ];
    render(
      <LeadSourcePicker
        conversation={conversation({
          lead_source_id: "s-old",
          lead_source_origin: "manual",
        })}
      />,
    );
    expect(screen.getByText(/Yard sign/)).toBeInstanceOf(Element);
    // But it is not offered as a chip — the list has to be able to shrink.
    expect(screen.queryByRole("button", { name: "Yard sign" })).toBeNull();
  });

  it("LP-8 (#726): an unanswered source says so, and no chip reads as chosen", () => {
    sourceRows.current = [{ id: TRUCK, name: "Truck", archived_at: null }];
    render(<LeadSourcePicker conversation={conversation()} />);
    expect(screen.getByText(/not asked yet/i)).toBeInstanceOf(Element);
    expect(screen.getByRole("button", { name: "Truck" }).getAttribute("aria-pressed")).toBe("false");
  });

  it("LP-9 (#726): switching threads never carries a choice across", () => {
    const { rerender } = render(
      <LeadSourcePicker conversation={conversation({ id: "c1", lead_source_id: TRUCK })} />,
    );
    expect(screen.getByRole("button", { name: "Truck" }).getAttribute("aria-pressed")).toBe("true");
    rerender(<LeadSourcePicker conversation={conversation({ id: "c2", lead_source_id: null })} />);
    expect(screen.getByRole("button", { name: "Truck" }).getAttribute("aria-pressed")).toBe("false");
  });

  it("LP-10 (#726): a source added here is picked for this conversation", async () => {
    companyRole.current = "owner";
    createSource.mockResolvedValue({ id: "s-sign", name: "Yard sign", archived_at: null });
    render(<LeadSourcePicker conversation={conversation()} />);
    fireEvent.click(screen.getByRole("button", { name: "Add a source" }));
    fireEvent.change(screen.getByLabelText("Source name"), { target: { value: " Yard sign " } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(createSource).toHaveBeenCalledWith("Yard sign"));
    await waitFor(() =>
      expect(updateMutate).toHaveBeenCalledWith(
        expect.objectContaining({ lead_source_id: "s-sign" }),
        expect.anything(),
      ),
    );
    companyRole.current = "member";
  });
});

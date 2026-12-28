/**
 * @vitest-environment happy-dom
 *
 * #301 — where these customers came from, on the home surface.
 *
 * LC-2 is the one that decides whether this panel is honest. #301's fourth
 * Acceptance line — "reporting distinguishes attributed from unknown, and
 * never infers silently" — either happens here or does not. A ranking built on
 * a third of the conversations can be reordered completely by the other two
 * thirds, and an owner acting on it spends real money on an artefact. So the
 * unknown count is a ROW in the same list and the same scale as the sources,
 * because that is the only presentation in which it visibly competes with
 * them.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LeadSourcesCard, visibleRows } from "./lead-sources-card";
import { PanelLines } from "./section";
import { makeTranslate } from "@/i18n/translate";

const { reportRef } = vi.hoisted(() => ({
  reportRef: { current: null },
}));

vi.mock("@/lib/api/reports", () => ({
  useLeadSourceReport: () => ({ isLoading: false, data: reportRef.current }),
}));


const t = makeTranslate("en");

beforeEach(() => {
  reportRef.current = null;
});
afterEach(cleanup);

function source(name: string, total: number) {
  return {
    lead_source_id: name,
    name,
    by_number: total,
    by_person: 0,
    total,
  };
}

function report(over: Record<string, unknown> = {}) {
  return {
    days: 30,
    sources: [source("Truck", 30), source("Google", 10)],
    widget: 0,
    unknown: 10,
    total: 50,
    coverage: 0.8,
    note: null,
    ...over,
  } as never;
}

describe("#301 where your customers come from", () => {
  it("LC-2: the unknowns are a row in the same list, not a footnote", () => {
    // THE ONE THAT MATTERS. Ten unattributed conversations sitting beside a
    // source with ten is the whole point: they are competing, and an owner can
    // see it.
    reportRef.current = report();
    render(<LeadSourcesCard />);
    const unknown = screen.getByText("Don't know");
    expect(unknown).toBeInstanceOf(Element);
    // In the list, with the sources.
    expect(unknown.closest("ul")).toBe(screen.getByText("Truck").closest("ul"));
  });

  it("LC-3: while most are unknown, no source is named as the answer", () => {
    reportRef.current = report({ note: "You know where 20% of these customers came from." });
    const { rerender } = render(<PanelLines><LeadSourcesCard /></PanelLines>);
    const line = screen.getByRole("button", { name: /^Where your customers come from/ });
    expect(line.textContent).not.toContain("Truck");
    fireEvent.click(line);
    expect(screen.getByRole("link", { name: "Say where each number is advertised" }).getAttribute("href")).toBe(
      "/settings/numbers#lead-sources",
    );
    fireEvent.click(line);
    reportRef.current = report();
    rerender(<PanelLines><LeadSourcesCard /></PanelLines>);
    expect(line.textContent).toContain("Truck");
    fireEvent.click(line);
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("LC-4: a quiet month says nothing at all", () => {
    // Not a zero state and not an encouraging placeholder. A workspace with no
    // conversations is told nothing.
    reportRef.current = report({ sources: [], unknown: 0, total: 0, coverage: null });
    const { container } = render(<LeadSourcesCard />);
    expect(container.textContent).toBe("");
  });

  it("LC-5: no sources set up gets a way to start, not a table of reproach", () => {
    // A table whose only row reads "unknown: 40" is a scolding. One sentence
    // about the fix, and a link to it.
    reportRef.current = report({ sources: [], unknown: 40, total: 40, coverage: 0 });
    render(<LeadSourcesCard />);
    expect(screen.getByText(/add the places you advertise/i)).toBeInstanceOf(Element);
    expect(screen.getByRole("link", { name: /set one up/i })).toBeInstanceOf(Element);
    // And no bar chart of a single bleak row.
    expect(screen.queryByText("Don't know")).toBeNull();
  });

  it("LC-8: the website is ranked with the sources, not pinned under them (#232)", () => {
    // A workspace whose site brings in most of the work should read that at
    // the TOP of the list. A row pinned last says the opposite by position
    // while its number says otherwise, and position is what an owner reads
    // first. *Applying: Meaningful Highlights & Context.*
    reportRef.current = report({
      sources: [source("Truck", 30), source("Google", 10)],
      widget: 45,
      unknown: 10,
      total: 95,
      coverage: 0.89,
    });
    render(<LeadSourcesCard />);
    const list = screen.getByText("Truck").closest("ul");
    const names = Array.from(list?.querySelectorAll("li") ?? []).map(
      (li) => li.firstElementChild?.textContent,
    );
    expect(names).toEqual(["Your website", "Truck", "Google", "Don't know"]);
  });

  it("LC-9: a website-only workspace is not told to go set sources up", () => {
    // Its attribution is already working. The "add the places you advertise"
    // paragraph would be a reproach aimed at somebody doing it right.
    reportRef.current = report({
      sources: [],
      widget: 40,
      unknown: 0,
      total: 40,
      coverage: 1,
    });
    render(<LeadSourcesCard />);
    expect(screen.queryByText(/add the places you advertise/i)).toBeNull();
    expect(screen.getByText("Your website")).toBeInstanceOf(Element);
  });

  it("LC-10: an API without #232 yet draws no broken row", () => {
    // The Worker and this bundle deploy separately, so for the length of a
    // release these browsers talk to an API whose payload has no `widget`.
    // `undefined` reaching a bar width renders `NaN%`.
    reportRef.current = report({ widget: undefined });
    const { container } = render(<LeadSourcesCard />);
    expect(screen.queryByText("Your website")).toBeNull();
    expect(container.innerHTML).not.toContain("NaN");
  });

  it("LC-7: a long tail is folded into one row rather than listed", () => {
    // A list of eleven channels is a list nobody reads to the bottom.
    const many = {
      days: 30,
      sources: [
        source("A", 10),
        source("B", 9),
        source("C", 8),
        source("D", 7),
        source("E", 6),
        source("F", 5),
      ],
      unknown: 0,
      total: 45,
      coverage: 1,
      note: null,
    } as never;
    const rows = visibleRows(many, t);
    expect(rows).toHaveLength(5);
    expect(rows[4]).toEqual({ name: "2 more", total: 11 });
  });
});

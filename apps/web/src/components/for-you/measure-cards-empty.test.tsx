// @vitest-environment happy-dom

/**
 * A measure with nothing to measure takes no place on the page. An error still
 * says so, and a card somebody is using does not vanish under them.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PipelineCard } from "./pipeline-card";
import { ResponseTimeCard } from "./response-time-card";
import { SatisfactionCard } from "./satisfaction-card";

interface Query {
  data?: unknown;
  isPending: boolean;
  isError: boolean;
}

const query: Query = { isPending: false, isError: false };

vi.mock("@/lib/api/reports", () => ({
  usePipelineReport: () => query,
  useResponseTime: () => ({ ...query, refetch: vi.fn() }),
  useSatisfaction: () => ({ ...query, refetch: vi.fn() }),
}));

beforeEach(() => {
  Object.assign(query, { data: undefined, isPending: false, isError: false });
});

afterEach(cleanup);

const CARDS = [
  { name: "response time", Card: ResponseTimeCard, empty: { leads: 0, window: { days: 7 } } },
  { name: "satisfaction", Card: SatisfactionCard, empty: { answered: 0, poor: 0, average: null } },
];

describe.each(CARDS)("$name", ({ Card, empty }) => {
  it("is absent while loading and when there is nothing to measure", () => {
    query.isPending = true;
    const { container, rerender } = render(<Card />);
    expect(container.innerHTML).toBe("");

    query.isPending = false;
    query.data = empty;
    rerender(<Card />);
    expect(container.innerHTML).toBe("");
  });

  it("still reports a failed read", () => {
    query.isError = true;
    expect(render(<Card />).container.innerHTML).not.toBe("");
  });

  it("stays once somebody picks a range, even an empty one", () => {
    query.isError = true;
    const { rerender } = render(<Card />);
    fireEvent.click(screen.getByRole("radio", { name: /7/ }));

    query.isError = false;
    query.data = empty;
    rerender(<Card />);
    expect(screen.getByRole("radio", { name: /7/ })).toBeInstanceOf(Element);
  });
});

describe("quotes won", () => {
  const report = (openItems: object[]) => ({
    current: { quoted: 4, won: 1, lost: 0, open: 3, open_items: openItems, median_days_to_win: null },
    win_rate: null,
    previous_win_rate: null,
    insight: null,
  });
  const sent = { id: "quote-1", conversation_id: "conv-1", label: "Paint the hallway", amount_cents: 64_000, currency: "usd" };
  const marked = { id: "conv-2", conversation_id: "conv-2", label: "Sam Ortiz", amount_cents: null, currency: null };

  it("names who was only marked as quoted, since a sent quote is in a list of its own", () => {
    query.data = report([sent, marked]);
    render(<PipelineCard />);
    expect(screen.queryByText("Paint the hallway")).toBeNull();
    expect(screen.getByRole("link", { name: "Sam Ortiz" }).getAttribute("href")).toBe("/inbox/conv-2");
  });

  it("is one plain line when that is all there is to say", () => {
    query.data = report([sent]);
    render(<PipelineCard />);
    expect(screen.getByText("1 of 4 in 30 days")).toBeInstanceOf(Element);
    expect(screen.queryByText("Waiting for follow-up")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("says the rate and what it was before, once enough have been answered", () => {
    query.data = {
      ...report([]),
      win_rate: 67,
      previous_win_rate: 52,
      insight: "You win 67% of the quotes that get an answer.",
      insight_key: "inbox.pipelineWinRate",
      insight_vars: { rate: "67" },
    };
    render(<PipelineCard />);
    expect(screen.getByText("You win 67% of the quotes that get an answer.")).toBeInstanceOf(Element);
    expect(screen.getByText("It was 52% the 30 days before.")).toBeInstanceOf(Element);
  });
});

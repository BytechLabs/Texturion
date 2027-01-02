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
import { forgetPanels, PanelLines } from "./section";

interface Query {
  data?: unknown;
  isPending: boolean;
  isError: boolean;
}

const query: Query = { isPending: false, isError: false };

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/api/reports", () => ({
  usePipelineReport: () => query,
  useResponseTime: () => ({ ...query, refetch: vi.fn() }),
  useSatisfaction: () => ({ ...query, refetch: vi.fn() }),
}));

beforeEach(() => {
  Object.assign(query, { data: undefined, isPending: false, isError: false });
});

afterEach(() => {
  cleanup();
  forgetPanels();
});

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

describe("new customers nobody answered", () => {
  const side = { leads: 0, answered: 0, median_seconds: null };
  const report = (named: number, unanswered = named) => ({
    window: { days: 30 }, leads: 20, answered: 20 - unanswered, unanswered, median_seconds: 300, improved_by_seconds: null, baseline: null,
    business_hours: side, after_hours: side, by_number: [], by_member: null, split_truncated: false, split_row_limit: 5000,
    unanswered_customers: Array.from({ length: named }, (_, at) => ({
      conversation_id: `conv-${at}`, contact: { id: `p-${at}`, name: at === 1 ? null : `Customer ${at}`, phone_e164: "+14155550123" },
      opened_at: "2026-07-05T14:00:00Z",
    })),
  });

  it("are named, and each name opens their conversation", () => {
    query.data = report(2);
    render(<ResponseTimeCard />);
    expect(screen.getByText("2 new customers nobody answered")).toBeInstanceOf(Element);
    expect(screen.getByRole("link", { name: /^Customer 0/ }).getAttribute("href")).toBe("/inbox/conv-0");
    expect(screen.getByRole("link", { name: /^\(415\) 555-0123/ }).getAttribute("href")).toBe("/inbox/conv-1");
  });

  it("show five until somebody asks for all, and say where the ones it doesn't name are", () => {
    query.data = report(9, 11);
    render(<ResponseTimeCard />);
    expect(screen.queryByText("Customer 5")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show all 9" }));
    expect(screen.getByText("Customer 8")).toBeInstanceOf(Element);
    expect(screen.getByRole("link", { name: "2 more in your inbox" }).getAttribute("href")).toBe("/inbox?awaiting=true");
  });

  it("stand open for somebody who followed the link in the monthly email", () => {
    query.data = report(2);
    render(<PanelLines><ResponseTimeCard startsOpen /></PanelLines>);
    expect(screen.getByRole("link", { name: /^Customer 0/ })).toBeInstanceOf(Element);
    fireEvent.click(screen.getByRole("button", { name: /^Response time/ }));
    expect(screen.queryByRole("link", { name: /^Customer 0/ })).toBeNull();
  });

  it("are still there when somebody comes back from one of them", () => {
    query.data = report(9);
    const page = <PanelLines><ResponseTimeCard /></PanelLines>;
    const line = () => screen.getByRole("button", { name: /^Response time/ });
    const { unmount } = render(page);
    fireEvent.click(line());
    fireEvent.click(screen.getByRole("radio", { name: /90/ }));
    fireEvent.click(screen.getByRole("button", { name: "Show all 9" }));
    unmount();
    const again = render(page);
    expect(screen.getByRole("link", { name: /^Customer 8/ })).toBeInstanceOf(Element);
    expect(screen.getByRole("radio", { name: /90/ }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(line());
    again.unmount();
    render(page);
    expect(screen.queryByRole("link", { name: /^Customer 0/ })).toBeNull();
  });

  it("aren't mentioned when there are none", () => {
    query.data = report(0);
    render(<ResponseTimeCard />);
    expect(screen.queryByText(/nobody answered/)).toBeNull();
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

  it("names whose quotes were lost, with the reason, and then the won ones", () => {
    const quote = (id: string, outcome: string, name: string | null, rest: object) => ({
      conversation_id: id, outcome, at: new Date().toISOString(), contact: { id, name, phone_e164: "+14155550143" },
      description: null, decline_reason: null, amount_cents: null, highest_cents: null, currency: null, ...rest,
    });
    const answered = report([]);
    Object.assign(answered.current, { won: 2, lost: 1, decided: [
      quote("w1", "won", "June Park", { description: "New water heater", amount_cents: 185_000, currency: "usd" }),
      quote("l1", "lost", "Hank Howell", {
        description: "Repipe", decline_reason: "Went with somebody cheaper", amount_cents: 240_000, highest_cents: 310_000, currency: "usd",
      }),
      quote("w2", "won", null, {}),
    ] });
    query.data = answered;
    render(<PipelineCard />);
    const links = screen.getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual(["/inbox/l1", "/inbox/w1", "/inbox/w2"]);
    expect(links[0]?.textContent).toBe("Hank Howell$2,400 to $3,100Went with somebody cheaper");
    expect(links[1]?.textContent).toBe("June Park$1,850New water heater");
    expect(links[2]?.textContent).toContain("(415) 555-0143");
    expect(screen.getByText("Lost")).toBeInstanceOf(Element);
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

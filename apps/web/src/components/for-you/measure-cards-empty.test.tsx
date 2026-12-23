// @vitest-environment happy-dom

/**
 * A measure with nothing to measure takes no place on the page. An error still
 * says so, and a card somebody is using does not vanish under them.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ResponseTimeCard } from "./response-time-card";
import { SatisfactionCard } from "./satisfaction-card";

interface Query {
  data?: unknown;
  isPending: boolean;
  isError: boolean;
}

const query: Query = { isPending: false, isError: false };

vi.mock("@/lib/api/reports", () => ({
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

// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LocaleProvider } from "@/i18n/provider";
import type { AvailableNumbersResult } from "@/lib/api/types";

import { NumberPicker, pickedAreaCode } from "./number-picker";

type Search = {
  country: "US" | "CA";
  areaCode: string | null;
  bestEffort: boolean;
  contains?: string;
};

const DENVER = { phone_number: "+13035550123", region: "Denver", features: ["sms"] };
const SAN_FRANCISCO = { phone_number: "+14155550123", region: "San Francisco", features: ["sms"] };
const OAKLAND = { phone_number: "+15105550199", region: "Oakland", features: ["sms"] };

const inventory = vi.hoisted(() => ({
  searches: [] as unknown[],
  answer: (_search: unknown): unknown => undefined,
  isError: false,
  refetch: vi.fn(),
}));

vi.mock("@/lib/api/numbers", () => ({
  useAvailableNumbers: (search: Search, { enabled = true } = {}) => {
    if (!enabled) return { data: undefined, isLoading: false, isError: false };
    inventory.searches.push(search);
    return {
      data: inventory.isError ? undefined : inventory.answer(search),
      isLoading: false,
      isError: inventory.isError,
      refetch: inventory.refetch,
    };
  },
}));

function answerWith(answer: (search: Search) => Partial<AvailableNumbersResult>) {
  inventory.answer = (search) => ({
    data: [],
    masked: false,
    best_effort_exhausted: false,
    ...answer(search as Search),
  });
}

const onSelect = vi.fn();

function Picker(props: { country?: "US" | "CA"; initialAreaCode?: string; start?: string }) {
  const { start = null, ...rest } = props;
  const [selected, setSelected] = useState<string | null>(start);
  return (
    <NumberPicker
      {...rest}
      selected={selected}
      onSelect={(value) => {
        onSelect(value);
        setSelected(value);
      }}
    />
  );
}

function type(text: string) {
  fireEvent.change(screen.getByLabelText("City or area code"), { target: { value: text } });
}

function picked(): string | null {
  return screen.queryByRole("radio", { checked: true })?.textContent ?? null;
}

beforeEach(() => {
  inventory.searches = [];
  inventory.isError = false;
  inventory.refetch.mockClear();
  onSelect.mockClear();
  answerWith(({ country, areaCode }) => {
    if (country === "CA") return { masked: true };
    return { data: areaCode === null ? [DENVER, SAN_FRANCISCO] : [SAN_FRANCISCO] };
  });
});
afterEach(cleanup);

describe(NumberPicker, () => {
  it("lists numbers before any area code, and picks none of them", () => {
    render(<Picker country="US" />);
    expect(screen.getAllByRole("radio")).toHaveLength(2);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("picks the first number once the area code is known", () => {
    render(<Picker />);
    type("415");
    expect(picked()).toContain("(415) 555-0123");
    expect(onSelect).toHaveBeenLastCalledWith(SAN_FRANCISCO.phone_number);
  });

  it("offers area codes for a city, and takes the one tapped", () => {
    render(<Picker />);
    type("san francisco");
    expect(screen.queryByRole("radio")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /\(415\)/ }));
    expect(picked()).toContain("(415) 555-0123");
  });

  it("assigns a Canadian number by area code, with nothing else to tap", () => {
    render(<Picker />);
    type("416");
    expect(screen.getByText("You'll get a (416) number")).toBeInstanceOf(HTMLElement);
    expect(onSelect).toHaveBeenLastCalledWith("416");
  });

  it("drops the pick when the search moves off it", () => {
    render(<Picker />);
    type("416");
    type("");
    expect(onSelect).toHaveBeenLastCalledWith(null);
  });

  it("keeps an earlier pick when it opens", () => {
    render(<Picker initialAreaCode="415" start="+14155559999" />);
    expect(picked()).toContain("(415) 555-9999");
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("looks nearby on its own when the area code has none", () => {
    answerWith(({ areaCode, bestEffort }) => ({
      data: areaCode === "415" && bestEffort ? [OAKLAND] : [],
    }));
    render(<Picker />);
    type("415");
    expect(screen.getByText("No (415) numbers right now. These are nearby.")).toBeInstanceOf(HTMLElement);
    expect(picked()).toContain("(510) 555-0199");
  });

  it("says so when a Canadian area code has run out", () => {
    answerWith(({ bestEffort }) => ({ masked: bestEffort }));
    render(<Picker />);
    type("416");
    expect(screen.getByText("No (416) numbers right now, so you'll get one nearby")).toBeInstanceOf(HTMLElement);
    expect(onSelect).toHaveBeenLastCalledWith("416");
  });

  it("keeps the digits and the rest of the list behind Search by digits", () => {
    vi.useFakeTimers();
    answerWith(() => ({
      data: Array.from({ length: 8 }, (_, i) => ({ ...DENVER, phone_number: `+1303555010${i}` })),
    }));
    render(<Picker country="US" />);
    expect(screen.getAllByRole("radio")).toHaveLength(5);
    expect(screen.queryByLabelText("Search by digits")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Search by digits" }));
    expect(document.activeElement).toBe(screen.getByLabelText("Search by digits"));
    expect(screen.getAllByRole("radio")).toHaveLength(8);
    expect(screen.queryByRole("button", { name: "Use the number I already have" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Search by digits"), { target: { value: "77-0" } });
    act(() => { vi.runAllTimers(); });
    expect(inventory.searches.at(-1)).toMatchObject({ contains: "770" });
    vi.useRealTimers();
  });

  it("offers a retry when the search fails", () => {
    inventory.isError = true;
    render(<Picker country="US" />);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(inventory.refetch).toHaveBeenCalledOnce();
  });

  it("stays in the workspace's country once that is fixed", () => {
    render(<Picker country="US" />);
    type("416");
    expect(screen.getByText("No US or Canadian area code matches that.")).toBeInstanceOf(HTMLElement);
  });

  it("names the area in the reader's language", () => {
    render(
      <LocaleProvider userLocale="fr-CA">
        <Picker initialAreaCode="604" />
      </LocaleProvider>,
    );
    expect(screen.getByText("(604) Colombie-Britannique")).toBeInstanceOf(HTMLElement);
  });
});

it("reads the area code from either kind of pick", () => {
  expect(pickedAreaCode("+14155550123")).toBe("415");
  expect(pickedAreaCode("416")).toBe("416");
});

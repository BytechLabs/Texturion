/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTranslate } from "@/i18n/translate";
import type { ContactFieldDef } from "@/lib/api/contact-fields";
import { ContactFieldsCard } from "./contact-fields-card";

const query: {
  data: { data: ContactFieldDef[]; cap: number } | undefined;
  isError: boolean;
} = { data: undefined, isError: false };
const refetch = vi.fn();
const { save } = vi.hoisted(() => ({ save: vi.fn() }));
const t = makeTranslate("en");

vi.mock("@/lib/api/contact-fields", () => ({
  useContactFields: () => ({ ...query, refetch }),
  useSaveContactFields: () => ({ mutate: save, mutateAsync: save, isPending: false }),
}));

const gate: ContactFieldDef = { key: "gate_code", label: "Gate code", kind: "text", options: null };
const property: ContactFieldDef = {
  key: "property",
  label: "Property type",
  kind: "select",
  options: ["House", "Condo"],
};

function open(name: string | RegExp) {
  fireEvent.click(screen.getByRole("button", { name }));
}

afterEach(() => {
  cleanup();
  query.data = undefined;
  query.isError = false;
  vi.clearAllMocks();
});

describe("the list of fields", () => {
  it("is plain rows that name the field and its kind", () => {
    query.data = { data: [gate, property], cap: 10 };
    render(<ContactFieldsCard />);
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual([
      "Gate codeText",
      "Property typeDropdown",
      "Add a field",
    ]);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByText(/such as a gate code/)).toBeNull();
  });

  it("says what a field is for while there are none", () => {
    query.data = { data: [], cap: 10 };
    render(<ContactFieldsCard />);
    expect(screen.getByText(/such as a gate code/)).toBeInstanceOf(Element);
  });

  it("offers no more than the server takes", () => {
    query.data = { data: [gate], cap: 1 };
    render(<ContactFieldsCard />);
    expect(screen.queryByRole("button", { name: "Add a field" })).toBeNull();
    expect(screen.getByText(/That is all 1 fields/)).toBeInstanceOf(Element);
  });

  it("shows the skeleton while the first read is in flight", () => {
    const { container } = render(<ContactFieldsCard />);
    expect(container.querySelector('[data-slot="skeleton"]')).not.toBeNull();
  });
});

describe("one field", () => {
  it("keeps its key and its kind when it is renamed, so no answer is lost", async () => {
    query.data = { data: [gate, property], cap: 10 };
    render(<ContactFieldsCard />);
    open(/^Property type/);
    expect(screen.queryByLabelText("Kind of answer")).toBeNull();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Building" } });
    fireEvent.change(screen.getByLabelText("Choices, one per line"), {
      target: { value: "House\n\n Cabin " },
    });
    open("Save");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(save.mock.calls[0][0]).toEqual([
      gate,
      { ...property, label: "Building", options: ["House", "Cabin"] },
    ]);
  });

  it("is added at the end, with what may not be kept in it said there", async () => {
    query.data = { data: [gate], cap: 10 };
    render(<ContactFieldsCard />);
    open("Add a field");
    expect(screen.getByText(/card numbers/)).toBeInstanceOf(Element);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Dog in the yard" } });
    open("Save");
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(save.mock.calls[0][0]).toEqual([
      gate,
      { key: "dog_in_the_yard", label: "Dog in the yard", kind: "text", options: null },
    ]);
  });

  it("needs a name nobody used yet", () => {
    query.data = { data: [gate], cap: 10 };
    render(<ContactFieldsCard />);
    open("Add a field");
    open("Save");
    expect(screen.getByRole("alert").textContent).toBe("Give the field a name.");
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "gate code" } });
    open("Save");
    expect(screen.getByRole("alert").textContent).toBe("You already have a field with that name.");
    expect(save).not.toHaveBeenCalled();
  });

  it("says what removing it does before it goes", () => {
    query.data = { data: [gate, property], cap: 10 };
    render(<ContactFieldsCard />);
    open(/^Gate code/);
    open("Remove");
    expect(screen.getByRole("dialog", { name: "Remove “Gate code”?" })).toBeInstanceOf(Element);
    expect(screen.getByText(/stays on each customer/)).toBeInstanceOf(Element);
    expect(save).not.toHaveBeenCalled();
    open("Remove");
    expect(save.mock.calls[0][0]).toEqual([property]);
  });
});

describe("a failed load", () => {
  it("offers Try again and nothing to add to", () => {
    query.isError = true;
    const view = render(<ContactFieldsCard />);
    expect(view.container.querySelector('[data-slot="skeleton"]')).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: t("common.retry") }));
    expect(refetch).toHaveBeenCalledOnce();
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });
});

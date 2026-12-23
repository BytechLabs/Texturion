/**
 * @vitest-environment happy-dom
 *
 * #228 - the language one customer hears from us in.
 *
 * CL-2 and CL-3 are the pair that decide whether this control is correct at
 * all. A contact's null locale means "follow the workspace", NOT English, so
 * there has to be a state that sends the null back, and it has to say which
 * language following the workspace currently means.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ContactLanguage } from "./contact-language";
import { chooseOption } from "@/test/simple-select-driver";

const { updateMutate, companyData } = vi.hoisted(() => ({
  updateMutate: vi.fn(),
  companyData: { current: undefined as Record<string, unknown> | undefined },
}));

vi.mock("@/lib/api/companies", () => ({
  useCompany: () => ({ data: companyData.current }),
}));
vi.mock("@/lib/api/contacts", () => ({
  useUpdateContact: () => ({ isPending: false, mutate: updateMutate }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));


beforeEach(() => {
  updateMutate.mockReset();
  companyData.current = { locale: "en" };
});
afterEach(cleanup);

function contact(over: Record<string, unknown> = {}) {
  return { id: "ct1", locale: null, ...over } as never;
}

const field = () => screen.getByRole("combobox");
const optionsOf = (trigger: HTMLElement) => {
  fireEvent.keyDown(trigger, { key: "Enter" });
  return screen.getAllByRole("option").map((option) => option.textContent);
};

describe("#228 a customer's language", () => {
  it("CL-1: following the workspace is a choice, and its language is not offered twice", () => {
    // #717: "English" beside "Workspace default (English)" would be two rows
    // for one choice, so an English workspace offers only French besides.
    render(<ContactLanguage id="language" contact={contact()} />);
    expect(optionsOf(field())).toEqual([
      "Workspace default (English)",
      "Français (Canada)",
    ]);
  });

  it("CL-2: a contact with no language of their own reads as the workspace's, by name", () => {
    companyData.current = { locale: "fr-CA" };
    render(<ContactLanguage id="language" contact={contact()} />);
    expect(field().textContent).toBe("Workspace default (Français (Canada))");
  });

  it("CL-3: there is a way back to following the workspace, and it sends null", () => {
    // Sending "en" here would freeze this customer in English and silently
    // stop tracking a later switch to French.
    render(<ContactLanguage id="language" contact={contact({ locale: "fr-CA" })} />);
    chooseOption(field(), "inherit");
    expect(updateMutate).toHaveBeenCalledWith(
      { locale: null },
      expect.anything(),
    );
  });

  it("CL-4: choosing a language sends it, and shows it at once", () => {
    render(<ContactLanguage id="language" contact={contact()} />);
    chooseOption(field(), "fr-CA");
    expect(updateMutate).toHaveBeenCalledWith(
      { locale: "fr-CA" },
      expect.anything(),
    );
    expect(field().textContent).toBe("Français (Canada)");
  });

  it("CL-4b: an override reads as an override, not as the workspace answer", () => {
    // Both say English. They are different states, and nobody could tell
    // whether this customer is pinned if they read the same.
    render(<ContactLanguage id="language" contact={contact({ locale: "en" })} />);
    expect(field().textContent).toBe("English");
    expect(optionsOf(field())).toHaveLength(3);
  });

  it("CL-5: an unknown workspace language is never guessed at", () => {
    // A server that predates the field, or a company still loading.
    companyData.current = undefined;
    render(<ContactLanguage id="language" contact={contact()} />);
    expect(field().textContent).toBe("Workspace default");
    expect(optionsOf(field())).toHaveLength(3);
  });
});

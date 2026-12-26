/** @vitest-environment happy-dom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { contactsEn } from "@/i18n/sections/contacts";

import { NewContactDialog } from "./new-contact-dialog";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/api/contacts", () => ({
  useCreateContact: () => ({ mutate: vi.fn(), isPending: false }),
}));

afterEach(cleanup);

describe(NewContactDialog, () => {
  it("says a number is wrong once it was left, not while it is typed", () => {
    render(<NewContactDialog open onOpenChange={vi.fn()} />);
    const phone = screen.getByLabelText("Phone");
    const message = () => phone.parentElement?.querySelector(".text-destructive")?.textContent;

    fireEvent.change(phone, { target: { value: "415" } });
    expect(message()).toBeUndefined();
    fireEvent.blur(phone);
    expect(message()).toBe(contactsEn.phoneInvalid);
    fireEvent.change(phone, { target: { value: "4155" } });
    expect(message()).toBeUndefined();
  });
});

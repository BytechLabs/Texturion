/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { CompanyView, PhoneNumberSummary } from "@/lib/api/types";

import { TextCodeCard } from "./text-code-card";

const { draw, save } = vi.hoisted(() => ({ draw: vi.fn(), save: vi.fn() }));
vi.mock("@/lib/settings/text-code-picture", () => ({ drawTextCode: draw }));
vi.mock("@/lib/api/contacts-export", () => ({ triggerBlobDownload: save }));

const PICTURE = new Blob(["png"], { type: "image/png" });
const numbers = [
  { id: "n1", number_e164: "+14165550100" },
  { id: "n2", number_e164: "+14165550111" },
] as PhoneNumberSummary[];

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function open(working: PhoneNumberSummary[], locale: CompanyView["locale"] = "en") {
  draw.mockResolvedValue(PICTURE);
  render(<TextCodeCard company={{ locale } as CompanyView} numbers={working} />);
  fireEvent.click(screen.getByRole("button", { name: "QR code to text you" }));
}

describe("the QR code people scan to text a number (D367)", () => {
  it("saves the picture that is shown", async () => {
    open(numbers.slice(0, 1));
    await expect(screen.findByRole("img", { name: "QR code that starts a text to (416) 555-0100" })).resolves.toBeInstanceOf(Element);
    expect(screen.queryByRole("combobox")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save picture" }));
    expect(save).toHaveBeenCalledWith(PICTURE, "qr-code-4165550100.png");
  });

  it("speaks the language of the business, because its customers read it", () => {
    open(numbers.slice(0, 1), "fr-CA");
    expect(draw).toHaveBeenCalledWith({
      number: "+14165550100", words: "Balayez pour nous texter", label: "(416) 555-0100",
    });
  });

  it("asks which number when there are several", async () => {
    open(numbers);
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Number" }), { key: "ArrowDown" });
    fireEvent.click(screen.getByRole("option", { name: "(416) 555-0111" }));
    await expect(screen.findByRole("img", { name: /555-0111/ })).resolves.toBeInstanceOf(Element);
  });

  it("has nothing to show before a number works", () => {
    render(<TextCodeCard company={{ locale: "en" } as CompanyView} numbers={[]} />);
    expect(screen.queryByRole("button")).toBeNull();
  });
});

/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { AutoMessageField, customMessage, useMessageWords } from "./auto-message-field";

const DEFAULT_TEXT = "Thanks for texting {business_name}.";

function Field({ saved }: { saved: string | null }) {
  const [value, setValue] = useState(saved ?? DEFAULT_TEXT);
  const words = useMessageWords(["business_name"], "Ace Plumbing");
  return (
    <>
      <AutoMessageField
        label="Your message"
        value={value}
        words={words}
        defaultText={DEFAULT_TEXT}
        maxLength={1000}
        disabled={false}
        onChange={setValue}
      />
      <output>{value}</output>
    </>
  );
}

const stored = () => screen.getByRole("status").textContent;
const box = () => screen.getByLabelText<HTMLTextAreaElement>("Your message");

afterEach(cleanup);

describe(customMessage, () => {
  it("stores nothing while the text is the default or blank", () => {
    expect(customMessage(DEFAULT_TEXT, DEFAULT_TEXT)).toBeNull();
    expect(customMessage(` ${DEFAULT_TEXT}\n`, DEFAULT_TEXT)).toBeNull();
    expect(customMessage("   ", DEFAULT_TEXT)).toBeNull();
  });

  it("stores an owner's own words, trimmed", () => {
    expect(customMessage(" Back at 8. ", DEFAULT_TEXT)).toBe("Back at 8.");
  });
});

describe(AutoMessageField, () => {
  it("starts from the words that go out today, ready to edit", () => {
    render(<Field saved={null} />);
    expect(box().value).toBe("Thanks for texting Ace Plumbing.");
    expect(screen.queryByText(/go back to the default/)).toBeNull();
  });

  it("puts the default back when a cleared box is left", () => {
    render(<Field saved="Back at 8." />);
    expect(screen.queryByText(/go back to the default/)).not.toBeNull();
    fireEvent.change(box(), { target: { value: "" } });
    expect(box().value).toBe("");
    fireEvent.blur(box());
    expect(stored()).toBe(DEFAULT_TEXT);
  });

  it("shows the business's name and keeps its token in what is stored", () => {
    render(<Field saved={null} />);
    fireEvent.change(box(), { target: { value: "Thanks for texting Ace Plumbing! Back at 8." } });
    expect(stored()).toBe("Thanks for texting {business_name}! Back at 8.");
  });
});

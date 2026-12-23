/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { AutoMessageField, customMessage } from "./auto-message-field";

const DEFAULT_TEXT = "Thanks for texting {business_name}.";

function Field({ saved }: { saved: string | null }) {
  const [value, setValue] = useState(saved ?? DEFAULT_TEXT);
  return (
    <AutoMessageField
      id="message"
      label="Your message"
      value={value}
      defaultText={DEFAULT_TEXT}
      maxLength={1000}
      disabled={false}
      sent={{ label: "Preview", text: value.replace("{business_name}", "Ace").trim() }}
      onChange={setValue}
    />
  );
}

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
    expect(box().value).toBe(DEFAULT_TEXT);
    expect(screen.queryByText(/go back to the default/)).toBeNull();
  });

  it("puts the default back when a cleared box is left", () => {
    render(<Field saved="Back at 8." />);
    expect(screen.queryByText(/go back to the default/)).not.toBeNull();
    fireEvent.change(box(), { target: { value: "" } });
    expect(box().value).toBe("");
    fireEvent.blur(box());
    expect(box().value).toBe(DEFAULT_TEXT);
  });

  it("shows a preview only when it says something the box does not", () => {
    render(<Field saved={null} />);
    expect(screen.queryByText("Thanks for texting Ace.")).not.toBeNull();
    fireEvent.change(box(), { target: { value: "Back at 8." } });
    expect(screen.queryByText("Preview")).toBeNull();
  });
});

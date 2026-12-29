/** @vitest-environment happy-dom */
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { DocumentLanguage } from "./document-language";

afterEach(() => {
  cleanup();
  document.documentElement.lang = "en";
});

describe("a shared document uses the recipient’s language", () => {
  it("says fr-CA on a French route", () => {
    render(<DocumentLanguage locale="fr-CA" />);
    expect(document.documentElement.lang).toBe("fr-CA");
  });

  it("says en on an English route", () => {
    document.documentElement.lang = "fr-CA";
    render(<DocumentLanguage locale="en" />);
    // Not only "sets French when French": an English page after a French one
    // has to say English again, or a client-side navigation leaves the document
    // claiming the language of the page before it.
    expect(document.documentElement.lang).toBe("en");
  });

  it("follows a change rather than setting once", () => {
    const view = render(<DocumentLanguage locale="en" />);
    expect(document.documentElement.lang).toBe("en");
    view.rerender(<DocumentLanguage locale="fr-CA" />);
    expect(document.documentElement.lang).toBe("fr-CA");
  });

  it("renders nothing", () => {
    // It is an effect wearing a component's clothes; anything it drew would be
    // an unexplained node in the middle of the marketing frame.
    const { container } = render(<DocumentLanguage locale="fr-CA" />);
    expect(container.innerHTML).toBe("");
  });
});

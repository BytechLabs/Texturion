/**
 * @vitest-environment happy-dom
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SettingsCard, useKeepsCardOpen } from "./section";

afterEach(() => {
  cleanup();
  window.location.hash = "";
});

function Card({ startsOn = true }: { startsOn?: boolean }) {
  const [on, setOn] = useState(startsOn);
  return (
    <SettingsCard
      id="missed"
      title="Text back missed calls"
      description="We text the caller."
      toggle={{ checked: on, disabled: false, onCheckedChange: setOn }}
      notice={<p>No hours are set.</p>}
      summary={on ? "Sorry we missed you" : undefined}
    >
      {on && <textarea aria-label="Message" />}
    </SettingsCard>
  );
}

function Take() {
  const [isUnsaved, setIsUnsaved] = useState(false);
  useKeepsCardOpen(isUnsaved);
  return <button type="button" onClick={() => setIsUnsaved(!isUnsaved)}>Record</button>;
}

describe("a settings card with a summary", () => {
  const header = () => screen.getByRole("button", { name: "Text back missed calls" });

  it("starts shut on one line, and what needs somebody still shows", () => {
    render(<Card />);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByText("We text the caller.")).toBeNull();
    expect(screen.queryByText("No hours are set.")).not.toBeNull();
    expect(header().getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelector(`[id="${header().getAttribute("aria-describedby")}"]`)?.textContent).toBe("Sorry we missed you");
  });

  it("opens and shuts from its title, and only the switch switches", () => {
    render(<Card />);
    fireEvent.click(header());
    expect(screen.queryByRole("textbox")).not.toBeNull();
    expect(screen.queryByText("Sorry we missed you")).toBeNull();
    fireEvent.click(header());
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByRole("switch", { name: "Text back missed calls" }).getAttribute("aria-checked")).toBe("true");
  });

  it("opens when it is switched on, and starts shut after it was off", () => {
    render(<Card startsOn={false} />);
    expect(screen.queryByRole("button", { expanded: false })).toBeNull();
    fireEvent.click(screen.getByRole("switch"));
    expect(screen.queryByRole("textbox")).not.toBeNull();
    fireEvent.click(screen.getByRole("switch"));
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("opens when the settings search leads to it", () => {
    render(<Card />);
    act(() => {
      window.location.hash = "#missed";
      window.dispatchEvent(new Event("hashchange"));
    });
    expect(screen.queryByRole("textbox")).not.toBeNull();
  });

  it("can't be shut over something unsaved", () => {
    const onCheckedChange = vi.fn();
    render(
      <SettingsCard
        title="Voicemail"
        summary="You've reached us"
        toggle={{ checked: true, disabled: false, onCheckedChange }}
      >
        <Take />
      </SettingsCard>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Voicemail" }));
    fireEvent.click(screen.getByRole("button", { name: "Record" }));
    expect(screen.queryByRole("button", { name: "Voicemail" })).toBeNull();
    fireEvent.click(screen.getByText("Voicemail"));
    expect(onCheckedChange).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Record" }));
    fireEvent.click(screen.getByRole("button", { name: "Voicemail" }));
    expect(screen.queryByRole("button", { name: "Record" })).toBeNull();
  });
});

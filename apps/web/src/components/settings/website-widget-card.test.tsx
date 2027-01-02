/**
 * @vitest-environment happy-dom
 *
 * #717: the widget's line picker names the line its default resolves to, and
 * does not offer that line a second time beside it.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WebsiteWidgetCard } from "./website-widget-card";

const { companyData, rotate, save } = vi.hoisted(() => ({
  save: vi.fn(),
  companyData: { current: {} },
  rotate: vi.fn((_: undefined, handlers: { onSuccess: () => void }) => handlers.onSuccess()),
}));

vi.mock("@/lib/api/companies", () => ({
  useCompany: () => ({ data: companyData.current }),
  useRotateWidgetKey: () => ({ isPending: false, mutate: rotate }),
  useUpdateCompany: () => ({ isPending: false, mutate: save }),
  useWidgetKey: () => ({ isPending: false, isError: false, data: { widget_key: "wk_1" } }),
}));
vi.mock("@/lib/api/numbers", () => ({
  // Oldest first, as GET /v1/numbers returns them.
  useNumbers: () => ({
    data: {
      data: [
        { id: "n1", status: "active", number_e164: "+14165550100" },
        { id: "n2", status: "active", number_e164: "+14165550111" },
      ],
    },
  }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));


beforeEach(() => {
  companyData.current = { widget_number_id: null };
});
afterEach(cleanup);

function lineOptions() {
  render(<WebsiteWidgetCard appOrigin="https://app.example.test" />);
  fireEvent.click(screen.getByRole("button", { name: "Text us button for your website" }));
  fireEvent.keyDown(document.querySelector("#widget-line")!, { key: "ArrowDown" });
  return screen.getAllByRole("option").map((option) => option.textContent);
}

describe("#717 the widget's line picker", () => {
  it("WL-1: the default names its line, and that line is not offered twice", () => {
    expect(lineOptions()).toEqual([
      "Your first number ((416) 555-0100)",
      "(416) 555-0111",
    ]);
  });

  it("WL-2: a workspace that chose the first line explicitly still sees it", () => {
    companyData.current = { widget_number_id: "n1" };
    expect(lineOptions()).toHaveLength(3);
  });
});

describe("D369 how the button looks, and who puts it on the website", () => {
  function open() {
    render(<WebsiteWidgetCard appOrigin="https://app.example.test" />);
    fireEvent.click(screen.getByRole("button", { name: "Text us button for your website" }));
  }

  it("saves a colour and a side, and shows them on the button itself first", async () => {
    companyData.current = { widget_number_id: null, locale: "fr-CA" };
    open();
    fireEvent.click(screen.getByRole("button", { name: "Color and side" }));
    fireEvent.change(screen.getByLabelText("Color"), { target: { value: "#2e7d32" } });
    fireEvent.click(screen.getByRole("radio", { name: "Left" }));
    await waitFor(() =>
      expect(screen.getByTitle("Your Text us button").getAttribute("src")).toBe(
        "/widget-preview?lang=fr-CA&color=%232e7d32&side=left",
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(save.mock.lastCall![0]).toEqual({ widget_color: "#2e7d32", widget_side: "left" });
  });

  it("says nothing was picked where the button is as it was", () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: "Color and side" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(save.mock.lastCall![0]).toEqual({ widget_color: null, widget_side: null });
  });

  it("puts the look in the line, and the line in the email", () => {
    companyData.current = { widget_number_id: null, widget_color: "#2e7d32", widget_side: "left" };
    open();
    const line = document.querySelector("pre")!.textContent;
    expect(line).toContain('data-accent="#2e7d32" data-side="left"');
    const email = new URL(screen.getByRole("link", { name: "Email it" }).getAttribute("href")!);
    expect(email.protocol).toBe("mailto:");
    expect(email.searchParams.get("body")).toContain(line);
  });
});

describe("replacing the key", () => {
  it("asks first, in place of the code, and comes back to it", () => {
    render(<WebsiteWidgetCard appOrigin="https://app.example.test" />);
    expect(screen.getAllByRole("button")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Text us button for your website" }));
    fireEvent.click(screen.getByRole("button", { name: "Replace the key" }));
    expect(screen.queryByRole("button", { name: "Copy" })).toBeNull();
    expect(rotate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Replace the key" }));
    fireEvent.click(screen.getByRole("button", { name: "Replace it" }));
    expect(rotate).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "Copy" })).toBeInstanceOf(Element);
  });
});

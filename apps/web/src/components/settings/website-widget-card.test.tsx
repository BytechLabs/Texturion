/**
 * @vitest-environment happy-dom
 *
 * #717: the widget's line picker names the line its default resolves to, and
 * does not offer that line a second time beside it.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WebsiteWidgetCard } from "./website-widget-card";

const { companyData, rotate } = vi.hoisted(() => ({
  companyData: { current: {} },
  rotate: vi.fn((_: undefined, handlers: { onSuccess: () => void }) => handlers.onSuccess()),
}));

vi.mock("@/lib/api/companies", () => ({
  useCompany: () => ({ data: companyData.current }),
  useRotateWidgetKey: () => ({ isPending: false, mutate: rotate }),
  useUpdateCompany: () => ({ isPending: false, mutate: vi.fn() }),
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

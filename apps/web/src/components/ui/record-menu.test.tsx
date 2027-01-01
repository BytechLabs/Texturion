/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { RecordAction } from "@/lib/record-actions/types";

import { RecordContextMenu, RecordOverflowMenu } from "./record-menu";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const onCopy = vi.fn();
const onDelete = vi.fn();

function actions(overrides: Partial<Record<string, boolean>> = {}): RecordAction[] {
  return [
    { id: "open", label: "Open", group: "primary", allowed: overrides.open ?? true },
    { id: "copy", label: "Copy", group: "primary", allowed: true, onSelect: onCopy },
    { id: "pin", label: "Pinned", group: "state", allowed: true, checked: true },
    {
      id: "delete",
      label: "Delete",
      group: "danger",
      allowed: overrides.delete ?? true,
      destructive: true,
      onSelect: onDelete,
    },
  ];
}

function menuIds(): string[] {
  return Array.from(
    document.querySelectorAll<HTMLElement>('[role="menu"] [data-action]'),
  ).map((el) => el.dataset.action ?? "");
}

function Row({ list }: { list: RecordAction[] }) {
  return (
    <RecordContextMenu actions={list}>
      <div data-testid="row">
        <button type="button">inside</button>
        <span data-testid="text">Dana wrote this</span>
      </div>
    </RecordContextMenu>
  );
}

describe("#712 RecordContextMenu", () => {
  it("opens on right-click and lists the actions in group order, destructive last", () => {
    render(<Row list={actions()} />);
    fireEvent.contextMenu(screen.getByTestId("row"));
    expect(menuIds()).toEqual(["open", "copy", "pin", "delete"]);
    const last = document.querySelector<HTMLElement>('[data-action="delete"]');
    expect(last?.dataset.variant).toBe("destructive");
  });

  it("draws a toggle as a checkbox item that carries its state", () => {
    render(<Row list={actions()} />);
    fireEvent.contextMenu(screen.getByTestId("row"));
    const pin = screen.getByRole("menuitemcheckbox", { name: "Pinned" });
    expect(pin.getAttribute("aria-checked")).toBe("true");
  });

  it("separates the groups with exactly one rule between each", () => {
    render(<Row list={actions()} />);
    fireEvent.contextMenu(screen.getByTestId("row"));
    expect(document.querySelectorAll('[role="menu"] [role="separator"]')).toHaveLength(2);
  });

  it("runs the action and closes", async () => {
    onCopy.mockReset();
    render(<Row list={actions()} />);
    fireEvent.contextMenu(screen.getByTestId("row"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Copy" }));
    expect(onCopy).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  });

  it("leaves the cursor where an action put it, once the menu is gone", async () => {
    const list: RecordAction[] = [{
      id: "edit",
      label: "Edit",
      group: "primary",
      allowed: true,
      afterClose: true,
      onSelect: () => screen.getByRole("textbox").focus(),
    }];
    render(<><textarea /><Row list={list} /></>);
    screen.getByRole("button", { name: "inside" }).focus();
    fireEvent.contextMenu(screen.getByTestId("row"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Edit" }));
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("textbox")));
  });

  it("gives the focus back when such an action moved nothing", async () => {
    const onEdit = vi.fn();
    render(<Row list={[{ id: "edit", label: "Edit", group: "primary", allowed: true, afterClose: true, onSelect: onEdit }]} />);
    const inside = screen.getByRole("button", { name: "inside" });
    inside.focus();
    fireEvent.contextMenu(screen.getByTestId("row"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Edit" }));
    await waitFor(() => expect(onEdit).toHaveBeenCalledOnce());
    await waitFor(() => expect(document.activeElement).toBe(inside));
  });

  it("does not show an action the viewer may not take", () => {
    render(<Row list={actions({ delete: false, open: false })} />);
    fireEvent.contextMenu(screen.getByTestId("row"));
    expect(menuIds()).toEqual(["copy", "pin"]);
  });

  it("opens nothing for a row with nothing allowed, and leaves the browser's menu alone", () => {
    const none = actions().map((action) => ({ ...action, allowed: false }));
    render(<Row list={none} />);
    const notPrevented = fireEvent.contextMenu(screen.getByTestId("row"));
    expect(screen.queryByRole("menu")).toBeNull();
    expect(notPrevented).toBe(true);
  });

  it("keeps the browser's own menu for selected text inside the row", () => {
    render(<Row list={actions()} />);
    const text = screen.getByTestId("text").firstChild as Text;
    vi.spyOn(window, "getSelection").mockReturnValue({
      isCollapsed: false,
      rangeCount: 1,
      toString: () => "wrote",
      getRangeAt: () => ({ commonAncestorContainer: text }),
    } as unknown as Selection);
    const notPrevented = fireEvent.contextMenu(screen.getByTestId("text"));
    expect(screen.queryByRole("menu")).toBeNull();
    expect(notPrevented).toBe(true);
  });

  it("ignores a selection that is somewhere else on the page", () => {
    render(
      <>
        <p data-testid="elsewhere">Unrelated copy</p>
        <Row list={actions()} />
      </>,
    );
    const elsewhere = screen.getByTestId("elsewhere").firstChild as Text;
    vi.spyOn(window, "getSelection").mockReturnValue({
      isCollapsed: false,
      rangeCount: 1,
      toString: () => "Unrelated",
      getRangeAt: () => ({ commonAncestorContainer: elsewhere }),
    } as unknown as Selection);
    fireEvent.contextMenu(screen.getByTestId("row"));
    expect(screen.getByRole("menu")).toBeInstanceOf(Element);
  });

  it("opens from the menu key on a focused control inside the row and gives focus back on Escape", async () => {
    render(<Row list={actions()} />);
    const inside = screen.getByRole("button", { name: "inside" });
    inside.focus();
    // The menu key and Shift+F10 both make the browser dispatch `contextmenu`
    // at the focused element, which bubbles to the row.
    fireEvent.contextMenu(inside);
    expect(screen.getByRole("menu")).toBeInstanceOf(Element);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(inside));
  });
});

describe("a submenu built on open", () => {
  const lazy = (build: () => { id: string; label: string; onSelect: () => void }[]) => [
    ...actions(),
    {
      id: "snooze",
      label: "Snooze until",
      group: "state" as const,
      allowed: true,
      submenu: build,
    },
  ];

  it("is not built while the row's menu is closed, nor while the submenu is", () => {
    const build = vi.fn(() => [{ id: "later", label: "Later today", onSelect: vi.fn() }]);
    render(<Row list={lazy(build)} />);
    render(<RecordOverflowMenu actions={lazy(build)} label="More" />);
    expect(build).not.toHaveBeenCalled();

    fireEvent.contextMenu(screen.getByTestId("row"));
    expect(menuIds()).toContain("snooze");
    expect(build).not.toHaveBeenCalled();
  });

  it("is built when the submenu opens, and its items run", () => {
    const onLater = vi.fn();
    const build = vi.fn(() => [{ id: "later", label: "Later today", onSelect: onLater }]);
    render(<Row list={lazy(build)} />);
    fireEvent.contextMenu(screen.getByTestId("row"));
    fireEvent.keyDown(document.querySelector('[data-action="snooze"]')!, { key: "ArrowRight" });
    expect(build).toHaveBeenCalled();
    fireEvent.click(document.querySelector('[data-action="snooze.later"]')!);
    expect(onLater).toHaveBeenCalledOnce();
  });

  it("takes the menu's own place on a phone, and goes back", () => {
    vi.spyOn(window, "matchMedia").mockImplementation((query) =>
      Object.assign(new EventTarget(), { matches: query.includes("max-width"), media: query, onchange: null, addListener: vi.fn(), removeListener: vi.fn() }));
    // Every look at the clock is a second later.
    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => { now += 1000; return now; });
    const onLater = vi.fn();
    render(<RecordOverflowMenu label="More" before={<p>Find</p>} actions={lazy(() => [{ id: "later", label: "Later today", onSelect: onLater }])} />);
    fireEvent.keyDown(screen.getByRole("button", { name: "More" }), { key: "Enter" });
    fireEvent.click(screen.getByText("Snooze until"));
    expect(menuIds()).toEqual(["snooze.later"]);
    expect(screen.queryByText("Find")).toBeNull();
    fireEvent.click(screen.getByText("Snooze until"));
    expect(menuIds()).toEqual(["open", "copy", "pin", "snooze", "delete"]);
    fireEvent.click(screen.getByText("Snooze until"));
    fireEvent.click(screen.getByText("Later today"));
    expect(onLater).toHaveBeenCalledOnce();
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("is never built for a row whose only action is not allowed", () => {
    const build = vi.fn(() => []);
    const list = [
      { id: "snooze", label: "Snooze until", group: "state" as const, allowed: false, submenu: build },
    ];
    render(<Row list={list} />);
    render(<RecordOverflowMenu actions={list} label="More" />);
    fireEvent.contextMenu(screen.getByTestId("row"));
    expect(screen.queryByRole("menu")).toBeNull();
    expect(build).not.toHaveBeenCalled();
  });
});

describe("#712 RecordOverflowMenu", () => {
  it("lists exactly what the right-click menu lists, in the same order", () => {
    const list = actions();
    const first = render(<RecordOverflowMenu actions={list} label="More" />);
    fireEvent.keyDown(screen.getByRole("button", { name: "More" }), { key: "Enter" });
    const fromButton = menuIds();
    first.unmount();
    cleanup();

    render(<Row list={list} />);
    fireEvent.contextMenu(screen.getByTestId("row"));
    expect(menuIds()).toEqual(fromButton);
  });

  it("renders no button when nothing is allowed (#713)", () => {
    const none = actions().map((action) => ({ ...action, allowed: false }));
    const { container } = render(<RecordOverflowMenu actions={none} label="More" />);
    expect(container.innerHTML).toBe("");
  });
});

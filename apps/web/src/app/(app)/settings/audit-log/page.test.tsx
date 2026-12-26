/** @vitest-environment happy-dom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type * as AuditLogApi from "@/lib/api/audit-log";

import AuditLogPage from "./page";

const readLog = vi.hoisted(() => vi.fn());
const ACTOR_ID = "aaaaaaaa-0000-4000-8000-000000000001";
const THIS_MONTH = (() => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
})();

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock("@/lib/api/audit-log", async (original) => ({
  ...(await original<typeof AuditLogApi>()),
  useAuditLog: readLog,
}));
vi.mock("@/lib/api/team", () => ({
  useMembers: () => ({ data: { data: [{ user_id: ACTOR_ID, display_name: "Sam" }] } }),
}));
vi.mock("@/lib/company/provider", () => ({ useCompanyId: () => "workspace" }));

function show(search: string, rows: { id: string; summary: string; occurred_at: string }[] = []) {
  readLog.mockReturnValue({ data: { pages: [{ data: rows }] } });
  window.history.replaceState(null, "", `/settings/audit-log${search}`);
  return render(<AuditLogPage />);
}

afterEach(() => {
  cleanup();
  readLog.mockReset();
  window.history.replaceState(null, "", "/");
});

const ROW = { id: "1", summary: "Sam invited Dana Lee", occurred_at: "2026-12-01T10:00:00Z" };

describe("the audit log page", () => {
  it("offers a filter and an export only once there is something to filter", () => {
    show("");
    expect(screen.queryByRole("button")).toBeNull();
    cleanup();

    show("", [ROW]);
    expect(screen.getByRole("button", { name: "More actions" })).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Filter" }));
    expect(screen.getAllByRole("combobox")).toHaveLength(3);
  });

  it("says how many filters are on, and has nothing to export when none match", () => {
    show("?kind=team");
    expect(screen.getByRole("button", { name: "Filter 1" })).toBeDefined();
    expect(screen.queryByRole("button", { name: "More actions" })).toBeNull();
  });

  it("shows the server's sentence and nothing raw", () => {
    show("", [
      { id: "1", summary: "Sam removed Dana Lee from the workspace", occurred_at: "2026-12-01T10:00:00Z" },
    ]);
    screen.getByText("Sam removed Dana Lee from the workspace");
    expect(screen.queryByText("Details")).toBeNull();
  });

  it("asks for everything until somebody narrows it", () => {
    show("");
    expect(readLog).toHaveBeenLastCalledWith({ actor: undefined, kind: undefined, lang: "en" });
    screen.getByText("No changes yet");
  });

  it("reads its filters from the URL and clears them together", () => {
    show(`?actor=${ACTOR_ID}&kind=team&when=${THIS_MONTH}&view=compact`);
    expect(readLog).toHaveBeenLastCalledWith(
      expect.objectContaining({
        actor: ACTOR_ID,
        kind: "team",
        since: expect.any(String),
        until: expect.any(String),
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(window.location.search).toBe("?view=compact");
  });

  it("ignores filters that make no sense in a copied URL", () => {
    show("?actor=unknown&kind=unknown&when=2019-01");
    expect(readLog).toHaveBeenLastCalledWith({ actor: undefined, kind: undefined, lang: "en" });
  });
});

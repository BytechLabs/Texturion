// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { WorkGate } from "./work-gate";

const at = vi.hoisted(() => ({ pathname: "/tasks/t1", role: "bookkeeper" }));
vi.mock("next/navigation", () => ({ usePathname: () => at.pathname }));
vi.mock("@/lib/company/provider", () => ({ useActiveCompany: () => ({ role: at.role }) }));

afterEach(cleanup);

function open(role: string, pathname: string) {
  Object.assign(at, { role, pathname });
  render(<WorkGate><p>The page</p></WorkGate>);
  return screen.queryByText("The page") !== null;
}

describe(WorkGate, () => {
  it.each(["/tasks/t1", "/contacts", "/calls/c1", "/inbox/c1", "/inbox/scheduled", "/lou"])(
    "says a bookkeeper has no access to %s, and gives a way on",
    (path) => {
      expect(open("bookkeeper", path)).toBe(false);
      expect(screen.getByRole("heading").textContent).toBe("You don't have access to this page");
      expect(screen.getByRole("link").getAttribute("href")).toBe("/settings");
    },
  );

  it.each(["/inbox", "/for-you"])("says nothing on %s, which sends them on to the bill", (path) => {
    expect(open("bookkeeper", path)).toBe(false);
    expect(screen.queryByRole("heading")).toBeNull();
  });

  it.each(["/settings", "/settings/billing", "/ownership", "/trash"])("leaves %s to answer for itself", (path) => {
    expect(open("bookkeeper", path)).toBe(true);
  });

  it.each(["owner", "admin", "member", "read_only"])("is out of the way of %s", (role) => {
    expect(open(role, "/tasks/t1")).toBe(true);
  });
});

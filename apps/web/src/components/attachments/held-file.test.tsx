// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/error";

import { HeldFile, isOnHold } from "./held-file";

const apiFetch = vi.hoisted(() => vi.fn());
const company = vi.hoisted(() => ({ role: "admin" }));
vi.mock("@/lib/api/client", () => ({ apiFetch }));
vi.mock("@/lib/company/provider", () => ({
  useCompanyId: () => "c1",
  useActiveCompany: () => ({ companyId: "c1", role: company.role }),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  company.role = "admin";
});

const open = () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <HeldFile id="f1" name="leak.jpg" />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "leak.jpg, On hold" }));
};

describe("a reported file", () => {
  it("is let go by an owner or admin", async () => {
    apiFetch.mockResolvedValue({ id: "f1", quarantined: false });
    open();
    fireEvent.click(screen.getByRole("button", { name: "Release file" }));
    await waitFor(() => expect(screen.queryByText("This file is on hold")).toBeNull());
    expect(apiFetch).toHaveBeenCalledWith("/v1/attachments/f1/release", { method: "POST", companyId: "c1", body: {} });
  });

  it("stays on hold, and says why, when releasing didn't work", async () => {
    apiFetch.mockRejectedValue(new ApiError("internal_error", "Try again in a moment.", 500));
    open();
    fireEvent.click(screen.getByRole("button", { name: "Release file" }));
    await waitFor(() => expect(screen.getByText("Try again in a moment.")).toBeDefined());
  });

  it("tells a member who can let it go", () => {
    company.role = "member";
    open();
    expect(screen.getByText(/An owner or admin can release it/)).toBeDefined();
    expect(screen.queryByRole("button", { name: "Release file" })).toBeNull();
  });

  it("is told apart from a file that didn't load", () => {
    expect(isOnHold({}, new ApiError("forbidden", "", 403))).toBe(true);
    expect(isOnHold({}, new ApiError("not_found", "", 404))).toBe(false);
    expect(isOnHold({ quarantined_at: "2026-07-31T00:00:00Z" }, null)).toBe(true);
  });
});

/** @vitest-environment happy-dom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { showBookingCorrection } from "./task-correction-toast";

const { apiFetch, toast } = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  toast: { error: vi.fn(), success: vi.fn(), custom: vi.fn(), dismiss: vi.fn() },
}));

vi.mock("@/lib/api/client", () => ({ apiFetch }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/lib/company/provider", () => ({ useCompanyId: () => "co-1" }));

afterEach(cleanup);

it("says once that the text about the new time couldn't be stopped, and stays", async () => {
  apiFetch.mockRejectedValue(new Error("Network lost"));
  showBookingCorrection({ id: "sm-1", body: "We now come at ten.", recipient: "Dana Rivera" });
  const draw = toast.custom.mock.calls[0][0] as (id: string) => ReactElement;
  render(<QueryClientProvider client={new QueryClient()}>{draw("sm-1")}</QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Don't send" }));
  await waitFor(() => expect(toast.error).toHaveBeenCalled());
  expect(toast.error).toHaveBeenCalledExactlyOnceWith("That scheduled text could not be updated. Try again.");
  expect(toast.dismiss).not.toHaveBeenCalled();
});

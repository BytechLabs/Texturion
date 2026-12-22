/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTranslate } from "@/i18n/translate";
import { LouPage } from "./lou-page";

const usage = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
vi.mock("@/lib/api/usage", () => ({ useUsage: () => usage.current }));

const t = makeTranslate("en");

afterEach(cleanup);

describe("Lou overview", () => {
  it("says it is loading", () => {
    usage.current = { isPending: true, isLoadingError: false };
    render(<LouPage />);
    expect(screen.queryByRole("status", { name: t("shell.loading") })).not.toBeNull();
  });

  it("offers Try again when the usage did not load", () => {
    const refetch = vi.fn();
    usage.current = { isPending: false, isLoadingError: true, refetch };
    render(<LouPage />);
    fireEvent.click(screen.getByRole("button", { name: t("common.retry") }));
    expect(refetch).toHaveBeenCalledOnce();
  });
});

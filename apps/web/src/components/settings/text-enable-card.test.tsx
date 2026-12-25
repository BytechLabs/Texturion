/**
 * @vitest-environment happy-dom
 *
 * #604 — withdrawing a landline order.
 *
 * Cancelling is a request to the carrier, not a local flag: one press must send one
 * withdrawal, and the reason an attempt failed must not still be on screen under the
 * next one.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useSyncExternalStore } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { TextEnablement } from "@/lib/api/types";
import { ApiError } from "@/lib/api/error";
import { TextEnableCard } from "./text-enable-card";

/** POST /v1/text-enablements/:id/cancel — the withdrawal, sent to the carrier. */
const cancelOrder = vi.fn();
/**
 * Whether that withdrawal is in flight. `disabled={cancel.isPending}` is the only
 * thing between a second press and a second withdrawal.
 */
let cancelPending = false;
const cancelWatchers = new Set<() => void>();
const subscribeCancel = (notify: () => void) => {
  cancelWatchers.add(notify);
  return () => {
    cancelWatchers.delete(notify);
  };
};
const readCancel = () => cancelPending;
function setCancelPending(next: boolean) {
  cancelPending = next;
  for (const notify of cancelWatchers) notify();
}

function useCancelTextEnablementStub() {
  return {
    isPending: useSyncExternalStore(subscribeCancel, readCancel, readCancel),
    mutate: cancelOrder,
  };
}

// Only the one mutation is replaced; the rest of the module — including the upload,
// resubmit and verification hooks this card also reaches for — stays real.
vi.mock("@/lib/api/text-enablement", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useCancelTextEnablement: useCancelTextEnablementStub,
}));

vi.mock("@/lib/company/provider", () => ({
  useCompanyId: () => "c-1",
  useActiveCompany: () => ({ companyId: "c-1", role: "owner" }),
}));

const IN_PROGRESS: TextEnablement = {
  id: "te-1",
  phone_e164: "+14155550142",
  country: "US",
  status: "in-progress",
  has_loa: true,
  has_bill: true,
  last_error: null,
  completed_at: null,
  cancelled_at: null,
  created_at: "2026-07-01T12:00:00Z",
};

beforeEach(() => {
  setCancelPending(false);
  cancelOrder.mockReset();
});

afterEach(cleanup);

describe("withdrawing a landline order", () => {
  /** Mount with an order that can still be withdrawn, and open the dialog. */
  function openCancel() {
    const view = render(
      <QueryClientProvider client={new QueryClient()}>
        <TextEnableCard order={IN_PROGRESS} />
      </QueryClientProvider>,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Stop adding texting" }),
    );
    return view;
  }

  /** The control that actually sends it. */
  const withdraw = () =>
    screen.getByRole<HTMLButtonElement>("button", {
      name: /^(Stop adding texting|Cancelling…)$/,
    });

  it("sends one withdrawal however many times it is pressed", () => {
    openCancel();

    fireEvent.click(withdraw());
    // What the real hook does the instant the request goes out, and what the stub
    // could never say before: the card is now mid-request. Inside `act` so the
    // re-render lands before the next press, exactly as it would in a browser —
    // outside it, React has not repainted yet and the button under the second
    // click is still the old one.
    act(() => {
      setCancelPending(true);
    });
    fireEvent.click(withdraw());
    fireEvent.click(withdraw());

    expect(
      cancelOrder,
      "a second withdrawal went to the carrier for an order already being withdrawn",
    ).toHaveBeenCalledOnce();
    // And it says which of the two states it is in, rather than looking pressable.
    expect(withdraw().textContent).toBe("Cancelling…");
  });

  it("does not leave the last failure standing under the next attempt", () => {
    cancelOrder.mockImplementation(
      (
        _input: undefined,
        handlers?: { onError?: (error: unknown) => void },
      ) => {
        // Only the first attempt fails, and the second is left in flight — the
        // stretch during which a stale reason would be read as this attempt's.
        if (cancelOrder.mock.calls.length === 1) {
          handlers?.onError?.(
            new ApiError(
              "conflict",
              "The carrier already closed this order.",
              409,
            ),
          );
        }
      },
    );
    openCancel();

    fireEvent.click(withdraw());
    expect(screen.getByRole("alert").textContent).toBe(
      "The carrier already closed this order.",
    );

    fireEvent.click(withdraw());

    expect(cancelOrder).toHaveBeenCalledTimes(2);
    expect(
      screen.queryByRole("alert"),
      "the previous attempt's reason is still on screen under a retry that is in flight",
    ).toBeNull();
  });
});

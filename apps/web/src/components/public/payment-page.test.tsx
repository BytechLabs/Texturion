// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";

import { PaymentPage } from "./payment-page";

afterEach(cleanup);

const paid = { businessName: "Harbour Plumbing", amount: "$250", description: "Deposit", locale: "en" };

it("says the money arrived, and nothing about an email nobody sent", () => {
  render(<PaymentPage {...paid} state="paid" />);
  expect(screen.getByRole("heading").textContent).toBe("This has been paid");
  expect(screen.getByText("Harbour Plumbing has received $250. Nothing else is needed.")).toBeDefined();
});

it("says what was refunded", () => {
  render(<PaymentPage {...paid} state="refunded" refunded="$250" refundedInFull />);
  expect(screen.getByRole("heading").textContent).toBe("This was refunded");
  expect(screen.getByText(/sent \$250 back to your card/)).toBeDefined();
  cleanup();

  render(<PaymentPage {...paid} state="refunded" refunded="$100" />);
  expect(screen.getByRole("heading").textContent).toBe("Part of this was refunded");
  expect(screen.getByText(/sent \$100 of your \$250 back/)).toBeDefined();
});

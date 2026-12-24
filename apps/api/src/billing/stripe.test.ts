import { describe, expect, it, vi } from "vitest";

import { retrieveSubscription } from "./stripe";
import type { Stripe } from "./stripe";

describe("reading a subscription", () => {
  it("asks for the discounts themselves, which Stripe otherwise returns as ids", async () => {
    const retrieve = vi.fn(async () => ({ id: "sub_1" }));
    const stripe = { subscriptions: { retrieve } } as unknown as Stripe;
    await retrieveSubscription(stripe, "sub_1");
    expect(retrieve).toHaveBeenCalledWith("sub_1", { expand: ["items.data.discounts"] });
  });
});

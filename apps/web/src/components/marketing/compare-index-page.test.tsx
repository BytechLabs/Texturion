import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { CompareIndexPageBody } from "./compare-index-page";

const business = vi.hoisted(() => ({ address: null as string | null }));

vi.mock("@/lib/marketing/business", async (original) => ({
  ...(await original<object>()),
  get MAILING_ADDRESS() {
    return business.address;
  },
}));

const page = () => renderToStaticMarkup(<CompareIndexPageBody />);

describe("the offer to email the table", () => {
  beforeEach(() => {
    business.address = null;
  });

  it("isn't made while the email can't be sent", () => {
    expect(page()).not.toContain("comparison-email");
  });

  it("is made once there is a mailing address to put in it", () => {
    business.address = "1 Sample Street, Toronto";
    expect(page()).toContain('id="comparison-email"');
  });
});

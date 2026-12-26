/** @vitest-environment happy-dom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MfaChallenge } from "./mfa-challenge";

afterEach(cleanup);

describe(MfaChallenge, () => {
  it("leaves the box for a code empty, with a name", () => {
    render(<MfaChallenge onVerified={vi.fn()} />);
    const digits = screen.getByLabelText<HTMLInputElement>("Six-digit code");
    expect([digits.value, digits.placeholder]).toEqual(["", ""]);

    fireEvent.click(screen.getByRole("button", { name: "I don't have my authenticator" }));
    const recovery = screen.getByLabelText<HTMLInputElement>("Recovery code");
    expect([recovery.value, recovery.placeholder]).toEqual(["", ""]);
  });
});

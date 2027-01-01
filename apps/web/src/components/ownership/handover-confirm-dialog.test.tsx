/**
 * @vitest-environment happy-dom
 *
 * #537/#581/#7 — the one dialog every confirmable act collects its six digits in.
 *
 * It had no test at all, on any of the three clients, which is how it kept a comment
 * saying it cleared refused digits while it only ever cleared them on a change of KIND —
 * a thing that cannot happen inside one prompt. Six web surfaces mount this component,
 * so what it does with a refusal is what all six do.
 *
 * These are about the MECHANICS of the field, not the copy: the wording lives in
 * `packages/shared` and is asserted there, against all three clients at once.
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  HANDOVER_CONFIRM_FIELD,
  HANDOVER_CONFIRM_REJECTED,
  HANDOVER_CONFIRM_RESEND,
  HANDOVER_CONFIRM_SUBMIT,
} from "@loonext/shared";

import { sayEnglish } from "@/i18n/translate";
import type { ActionConfirmation } from "@/lib/hooks/use-action-confirmation";
import { HandoverConfirmDialog } from "./handover-confirm-dialog";

const secondFactors = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/second-factor", () => ({ secondFactors }));

beforeEach(() => {
  secondFactors.mockReset().mockResolvedValue({ code: "app" });
});
afterEach(cleanup);

const shown = (gate: ActionConfirmation, pending = false) => (
  <HandoverConfirmDialog gate={gate} pending={pending} />
);

async function open(kind: ActionConfirmation["kind"] = "reprove") {
  const gate: ActionConfirmation = {
    kind,
    rejected: false,
    requesting: false,
    demanded: vi.fn(),
    handleConfirm: vi.fn(),
    handlePasskey: vi.fn(),
    handleResend: vi.fn(),
    handleDismiss: vi.fn(),
  };
  const { rerender } = render(shown(gate));
  await act(async () => {});
  return { gate, rerender };
}

const field = () => screen.getByLabelText<HTMLInputElement>(sayEnglish(HANDOVER_CONFIRM_FIELD));
/**
 * Radix renders the real attribute, and this project has no jest-dom matchers.
 *
 * The name comes from the shared constant rather than a retyped "Confirm":
 * `getByRole` matches the accessible name exactly, so a hand-written copy here
 * turns any rewording of the button into a red suite with nothing behind it.
 */
const confirmButton = () =>
  screen.getByRole<HTMLButtonElement>("button", {
    name: sayEnglish(HANDOVER_CONFIRM_SUBMIT),
  });

describe("answering the demand", () => {
  it("keeps Confirm quiet until there is something worth sending", async () => {
    await open();
    expect(confirmButton().disabled).toBe(true);
    fireEvent.change(field(), { target: { value: "12345" } });
    expect(confirmButton().disabled).toBe(true);
    fireEvent.change(field(), { target: { value: "123456" } });
    expect(confirmButton().disabled).toBe(false);
  });

  it("accepts a code pasted with the whitespace an email carries", async () => {
    // Nobody should have to tidy up a copy-paste to confirm a handover, and the
    // whitespace is stripped before the digits go anywhere — on every path, which was
    // not true when only one branch of the hook trimmed.
    const { gate } = await open();
    fireEvent.change(field(), { target: { value: "  123456 " } });
    expect(confirmButton().disabled).toBe(false);
    fireEvent.click(confirmButton());
    expect(gate.handleConfirm).toHaveBeenCalledWith("  123456 ");
  });

  it("submits on Enter, and not while a submit is already in flight", async () => {
    const { gate, rerender } = await open();
    fireEvent.change(field(), { target: { value: "123456" } });
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(gate.handleConfirm).toHaveBeenCalledOnce();

    rerender(shown(gate, true));
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(gate.handleConfirm).toHaveBeenCalledOnce();
  });
});

describe("with a passkey", () => {
  const useIt = () => screen.getByRole("button", { name: "Use my passkey" });

  it("asks for that, and for nothing to type", async () => {
    secondFactors.mockResolvedValue({ passkey: "key" });
    const { gate, rerender } = await open();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Use a code instead" })).toBeNull();
    fireEvent.click(useIt());
    expect(gate.handlePasskey).toHaveBeenCalledWith("key");

    rerender(shown({ ...gate, rejected: true }));
    expect(screen.getByRole("status").textContent).toBe("We couldn't confirm it's you. Try again.");
  });

  it("lets somebody who has both type the code", async () => {
    secondFactors.mockResolvedValue({ passkey: "key", code: "app" });
    const { gate, rerender } = await open();
    rerender(shown({ ...gate, rejected: true }));
    fireEvent.click(screen.getByRole("button", { name: "Use a code instead" }));
    expect(field()).toBeInstanceOf(Element);
    // No code was refused yet.
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Use my passkey" }));
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("is no way around the code we emailed", async () => {
    secondFactors.mockResolvedValue({ passkey: "key" });
    await open("email");
    expect(field()).toBeInstanceOf(Element);
    expect(secondFactors).not.toHaveBeenCalled();
  });

  it("says so when we couldn't find out, and looks again", async () => {
    secondFactors.mockRejectedValueOnce(new Error("offline"));
    await open();
    expect(screen.queryByRole("textbox")).toBeNull();
    secondFactors.mockResolvedValue({ passkey: "key" });
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await expect(screen.findByRole("button", { name: "Use my passkey" })).resolves.toBeInstanceOf(Element);
  });

  it("says so when this browser can't use it", async () => {
    secondFactors.mockResolvedValue({ passkeyElsewhere: true });
    await open();
    expect(screen.getByText(/This browser can't use your passkey/)).toBeInstanceOf(Element);
    expect(screen.queryByRole("textbox")).toBeNull();
  });
});

describe("when the code came back refused", () => {
  it("says so, and empties the field so the next code is a new one", async () => {
    /**
     * THE CASE THE OLD COMMENT CLAIMED AND THE OLD CODE MISSED.
     *
     * Clearing was keyed on the KIND, and a refusal does not change the kind — so the
     * rejected digits stayed in the box with Confirm still lit. An authenticator code
     * has rotated by then, so pressing it again could only fail; on the emailed path it
     * also spent another of the five attempts saying so.
     */
    const { gate, rerender } = await open();
    fireEvent.change(field(), { target: { value: "111111" } });
    expect(field().value).toBe("111111");

    rerender(shown({ ...gate, rejected: true }));

    expect(screen.getByText(sayEnglish(HANDOVER_CONFIRM_REJECTED))).toBeInstanceOf(Element);
    expect(field().value).toBe("");
    expect(confirmButton().disabled).toBe(true);

    // The next code isn't wrong yet.
    fireEvent.change(field(), { target: { value: "2" } });
    expect(screen.queryByText(sayEnglish(HANDOVER_CONFIRM_REJECTED))).toBeNull();
  });

  it("empties the field after a second refusal too", async () => {
    const { gate, rerender } = await open();
    const answered = (pending: boolean) => rerender(shown({ ...gate, rejected: true }, pending));
    answered(false);
    fireEvent.change(field(), { target: { value: "222222" } });
    answered(true);
    expect(field().value).toBe("222222");
    answered(false);
    expect(field().value).toBe("");
  });
});

describe("what can be resent", () => {
  it("offers to send another one only for the code we emailed", async () => {
    // There is nothing to resend to somebody whose app generates the codes, and the
    // button would imply we could send them one. Same for the stale-factor demand,
    // which reads identically on screen and is answered the same way.
    await open("email");
    expect(screen.getByRole("button", { name: sayEnglish(HANDOVER_CONFIRM_RESEND) })).toBeInstanceOf(Element);
    cleanup();

    for (const kind of ["authenticator", "reprove"] as const) {
      await open(kind);
      expect(
        screen.queryByRole("button", { name: sayEnglish(HANDOVER_CONFIRM_RESEND) }),
        kind,
      ).toBeNull();
      cleanup();
    }
  });
});

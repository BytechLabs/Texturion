/**
 * @vitest-environment happy-dom
 *
 * #594 — releasing a landline that only texts through Loonext.
 *
 * It ends texting on that line for good: the row is DELETEd, the plan slot frees,
 * and adding texting again means a fresh multi-day carrier review. The server
 * therefore refuses it without proof of who is asking, and most of what follows is
 * about what the card does with that refusal.
 *
 * `HANDOVER_CONFIRM_WHERE.reprove` is word for word the authenticator sentence, so
 * nothing on screen tells the two paths apart. The only observable difference is
 * where the six digits go, and that is what these tests read.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { useSyncExternalStore } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PhoneNumberSummary } from "@/lib/api/types";
import {
  HANDOVER_CONFIRM_FIELD,
  HANDOVER_CONFIRM_REJECTED,
  HANDOVER_CONFIRM_RESEND,
  HANDOVER_CONFIRM_SUBMIT,
  HANDOVER_CONFIRM_SUBMITTING,
} from "@loonext/shared";
import { sayEnglish } from "@/i18n/translate";
import { ApiError } from "@/lib/api/error";
import { NumberRow } from "./number-row";

const COMPANY = "c-1";

/** DELETE /v1/numbers/:id — the one irreversible act this card offers. */
const mutate = vi.fn();
/** "Email me a code" — the only thing the gate asks our API for up front. */
const requestCode = vi.fn();
/**
 * `useReleaseNumber().isPending`, driven per test.
 *
 * Pinned `false` everywhere except one: the mocked hook cannot flip it for itself,
 * and `false` is the truth at every assertion below — the DELETE has settled by
 * then. The state that is NOT reachable that way is the one the prompt sits in for
 * as long as the DELETE takes, which is where a second Confirm would land.
 */
let releasePending = false;
// Only the mutation hooks are replaced: a stub of the gate itself would be a second
// copy of the rule under test.
vi.mock("@/lib/api/numbers", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useReleaseNumber: () => ({ isPending: releasePending, mutate }),
}));

vi.mock("@/components/settings/number-access-dialog", () => ({
  NumberAccessDialog: () => null,
}));
vi.mock("@/components/settings/number-identity-dialog", () => ({
  NumberIdentityDialog: () => null,
}));
vi.mock("@/components/settings/number-hours-dialog", () => ({
  NumberHoursDialog: () => null,
}));

/**
 * Whether the gate is off emailing a code, as a value the card can be made to
 * re-read.
 *
 * The prompt's `pending` is `release.isPending || gate.requesting`, and only the
 * first half was ever reachable — so the second could be deleted and nothing here
 * would notice. It is not decoration: `confirm()` on the EMAIL path retries
 * synchronously, with none of the in-flight guarding the `reprove` path gets from
 * the hook's own ref, so this prop is the only thing standing between "Send it
 * again" and a second DELETE. React Query re-renders when the flag flips; so does
 * this.
 */
let codePending = false;
const codeWatchers = new Set<() => void>();
const subscribeCode = (notify: () => void) => {
  codeWatchers.add(notify);
  return () => {
    codeWatchers.delete(notify);
  };
};
const readCode = () => codePending;
function setCodePending(next: boolean) {
  codePending = next;
  for (const notify of codeWatchers) notify();
}

/** A hook rather than an object literal, so `isPending` can change mid-test. */
function useRequestHandoverCodeStub() {
  return {
    isPending: useSyncExternalStore(subscribeCode, readCode, readCode),
    mutate: requestCode,
  };
}

vi.mock("@/lib/api/ownership", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useRequestHandoverCode: useRequestHandoverCodeStub,
}));

/**
 * The browser Supabase client, narrowed to the two MFA calls the `reprove` path
 * makes. Both verified against `@supabase/auth-js`: `listFactors()` resolves
 * `{ data: { totp, … }, error }` with only VERIFIED factors in `totp`, and
 * `challengeAndVerify({ factorId, code })` resolves `{ data, error }` after it has
 * already saved the refreshed session.
 */
const listFactors = vi.fn();
const challengeAndVerify = vi.fn();
vi.mock("@/lib/supabase/browser", () => ({
  getSupabaseBrowser: () => ({
    auth: { mfa: { listFactors, challengeAndVerify } },
  }),
  // Needed because the real API modules are loaded for everything that is not a
  // mutation hook, and their fetch client reads the token from here. No request is
  // made in this suite.
  getAccessToken: async () => "token",
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/lib/company/provider", () => ({
  useCompanyId: () => COMPANY,
  useActiveCompany: () => ({ companyId: COMPANY, role: "owner" }),
}));

const FACTOR = "totp-factor-id";

/** A landline whose texting is live. */
const HOSTED = {
  id: "n-hosted",
  status: "active",
  country: "US",
  number_e164: "+14155550142",
  requested_area_code: null,
  created_at: "2026-07-20T12:00:00Z",
  source: "hosted",
} as unknown as PhoneNumberSummary;

let client: QueryClient;

function tree() {
  return (
    <QueryClientProvider client={client}>
      <NumberRow number={HOSTED} subscriptionActive offersOwnSettings={false} />
    </QueryClientProvider>
  );
}

/**
 * Refuse the first attempt the way the server does, then let the retry through.
 *
 * The retry is the interesting call: what it carries is the difference between a
 * number that is released and a dialog that can never be satisfied.
 */
function refuseOnce(errorCode: string) {
  let refused = false;
  mutate.mockImplementation((_input: unknown, handlers?: {
    onSuccess?: (data: unknown) => void;
    onError?: (error: unknown) => void;
  }) => {
    if (!refused) {
      refused = true;
      handlers?.onError?.(new ApiError(errorCode as never, "nope", 403));
      return;
    }
    handlers?.onSuccess?.(HOSTED);
  });
}

/**
 * Refuse the first attempt and leave every later one in flight.
 *
 * For the refused-code test, whose second refusal has to arrive through the handler
 * the component passed rather than through a fresh read of the hook.
 */
function refuseThenHold(errorCode: string) {
  let refused = false;
  mutate.mockImplementation((_input: unknown, handlers?: {
    onError?: (error: unknown) => void;
  }) => {
    if (!refused) {
      refused = true;
      handlers?.onError?.(new ApiError(errorCode as never, "nope", 403));
    }
  });
}

/**
 * The input the release was retried with.
 *
 * Throws rather than returning `{}`, in both directions. Reading `calls[1]?.[0]`
 * alone made "the retry carried no code" and "there was no retry" the same green,
 * and made a THIRD call invisible — and a second retry here is a second DELETE
 * against a number that is already gone.
 */
function retriedWith(): { numberId?: string; code?: string } {
  if (mutate.mock.calls.length < 2) {
    throw new Error(
      "the release was never retried: mutate was called " +
        `${mutate.mock.calls.length} time(s), so there is no retry to inspect`,
    );
  }
  if (mutate.mock.calls.length > 2) {
    throw new Error(
      `the release was retried ${mutate.mock.calls.length - 1} times, not once: ` +
        "one answered prompt must produce one attempt",
    );
  }
  return mutate.mock.calls[1][0] as { numberId?: string; code?: string };
}

/** The one control that ends texting for good, inside the release dialog. */
const removeTexting = () =>
  screen.getByRole<HTMLButtonElement>("button", { name: "Remove texting" });

/** The box the number is typed into. */
const confirmBox = () =>
  screen.getByLabelText<HTMLInputElement>(/to confirm/);

/** Press the number, then Release. */
function pressRelease() {
  fireEvent.click(screen.getByRole("button", { name: /555-0142/ }));
  fireEvent.click(screen.getByRole("button", { name: "Release" }));
}

/** Mount the row, open the release dialog, and stop there. */
function openTheDialog() {
  const view = render(tree());
  pressRelease();
  return view;
}

/**
 * Mount the card, answer the type-to-confirm, and press the one destructive control
 * — i.e. get as far as whatever the server says next.
 *
 * The digits typed here are friction against a slip, not against the wrong person:
 * they say WHICH number, and it is the gate below that asks WHO. That the box
 * actually compares them is the last describe's business — this helper takes the
 * happy answer for granted so the tests either side of it are about the server.
 */
function pressRemoveTexting() {
  const view = openTheDialog();
  fireEvent.change(confirmBox(), { target: { value: "4155550142" } });
  fireEvent.click(removeTexting());
  return view;
}

/** Type six digits into the confirmation dialog and press Confirm. */
async function answer(digits: string) {
  fireEvent.change(await screen.findByLabelText(sayEnglish(HANDOVER_CONFIRM_FIELD)), {
    target: { value: digits },
  });
  // Awaited: the `reprove` path talks to Supabase before it retries, and the
  // assertions are all about what happens after that answer comes back.
  await act(async () => {
    fireEvent.click(
      screen.getByRole("button", { name: sayEnglish(HANDOVER_CONFIRM_SUBMIT) }),
    );
  });
}

beforeEach(() => {
  releasePending = false;
  setCodePending(false);
  mutate.mockReset();
  requestCode.mockReset();
  listFactors
    .mockReset()
    .mockResolvedValue({ data: { totp: [{ id: FACTOR }] }, error: null });
  challengeAndVerify.mockReset().mockResolvedValue({ data: {}, error: null });
  client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
});

afterEach(() => {
  cleanup();
  // A leftover Radix portal can make an absent control appear present.
  document.body.innerHTML = "";
});

describe("releasing a text-enabled number, when the server asks who is doing this", () => {
  it("spends a stale-proof code on Supabase and retries with NO code", async () => {
    // THE ASSERTION THIS FILE EXISTS FOR. `mfa_reprove_required` is not a secret the
    // server is waiting to be told — it is reading how long ago this session proved a
    // factor. So the digits are proved against SUPABASE here, which refreshes the
    // session, and the release is retried carrying nothing.
    refuseOnce("mfa_reprove_required");
    pressRemoveTexting();

    await answer("123456");

    expect(challengeAndVerify).toHaveBeenCalledWith({
      factorId: FACTOR,
      code: "123456",
    });
    // And the retry carries no code. `code: "123456"` here is the infinite loop:
    // nothing about the session would have changed, so the identical refusal comes
    // back to every correct code, forever.
    expect(retriedWith().code).toBeUndefined();
    // Still the same number the owner typed the digits of, not whatever the card
    // might be showing by now.
    expect(retriedWith().numberId).toBe("n-hosted");
    // Nothing was emailed either: their app makes the codes.
    expect(requestCode).not.toHaveBeenCalled();
    // And the prompt is put away. It is a sibling of the release dialog, so nothing
    // closes it on its own.
    expect(
      screen.queryByLabelText(sayEnglish(HANDOVER_CONFIRM_FIELD)),
      "the code prompt is still stacked over a number that is already released, with Cancel the only way out",
    ).toBeNull();
  });

  it("posts an emailed code to OUR API, and asks for one on open", async () => {
    refuseOnce("confirmation_code_required");
    pressRemoveTexting();

    // A dialog whose only working control is "Send a new code" has wasted a trip.
    expect(requestCode).toHaveBeenCalledWith("release_number");
    await answer("123456");

    expect(retriedWith().code).toBe("123456");
    expect(retriedWith().numberId).toBe("n-hosted");
    // The other destination is untouched — our server checks the code it emailed.
    expect(challengeAndVerify).not.toHaveBeenCalled();
    expect(
      screen.queryByLabelText(sayEnglish(HANDOVER_CONFIRM_FIELD)),
      "the code prompt is still stacked over a number that is already released, with Cancel the only way out",
    ).toBeNull();
  });

  it("will not let Confirm land while a fresh code is still being emailed", async () => {
    // The email path retries the moment Confirm is pressed — no await, so none of
    // the in-flight guarding the `reprove` path gets from the hook applies. The
    // prompt's `pending` is the whole of it, and half that expression was
    // unreachable from here: `gate.requesting` could be dropped and every test
    // stayed green.
    //
    // The sequence is ordinary. The code has not arrived, so the owner presses
    // "Send a new code" — and then, while that request is still out, presses Confirm
    // on digits from the older email. Without the guard that fires a DELETE at the
    // number a second time.
    refuseOnce("confirmation_code_required");
    pressRemoveTexting();

    setCodePending(true);
    fireEvent.click(
      screen.getByRole("button", { name: sayEnglish(HANDOVER_CONFIRM_RESEND) }),
    );
    fireEvent.change(screen.getByLabelText(sayEnglish(HANDOVER_CONFIRM_FIELD)), {
      target: { value: "123456" },
    });

    // Found by either label deliberately. Looking it up by the busy one would make
    // this test fail on the wording before it ever pressed anything, and the thing
    // worth failing on is the DELETE.
    const submit = screen.getByRole("button", {
      name: new RegExp(`^(${sayEnglish(HANDOVER_CONFIRM_SUBMIT)}|${sayEnglish(HANDOVER_CONFIRM_SUBMITTING)})$`),
    });
    await act(async () => {
      fireEvent.click(submit);
    });

    expect(
      mutate,
      "a second DELETE went out at a number whose release was already asked for",
    ).toHaveBeenCalledOnce();
    // And it said so, rather than sitting there looking pressable.
    expect(submit.textContent).toBe(sayEnglish(HANDOVER_CONFIRM_SUBMITTING));
  });

  it("says a refused code was refused, once, and does not mint a second one", async () => {
    // The defect that lived for months. `demanded` runs from an `onError` written in
    // ONE render, and it decides "first attempt or refused code" from a value that
    // closure captured before the prompt existed. Judged wrong, a refused code
    // reported nothing at all — and on this path it also emailed a NEW code, which
    // invalidated the one the person was reading off their screen.
    //
    // So the second refusal is delivered through the handler the component itself
    // passed on the retry. Reading the hook again between attempts is precisely what
    // hides the bug.
    refuseThenHold("confirmation_code_required");
    pressRemoveTexting();
    await answer("123456");

    const retryHandlers = mutate.mock.calls[1]?.[1] as {
      onError?: (error: unknown) => void;
    };
    await act(async () => {
      retryHandlers.onError?.(
        new ApiError("confirmation_code_required", "nope", 403),
      );
    });

    // The prompt is still standing, so there is somewhere to type the next code.
    expect(screen.queryByLabelText(sayEnglish(HANDOVER_CONFIRM_FIELD))).not.toBeNull();
    // And it says what happened — exactly once.
    expect(screen.getAllByText(sayEnglish(HANDOVER_CONFIRM_REJECTED))).toHaveLength(1);
    // The code in their inbox is still the one that works. A second mint behind
    // somebody still reading the first is how a correct code becomes a wrong one.
    expect(requestCode).toHaveBeenCalledOnce();
  });

  it("takes no second answer while the release it already fired is in flight", async () => {
    // The state every other test here skips past: the code has been sent and
    // the DELETE has not come back. `release.isPending` is the only thing holding the
    // prompt shut for that stretch — the hook's own `confirm` guard covers the
    // Supabase branch only, so on the emailed path a second press simply fires a
    // second DELETE and spends the code answering it.
    refuseThenHold("confirmation_code_required");
    const view = pressRemoveTexting();
    await answer("123456");

    releasePending = true;
    view.rerender(tree());

    const submit = screen.getByRole("button", { name: /Confirm/ });
    expect(
      (submit as HTMLButtonElement).disabled,
      "the prompt takes a second answer while its first DELETE is still in flight, firing a second release and burning the emailed code",
    ).toBe(true);
  });

  it("still reports a refusal no code could fix", () => {
    // A number already released, or a caller the server does not accept as the owner.
    // A code prompt in front of either hides the real reason behind digits that could
    // not have helped.
    mutate.mockImplementation((_input: unknown, handlers?: {
      onError?: (error: unknown) => void;
    }) => {
      handlers?.onError?.(new ApiError("conflict", "Already released", 409));
    });
    pressRemoveTexting();

    expect(screen.queryByLabelText(sayEnglish(HANDOVER_CONFIRM_FIELD))).toBeNull();
    // This card reports its failures inline, in the dialog the owner is looking at,
    // rather than through a toast.
    expect(screen.getByRole("alert").textContent).toBe("Already released");
    // And it stops there. A refusal the caller cannot answer must not be retried
    // behind their back: the second DELETE gets the same 409, and on a race it is
    // the attempt that releases somebody else's number.
    expect(
      mutate,
      "the card retried a refusal nobody answered — a second DELETE fired without a press",
    ).toHaveBeenCalledOnce();
    // Nothing was emailed either. A code minted for a failure no code can fix trains
    // the owner to expect one, and spends a mint doing it.
    expect(
      requestCode,
      "a code was emailed for a refusal no code could have fixed",
    ).not.toHaveBeenCalled();
  });

  it("puts the release dialog away too, so a second press can't fire a second DELETE", () => {
    // The gate never opens here — the server took the first attempt. What is left
    // over is the OTHER dialog, the one with the number typed into it, and only
    // `close(false)` shuts it. That same call is what clears `typed`, and `typed` is
    // what `matches` is computed from, so a success that forgets it leaves the
    // destructive button LIT over a hosted row that no longer exists. This is the
    // double-fire that was just fixed on close-workspace-card.tsx, on the surface
    // where the second press is a second DELETE against a released number.
    mutate.mockImplementation((_input: unknown, handlers?: {
      onSuccess?: (data: unknown) => void;
    }) => {
      handlers?.onSuccess?.(HOSTED);
    });
    pressRemoveTexting();

    const stillStanding = screen.queryByRole("button", {
      name: "Remove texting",
    });
    // Pressed rather than merely counted, so the assertion below is the real
    // consequence and not a proxy for it.
    if (stillStanding) fireEvent.click(stillStanding);
    expect(
      mutate,
      "the release dialog was left standing with `typed` intact, so a second press fired a second DELETE at a number that is already gone",
    ).toHaveBeenCalledOnce();
    expect(stillStanding).toBeNull();
  });

  it("puts the code prompt away when the retry fails for some other reason", () => {
    // The fallback branch no test above reaches with the prompt OPEN. Every other
    // failure here fails on the FIRST attempt, before a gate exists, so `gate.dismiss()`
    // in the fallback is a no-op in all of them and could be deleted unnoticed.
    //
    // The real sequence: the server asks for the emailed code, the owner types it, and
    // the retry comes back a conflict — somebody released the row in between. Without
    // the dismiss, the prompt stays stacked over an action that has already failed,
    // asking for digits that cannot fix a conflict, with the reason underneath it.
    let attempts = 0;
    mutate.mockImplementation((_input: unknown, handlers?: {
      onError?: (error: unknown) => void;
    }) => {
      attempts += 1;
      handlers?.onError?.(
        attempts === 1
          ? new ApiError("confirmation_code_required", "nope", 403)
          : new ApiError("conflict", "Already released", 409),
      );
    });
    pressRemoveTexting();
    // The gate really did open, so the absence asserted below is the dismiss rather
    // than a prompt that was never there.
    expect(screen.queryByLabelText(sayEnglish(HANDOVER_CONFIRM_FIELD))).not.toBeNull();

    fireEvent.change(screen.getByLabelText(sayEnglish(HANDOVER_CONFIRM_FIELD)), {
      target: { value: "123456" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: sayEnglish(HANDOVER_CONFIRM_SUBMIT) }),
    );

    expect(
      screen.queryByLabelText(sayEnglish(HANDOVER_CONFIRM_FIELD)),
      "the code prompt is still up over an action that already reported an error — the only way out of it is Cancel, and the reason is behind it",
    ).toBeNull();
    // And the reason is readable, in the dialog underneath.
    expect(screen.getByRole("alert").textContent).toBe("Already released");
  });
});

describe("the box that asks WHICH number", () => {
  // The gate asks WHO is doing this; the digits ask WHICH number they meant.
  // Settings → Numbers lists a card per number, each with an identically worded
  // destructive button.
  it("stays dead until this number's own digits are typed", () => {
    openTheDialog();

    expect(
      removeTexting().disabled,
      "an empty confirmation box releases the number — the dialog is one press deep, not two",
    ).toBe(true);

    // One digit off, then PRESSED — "disabled" is the mechanism and this is the
    // consequence, and it is the consequence that matters on a screen full of
    // identically worded buttons.
    fireEvent.change(screen.getByLabelText(/to confirm/), {
      target: { value: "4155550143" },
    });
    fireEvent.click(removeTexting());
    expect(
      mutate,
      "a DELETE fired for digits that are not this number's — the slip this box exists to catch ends texting on the wrong landline",
    ).not.toHaveBeenCalled();
  });

  it("accepts the number as the label writes it", () => {
    // The other half of the same rule: a box that only accepts a bare ten digits
    // rejects the string it is telling people to copy. `formatPhone` renders
    // "(415) 555-0142" on the label and in the placeholder, so punctuation is not
    // part of the answer — and neither is a leading country code.
    openTheDialog();

    fireEvent.change(screen.getByLabelText(/to confirm/), {
      target: { value: "(415) 555-0142" },
    });
    expect(
      removeTexting().disabled,
      "the box refuses the exact string on its own label and in its own placeholder — copy it and nothing happens",
    ).toBe(false);

    fireEvent.change(screen.getByLabelText(/to confirm/), {
      target: { value: "14155550142" },
    });
    expect(
      removeTexting().disabled,
      "the box refuses the number typed with its country code, which is how the E.164 it is compared against reads",
    ).toBe(false);
  });
});

describe("what keeps the release two presses deep", () => {
  it("won't take a second press while the DELETE it fired is in flight", () => {
    // `mutate` answers nothing, so the release stays in flight exactly as it does
    // between the request and the response — the stretch every other test here
    // skips past. The dialog is still standing over it with the digits typed and
    // `matches` still true, so `release.isPending` is the only thing between the
    // owner and a second DELETE at a number whose release is already running.
    // This is the double-fire just fixed on close-workspace-card.tsx.
    const view = pressRemoveTexting();
    expect(mutate).toHaveBeenCalledOnce();

    releasePending = true;
    view.rerender(tree());

    // Found by the in-flight label, and PRESSED — "disabled" is the mechanism and
    // the second DELETE is the consequence, and it is the consequence that is
    // irreversible.
    const inFlight = screen.getByRole<HTMLButtonElement>("button", {
      name: "Releasing…",
    });
    fireEvent.click(inFlight);

    expect(
      mutate,
      "a second press fired a second DELETE at a number whose release was already in flight",
    ).toHaveBeenCalledOnce();
    expect(inFlight.disabled).toBe(true);
  });

  it("comes back empty after Keep texting, digits and failure both", () => {
    // The exit nothing above takes. Cancelling has to run `close(false)` rather
    // than `setOpen(false)`, because `close(false)` is the only thing that clears
    // `typed` — and `typed` is what `matches` is computed from. Leave either half
    // out and reopening the dialog finds the number still in the box and the
    // destructive button ALREADY LIT: the confirmation is one press deep instead
    // of two, which is the entire friction the control exists for.
    mutate.mockImplementation((_input: unknown, handlers?: {
      onError?: (error: unknown) => void;
    }) => {
      handlers?.onError?.(
        new ApiError("conflict", "Already released", 409),
      );
    });
    pressRemoveTexting();
    // Both things that must not survive the exit are really here first, so the
    // absences asserted after the reopen are the clear rather than a state that
    // was never reached.
    expect(confirmBox().value).toBe("4155550142");
    expect(screen.getByRole("alert").textContent).toBe("Already released");

    fireEvent.click(screen.getByRole("button", { name: "Keep texting" }));
    pressRelease();

    expect(
      confirmBox().value,
      "the number is still typed into a reopened dialog, so the destructive button is lit on open and the release is one press deep",
    ).toBe("");
    expect(removeTexting().disabled).toBe(true);
    expect(
      screen.queryByRole("alert"),
      "a failure from the previous attempt is still on screen under a dialog that has not been submitted",
    ).toBeNull();
  });

  it("clears the last failure when the retry goes out", () => {
    // The dialog stays open on a failure, with the digits intact, so pressing
    // again is the ordinary way to retry. The old reason has to go with the new
    // attempt: left up, "Already released" sits under a release that is at that
    // moment in flight and may well succeed.
    let attempts = 0;
    mutate.mockImplementation((_input: unknown, handlers?: {
      onError?: (error: unknown) => void;
    }) => {
      attempts += 1;
      if (attempts === 1) {
        handlers?.onError?.(
          new ApiError("conflict", "Already released", 409),
        );
      }
      // The retry is left in flight — the stretch the stale reason would be read in.
    });
    pressRemoveTexting();
    expect(screen.getByRole("alert").textContent).toBe("Already released");

    fireEvent.click(removeTexting());

    expect(mutate).toHaveBeenCalledTimes(2);
    expect(
      screen.queryByRole("alert"),
      "the previous attempt's reason is still on screen underneath a retry that is in flight",
    ).toBeNull();
  });
});

// @vitest-environment happy-dom
/**
 * A delete the server wants a code for: asked once, on top of whatever screen it was, and
 * the same request then goes out again.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render as mount, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { createApiClient } from "@/lib/api/core";
import { ApiError } from "@/lib/api/error";
import { askForProof } from "@/lib/api/proof";

import { ProofPrompt } from "./proof-prompt";

const { apiFetch, proveFactor, secondFactors, askForPasskey } = vi.hoisted(() => ({
  secondFactors: vi.fn(),
  askForPasskey: vi.fn(),
  apiFetch: vi.fn(),
  proveFactor: vi.fn(),
}));
vi.mock("@/lib/api/client", () => ({ apiFetch }));
vi.mock("@/lib/supabase/prove-factor", () => ({ proveFactor }));
vi.mock("@/lib/supabase/second-factor", () => ({ secondFactors, askForPasskey }));
vi.mock("@/lib/company/provider", () => ({ useCompanyId: () => "company" }));
vi.mock("@/lib/supabase/browser", () => ({
  getSupabaseBrowser: () => ({
    auth: { getSession: async () => ({ data: { session: { user: { email: "sam@example.test" } } } }) },
  }),
}));

const render = (page: ReactNode) =>
  mount(<QueryClientProvider client={new QueryClient()}>{page}</QueryClientProvider>);

const refusal = (code: string, prove: string | false = "delete_records") =>
  Response.json(
    { error: { code, message: "This needs a code.", ...(prove && { prove }) } },
    { status: 403 },
  );

function client(...given: (Response | (() => Promise<string>))[]) {
  const answers = given.filter((answer) => answer instanceof Response);
  const getAccessToken = given.find((answer) => typeof answer === "function");
  const fetch = vi.fn(async () => answers.shift() ?? new Response(null, { status: 204 }));
  const request = createApiClient({
    baseUrl: "https://api.loonext.test",
    getAccessToken: getAccessToken ?? (async () => "token"),
    fetch,
    askForProof,
  });
  return {
    fetch,
    erase: () => request("/v1/trash/message/1", { method: "DELETE", companyId: "company" }),
  };
}

async function enter(code: string) {
  fireEvent.change(await screen.findByLabelText("Six-digit code"), { target: { value: code } });
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
}

beforeEach(() => {
  apiFetch.mockReset().mockResolvedValue({});
  proveFactor.mockReset().mockResolvedValue(undefined);
  secondFactors.mockReset().mockResolvedValue({ code: "app" });
  askForPasskey.mockReset().mockResolvedValue(true);
});
afterEach(cleanup);

describe("the code asked for before deleting", () => {
  it("emails a code, checks it, and sends the same request again", async () => {
    render(<ProofPrompt />);
    const { erase, fetch } = client(refusal("confirmation_code_required"));
    const erased = erase();

    await enter("123456");
    await expect(erased).resolves.toBeUndefined();

    expect(apiFetch.mock.calls).toEqual([
      ["/v1/company/ownership/confirm-code", {
        method: "POST", companyId: "company", body: { action: "delete_records" },
      }],
      ["/v1/company/ownership/confirm", {
        method: "POST", companyId: "company", body: { action: "delete_records", code: "123456" },
      }],
    ]);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("stays and says so when a code is wrong", async () => {
    render(<ProofPrompt />);
    const { erase, fetch } = client(refusal("confirmation_code_required"));
    const erased = erase();
    await screen.findByRole("dialog");
    apiFetch.mockRejectedValueOnce(new Error("wrong"));
    await enter("111111");
    await screen.findByText(/That code didn't work/);
    expect(fetch).toHaveBeenCalledOnce();
    await enter("222222");
    await erased;
  });

  it("sends one new code, says so, and rests until that one is refused", async () => {
    render(<ProofPrompt />);
    const erased = client(refusal("confirmation_code_required")).erase();
    fireEvent.click(await screen.findByRole("button", { name: "Send a new code" }));
    const sent = await screen.findByRole<HTMLButtonElement>("button", { name: "New code sent" });
    expect(sent.disabled).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole("textbox"));
    expect(apiFetch).toHaveBeenCalledTimes(2);
    apiFetch.mockRejectedValueOnce(new Error("wrong"));
    await enter("111111");
    await screen.findByRole("button", { name: "Send a new code" });
    await enter("222222");
    await erased;
  });

  it("does not claim a code that was not sent", async () => {
    render(<ProofPrompt />);
    const erased = client(refusal("confirmation_code_required")).erase();
    const again = await screen.findByRole("button", { name: "Send a new code" });
    await waitFor(() => expect(apiFetch).toHaveBeenCalledOnce());
    apiFetch.mockRejectedValueOnce(new Error("offline"));
    fireEvent.click(again);
    await waitFor(() => expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "Send a new code" }).disabled,
    ).toBe(false));
    await enter("222222");
    await erased;
  });

  it("proves an authenticator here, then asks for the emailed code if that is wanted too", async () => {
    render(<ProofPrompt />);
    const { erase, fetch } = client(
      refusal("mfa_reprove_required"),
      refusal("confirmation_code_required"),
    );
    const erased = erase();
    await screen.findByText(/Open your authenticator app/);
    expect(apiFetch).not.toHaveBeenCalled();
    await enter("123456");
    await screen.findByText("To confirm it's you, enter the code we sent to sam@example.test.");
    expect(proveFactor).toHaveBeenCalledExactlyOnceWith("123456");
    await enter("654321");
    await erased;
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("takes a recovery code from somebody without their authenticator, then the emailed one", async () => {
    render(<ProofPrompt />);
    const erased = client(refusal("mfa_reprove_required"), refusal("confirmation_code_required")).erase();
    fireEvent.click(await screen.findByRole("button", { name: "I don't have my authenticator" }));
    fireEvent.click(screen.getByRole("button", { name: "I have my authenticator" }));
    fireEvent.click(await screen.findByRole("button", { name: "I don't have my authenticator" }));

    const useCode = (code: string) => {
      fireEvent.change(screen.getByLabelText("Recovery code"), { target: { value: code } });
      fireEvent.click(screen.getByRole("button", { name: "Use this code" }));
    };
    apiFetch.mockRejectedValueOnce(new ApiError("forbidden", "No.", 403));
    useCode("WRONG-CODE");
    await screen.findByText("That code is not valid.");
    useCode(" ABCD-EFGH ");
    await screen.findByText(/enter the code we sent/);
    expect(apiFetch).toHaveBeenCalledWith("/v1/mfa/recover", { method: "POST", body: { code: "ABCD-EFGH" } });
    expect(screen.queryByRole("button", { name: "I don't have my authenticator" })).toBeNull();
    await enter("123456");
    await erased;
    expect(proveFactor).not.toHaveBeenCalled();
  });

  it("asks for a passkey where there is one, and a recovery code is the only way round it", async () => {
    secondFactors.mockResolvedValue({ passkey: "key" });
    render(<ProofPrompt />);
    const { erase, fetch } = client(refusal("mfa_reprove_required"));
    const erased = erase();
    fireEvent.click(await screen.findByRole("button", { name: "Use a recovery code" }));
    fireEvent.click(await screen.findByRole("button", { name: "Use my passkey" }));

    askForPasskey.mockResolvedValueOnce(false);
    const ask = async () => fireEvent.click(await screen.findByRole("button", { name: "Use my passkey" }));
    await screen.findByText(/Your device will ask/);
    await ask();
    await screen.findByText("We couldn't confirm it's you. Try again.");
    expect(fetch).toHaveBeenCalledOnce();
    await ask();
    await erased;
    expect(askForPasskey).toHaveBeenLastCalledWith("key");
    expect(proveFactor).not.toHaveBeenCalled();
  });

  it("never asks for the same proof twice for one request", async () => {
    render(<ProofPrompt />);
    const { erase } = client(refusal("mfa_reprove_required"), refusal("mfa_reprove_required"));
    const [refused] = await Promise.all([erase().catch((error: unknown) => error), enter("123456")]);
    expect(refused).toMatchObject({ message: "This needs a code." });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("asks once for several deletes at the same time, and gives them all up when it is closed", async () => {
    render(<ProofPrompt />);
    const one = client(refusal("confirmation_code_required"));
    const other = client(refusal("confirmation_code_required"));
    const both = Promise.allSettled([one.erase(), other.erase()]);
    fireEvent.click(await screen.findByRole("button", { name: "Close" }));
    for (const result of await both) {
      expect(result).toMatchObject({
        status: "rejected",
        reason: { message: "Nothing changed. The code wasn't entered." },
      });
    }
    expect(apiFetch).toHaveBeenCalledOnce();
  });

  it("says Confirm when nothing is being deleted", async () => {
    render(<ProofPrompt />);
    const invited = client(refusal("confirmation_code_required", "make_admin")).erase();
    const button = await screen.findByRole("button", { name: "Confirm" });
    fireEvent.change(screen.getByLabelText("Six-digit code"), { target: { value: "123456" } });
    fireEvent.click(button);
    await invited;
    expect(apiFetch).toHaveBeenLastCalledWith("/v1/company/ownership/confirm", {
      method: "POST", companyId: "company", body: { action: "make_admin", code: "123456" },
    });
  });

  it("doesn't send the request again as somebody else", async () => {
    render(<ProofPrompt />);
    const tokenOf = (sub: string) => `header.${btoa(JSON.stringify({ sub }))}.signature`;
    let token = tokenOf("ana");
    const { erase, fetch } = client(async () => token, refusal("confirmation_code_required"));
    const erased = erase().catch((error: unknown) => error);
    await screen.findByRole("dialog");
    token = tokenOf("ben");
    await enter("123456");
    await expect(erased).resolves.toMatchObject({ status: 401 });
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("leaves every other refusal, and a page that can't ask, to the screen", async () => {
    await expect(client(refusal("confirmation_code_required")).erase()).rejects.toMatchObject({
      message: "This needs a code.",
    });
    render(<ProofPrompt />);
    await expect(client(refusal("confirmation_code_required", false)).erase()).rejects.toMatchObject({
      message: "This needs a code.",
    });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("takes the place of the question that led to it, and gives it back", async () => {
    render(
      <>
        <ProofPrompt />
        <ConfirmDialog open onOpenChange={vi.fn()} title="Delete this forever?"
          confirmLabel="Delete forever" onConfirm={vi.fn()} />
      </>,
    );
    screen.getByText("Delete this forever?");
    let erased: Promise<unknown> = Promise.resolve();
    act(() => {
      erased = client(refusal("confirmation_code_required")).erase();
    });
    await screen.findByText("Check your email");
    const question = screen.getByText("Delete this forever?").closest('[data-slot="dialog-content"]');
    expect(question?.classList.contains("invisible")).toBe(true);
    await enter("123456");
    await erased;
    await waitFor(() => expect(question?.classList.contains("invisible")).toBe(false));
  });
});

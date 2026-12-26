/** @vitest-environment happy-dom */
import { explainRejection, RESUBMISSION_WAIT_KEY } from "@loonext/shared";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EN, FR_CA } from "@/i18n/catalog";
import { LocaleProvider } from "@/i18n/provider";
import type { PortRequest } from "@/lib/api/types";

import { PortRow } from "./port-row";

const state = vi.hoisted(() => ({ role: "owner" as string }));
const calls = vi.hoisted(() => ({
  cancel: vi.fn(),
  submit: vi.fn(),
  update: vi.fn(() => Promise.resolve()),
  resubmit: vi.fn(() => Promise.resolve()),
  upload: vi.fn(() => Promise.resolve()),
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/company/provider", () => ({
  useActiveCompany: () => ({ role: state.role }),
}));
vi.mock("@/components/support/support-message-form", () => ({
  SupportMessageForm: ({ about }: { about: string }) => <p>{`about:${about}`}</p>,
}));
vi.mock("@/lib/api/porting", () => ({
  useCancelPortRequest: () => ({ mutate: calls.cancel, isPending: false }),
  useSubmitPortRequest: () => ({ mutate: calls.submit, isPending: false }),
  useUpdatePortRequest: () => ({ mutateAsync: calls.update, isPending: false }),
  useResubmitPortRequest: () => ({ mutateAsync: calls.resubmit, isPending: false }),
  useUploadPortDocuments: () => ({ mutateAsync: calls.upload, isPending: false }),
}));

function port(overrides: Partial<PortRequest> = {}): PortRequest {
  return {
    id: "port_1",
    phone_e164: "+14165550144",
    country: "CA",
    status: "exception",
    messaging_port_status: "pending",
    foc_date: null,
    rejection_reason: "ACCOUNT_NUMBER_MISMATCH",
    submission_count: 1,
    entity_name: "Northside Painting Ltd",
    auth_person_name: "Dana Chen",
    service_street: "12 King St W",
    service_locality: "Toronto",
    service_admin_area: "ON",
    service_postal_code: "M5H 1A1",
    is_wireless: false,
    has_pin: false,
    has_loa: true,
    has_invoice: true,
    has_account_number: true,
    assignment_blocked: false,
    bridge_number_e164: null,
    ...overrides,
  } as unknown as PortRequest;
}

const dated = { status: "foc-date-confirmed", foc_date: "2026-12-29T15:00:00Z", rejection_reason: null } as const;

const say = (key: `domain.${string}`): string =>
  EN.domain[key.slice("domain.".length) as keyof typeof EN.domain];
const more = EN.settingsMore;

const row = () => screen.getByRole("button", { name: /\(416\) 555-0144/ });
const openDetails = (overrides?: Partial<PortRequest>) => {
  render(<PortRow port={port(overrides)} />);
  fireEvent.click(row());
  return screen.getByRole("dialog");
};
const openOther = (form: HTMLElement) =>
  fireEvent.click(within(form).getByRole("button", { name: "Other details" }));
const openFix = (overrides?: Partial<PortRequest>) => {
  openDetails(overrides);
  fireEvent.click(screen.getByRole("button", { name: "Fix and resubmit" }));
  return screen.getByRole("dialog");
};

beforeEach(() => {
  state.role = "owner";
  vi.clearAllMocks();
  window.history.replaceState(null, "", "/settings/numbers");
});
afterEach(cleanup);

describe("a transfer's row", () => {
  const line = (overrides: Partial<PortRequest>) => {
    render(<PortRow port={port(overrides)} />);
    const text = row().textContent;
    cleanup();
    return text;
  };

  it("says what is wrong, in one line and with the sign", () => {
    const reason = explainRejection("port", "ACCOUNT_NUMBER_MISMATCH");
    const text = line({});
    expect(text).toContain("Action needed");
    render(<PortRow port={port()} />);
    expect(row().querySelector(".lucide-triangle-alert")).not.toBeNull();
    expect(text).toContain(say(reason!.whatKey));
    expect(text).not.toContain(say(reason!.fixKey));
  });

  it("counts the problems when there are several, and never shows a code", () => {
    expect(line({ rejection_reason: "ACCOUNT_NUMBER_MISMATCH; LOCATION_MISMATCH" })).toContain("2 things to fix");
    for (const reason of ["SPI_REJECT_47", '{"code":"X9", "detail": 3}', null]) {
      const text = line({ rejection_reason: reason });
      expect(text).toContain(more.rejectionUnknownWhat);
      expect(text).not.toMatch(/SPI_REJECT|X9/);
    }
  });

  it("says when a number on its way moves or what it waits for, beside its own sign", () => {
    expect(line(dated)).toBe("(416) 555-0144MovingTuesday, December 29");
    expect(line({ status: "in-process", rejection_reason: null })).toContain(more.portRowWaiting);
    expect(line({ status: "ported", rejection_reason: null })).toContain(more.portRowTexting);
    expect(line({})).not.toContain("Moving");
  });

  it("asks for what a draft still lacks", () => {
    expect(line({ status: "draft", has_loa: false })).toContain(more.portRowDocuments);
    expect(line({ status: "draft" })).toContain(more.portRowReady);
  });
});

describe("a transfer's details", () => {
  it("say every problem and what to do about it, with one button", () => {
    const dialog = openDetails({ rejection_reason: "ACCOUNT_NUMBER_MISMATCH; LOCATION_MISMATCH" });
    for (const reason of ["ACCOUNT_NUMBER_MISMATCH", "LOCATION_MISMATCH"]) {
      expect(dialog.textContent).toContain(say(explainRejection("port", reason)!.fixKey));
    }
    expect(within(dialog).getAllByRole("button", { name: /resubmit/i })).toHaveLength(1);
    expect(within(dialog).queryByText(more.cutoverKeepOld)).toBeNull();
  });

  it("keep the carrier's own words when they are words", () => {
    expect(openDetails({ rejection_reason: "ORDER REFUSED PER TARIFF 22B REF 88213" }).textContent).toContain("REF 88213");
  });

  it("give the advice only once there is a date", () => {
    expect(openDetails(dated).textContent).toContain(more.cutoverKeepOld);
    cleanup();
    expect(openDetails({ status: "in-process", rejection_reason: null }).textContent).not.toContain(more.cutoverKeepOld);
  });

  it("offer a person from the second refusal on, in place of the details", () => {
    expect(within(openDetails()).queryByText("Get help from us")).toBeNull();
    cleanup();
    fireEvent.click(within(openDetails({ submission_count: 2 })).getByText("Get help from us"));
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(screen.queryByText("about:port_rejected")).not.toBeNull();
  });

  it("close before asking whether to cancel", () => {
    fireEvent.click(within(openDetails()).getByRole("button", { name: "Cancel transfer" }));
    const dialogs = screen.getAllByRole("dialog");
    expect(dialogs).toHaveLength(1);
    expect(dialogs[0].textContent).toContain("Cancel the transfer of (416) 555-0144?");
    fireEvent.click(within(dialogs[0]).getByRole("button", { name: "Cancel transfer" }));
    expect(calls.cancel).toHaveBeenCalledOnce();
  });

  it("offer no cancel once the number has moved", () => {
    const dialog = openDetails({ status: "ported", messaging_port_status: "activating" });
    expect(within(dialog).queryByRole("button", { name: "Cancel transfer" })).toBeNull();
  });

  it("tell a member who can fix it, and offer nothing", () => {
    state.role = "member";
    const dialog = openDetails();
    expect(dialog.textContent).toContain(more.portAskOwnerToFix);
    expect(within(dialog).queryByRole("button", { name: "Fix and resubmit" })).toBeNull();
  });

  it("take a draft's documents and submit it", async () => {
    const dialog = openDetails({ status: "draft", rejection_reason: null, has_invoice: false });
    expect(within(dialog).getByRole<HTMLButtonElement>("button", { name: "Submit transfer" }).disabled).toBe(true);
    const bill = new File(["bill"], "bill.pdf", { type: "application/pdf" });
    fireEvent.change(within(dialog).getByLabelText("Recent bill"), { target: { files: [bill] } });
    await waitFor(() => expect(calls.upload).toHaveBeenCalledWith({ invoice: bill }));
    cleanup();
    fireEvent.click(within(openDetails({ status: "draft" })).getByRole("button", { name: "Submit transfer" }));
    expect(calls.submit).toHaveBeenCalledOnce();
  });

  it("read in French", () => {
    render(
      <LocaleProvider userLocale="fr-CA" deviceLocale="en" companyLocale="en">
        <PortRow port={port({ status: "in-process", rejection_reason: null })} />
      </LocaleProvider>,
    );
    fireEvent.click(row());
    expect(screen.getByRole("dialog").textContent).toContain(FR_CA.settingsMore.portStateSubmitted);
  });
});

describe("fixing a transfer", () => {
  it("takes the place of the details and opens at the field that was wrong", async () => {
    const form = openFix();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    const input = within(form).getByLabelText("Account number");
    await waitFor(() => expect(document.activeElement).toBe(input));
    expect(form.textContent).toContain(say(explainRejection("port", "ACCOUNT_NUMBER_MISMATCH")!.fixKey));
    expect(form.textContent).toContain(say(RESUBMISSION_WAIT_KEY.port));
  });

  it("opens at the document when that is all that is wrong", async () => {
    const form = openFix({ rejection_reason: "LOA_SIGNATURE_INVALID" });
    const choose = within(form).getByRole("button", { name: "Choose file: Signed authorization" });
    await waitFor(() => expect(document.activeElement).toBe(choose));
  });

  it.each([
    ["ACCOUNT_NUMBER_MISMATCH", ["Account number"]],
    ["ACCOUNT_NUMBER_MISMATCH; AUTH_PERSON_MISMATCH", ["Authorized person", "Account number"]],
    // The whole address was turned down, whichever line of it is wrong.
    ["LOCATION_MISMATCH", ["Service street address", "City", "Province", "Postal code"]],
    ["LOA_SIGNATURE_INVALID", []],
  ])("shows only what %s is about until the rest is asked for", (reason, labels) => {
    const form = openFix({ rejection_reason: reason });
    const shown = () => within(form).queryAllByRole<HTMLInputElement>("textbox").map((input) => input.labels?.[0].textContent);
    expect(shown()).toEqual(labels);
    openOther(form);
    expect(shown()).toHaveLength(7);
    expect(within(form).getAllByText("Recent bill")).toHaveLength(1);
  });

  it("opens in full when the refusal names nothing in it", () => {
    const form = openFix({ rejection_reason: "ORDER REFUSED PER TARIFF 22B" });
    expect(within(form).getAllByRole("textbox")).toHaveLength(7);
    expect(within(form).queryByRole("button", { name: "Other details" })).toBeNull();
  });

  it("asks for a missing document and an account number we don't have", () => {
    const form = openFix({ rejection_reason: "AUTH_PERSON_MISMATCH", has_invoice: false, has_account_number: false });
    expect(within(form).queryByLabelText("Account number")).not.toBeNull();
    expect(within(form).queryByLabelText("Recent bill")).not.toBeNull();
    expect(within(form).queryByLabelText("Signed authorization")).toBeNull();
  });

  it("says what a file has to be only while one is being chosen", () => {
    const form = openFix();
    openOther(form);
    expect(within(form).queryByText(more.portDocsNote)).toBeNull();
    expect(within(form).queryByText(more.portDocCaTemplate)).toBeNull();
    fireEvent.click(within(form).getByRole("button", { name: "Replace file: Recent bill" }));
    expect(within(form).queryByText(more.portDocsNote)).not.toBeNull();
    expect(within(form).queryByText(more.portDocCaTemplate)).toBeNull();
    fireEvent.click(within(form).getByRole("button", { name: "Replace file: Signed authorization" }));
    expect(within(form).queryByText(more.portDocCaTemplate)).not.toBeNull();
    expect(within(form).queryByRole("button", { name: "Choose file: Signed authorization" })).not.toBeNull();
    cleanup();
    const refused = openFix({ rejection_reason: "LOA_SIGNATURE_INVALID" });
    expect(within(refused).queryByText(more.portDocsNote)).not.toBeNull();
    expect(within(refused).queryByText(more.portDocCaTemplate)).not.toBeNull();
  });

  it("replaces a document on its own", async () => {
    const form = openFix();
    openOther(form);
    const file = new File(["signed"], "signed.pdf", { type: "application/pdf" });
    fireEvent.change(within(form).getByLabelText("Signed authorization"), { target: { files: [file] } });
    await waitFor(() => expect(within(form).queryByText("signed.pdf")).not.toBeNull());
    expect(calls.upload).toHaveBeenCalledWith({ loa: file });
    expect(calls.resubmit).not.toHaveBeenCalled();
  });

  it("asks for a refused document again, once", async () => {
    const send = () => screen.getByRole<HTMLButtonElement>("button", { name: "Fix and resubmit" });
    let form = openFix({ rejection_reason: "LOA_SIGNATURE_INVALID" });
    expect(within(form).queryByText("On file")).toBeNull();
    expect(send().disabled).toBe(true);
    const file = new File(["signed"], "signed.pdf", { type: "application/pdf" });
    fireEvent.change(within(form).getByLabelText("Signed authorization"), { target: { files: [file] } });
    await waitFor(() => expect(send().disabled).toBe(false));
    fireEvent.click(within(form).getByRole("button", { name: "Cancel" }));
    fireEvent.click(row());
    fireEvent.click(send());
    form = screen.getByRole("dialog");
    expect(within(form).queryByText("signed.pdf")).not.toBeNull();
    expect(send().disabled).toBe(false);
  });

  it.each([
    ["ACCOUNT_NUMBER_MISMATCH", "Account number", "account_number"],
    ["PASSCODE_PIN_INVALID", "Transfer PIN", "pin_passcode"],
  ])("won't send a refused %s again", async (reason, label, key) => {
    const form = openFix({ rejection_reason: reason, has_pin: true });
    const input = within(form).getByLabelText<HTMLInputElement>(label);
    expect(input.placeholder).toBe("");
    expect(input.required).toBe(true);
    const send = within(form).getByRole("button", { name: "Fix and resubmit" });
    fireEvent.click(send);
    expect(within(form).getByRole("alert").textContent).toBe(`${label} needs a value.`);
    expect(calls.update).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "4410" } });
    fireEvent.click(send);
    await waitFor(() => expect(calls.resubmit).toHaveBeenCalledOnce());
    expect(calls.update).toHaveBeenCalledWith(expect.objectContaining({ [key]: "4410" }));
  });

  it("sends what was changed and leaves the account number we have when it is blank", async () => {
    const form = openFix({ rejection_reason: "LOCATION_MISMATCH" });
    openOther(form);
    expect(within(form).getByLabelText<HTMLInputElement>("Account number").placeholder).toBe(more.portFixAccountOnFile);
    fireEvent.change(within(form).getByLabelText("City"), { target: { value: "Ottawa" } });
    fireEvent.click(within(form).getByRole("button", { name: "Fix and resubmit" }));
    await waitFor(() => expect(calls.resubmit).toHaveBeenCalledOnce());
    expect(calls.update).toHaveBeenCalledWith(expect.objectContaining({ service_locality: "Ottawa" }));
    expect(calls.update).not.toHaveBeenCalledWith(expect.objectContaining({ account_number: expect.anything() }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("asks for the transfer PIN when that is what was wrong", () => {
    expect(within(openFix()).queryByLabelText("Transfer PIN")).toBeNull();
    cleanup();
    expect(within(openFix({ rejection_reason: "PASSCODE_PIN_INVALID" })).queryByLabelText("Transfer PIN")).not.toBeNull();
  });
});

describe("the link in the app's banner", () => {
  it("opens the transfer it names, once", async () => {
    window.history.replaceState(null, "", "/settings/numbers#needs-you");
    render(<PortRow port={port()} isNamedByBanner />);
    await act(async () => {});
    expect(screen.queryByRole("dialog")).not.toBeNull();
    expect(window.location.hash).toBe("");
  });

  it("opens nothing else", async () => {
    window.history.replaceState(null, "", "/settings/numbers#needs-you");
    render(<PortRow port={port()} />);
    await act(async () => {});
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

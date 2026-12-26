import { describe, expect, it } from "vitest";

import type {
  PhoneNumberSummary,
  PortRequest,
  TextEnablement,
} from "@/lib/api/types";

import {
  bannerNumberFirst,
  isLandlineOrderOpen,
  isTransferOpen,
  landlineNeedsSomebody,
  numbersWithCard,
  portNeedsSomebody,
} from "./number-list";

const LINE = "+14165550142";

function row(over: Partial<PhoneNumberSummary>): PhoneNumberSummary {
  return {
    id: "n1",
    status: "active",
    source: "provisioned",
    number_e164: LINE,
    ...over,
  } as unknown as PhoneNumberSummary;
}

function transfer(over: Partial<PortRequest>): PortRequest {
  return {
    phone_e164: LINE,
    status: "ported",
    messaging_port_status: "ported",
    assignment_blocked: false,
    ...over,
  } as unknown as PortRequest;
}

describe(numbersWithCard, () => {
  const ids = (rows: PhoneNumberSummary[]) =>
    numbersWithCard(rows).map(({ id }) => id);

  it("gives a working or held number a card however it arrived", () => {
    const rows = (["provisioned", "ported", "hosted"] as const).flatMap(
      (source) =>
        (["active", "suspended"] as const).map((status) =>
          row({ id: `${source} ${status}`, source, status }),
        ),
    );
    expect(ids(rows)).toEqual(rows.map(({ id }) => id));
  });

  it("shows a bought number while it is set up, and after that failed", () => {
    expect(
      ids([
        row({ id: "setting up", status: "provisioning" }),
        row({ id: "failed", status: "provision_failed" }),
      ]),
    ).toEqual(["setting up", "failed"]);
  });

  it("leaves a number still on its way to its own tracker", () => {
    expect(
      ids([
        row({ source: "ported", status: "provisioning", number_e164: null }),
        row({ source: "hosted", status: "provisioning" }),
      ]),
    ).toEqual([]);
  });

  it("drops a released number", () => {
    expect(ids([row({ status: "released" })])).toEqual([]);
  });

  it("keeps a row from a server that does not send where it came from", () => {
    expect(ids([row({ source: undefined, status: "provisioning" })])).toEqual([
      "n1",
    ]);
  });
});

describe(isTransferOpen, () => {
  it("is open until the number has moved", () => {
    expect(isTransferOpen(transfer({ status: "in-process" }), [])).toBe(true);
    expect(isTransferOpen(transfer({ status: "exception" }), [])).toBe(true);
  });

  it("stays open while texting is switched on", () => {
    const moved = transfer({ messaging_port_status: "activating" });
    expect(isTransferOpen(moved, [row({ source: "ported" })])).toBe(true);
  });

  it("stays open while the old carrier blocks texting", () => {
    const blocked = transfer({ assignment_blocked: true });
    expect(isTransferOpen(blocked, [row({ source: "ported" })])).toBe(true);
  });

  it("closes once the number can text", () => {
    expect(isTransferOpen(transfer({}), [row({ source: "ported" })])).toBe(
      false,
    );
  });

  it("closes as soon as it is cancelled", () => {
    for (const status of ["cancel-pending", "cancelled"] as const) {
      expect(isTransferOpen(transfer({ status }), [])).toBe(false);
    }
  });

  it("does not promise texting over a number on hold or given up", () => {
    const moved = transfer({ messaging_port_status: "activating" });
    const held = row({ source: "ported", status: "suspended" });
    expect(isTransferOpen(moved, [held])).toBe(false);
    expect(isTransferOpen(moved, [])).toBe(false);
  });
});

describe(isLandlineOrderOpen, () => {
  it("closes when texting is on or the order was stopped", () => {
    const open = (
      ["pending", "in-progress", "failed", "completed", "cancelled"] as const
    ).filter((status) => isLandlineOrderOpen({ status } as TextEnablement));
    expect(open).toEqual(["pending", "in-progress", "failed"]);
  });
});

describe("what waits for somebody here", () => {
  it("is a transfer turned down, unfinished, or missing its campaign", () => {
    expect(portNeedsSomebody(transfer({ status: "exception" }))).toBe(true);
    expect(portNeedsSomebody(transfer({ status: "draft" }))).toBe(true);
    expect(portNeedsSomebody(transfer({ assignment_blocked: true }))).toBe(true);
    expect(portNeedsSomebody(transfer({ status: "submitted" }))).toBe(false);
  });

  it("is a landline that failed or still lacks a document", () => {
    const order = (over: Partial<TextEnablement>) =>
      ({ status: "pending", has_loa: true, has_bill: true, ...over }) as TextEnablement;
    expect(landlineNeedsSomebody(order({ status: "failed" }))).toBe(true);
    expect(landlineNeedsSomebody(order({ status: "action-required" }))).toBe(true);
    expect(landlineNeedsSomebody(order({ has_bill: false }))).toBe(true);
    expect(landlineNeedsSomebody(order({}))).toBe(false);
    expect(landlineNeedsSomebody(order({ status: "in-progress", has_loa: false }))).toBe(false);
  });

  it("starts with the number the banner names", () => {
    const [first, second] = [{ phone_e164: LINE }, { phone_e164: "+14165550143" }];
    expect(bannerNumberFirst([first, second], { kind: "transfer_rejected", number: second.phone_e164 })).toEqual([
      second,
      first,
    ]);
    expect(bannerNumberFirst([first, second], null)).toEqual([first, second]);
  });
});

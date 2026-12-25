/** What the workspace's texting is waiting on somebody here to do. */
import { numberAssignmentBlocked } from "./registration-ledger";

export type NeedsYouKind =
  | "registration_rejected"
  | "registration_suspended"
  | "registration_code"
  | "transfer_rejected"
  | "transfer_documents"
  | "transfer_campaign"
  | "texting_failed";

export interface NeedsYou {
  kind: NeedsYouKind;
  /** The number it is about, or null when it is about all of them. */
  number: string | null;
}

interface Registration {
  status: string;
  sole_proprietor?: unknown;
  data?: unknown;
}

export interface TransferState {
  phone_e164: string;
  status: string;
  telnyx_loa_document_id: string | null;
  telnyx_invoice_document_id: string | null;
}

export interface EnablementState {
  phone_e164: string;
  status: string;
}

/** A number as the company view carries it. */
export interface NumberState {
  source: string;
  status: string;
  number_e164: string | null;
}

/** The one thing to do first. A registration stops every US text, so it goes ahead of a single number. */
export function needsYou(input: {
  owesRegistration: boolean;
  brand: Registration | null;
  campaign: Registration | null;
  numbers: readonly NumberState[];
  transfers: readonly TransferState[];
  enablements: readonly EnablementState[];
}): NeedsYou | null {
  const { brand, campaign } = input;
  if (input.owesRegistration) {
    if (brand?.status === "rejected" || campaign?.status === "rejected") {
      return { kind: "registration_rejected", number: null };
    }
    if (campaign?.status === "suspended") return { kind: "registration_suspended", number: null };
    // A one-person business proves its phone with a code, and nothing moves until it is typed in.
    if (brand?.sole_proprietor === true && (brand.status === "submitted" || brand.status === "pending")) {
      return { kind: "registration_code", number: null };
    }
  }

  const rejected = input.transfers.find((transfer) => transfer.status === "exception");
  if (rejected) return { kind: "transfer_rejected", number: rejected.phone_e164 };
  const undocumented = input.transfers.find((transfer) =>
    transfer.status === "draft" &&
    (transfer.telnyx_loa_document_id === null || transfer.telnyx_invoice_document_id === null)
  );
  if (undocumented) return { kind: "transfer_documents", number: undocumented.phone_e164 };
  const failed = input.enablements.find((order) => order.status === "failed");
  if (failed) return { kind: "texting_failed", number: failed.phone_e164 };
  // We retry a number of our own by ourselves. One that moved here waits on the old provider.
  const blocked = new Set(numberAssignmentBlocked(campaign?.data));
  const held = input.numbers.find((number) =>
    number.source === "ported" && number.status === "active" &&
    number.number_e164 !== null && blocked.has(number.number_e164)
  );
  return held ? { kind: "transfer_campaign", number: held.number_e164 } : null;
}

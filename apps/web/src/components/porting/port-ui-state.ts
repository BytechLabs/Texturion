import type {
  PortMessagingStatus,
  PortRequest,
  PortStatus,
} from "@/lib/api/types";

/**
 * Port state machine → plain 4-step tracker (PORTING.md §8.2). Pure so the
 * whole state table is unit-testable; the Settings port card renders from it.
 *
 * No jargon reaches the tracker (§8.2 / APP-UI-ELEVATION §5): we say "sent the
 * transfer request" / "the switch", never FOC/LOA in a heading. The four steps
 * fold the raw Telnyx enum (`draft…ported` + the messaging sub-track) into the
 * owner-facing meaning; the exception states surface separately as an alert.
 */

/** The four human tracker steps + the terminal "needs a fix" alert. */
export type PortStepKey =
  | "submitted"
  | "date_confirmed"
  | "number_switched"
  | "texting_live";

export type PortStepState = "done" | "active" | "todo";

export interface PortStep {
  key: PortStepKey;
  /** done = passed, active = current, todo = ahead. */
  state: PortStepState;
}

/**
 * Which of the two orthogonal tracks needs a fix, if any (PORTING.md §1 / §9):
 *   - "voice"    → the carrier rejected the transfer (data mismatch, illegible
 *                  LOA…) — customer-actionable via fix-and-resubmit.
 *   - "messaging"→ texting routing not yet released by the old carrier; Telnyx
 *                  is escalating — NOT customer-actionable, just slower.
 */
export type PortExceptionKind = "voice" | "messaging" | null;

export interface PortUiState {
  /** The 4 tracker steps with their resolved states. */
  steps: PortStep[];
  /** Which track (if any) is in an exception state. */
  exception: PortExceptionKind;
  /** True once the whole port is abandoned (cancelled / cancel-pending). */
  cancelled: boolean;
  /** Whether the owner can still edit the port data (draft/exception). */
  editable: boolean;
  /** Whether the LOA + invoice still need uploading before submit can run. */
  documentsPending: boolean;
  /** Whether the documents-gated "Submit port" action applies right now. */
  canSubmit: boolean;
  /** Whether the fix-and-resubmit action applies (voice exception, docs ok). */
  canResubmit: boolean;
  /**
   * Post-port 10DLC assignment FAILED (§8.2/§9): render the quiet amber "ask
   * your previous texting provider to remove this number from their carrier
   * campaign" guidance. The number can't text until that is done, so the last
   * step stays open even once the texting side of the transfer has finished.
   */
  assignmentBlocked: boolean;
  /**
   * The live temporary (bridge) number to show while the transfer is still in
   * flight (PORTING.md D16 opt-in "text today" number), or null. Goes quiet
   * once texting is live on the real number (releasing the bridge takes over
   * as the story) or the port is abandoned.
   */
  bridge: string | null;
}

/** Step 1 "Submitted" is done the moment the order left `draft`. */
function submittedState(status: PortStatus): PortStepState {
  if (status === "draft") return "active";
  return "done";
}

/** Step 2 "Date confirmed" — the carrier confirmed the switch-over date. */
function dateConfirmedState(status: PortStatus): PortStepState {
  if (
    status === "foc-date-confirmed" ||
    status === "activation-in-progress" ||
    status === "ported"
  ) {
    return "done";
  }
  return "todo";
}

/** Step 3 "Number switched" — voice cut over to Loonext. */
function numberSwitchedState(status: PortStatus): PortStepState {
  return status === "ported" ? "done" : "todo";
}

/** Step 4 "Texting live" — messaging ported (the readiness gate, §1). */
function textingLiveState(
  status: PortStatus,
  messaging: PortMessagingStatus,
  assignmentBlocked: boolean,
): PortStepState {
  if (messaging === "ported") return assignmentBlocked ? "active" : "done";
  // Voice ported but messaging still activating → this is the current step.
  if (status === "ported") return "active";
  return "todo";
}

/**
 * Fold a port row into the tracker state (PORTING.md §8.2). Voidance:
 * cancelled ports carry no live steps (the caller renders a released card).
 */
export function derivePortUiState(port: PortRequest): PortUiState {
  const { status, messaging_port_status: messaging } = port;
  const cancelled = status === "cancelled" || status === "cancel-pending";
  const voiceException = status === "exception";
  const messagingException = messaging === "exception";
  const live = messaging === "ported";
  const assignmentBlocked = port.assignment_blocked && !cancelled;
  const hasDocuments = port.has_loa && port.has_invoice;

  const submitted = submittedState(status);
  const dateConfirmed = dateConfirmedState(status);
  const numberSwitched = numberSwitchedState(status);
  const textingLive = textingLiveState(status, messaging, assignmentBlocked);

  // The "active" step is the first not-done one (the one obvious thing to watch)
  // — unless a track is in exception, where the alert takes over the narrative.
  const steps: PortStep[] = [
    { key: "submitted", state: submitted },
    { key: "date_confirmed", state: dateConfirmed },
    { key: "number_switched", state: numberSwitched },
    { key: "texting_live", state: textingLive },
  ];
  if (!voiceException && !live && !cancelled) {
    const firstTodo = steps.find((s) => s.state === "todo");
    if (firstTodo && steps.every((s) => s.state !== "active")) {
      firstTodo.state = "active";
    }
  }

  return {
    steps,
    exception: voiceException ? "voice" : (messagingException ? "messaging" : null),
    cancelled,
    editable: status === "draft" || status === "exception",
    documentsPending: !hasDocuments,
    canSubmit: status === "draft" && hasDocuments,
    canResubmit: status === "exception" && hasDocuments,
    assignmentBlocked,
    // `?? null` tolerates pre-bridge cached shapes that lack the field.
    bridge: !live && !cancelled ? (port.bridge_number_e164 ?? null) : null,
  };
}

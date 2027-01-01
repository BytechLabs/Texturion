/** What the functions in the schema `support` answer (20270102150000). */
export interface FoundWorkspace {
  company_id: string;
  name: string;
  owner_email: string;
  state: string;
  /** The open one. */
  request_id: string | null;
  step: Step | null;
}

/** What comes next, as the database sees it (support.step). */
export type Step =
  | "prove" | "waits_proof" | "lock" | "look" | "working" | "check" | "ask" | "waits_time" | "waits" | "hand_over" | "said_no" | "stopped"
  | "given_back" | "dropped";

export interface WaitingRequest {
  request_id: string;
  name: string;
  step: Step;
  locked: boolean;
  created_at: string;
}

export type State = "open" | "given_back" | "dropped";

export interface Member {
  user_id: string;
  name: string | null;
  email: string;
  role: string;
}

export interface Workspace {
  id: string;
  name: string;
  created_at: string;
  plan: string | null;
  subscription: string;
  locked_at: string | null;
  closed_at: string | null;
  erased_on: string | null;
  timezone: string;
  owner: string;
  backup_owner: string | null;
  numbers: { number: string; status: string }[];
  team: (Member & {
    active: boolean;
    joined_at: string;
    second_step: boolean;
    email_changed_at: string | null;
  })[];
  requests: { id: string; step: Step; created_at: string }[];
}

export interface Change {
  at: string;
  user_id: string | null;
  action: string;
  place: string | null;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
}

export type Proof = "email" | "second_step" | "colleague" | "card" | "number";

/** How many rows of each table, by what happens to them. */
export type Counts = Record<string, Record<string, unknown>>;

export interface Run {
  id: string;
  state: "reading" | "compared" | "applied" | "undone" | "dropped";
  back_to: string;
  counts: Counts | null;
  problem: string | null;
  working: boolean;
  approved_at: string | null;
  applied_at: string | null;
  undo_asked_at: string | null;
  unsure_too: boolean;
  erasures_asked: boolean;
  names: Record<string, string> | null;
  team: { user_id: string; name: string | null; role: string; active: boolean; owns: boolean }[];
}

export interface Request {
  id: string;
  company_id: string;
  company_name: string;
  timezone: string;
  user_id: string;
  person: string | null;
  person_second_step: boolean;
  is_closed: boolean;
  asked_from: string;
  new_email: string | null;
  address_before: string | null;
  new_email_read_at: string | null;
  old_email: string | null;
  return_address: string | null;
  second_step_lost: boolean;
  state: State;
  plan_ended: boolean;
  broke_in_at: string;
  taken_over: string[];
  locked_at: string | null;
  given_back_at: string | null;
  created_at: string;
  proofs: { kind: Proof; strong: boolean; made_at: string; recorded_by: string | null }[];
  objections: { id: string; email: string; is_old: boolean; made_at: string; cleared_at: string | null; /** What we wrote down, when it came by phone. */ said: string | null; why_not_clear: string | null }[];
  could_vouch: { user_id: string; name: string | null; email: string; second_step: boolean; no_email: boolean }[];
  team: Member[];
  log: { at: string; by: string; action: string; reason: string | null; details: Record<string, unknown> }[];
  has_paid: boolean;
  has_number: boolean;
  /** The last email there didn't arrive. */
  old_email_lost: boolean;
  not_reached: string[];
  /** Who ran it before and hasn't said no. */
  from_before: string[];
  payments_changed: boolean;
  files: { found: number; lost: number | null; done: boolean } | null;
  proved: boolean;
  free_at: string | null;
  why_not_restore: string | null;
  why_not_give_back: string | null;
  run: Run | null;
}

import type {
  CompanyView,
  RegistrationRow,
  RegistrationState,
  SubscriptionStatus,
} from "@/lib/api/types";

/**
 * Onboarding wizard step machine (DESIGN.md G7, SPEC §4.1) as pure functions
 * so routing/resume logic is unit-testable without React.
 *
 * The wizard is resumable: steps `name` and `number` live only in the local
 * draft (the company does not exist yet — POST /v1/companies needs name +
 * area code in one call), everything after company creation
 * is server state (GET /v1/me hydration + GET /v1/registration).
 */

export type WizardStep = "name" | "number" | "business" | "texting" | "plan";

export type OnboardingLocation =
  | { kind: "step"; step: WizardStep }
  | { kind: "setting-up" }
  | { kind: "inbox" };

/**
 * How the company gets its business number (PORTING.md §8.1 / D16 fork). New
 * = the existing area-code flow; port = bring an existing number. `undefined`
 * = not yet chosen (treated as the new-number default everywhere the machine
 * decides). The port sub-wizard lives outside the WizardStep machine, so this
 * field only records the choice and the collected port intake for resume.
 */
export type NumberMode = "new" | "port";

/**
 * Port intake collected pre-company by the port sub-wizard (PORTING.md §8.1
 * steps 1–6). Kept in the local draft so the sub-wizard is resumable; on its
 * final step the company + the `POST /v1/port-requests` draft are created and
 * these fields are cleared alongside the rest of the draft.
 */
export interface PortDraft {
  phoneE164?: string;
  isWireless?: boolean;
  entityName?: string;
  authPersonName?: string;
  accountNumber?: string;
  pinPasscode?: string;
  billingPhoneNumber?: string;
  serviceStreet?: string;
  serviceExtended?: string;
  serviceLocality?: string;
  serviceAdminArea?: string;
  servicePostalCode?: string;
  /** Optional requested cutover (ISO 8601 with offset). */
  focDatetimeRequested?: string;
  wantsBridgeNumber?: boolean;
}

/** Local (pre-company) wizard draft — persisted by local-draft.ts. */
export interface OnboardingDraft {
  name?: string;
  areaCode?: string;
  /** Choose-your-number: the specific E.164 picked in the number step (new mode). */
  chosenNumber?: string;
  /** New-number vs. bring-my-number fork (D16). Defaults to "new". */
  mode?: NumberMode;
  /** Port intake, present only while `mode === "port"`. */
  port?: PortDraft;
}

/** The slice of server + local state the step machine decides on. */
export interface OnboardingSnapshot {
  /** Active company view (GET /v1/company) or null before creation. */
  company: Pick<
    CompanyView,
    "country" | "us_texting_enabled" | "subscription_status"
  > & {
    numbers: { status: string }[];
    registration: CompanyView["registration"];
  } | null;
  /** GET /v1/registration rows (wizard data included for owner/admin). */
  registration: RegistrationState | null;
  canManageRegistration: boolean;
  draft: OnboardingDraft;
}

// ---------------------------------------------------------------------------
// Registration-owed + draft-completeness mirrors (apps/api/src/billing/
// registration-draft.ts).
// ---------------------------------------------------------------------------

/** SPEC §4.2 table: US, or CA with us_texting_enabled. */
export function owesUsRegistration(company: {
  country: string;
  us_texting_enabled: boolean;
}): boolean {
  return (
    company.country === "US" ||
    (company.country === "CA" && company.us_texting_enabled)
  );
}

const BRAND_COMMON_KEYS = [
  "displayName",
  "email",
  "phone",
  "vertical",
  "street",
  "city",
  "state",
  "postalCode",
  "country",
] as const;

function present(data: Record<string, unknown>, key: string): boolean {
  const value = data[key];
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * A row no longer needs the wizard once it has been submitted (submitted /
 * pending / approved); draft and rejected rows count as complete only when
 * the wizard data carries every field the Telnyx payload requires.
 */
function pastSubmission(row: { status: string }): boolean {
  return (
    row.status === "submitted" ||
    row.status === "pending" ||
    row.status === "approved" ||
    row.status === "suspended"
  );
}

export function brandRowComplete(
  row: Pick<RegistrationRow, "status" | "data" | "sole_proprietor"> | null,
): boolean {
  if (!row) return false;
  if (pastSubmission(row)) return true;
  const { data } = row;
  if (!data) return false;
  if (!BRAND_COMMON_KEYS.every((key) => present(data, key))) return false;
  if (row.sole_proprietor) {
    return ["firstName", "lastName", "mobilePhone"].every((key) =>
      present(data, key),
    );
  }
  return ["companyName", "ein"].every((key) => present(data, key));
}

export function campaignRowComplete(
  row: Pick<RegistrationRow, "status" | "data"> | null,
): boolean {
  if (!row) return false;
  if (pastSubmission(row)) return true;
  const { data } = row;
  if (!data) return false;
  return ["messageFlow", "sample1", "sample2"].every((key) =>
    present(data, key),
  );
}

export function pendingRegistrationStep(snapshot: OnboardingSnapshot): "texting" | "business" | null {
  const { company, registration } = snapshot;
  if (!company || !owesUsRegistration(company)) return null;
  const campaign = registration?.campaign ?? company.registration.campaign;
  if (campaign?.status === "approved") return null;
  const brand = registration?.brand ?? company.registration.brand;
  if (!brandRowComplete(brand)) return "business";
  return campaignRowComplete(campaign) ? null : "texting";
}

function rejectedRegistrationStep(snapshot: OnboardingSnapshot): "business" | "texting" | null {
  const { company, registration } = snapshot;
  if (company?.subscription_status !== "canceled" || !owesUsRegistration(company)) return null;
  const brand = registration?.brand ?? company.registration.brand;
  const campaign = registration?.campaign ?? company.registration.campaign;
  if (brand?.status === "rejected" && !brandRowComplete(brand)) return "business";
  return campaign?.status === "rejected" && !campaignRowComplete(campaign) ? "texting" : null;
}

// ---------------------------------------------------------------------------
// Step machine
// ---------------------------------------------------------------------------

/** Subscription states that mean "checkout already happened and stuck". */
const PAID_STATUSES: ReadonlySet<SubscriptionStatus> = new Set([
  "active",
  "past_due",
  "unpaid",
]);

export function hasPaid(status: SubscriptionStatus): boolean {
  return PAID_STATUSES.has(status);
}

/** Before payment, and after it: each half has its own dots. */
const SIGNUP_STEPS: readonly WizardStep[] = ["name", "number", "plan"];
const REGISTRATION_STEPS: readonly WizardStep[] = ["business", "texting"];

function stepsAround(step: WizardStep): readonly WizardStep[] {
  return REGISTRATION_STEPS.includes(step) ? REGISTRATION_STEPS : SIGNUP_STEPS;
}

/** Post-payment setup is finished: number live + US gate open (or N/A). */
export function setupComplete(snapshot: OnboardingSnapshot): boolean {
  const { company } = snapshot;
  if (!company) return false;
  const numberActive = company.numbers.some((n) => n.status === "active");
  if (!numberActive) return false;
  if (!owesUsRegistration(company)) return true;
  const { campaign } = company.registration;
  return campaign?.status === "approved" && campaign.deactivated_at === null;
}

/**
 * Where a resuming user belongs (G7: state persisted server-side, resumable).
 * Every §4.1 phase maps to exactly one surface.
 */
export function resolveOnboardingLocation(
  snapshot: OnboardingSnapshot,
): OnboardingLocation {
  const { company, draft } = snapshot;

  if (!company) {
    return { kind: "step", step: draft.name?.trim() ? "number" : "name" };
  }

  if (hasPaid(company.subscription_status)) {
    if (setupComplete(snapshot)) return { kind: "inbox" };
    const step = snapshot.canManageRegistration ? pendingRegistrationStep(snapshot) : null;
    return step ? { kind: "step", step } : { kind: "setting-up" };
  }

  const step = snapshot.canManageRegistration ? rejectedRegistrationStep(snapshot) : null;
  return { kind: "step", step: step ?? "plan" };
}

/**
 * May this step render right now? False → the guard redirects to
 * resolveOnboardingLocation. Back-navigation to still-editable steps stays
 * allowed (G7: back always available).
 */
export function stepAllowed(
  step: WizardStep,
  snapshot: OnboardingSnapshot,
): boolean {
  const { company } = snapshot;

  if (step === "name") {
    // The workspace name is fixed at creation here (it stays editable later in
    // Settings). Locking it keeps the pre-company draft the single source.
    return company === null;
  }

  if (step === "number") {
    // Country / area code / number stay editable until CHECKOUT, not just until
    // company creation (#79): the plan-step summary already PATCHes them
    // pre-checkout, so a customer who picked the wrong country can step Back and
    // switch. This mirrors the server PATCH gate (routes/companies.ts) EXACTLY:
    // only the never-checked-out states. A 'canceled' company already ordered
    // its number, so it locks like a paid one (the server would 409 an edit).
    return (
      company === null
        ? Boolean(snapshot.draft.name?.trim())
        : company.subscription_status === "incomplete" ||
          company.subscription_status === "incomplete_expired"
    );
  }

  if (company === null) return false;

  if (hasPaid(company.subscription_status)) {
    if (!snapshot.canManageRegistration) return false;
    const pending = pendingRegistrationStep(snapshot);
    // Until it is sent, somebody can go back from the last step and mend a detail.
    const brand = snapshot.registration?.brand ?? company.registration.brand;
    return pending === step || (step === "business" && pending === "texting" && brand?.status === "draft");
  }

  const rejectedStep = snapshot.canManageRegistration ? rejectedRegistrationStep(snapshot) : null;
  return step === (rejectedStep ?? "plan");
}

/** The business details are asked for on three short screens, one dot each. */
export const BUSINESS_PARTS = ["legal", "address", "contact"] as const;
export type BusinessPart = (typeof BUSINESS_PARTS)[number];

/** Each part has its own address, so the browser's back button works too. */
export function businessPartHref(part: BusinessPart): string {
  return part === "legal" ? "/onboarding/business" : `/onboarding/business?part=${part}`;
}

/** Bringing a number takes four more screens, one dot each. */
export const PORT_SUB_STEPS = ["number", "carrier", "address", "timing"] as const;
export type PortSubStep = (typeof PORT_SUB_STEPS)[number];

/** Progress-dots position: 1-based, within the half this step belongs to. */
export function stepProgress(
  step: WizardStep,
  at: { part?: BusinessPart; port?: PortSubStep; bringsNumber?: boolean } = {},
): { index: number; total: number } {
  const screens = stepsAround(step).flatMap((s) => {
    if (s === "business") return BUSINESS_PARTS.map((p) => `business/${p}`);
    if (s === "number" && (at.port || at.bringsNumber)) return ["number", ...PORT_SUB_STEPS.map((p) => `port/${p}`)];
    return [s];
  });
  let screen: string = step;
  if (step === "business") screen = `business/${at.part ?? "legal"}`;
  else if (at.port) screen = `port/${at.port}`;
  return { index: screens.indexOf(screen) + 1, total: screens.length };
}

export function pathForLocation(location: OnboardingLocation): string {
  if (location.kind === "inbox") return "/inbox";
  if (location.kind === "setting-up") return "/onboarding/setting-up";
  return `/onboarding/${location.step}`;
}

/**
 * The destination for a step's Back link: the nearest PRECEDING step
 * the guard would actually let the user render, or null when nothing editable
 * sits behind this one.
 *
 * Why not just hardcode the previous step: `name` and `number` LOCK the moment
 * the company is created (stepAllowed → false once `company !== null`, because
 * name/country/area code are fixed at creation). A back link pointing straight
 * at a locked step makes the guard bounce the user forward again — the reported
 * "Back does nothing on /onboarding/plan" (CA-no-US, whose only preceding steps
 * are the locked name/number). Resolving to a genuinely-allowed step, or hiding
 * the Back link when there is none, keeps G7's "back is always honest".
 */
export function previousStepHref(
  step: WizardStep,
  snapshot: OnboardingSnapshot,
): string | null {
  const steps = stepsAround(step);
  const at = steps.indexOf(step);
  for (let i = at - 1; i >= 0; i -= 1) {
    if (stepAllowed(steps[i], snapshot)) return `/onboarding/${steps[i]}`;
  }
  return null;
}

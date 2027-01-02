/**
 * #398 — a number leaving us.
 *
 * `porting.ts` handles a number coming IN. Until this existed, nothing handled
 * one going OUT: the `phone_numbers` row stayed active, assigned and billable,
 * texts and calls simply stopped arriving, and we kept charging. An absence is
 * the one failure this product cannot detect on its own (#387), so the carrier
 * telling us is the only signal there is.
 *
 * WHY THE PENDING ALERT IS THE POINT. A port-out completes days after it is
 * requested. Alerting only on completion answers "why did they leave" — useful
 * for churn, useless for the case that actually matters. Port-out fraud is how
 * a business phone number is stolen, and after `ported` there is nothing to
 * stop: every text a homeowner sends that number (an address, a gate code, when
 * the house is empty) goes to whoever holds it. So the FIRST notice we can act
 * on is the one we alert loudest about, and we alert on it even though most
 * port-outs are legitimate customers leaving, because the cost of a needless
 * email is an email.
 *
 * OPERATOR STEP, and this is load-bearing: Telnyx does not send port-out
 * notifications unless they are switched on. Account Settings → Advanced
 * Features → Notifications → a profile, a webhook channel pointing at
 * `/webhooks/telnyx`, and a "Port Out Notifications" setting bound to both.
 * Without that this file never runs, which is why the deploy reference carries
 * it as a step rather than a footnote.
 */
import { formatNanpNumber } from "@loonext/shared";
import type { SupabaseClient } from "@supabase/supabase-js";

import { recordAudit } from '../audit/log';
import type { AuditAction } from '../audit/log';
import { getDb } from "../db";
import { emailTeam, inBothLanguages } from "../email/readers";
import type { WriteEmail } from "../email/readers";
import { pushNumberNotice } from "../notifications/number-notice";
import { opsNotice } from '../observability/capture';
import type { OpsNotice } from '../observability/capture';
import type { Env } from "../env";
import type { TelnyxEvent } from "../messaging/types";

/**
 * Telnyx port-out statuses. `pending` and `authorized` are the actionable
 * window; `ported` is the terminal one that changes our state. The rest are the
 * port failing or being withdrawn, which is good news and still worth a line in
 * the audit log.
 */
export type PortOutStatus =
  | "pending"
  | "authorized"
  | "ported"
  | "rejected"
  | "rejected-pending"
  | "canceled";

/** The statuses where a human still has time to do something about it. */
const ACTIONABLE = new Set<string>(["pending", "authorized"]);

export interface PortOutNotice {
  portoutId: string;
  status: string;
  phoneNumbers: string[];
  carrierName: string | null;
  focDate: string | null;
}

/**
 * Pull what we need out of a `portout.*` payload, defensively — a webhook we
 * cannot parse must never throw inside the dispatcher and cost us the retry.
 */
export function parsePortOutEvent(event: TelnyxEvent): PortOutNotice | null {
  const payload = (event?.data?.payload ?? {}) as Record<string, unknown>;
  const portoutId =
    typeof payload.portout_id === "string"
      ? payload.portout_id
      : (typeof payload.id === "string"
        ? payload.id
        : null);
  const status = typeof payload.status === "string" ? payload.status : null;
  const raw = payload.phone_numbers;
  const phoneNumbers = Array.isArray(raw)
    ? raw.filter((n): n is string => typeof n === "string" && n.length > 0)
    : [];
  if (!portoutId || !status || phoneNumbers.length === 0) return null;
  return {
    portoutId,
    status,
    phoneNumbers,
    carrierName:
      typeof payload.carrier_name === "string" ? payload.carrier_name : null,
    focDate: typeof payload.foc_date === "string" ? payload.foc_date : null,
  };
}

export function numberLeavesCopy(companyName: string, e164: string, status: string): WriteEmail {
  const number = formatNanpNumber(e164);
  if (status === "ported") {
    return inBothLanguages({
      en: [
        `${number} has left ${companyName}`,
        `${number} is with another provider now, so it gets no texts or calls in Loonext any more. ` +
          "Your conversations stay, and nothing was deleted.",
        "If you didn't ask for this, reply to this email today. Call the provider it moved to as well, " +
          "because both have to deal with it.",
      ],
      "fr-CA": [
        `Le ${number} a quitté ${companyName}`,
        `Le ${number} est maintenant chez un autre fournisseur. Il ne reçoit donc plus de textos ni ` +
          "d’appels dans Loonext. Vos conversations restent, et rien n’a été supprimé.",
        "Si vous ne l’avez pas demandé, répondez à ce courriel aujourd’hui. Appelez aussi le " +
          "fournisseur qui a maintenant le numéro, car les deux doivent s’en occuper.",
      ],
    });
  }
  return inBothLanguages({
    en: [
      `Somebody asked to move ${number} away from ${companyName}`,
      `Another provider asked for ${number}. Nothing has changed yet, and the number still works here.`,
      "If this wasn't you, reply to this email today. Once the number has moved, every text and call " +
        "from your customers goes to whoever asked for it.",
      "If it was you, there is nothing to do.",
    ],
    "fr-CA": [
      `Quelqu’un veut transférer le ${number} hors de ${companyName}`,
      `Un autre fournisseur demande le ${number}. Rien n’a encore changé, et le numéro fonctionne ` +
        "toujours ici.",
      "Si ce n’est pas vous, répondez à ce courriel aujourd’hui. Une fois le numéro transféré, tous " +
        "les textos et les appels de vos clients iront à la personne qui l’a demandé.",
      "Si c’est vous, vous n’avez rien à faire.",
    ],
  });
}

/** Ids only: the number itself and the company's name stay out of telemetry. */
function portOutNotice(
  companyId: string | null,
  phoneNumberId: string | null,
  notice: PortOutNotice,
): OpsNotice {
  const actionable = ACTIONABLE.has(notice.status);
  return {
    key: "port-out",
    level: actionable ? "error" : "warning",
    summary: `A number port-out is ${notice.status}`,
    detail:
      `company ${companyId ?? "unmatched"}, phone_number ${phoneNumberId ?? "unmatched"}, ` +
      `port-out ${notice.portoutId}, gaining carrier ${notice.carrierName ?? "unknown"}, ` +
      `FOC date ${notice.focDate ?? "unknown"}`,
    action: actionable
      ? "This is the window: the port has not completed. If the customer did not request " +
        "it, dispute it with the carrier now; after it completes every customer text to " +
        "that number reaches whoever took it. If it is the customer, they are leaving and " +
        "still paying, and this is the only day the conversation is worth having."
      : (notice.status === "ported"
        ? "The number is gone and marked ported_out. Check whether the subscription should follow."
        : "The port did not go through and the number is untouched. Nothing to do."),
  };
}

/**
 * Handle one `portout.*` webhook.
 *
 * Never throws for a payload we cannot use: the dispatcher acks Telnyx, and a
 * malformed notice must not wedge the retry queue behind it.
 */
export async function handlePortOutEvent(
  env: Env,
  event: TelnyxEvent,
): Promise<void> {
  const notice = parsePortOutEvent(event);
  if (!notice) return;

  const db = getDb(env);
  for (const phone of notice.phoneNumbers) {
    await handleOneNumber(env, db, notice, phone);
  }
}

async function handleOneNumber(
  env: Env,
  db: SupabaseClient,
  notice: PortOutNotice,
  phone: string,
): Promise<void> {
  const { data: rows, error } = await db
    .from("phone_numbers")
    .select("id,company_id,status,companies(name)")
    .eq("number_e164", phone)
    // A row that was released or has already moved away is a former holder's.
    .in("status", ["active", "suspended"])
    .limit(1);
  if (error) throw new Error(`port-out number lookup failed: ${error.message}`);

  const row = (rows ?? [])[0] as unknown as
    | {
        id: string;
        company_id: string;
        status: string;
        companies: { name: string } | null;
      }
    | undefined;
  const companyId = row?.company_id ?? null;
  const companyName = row?.companies?.name ?? "an unmatched number";

  // Ledger-first, exactly like the grace notices: claim the (portout, status,
  // number) or stop. A replayed webhook must never send a second alert.
  const { data: claimed, error: claimError } = await db.rpc(
    "claim_port_out_notice",
    {
      p_portout_id: notice.portoutId,
      p_status: notice.status,
      p_phone_e164: phone,
      p_company_id: companyId,
      p_carrier_name: notice.carrierName,
      p_foc_date: notice.focDate,
    },
  );
  if (claimError) {
    throw new Error(`port-out claim failed: ${claimError.message}`);
  }
  if (claimed !== true) return; // already seen

  // The number is actually gone: stop treating it as ours.
  if (notice.status === "ported" && row) {
    const { error: updateError } = await db
      .from("phone_numbers")
      .update({ status: "ported_out", ported_out_at: new Date().toISOString() })
      .eq("id", row.id);
    if (updateError) {
      throw new Error(`port-out status update failed: ${updateError.message}`);
    }
  }

  if (companyId) {
    // #345/D22: a number leaving is a lifecycle transition, and the actor is a
    // carrier rather than a person — which is exactly the class #424 says we
    // have no state for. The row is the state.
    await recordAudit(db, {
      companyId,
      actorUserId: null,
      action: `number.port_out.${notice.status}` as AuditAction,
      targetType: "phone_number",
      targetId: row?.id ?? null,
      before: { status: row?.status ?? null },
      after: {
        status: notice.status === "ported" ? "ported_out" : (row?.status ?? null),
        portout_id: notice.portoutId,
        carrier_name: notice.carrierName,
        foc_date: notice.focDate,
      },
    });
  }

  await opsNotice(env, portOutNotice(companyId, row?.id ?? null, notice));

  // The customer hears about the states that matter to them: someone is taking
  // the number, or it is gone. A rejected port is our problem, not theirs.
  const tellCustomer = ACTIONABLE.has(notice.status) || notice.status === "ported";
  if (!companyId || !tellCustomer) return;

  // First, because the hours before a number leaves are the only ones anybody can use to stop it.
  await pushNumberNotice(env, db, {
    companyId,
    kind: notice.status === "ported" ? "numberLeft" : "numberLeaving",
    number: phone,
  });

  await emailTeam(
    env, db, companyId, "numbers.manage",
    numberLeavesCopy(companyName, phone, notice.status),
    { critical: true },
  );
}

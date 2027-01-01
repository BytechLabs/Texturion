import type { MemberRole } from "@loonext/shared";
import { roleHasCapability } from "@loonext/shared";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Context } from "hono";

import { ApiError, OUTBOUND_DESTINATION_REFUSAL } from "../../http/errors";
import { unwrap } from "./http";
import { normalizeNanpPhone } from "./phone";

const NUMBER_OWNER_CONFLICT = "Number is already assigned to a contact";

export interface ContactNumberOwner {
  requested_number: string;
  id: string;
  phone_e164: string;
  name: string | null;
  deleted_at: string | null;
}

export async function contactNumberOwners(db: SupabaseClient, companyId: string, phones: string[]) {
  return unwrap<ContactNumberOwner[]>(await db.rpc("api_contact_number_owners", {
    p_company_id: companyId,
    p_numbers: phones,
  }), "contact number owners");
}

export async function contactNumberOwner(db: SupabaseClient, companyId: string, phone: string) {
  return (await contactNumberOwners(db, companyId, [phone]))[0] ?? null;
}

/** Saving or texting a customer brings them out of the Trash, which needs `records.delete`. */
export function contactInTrash() {
  return new ApiError(
    "forbidden",
    "This contact is in the Trash. Ask an owner or admin to restore it.",
    { key: "apiRefusals.contactInTrash" },
  );
}

/**
 * Before a contact found by its number is saved again: refuses when it is in the
 * Trash and this role may not restore it. One that was deleted forever isn't in
 * the Trash any more, so its number is free for a new contact.
 *
 * Says whether saving it brings it out of the Trash.
 */
export async function refuseContactInTrash(
  db: SupabaseClient,
  companyId: string,
  contact: ContactNumberOwner,
  role: MemberRole,
): Promise<boolean> {
  if (contact.deleted_at === null) return false;
  const rows = unwrap<{ id: string }[]>(
    await db
      .from("contacts")
      .select("id")
      .eq("company_id", companyId)
      .eq("id", contact.id)
      .not("deleted_at", "is", null)
      .is("purged_at", null)
      .limit(1),
    "contact in trash lookup",
  );
  const inTrash = rows.length > 0;
  if (inTrash && !roleHasCapability(role, "records.delete")) throw contactInTrash();
  return inTrash;
}

export async function selectedContactNumber(db: SupabaseClient, companyId: string, contactId: string, requested: string) {
  const phone = normalizeNanpPhone(requested);
  if (!phone) {
    throw new ApiError(
      "validation_failed", OUTBOUND_DESTINATION_REFUSAL.message, OUTBOUND_DESTINATION_REFUSAL,
    );
  }
  const owner = await contactNumberOwner(db, companyId, phone);
  if (owner?.id !== contactId || owner.deleted_at) {
    throw new ApiError("validation_failed", "That number is not on this contact.");
  }
  return phone;
}

export function contactNumberConflict(error: { code?: string; message: string; details?: string } | null) {
  if (error?.code === "23505" && error.message === NUMBER_OWNER_CONFLICT) return error.details ?? null;
  return null;
}

export function contactNumberTaken(c: Context, ownerId: string) {
  return c.json({
    error: {
      code: "validation_failed",
      message: "That number is already on file under another contact.",
      existing_contact_id: ownerId,
    },
  }, 422);
}

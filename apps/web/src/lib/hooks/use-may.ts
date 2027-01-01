"use client";

import { roleHasCapability } from "@loonext/shared";

import { useActiveCompany } from "@/lib/company/provider";

/**
 * D335: somebody is offered only what they may do. A control that the server would
 * refuse isn't drawn. Most of them ask here themselves, so no screen can forget.
 */

/** May they see customers at all. A bookkeeper sees the bill and nothing of the work. */
export function useCanSeeCustomers(): boolean {
  return roleHasCapability(useActiveCompany().role, "conversations.read");
}

/** May they change anything about the work: tasks, contacts, notes, what is done. */
export function useCanWrite(): boolean {
  return roleHasCapability(useActiveCompany().role, "conversations.note");
}

/** May they text and call customers. */
export function useCanReachCustomers(): boolean {
  return roleHasCapability(useActiveCompany().role, "conversations.send");
}

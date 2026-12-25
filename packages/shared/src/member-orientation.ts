import { roleHasCapability } from './capabilities';
import type { MemberRole } from './capabilities';

/**
 * #286 — who is shown the joining orientation, and when.
 *
 * "An invited member sees a short, skippable, member-specific orientation on
 * first sign-in." The decision is three lines and it is on three clients, so
 * it lives here rather than three times: a phone that disagrees with the web
 * about whether somebody is new shows them the flow twice, or never.
 */

/**
 * Show the joining orientation?
 *
 * `oriented` is the server's answer for THIS membership (api_member_firsts),
 * so a skip on a phone is a skip on the laptop too. Undefined means the read
 * has not landed: show nothing rather than flashing it at somebody who has been
 * here for months.
 *
 * The audience is the one #405 already drew for the first-run checklist —
 * somebody who answers customers and does not run the workspace. Not a
 * filtered version of the owner's flow but a different one, for the same
 * reason: the owner walked a five-step wizard and chose this product, and the
 * member was told to use it.
 *
 * Deliberately NOT shown to a read-only observer or a bookkeeper. It is about
 * answering customers, which neither of them does.
 */
export function shouldShowOrientation(
  role: MemberRole | null | undefined,
  oriented: boolean | undefined,
): boolean {
  if (oriented !== false) return false;
  if (role == null) return false;
  if (roleHasCapability(role, "settings.manage")) return false;
  return roleHasCapability(role, "conversations.send");
}

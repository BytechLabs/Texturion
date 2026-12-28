/**
 * Everything Lou may propose, and everything it may never touch (D267).
 *
 * Lou changes nothing by itself. It writes down a request to one of the routes below,
 * a person presses, and the server sends that request through the route as that person,
 * so the route's own permission check and body rules decide. Each row therefore carries
 * the route's own capability and the very schema its handler parses: the test beside
 * this file reads the routes and fails when either differs, and when a new route that
 * changes something is in neither list.
 *
 * A new route starts in `LOU_NEVER`. Moving one up is a decision about what a person
 * must see before it happens, so make it on purpose.
 */
import { z } from "zod";

import type { Capability, MemberRole } from "@loonext/shared";
import { roleHasCapability } from "@loonext/shared";

import {
  putSchema as appointmentRemindersPutSchema,
} from "../routes/appointment-reminders";
import {
  blockSchema as blockedSendersBlockSchema,
} from "../routes/blocked-senders";
import {
  composeSchema as composeComposeSchema,
} from "../routes/compose";
import {
  addressChangeSchema as contactsAddressChangeSchema,
  addressSchema as contactsAddressSchema,
  attachContactTagSchema as contactsAttachContactTagSchema,
  bulkContactsSchema as contactsBulkContactsSchema,
  contactPhoneSchema as contactsContactPhoneSchema,
  createSchema as contactsCreateSchema,
  fieldDefsSchema as contactsFieldDefsSchema,
  mergeSchema as contactsMergeSchema,
  patchSchema as contactsPatchSchema,
} from "../routes/contacts";
import {
  attachTagSchema as conversationsAttachTagSchema,
  bulkSchema as conversationsBulkSchema,
  noteSchema as conversationsNoteSchema,
  patchSchema as conversationsPatchSchema,
  snoozeSchema as conversationsSnoozeSchema,
} from "../routes/conversations";
import {
  request as dispatchRequest,
  shiftRequest as dispatchShiftRequest,
} from "../routes/dispatch";
import {
  phaseSchema as jobPhotosPhaseSchema,
  shareSchema as jobPhotosShareSchema,
} from "../routes/job-photos";
import {
  createSchema as leadSourcesCreateSchema,
  patchSchema as leadSourcesPatchSchema,
} from "../routes/lead-sources";
import {
  messagePatchSchema as messagesMessagePatchSchema,
  sendSchema as messagesSendSchema,
} from "../routes/messages";
import {
  paidSchema as moneyOwedPaidSchema,
  recordSchema as moneyOwedRecordSchema,
} from "../routes/money-owed";
import {
  createSchema as paymentsCreateSchema,
} from "../routes/payments";
import {
  hoursRequest as plannerHoursRequest,
  saveRequest as plannerSaveRequest,
  timeOffGone as plannerTimeOffGone,
  timeOffRequest as plannerTimeOffRequest,
} from "../routes/planner";
import {
  createForOneSchema as quotesCreateForOneSchema,
  declineSchema as quotesDeclineSchema,
  editDraftSchema as quotesEditDraftSchema,
  remindersSchema as quotesRemindersSchema,
} from "../routes/quotes";
import {
  dropOffersSchema as scheduledMessagesDropSchema,
  restoreSchema as scheduledMessagesRestoreSchema,
  scheduleSchema as scheduledMessagesScheduleSchema,
  sendOffersSchema as scheduledMessagesSendSchema,
  updateSchema as scheduledMessagesUpdateSchema,
} from "../routes/scheduled-messages";
import {
  mergeSchema as tagsMergeSchema,
  patchSchema as tagsPatchSchema,
} from "../routes/tags";
import {
  commentSchema as taskActivityCommentSchema,
} from "../routes/task-activity";
import {
  addSchema as taskChecklistAddSchema,
  changeSchema as taskChecklistChangeSchema,
} from "../routes/task-checklist";
import {
  linkSchema as taskReferencesLinkSchema,
} from "../routes/task-references";
import {
  confirmationSchema as tasksConfirmationSchema,
  createSchema as tasksCreateSchema,
  patchSchema as tasksPatchSchema,
  remindersSchema as tasksRemindersSchema,
  taskBulkSchema as tasksTaskBulkSchema,
  taskTagBodySchema as tasksTaskTagBodySchema,
} from "../routes/tasks";
import {
  createSchema as templatesCreateSchema,
  patchSchema as templatesPatchSchema,
} from "../routes/templates";
import {
  bulkDeleteSchema as trashBulkDeleteSchema,
  restoreSchema as trashRestoreSchema,
} from "../routes/trash";

/**
 * What a person must see before the change happens.
 *
 * - `customer_or_money`: it reaches a customer or records money. One press for each,
 *   with the exact words or amount in view. Never done without the press.
 * - `crew_change`: it stays inside the crew and the old values can be put back. A set
 *   of them takes one press, and Undo follows.
 * - `careful`: it stays inside the crew, and it is a setting, a deletion or a merge.
 *   One press for each, and no way to switch the press off.
 */
export type LouPress = "customer_or_money" | "crew_change" | "careful";

export interface LouOperation {
  /** `METHOD /v1/path`, as the server mounts it. */
  readonly op: string;
  readonly press: LouPress;
  /** The capability the route asks for. Lou offers the operation only to a role that holds it. */
  readonly capability: Capability;
  /** What it does, for the model. */
  readonly says: string;
  /** The schema the route parses its body with, or `null` when it takes none. */
  readonly body: z.ZodType | null;
  /** The schema the route parses its query string with, or `null` when it asks for none. */
  readonly query: z.ZodType | null;
}

function row(
  op: string,
  press: LouPress,
  capability: Capability,
  says: string,
  body: z.ZodType | null,
  query: z.ZodType | null = null,
): LouOperation {
  return { op, press, capability, says, body, query };
}

export const LOU_OPERATIONS: readonly LouOperation[] = [
  row("PUT /v1/appointment-reminders", "careful", "settings.manage", "Set the rules for the texts customers get before a visit.", appointmentRemindersPutSchema),
  row("DELETE /v1/attachments/:id", "careful", "conversations.note", "Move a file on a note, comment or task to the Trash.", null),
  row("POST /v1/blocked-senders", "crew_change", "conversations.note", "Block a phone number from texting or calling the business.", blockedSendersBlockSchema),
  row("DELETE /v1/blocked-senders/:id", "crew_change", "conversations.note", "Unblock a phone number.", null),
  row("POST /v1/conversations", "customer_or_money", "conversations.send", "Start a conversation with a customer by sending a first text.", composeComposeSchema),
  row("POST /v1/contacts", "crew_change", "conversations.note", "Add a customer.", contactsCreateSchema),
  row("PATCH /v1/contacts/:id", "crew_change", "conversations.note", "Change a customer: name, email, notes, lead source or custom fields.", contactsPatchSchema),
  row("DELETE /v1/contacts/:id", "careful", "records.delete", "Move a customer to the Trash.", null),
  row("POST /v1/contacts/:id/merge", "careful", "settings.manage", "Merge another customer into this one.", contactsMergeSchema),
  row("POST /v1/contacts/:id/unmerge", "careful", "settings.manage", "Take back the last merge on this customer.", null),
  row("POST /v1/contacts/:id/tags", "crew_change", "conversations.note", "Put a tag on a customer.", contactsAttachContactTagSchema),
  row("DELETE /v1/contacts/:id/tags/:tag_id", "crew_change", "conversations.note", "Take a tag off a customer.", null),
  row("POST /v1/contacts/bulk", "careful", "conversations.note", "Tag, untag or move to the Trash a set of customers, named by id.", contactsBulkContactsSchema),
  row("POST /v1/contacts/:id/phones", "crew_change", "conversations.note", "Add another phone number to a customer.", contactsContactPhoneSchema),
  row("POST /v1/contacts/:id/phones/:phoneId/make-primary", "crew_change", "conversations.note", "Make one of a customer's numbers the main one.", null),
  row("DELETE /v1/contacts/:id/phones/:phoneId", "crew_change", "conversations.note", "Remove one of a customer's other phone numbers.", null),
  row("POST /v1/contacts/:id/addresses", "crew_change", "conversations.note", "Add an address to a customer.", contactsAddressSchema),
  row("PATCH /v1/contacts/:id/addresses/:addressId", "crew_change", "conversations.note", "Change one of a customer's addresses.", contactsAddressChangeSchema),
  row("DELETE /v1/contacts/:id/addresses/:addressId", "crew_change", "conversations.note", "Remove one of a customer's addresses.", null),
  row("PUT /v1/contact-fields", "careful", "settings.manage", "Set which custom fields a customer has.", contactsFieldDefsSchema),
  row("POST /v1/conversations/bulk", "crew_change", "conversations.note", "Mark read, set the status, assign, mark as spam, tag or untag a set of conversations, named by id.", conversationsBulkSchema),
  row("PATCH /v1/conversations/:id", "crew_change", "conversations.note", "Change a conversation: its status or who it is assigned to.", conversationsPatchSchema),
  row("POST /v1/conversations/:id/notes", "crew_change", "conversations.note", "Write a note for the crew in a conversation. The customer never sees it.", conversationsNoteSchema),
  row("POST /v1/conversations/:id/snooze", "crew_change", "conversations.note", "Put a conversation aside until a time.", conversationsSnoozeSchema),
  row("DELETE /v1/conversations/:id/snooze", "crew_change", "conversations.note", "Bring a conversation back now.", null),
  row("POST /v1/conversations/:id/tags", "crew_change", "conversations.note", "Put a tag on a conversation.", conversationsAttachTagSchema),
  row("DELETE /v1/conversations/:id/tags/:tag_id", "crew_change", "conversations.note", "Take a tag off a conversation.", null),
  row("PUT /v1/dispatch/shifts", "careful", "settings.manage", "Set a crew member's shift on a weekday.", dispatchShiftRequest),
  row("POST /v1/dispatch/publish", "crew_change", "conversations.note", "Publish a plan for the days: who does which task and when. The crew is told.", dispatchRequest),
  row("POST /v1/tasks/:id/photos/share", "customer_or_money", "conversations.send", "Make a link a customer can open to see a task's photos.", jobPhotosShareSchema),
  row("POST /v1/tasks/:id/photos/send", "customer_or_money", "conversations.send", "Text the customer the link to a task's photos.", null),
  row("PATCH /v1/tasks/:id/photos/:noteId", "crew_change", "conversations.note", "Mark a task photo as before or after.", jobPhotosPhaseSchema),
  row("DELETE /v1/tasks/:id/photos/share", "customer_or_money", "conversations.send", "Turn off the customer's link to a task's photos.", null),
  row("POST /v1/lead-sources", "careful", "settings.manage", "Add a place leads come from.", leadSourcesCreateSchema),
  row("PATCH /v1/lead-sources/:id", "careful", "settings.manage", "Rename or retire a lead source.", leadSourcesPatchSchema),
  row("POST /v1/messages/send", "customer_or_money", "conversations.send", "Send a text to the customer in a conversation.", messagesSendSchema),
  row("POST /v1/messages/:id/retry", "customer_or_money", "conversations.send", "Send again a text that failed.", null),
  row("PATCH /v1/messages/:id", "crew_change", "conversations.note", "Mark a text done, pin it, or change the words of your own note.", messagesMessagePatchSchema),
  row("POST /v1/conversations/:id/payments", "customer_or_money", "conversations.send", "Record money a customer paid.", moneyOwedRecordSchema),
  row("POST /v1/payment-requests/:id/paid", "customer_or_money", "conversations.send", "Mark a payment request as paid.", moneyOwedPaidSchema),
  row("POST /v1/payment-requests/:id/unpaid", "customer_or_money", "conversations.send", "Mark a payment request as not paid after all.", null),
  row("POST /v1/payment-requests/:id/remind", "customer_or_money", "conversations.send", "Text the customer a reminder to pay.", null),
  row("POST /v1/conversations/:id/payment-requests", "customer_or_money", "conversations.send", "Ask a customer for a payment by text.", paymentsCreateSchema),
  row("POST /v1/payment-requests/:id/cancel", "customer_or_money", "conversations.send", "Cancel a payment request.", null),
  row("PUT /v1/planner/bookings", "crew_change", "conversations.note", "Book, move or remove visits on the planner, and say who does them.", plannerSaveRequest),
  row("PUT /v1/planner/hours", "careful", "settings.manage", "Set the hours the business works.", plannerHoursRequest),
  row("POST /v1/planner/time-off", "crew_change", "conversations.read", "Add time off for a crew member.", plannerTimeOffRequest),
  row("DELETE /v1/planner/time-off/:id", "crew_change", "conversations.read", "Remove time off.", null, plannerTimeOffGone),
  row("PATCH /v1/quotes/:id", "customer_or_money", "conversations.send", "Change a quote that has not been sent.", quotesEditDraftSchema),
  row("DELETE /v1/quotes/:id", "customer_or_money", "conversations.send", "Delete a quote that has not been sent.", null),
  row("POST /v1/quotes/:id/withdraw", "customer_or_money", "conversations.send", "Withdraw a quote the customer has.", null),
  row("POST /v1/quotes/:id/decline", "customer_or_money", "conversations.send", "Record that the customer said no to a quote.", quotesDeclineSchema),
  row("POST /v1/quotes/:id/undo-acceptance", "customer_or_money", "conversations.send", "Take back the acceptance of a quote.", null),
  row("POST /v1/quotes", "customer_or_money", "conversations.send", "Write a quote as a draft.", quotesCreateForOneSchema),
  row("POST /v1/quotes/:id/send", "customer_or_money", "conversations.send", "Text a quote to the customer.", null),
  row("POST /v1/quotes/:id/remind", "customer_or_money", "conversations.send", "Text the customer a reminder about a quote.", null),
  row("POST /v1/quotes/:id/reminders", "customer_or_money", "conversations.send", "Start or stop the reminders a quote sends by itself.", quotesRemindersSchema),
  row("POST /v1/scheduled-messages", "customer_or_money", "conversations.send", "Schedule a text to a customer for later.", scheduledMessagesScheduleSchema),
  row("POST /v1/scheduled-messages/send", "customer_or_money", "conversations.send", "Send the texts a change to a task offered.", scheduledMessagesSendSchema),
  row("POST /v1/scheduled-messages/drop", "customer_or_money", "conversations.send", "Don't send the texts a change to a task offered.", scheduledMessagesDropSchema),
  row("PATCH /v1/scheduled-messages/:id", "customer_or_money", "conversations.send", "Change a scheduled text: its words or its time.", scheduledMessagesUpdateSchema),
  row("DELETE /v1/scheduled-messages/:id", "customer_or_money", "conversations.send", "Cancel a scheduled text.", null),
  row("POST /v1/scheduled-messages/:id/restore", "customer_or_money", "conversations.send", "Put a cancelled scheduled text back.", scheduledMessagesRestoreSchema),
  row("PATCH /v1/tags/:id", "crew_change", "conversations.note", "Rename or recolour a tag.", tagsPatchSchema),
  row("DELETE /v1/tags/:id", "careful", "settings.manage", "Delete a tag everywhere.", null),
  row("POST /v1/tags/:id/merge", "careful", "settings.manage", "Merge one tag into another.", tagsMergeSchema),
  row("POST /v1/tasks/:id/comments", "crew_change", "conversations.note", "Comment on a task.", taskActivityCommentSchema),
  row("PATCH /v1/tasks/:id/comments/:commentId", "crew_change", "conversations.note", "Change your own comment on a task.", taskActivityCommentSchema),
  row("DELETE /v1/tasks/:id/comments/:commentId", "crew_change", "conversations.note", "Delete your own comment on a task.", null),
  row("POST /v1/tasks/:id/checklist", "crew_change", "conversations.note", "Add a line to a task's checklist.", taskChecklistAddSchema),
  row("PATCH /v1/tasks/:id/checklist/:lineId", "crew_change", "conversations.note", "Tick, untick, reword or move a checklist line.", taskChecklistChangeSchema),
  row("DELETE /v1/tasks/:id/checklist/:lineId", "crew_change", "conversations.note", "Remove a checklist line.", null),
  row("POST /v1/tasks/:id/links", "crew_change", "conversations.note", "Link a task to another task.", taskReferencesLinkSchema),
  row("DELETE /v1/tasks/:id/links/:otherId", "crew_change", "conversations.note", "Unlink two tasks.", null),
  row("POST /v1/tasks", "crew_change", "conversations.note", "Make a task.", tasksCreateSchema),
  row("POST /v1/tasks/bulk", "careful", "conversations.note", "Mark done, assign, set the priority, label or move to the Trash a set of tasks, named by id.", tasksTaskBulkSchema),
  row("PATCH /v1/tasks/:id", "crew_change", "conversations.note", "Change a task: title, details, when it is due, who does it, priority, or done.", tasksPatchSchema),
  row("POST /v1/tasks/:id/tags", "crew_change", "conversations.note", "Put a label on a task.", tasksTaskTagBodySchema),
  row("DELETE /v1/tasks/:id/tags/:tag_id", "crew_change", "conversations.note", "Take a label off a task.", null),
  row("PUT /v1/tasks/:id/confirmation", "customer_or_money", "conversations.note", "Record whether the customer confirmed the visit.", tasksConfirmationSchema),
  row("PUT /v1/tasks/:id/reminders", "customer_or_money", "conversations.note", "Stop or restart the texts a customer gets about a task.", tasksRemindersSchema),
  row("DELETE /v1/tasks/:id", "careful", "records.delete", "Move a task to the Trash.", null),
  row("POST /v1/templates", "careful", "settings.manage", "Save a reply the crew can reuse.", templatesCreateSchema),
  row("PATCH /v1/templates/:id", "careful", "settings.manage", "Change a saved reply.", templatesPatchSchema),
  row("DELETE /v1/templates/:id", "careful", "settings.manage", "Delete a saved reply.", null),
  row("DELETE /v1/messages/:id", "careful", "conversations.note", "Move a text or note to the Trash.", null),
  row("DELETE /v1/conversations/:id", "careful", "records.delete", "Move a conversation to the Trash.", null),
  row("POST /v1/conversations/delete", "careful", "records.delete", "Move a set of conversations to the Trash.", trashBulkDeleteSchema),
  row("DELETE /v1/calls/:id", "careful", "records.delete", "Move a call to the Trash.", null),
  row("POST /v1/trash/restore", "crew_change", "conversations.note", "Bring something back from the Trash.", trashRestoreSchema),
];

/**
 * Routes that change something and that Lou never proposes: the plan and its payment,
 * the team, numbers and their registration, ownership, sign-in and security, keys and
 * webhooks, opt-outs, permanent deletion, imports and exports, live calls, a person's
 * own preferences, and the helpers that only draft.
 */
export const LOU_NEVER: readonly string[] = [
  "DELETE /v1/account",
  "POST /v1/api-keys",
  "DELETE /v1/api-keys/:id",
  "POST /v1/attachments/:id/report",
  "POST /v1/attachments/:id/release",
  "POST /v1/attachments",
  "POST /v1/attachments/urls",
  "POST /v1/billing/checkout",
  "POST /v1/billing/confirm-checkout",
  "POST /v1/billing/cancellation-reason",
  "POST /v1/billing/dismiss-winback",
  "POST /v1/billing/money-back",
  "POST /v1/billing/portal",
  "POST /v1/billing/change-plan",
  "POST /v1/billing/cancel-plan-change",
  "POST /v1/billing/prepay",
  "POST /v1/billing/pause",
  "POST /v1/billing/resume",
  "POST /v1/billing/held-numbers/:id/reinstate",
  "POST /v1/billing/modules",
  "POST /v1/calendar/attention/:id/resolve",
  "POST /v1/calendar/connections/:provider/authorize",
  "POST /v1/calendar/connections/:provider/finish",
  "DELETE /v1/calendar/connections/:id",
  "POST /v1/calendar/feed",
  "DELETE /v1/calendar/feed",
  "POST /v1/calls/browser",
  "POST /v1/companies",
  "POST /v1/company/widget-key/rotate",
  "PATCH /v1/company/ai-settings",
  "PATCH /v1/company",
  "POST /v1/contacts/:id/erase",
  "POST /v1/contacts/import",
  "POST /v1/contacts/import-vcard",
  "POST /v1/contacts/:id/opt-out",
  "POST /v1/contacts/:id/opt-out/revoke",
  "DELETE /v1/contacts/:id/opt-out",
  "POST /v1/ai/outcome",
  "POST /v1/conversations/:id/reply-suggestions",
  "POST /v1/conversations/:id/summary",
  "POST /v1/conversations/:id/wrap-up-transcript",
  "POST /v1/conversations/:id/read",
  "DELETE /v1/conversations/:id/read",
  "PUT /v1/conversations/:id/mute",
  "DELETE /v1/conversations/:id/mute",
  "PUT /v1/conversations/:id/follow",
  "DELETE /v1/conversations/:id/follow",
  "POST /v1/conversations/:id/opt-out",
  "DELETE /v1/conversations/:id/opt-out",
  "POST /v1/conversations/:id/opt-out-hint",
  "POST /v1/contacts/:id/document",
  "POST /v1/device-push-tokens",
  "DELETE /v1/device-push-tokens",
  "POST /v1/dispatch/preview",
  "POST /v1/exports",
  "POST /v1/exports/usage",
  "POST /v1/calls/live/decline-mine",
  "POST /v1/calls/live/:sessionId/transfer",
  "POST /v1/calls/live/:sessionId/transfer/ring-me",
  "POST /v1/calls/live/:sessionId/consult",
  "POST /v1/calls/live/:sessionId/consult/complete",
  "POST /v1/calls/live/:sessionId/consult/cancel",
  "POST /v1/calls/live/:sessionId/ring-me",
  "POST /v1/calls/live/:sessionId/decline",
  "POST /v1/me/oriented",
  "PUT /v1/me/dashboard",
  "PUT /v1/me/dashboard-layout",
  "PATCH /v1/me",
  "POST /v1/me/email/retry",
  "POST /v1/mfa/recovery-codes",
  "POST /v1/mfa/recover",
  "PUT /v1/company/mfa",
  "PUT /v1/notification-prefs",
  "POST /v1/push-subscriptions",
  "DELETE /v1/push-subscriptions/:id",
  "POST /v1/notifications/mark-all-read",
  "POST /v1/notifications/:id/read",
  "POST /v1/notifications/mark-read",
  "POST /v1/numbers/provision",
  "DELETE /v1/numbers/:id",
  "PATCH /v1/numbers/:id/identity",
  "PUT /v1/numbers/:id/access/people/:userId",
  "PUT /v1/numbers/:id/access",
  "POST /v1/numbers/:id/remediate",
  "POST /v1/on-call",
  "DELETE /v1/on-call/:id",
  "POST /v1/on-call/alerts/:id/acknowledge",
  "POST /v1/company/ownership/backup",
  "POST /v1/company/ownership/confirm-code",
  "POST /v1/company/ownership/offer",
  "POST /v1/company/ownership/claim",
  "POST /v1/company/ownership/accept",
  "POST /v1/company/ownership/cancel",
  "POST /v1/payments/account/onboarding",
  "POST /v1/port-requests/check",
  "POST /v1/port-requests",
  "PUT /v1/port-requests/:id",
  "PUT /v1/port-requests/:id/documents",
  "POST /v1/port-requests/:id/submit",
  "POST /v1/port-requests/:id/resubmit",
  "POST /v1/port-requests/:id/cancel",
  "POST /v1/quotes/:id/accept",
  "POST /v1/referrals/dismiss",
  "PUT /v1/registration",
  "POST /v1/registration/submit",
  "POST /v1/registration/otp",
  "POST /v1/registration/otp/resend",
  "POST /v1/registration/enable-us",
  "POST /v1/ring-beacons",
  "POST /v1/saved-views",
  "PATCH /v1/saved-views/:id",
  "DELETE /v1/saved-views/:id",
  "POST /v1/saved-views/reorder",
  "PUT /v1/saved-views/default",
  "POST /v1/sessions/revoke",
  "POST /v1/members/:id/sessions/revoke",
  "POST /v1/support",
  "POST /v1/tasks/:id/subscription",
  "DELETE /v1/tasks/:id/subscription",
  "POST /v1/tasks/enrich",
  "PATCH /v1/members/:id",
  "DELETE /v1/members/me",
  "DELETE /v1/members/:id",
  "POST /v1/invites",
  "POST /v1/invites/:id/resend",
  "PATCH /v1/invites/:id",
  "DELETE /v1/invites/:id",
  "POST /v1/invites/accept",
  "POST /v1/text-enablements",
  "PUT /v1/text-enablements/:id/documents",
  "POST /v1/text-enablements/:id/resubmit",
  "POST /v1/text-enablements/:id/verification-codes",
  "POST /v1/text-enablements/:id/verification-codes/verify",
  "POST /v1/text-enablements/:id/cancel",
  "DELETE /v1/calls/:id/voicemail",
  "DELETE /v1/trash/:kind/:id",
  "POST /v1/voicemail-greetings",
  "POST /v1/voicemail-greetings/capture-call",
  "DELETE /v1/voicemail-greetings/:id",
  "POST /v1/webhooks",
  "PATCH /v1/webhooks/:id",
  "DELETE /v1/webhooks/:id",
  "POST /v1/webhooks/:id/secret",
  "POST /v1/webhooks/:id/test",
  "POST /v1/webrtc/token",
  "DELETE /v1/company",
  "POST /v1/company/reopen",
];

const BY_OP = new Map(LOU_OPERATIONS.map((operation) => [operation.op, operation]));

/** The operation behind `METHOD /v1/path`, or nothing when Lou may not propose it. */
export function louOperation(op: string): LouOperation | undefined {
  return BY_OP.get(op);
}

/** What somebody with this role may be offered. The route still decides at the press. */
export function louOperationsFor(role: MemberRole): LouOperation[] {
  return LOU_OPERATIONS.filter((operation) => roleHasCapability(role, operation.capability));
}

/**
 * A format already says "a UUID" or "a time". The pattern zod adds beside it is a few
 * hundred characters the model pays to read and learns nothing from.
 */
function withoutFormatPatterns(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutFormatPatterns);
  if (typeof value !== "object" || value === null) return value;
  const kept: Record<string, unknown> = {};
  for (const [key, inner] of Object.entries(value)) {
    if (key === "pattern" && "format" in value) continue;
    kept[key] = withoutFormatPatterns(inner);
  }
  return kept;
}

function shapeOf(schema: z.ZodType | null): Record<string, unknown> | null {
  if (schema === null) return null;
  const { $schema: _, ...shape } = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" });
  return withoutFormatPatterns(shape) as Record<string, unknown>;
}

/** What an operation takes, as JSON Schema for the model. `null` where it takes nothing. */
export function louRequestShape(operation: LouOperation): {
  body: Record<string, unknown> | null;
  query: Record<string, unknown> | null;
} {
  return { body: shapeOf(operation.body), query: shapeOf(operation.query) };
}

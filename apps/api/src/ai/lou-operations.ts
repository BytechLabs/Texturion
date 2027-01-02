/**
 * Everything Lou may propose, and the little it may never touch (D267, D324).
 *
 * Lou changes nothing by itself. It writes down a request to one of the routes below,
 * a person presses, and the server sends that request through the route as that person,
 * so the route's own permission check and body rules decide. Each row therefore carries
 * the route's own capability and the very schema its handler parses: the test beside
 * this file reads the routes and fails when either differs, and when a new route that
 * changes something is on no list.
 *
 * Lou may propose whatever a person can do in the app (D324). So a new route gets a row
 * here, with the press that a person must see before it happens. It goes on `LOU_KEPT_OUT`
 * only for one of the reasons written there, and the test beside this file refuses a row
 * for a route of a kind that is kept out: one that asks the person to prove who they are,
 * one only an owner or whoever pays may use, one with no permission in front of it.
 *
 * The route alone does not say what a person must see. Moving a visit is a change to
 * a task, and it can end in a text to the customer who was told the old time. So a
 * row also says how its request can reach a customer, field by field, and
 * `louPressFor` reads the press off the request. A field nobody has looked at counts
 * as reaching one.
 */
import { z } from "zod";

import type { Capability, MemberRole, SettingsSectionId } from "@loonext/shared";
import { roleHasCapability } from "@loonext/shared";

import {
  putSchema as appointmentRemindersPutSchema,
} from "../routes/appointment-reminders";
import {
  blockSchema as blockedSendersBlockSchema,
} from "../routes/blocked-senders";
import {
  attentionResolutionSchema as calendarAttentionResolutionSchema,
} from "../routes/calendar-connections";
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
  muteSchema as conversationsMuteSchema,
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
  dashboardHiddenSchema as meDashboardHiddenSchema,
  dashboardLayoutSchema as meDashboardLayoutSchema,
} from "../routes/me";
import {
  messagePatchSchema as messagesMessagePatchSchema,
  sendSchema as messagesSendSchema,
} from "../routes/messages";
import {
  paidSchema as moneyOwedPaidSchema,
  recordSchema as moneyOwedRecordSchema,
} from "../routes/money-owed";
import {
  markOneReadSchema as notificationsMarkOneReadSchema,
  markReadSchema as notificationsMarkReadSchema,
  prefsSchema as notificationsPrefsSchema,
} from "../routes/notifications";
import {
  shiftSchema as onCallShiftSchema,
} from "../routes/on-call";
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
  createSchema as savedViewsCreateSchema,
  defaultSchema as savedViewsDefaultSchema,
  patchSchema as savedViewsPatchSchema,
  reorderSchema as savedViewsReorderSchema,
} from "../routes/saved-views";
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
  offboardSchema as teamOffboardSchema,
} from "../routes/team";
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
 *   with the exact words or amount in view, or how the customer hears of it where the
 *   words are not the request's own. Never done without the press.
 * - `crew_change`: it stays inside the crew and the old values can be put back. A set
 *   of them takes one press, and Undo follows.
 * - `careful`: it stays inside the crew, and it is a setting, a deletion, a merge, or
 *   a customer's number: which one their texts go to, and who is blocked. One press
 *   for each, with the old and the new in view, and no way to switch the press off.
 *
 * A row asks for this at least. `louPressFor` says what one request takes.
 */
export type LouPress = "customer_or_money" | "crew_change" | "careful";

/**
 * How a change that is not a text can still end in one to a customer. The press says
 * it in the person's language, so these are names and not sentences.
 *
 * - `visit_time`: the text that says a time moved or was cancelled is written and held
 *   until somebody sends it, and the reminders before a visit follow the new time.
 * - `rating_ask`: the customer is asked how the work went.
 * - `texts_return`: texts that were waiting to go are waiting again.
 * - `reminder_words`: the reminders waiting to go before every visit are written again
 *   with the words in the request.
 */
export const LOU_REACHES = ["visit_time", "rating_ask", "texts_return", "reminder_words"] as const;
export type LouReach = (typeof LOU_REACHES)[number];

/**
 * How a request reaches a customer, told from its body.
 *
 * - `always`: whatever it carries.
 * - `fields`: by the fields it carries. A field in neither list reaches every way.
 *   `tied`, when given, names the fields that tie the request to a customer at all:
 *   with none of them there is nobody to text.
 * - `choice`: by the value of one field. A value that is not listed reaches every way.
 */
export type LouReachRule =
  | { readonly by: "always"; readonly ways: readonly LouReach[] }
  | {
      readonly by: "fields";
      readonly quiet: readonly string[];
      readonly reach: Readonly<Record<string, readonly LouReach[]>>;
      readonly tied?: readonly string[];
    }
  | {
      readonly by: "choice";
      readonly field: string;
      readonly values: Readonly<Record<string, readonly LouReach[]>>;
    };

/**
 * Fields that say a person promised something: that the customer agreed to be texted,
 * that a text late at night is meant, that an address is the right one. Only the press
 * can set them, so the model is never told of them and a request that carries one is
 * refused.
 */
export const LOU_PERSON_ONLY: readonly string[] = ["consent_attested", "quiet_hours_confirmed", "confirm_address"];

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
  /** How the request can reach a customer although it is no text, or `null` when it never does. */
  readonly reaches: LouReachRule | null;
  /**
   * Body fields Lou is not told of and may not send, beside `LOU_PERSON_ONLY`: a phone
   * number nobody has saved, "everything that matches" in place of named rows, a
   * customer's time zone, which decides when a text counts as late at night, and a mute's
   * end as a time, where no time at all means for good: Lou picks one of the lengths.
   */
  readonly withheld: readonly string[];
}

function row(
  op: string,
  press: LouPress,
  capability: Capability,
  says: string,
  body: z.ZodType | null,
  query: z.ZodType | null = null,
  more: { reaches?: LouReachRule; withheld?: readonly string[] } = {},
): LouOperation {
  return { op, press, capability, says, body, query, reaches: more.reaches ?? null, withheld: more.withheld ?? [] };
}

const always = (...ways: LouReach[]): { reaches: LouReachRule } => ({ reaches: { by: "always", ways } });

/** A visit that moves or goes: a text to the customer is offered, and reminders follow. */
const VISIT = always("visit_time");

/** Finishing asks for a rating and ends the reminders. Unfinishing starts them again. */
const DONE: readonly LouReach[] = ["rating_ask", "visit_time"];

export const LOU_OPERATIONS: readonly LouOperation[] = [
  row("PUT /v1/appointment-reminders", "customer_or_money", "settings.manage", "Set the rules for the texts customers get before a visit.", appointmentRemindersPutSchema, null, always("reminder_words")),
  row("DELETE /v1/attachments/:id", "careful", "conversations.note", "Move a file on a note, comment or task to the Trash.", null),
  row("POST /v1/blocked-senders", "careful", "conversations.note", "Block a phone number from texting or calling the business.", blockedSendersBlockSchema),
  row("DELETE /v1/blocked-senders/:id", "careful", "conversations.note", "Unblock a phone number.", null),
  row("POST /v1/calendar/attention/:id/resolve", "customer_or_money", "conversations.note", "Settle a visit that the app and a connected calendar disagree on: keep one, move it or cancel it.", calendarAttentionResolutionSchema, null, VISIT),
  row("DELETE /v1/calls/:id/voicemail", "careful", "records.delete", "Move a call's voicemail to the Trash. The call stays.", null),
  row("POST /v1/conversations", "customer_or_money", "conversations.send", "Start a conversation with a saved customer by sending a first text.", composeComposeSchema, null, { withheld: ["phone_e164"] }),
  row("POST /v1/contacts", "careful", "conversations.note", "Add a customer, or change the saved one who has that number.", contactsCreateSchema),
  row("PATCH /v1/contacts/:id", "crew_change", "conversations.note", "Change a customer: name, email, notes, lead source or custom fields.", contactsPatchSchema, null, { withheld: ["timezone"] }),
  row("DELETE /v1/contacts/:id", "careful", "records.delete", "Move a customer to the Trash.", null),
  row("POST /v1/contacts/:id/merge", "careful", "settings.manage", "Merge another customer into this one.", contactsMergeSchema),
  row("POST /v1/contacts/:id/unmerge", "careful", "settings.manage", "Take back the last merge on this customer.", null),
  row("POST /v1/contacts/:id/tags", "crew_change", "conversations.note", "Put a tag on a customer.", contactsAttachContactTagSchema),
  row("DELETE /v1/contacts/:id/tags/:tag_id", "crew_change", "conversations.note", "Take a tag off a customer.", null),
  row("POST /v1/contacts/bulk", "careful", "conversations.note", "Tag, untag or move to the Trash a set of customers, named by id.", contactsBulkContactsSchema),
  row("POST /v1/contacts/:id/phones", "careful", "conversations.note", "Add another phone number to a customer.", contactsContactPhoneSchema),
  row("POST /v1/contacts/:id/phones/:phoneId/make-primary", "careful", "conversations.note", "Make one of a customer's numbers the main one.", null),
  row("DELETE /v1/contacts/:id/phones/:phoneId", "careful", "conversations.note", "Remove one of a customer's other phone numbers.", null),
  row("POST /v1/contacts/:id/addresses", "crew_change", "conversations.note", "Add an address to a customer.", contactsAddressSchema),
  row("PATCH /v1/contacts/:id/addresses/:addressId", "crew_change", "conversations.note", "Change one of a customer's addresses.", contactsAddressChangeSchema),
  row("DELETE /v1/contacts/:id/addresses/:addressId", "crew_change", "conversations.note", "Remove one of a customer's addresses.", null),
  row("PUT /v1/contact-fields", "careful", "settings.manage", "Set which custom fields a customer has.", contactsFieldDefsSchema),
  row("POST /v1/conversations/bulk", "crew_change", "conversations.note", "Mark read, set the status, assign, mark as spam, tag or untag a set of conversations, named by id.", conversationsBulkSchema, null, { withheld: ["filter"] }),
  row("PATCH /v1/conversations/:id", "crew_change", "conversations.note", "Change a conversation: its status or who it is assigned to.", conversationsPatchSchema),
  row("POST /v1/conversations/:id/notes", "crew_change", "conversations.note", "Write a note for the crew in a conversation. The customer never sees it.", conversationsNoteSchema),
  row("POST /v1/conversations/:id/snooze", "crew_change", "conversations.read", "Put a conversation aside until a time.", conversationsSnoozeSchema),
  row("DELETE /v1/conversations/:id/snooze", "crew_change", "conversations.read", "Bring a conversation back now.", null),
  row("POST /v1/conversations/:id/tags", "crew_change", "conversations.note", "Put a tag on a conversation.", conversationsAttachTagSchema),
  row("DELETE /v1/conversations/:id/tags/:tag_id", "crew_change", "conversations.note", "Take a tag off a conversation.", null),
  row("POST /v1/conversations/:id/read", "crew_change", "conversations.read", "Mark a conversation as read for this person.", null),
  row("DELETE /v1/conversations/:id/read", "crew_change", "conversations.read", "Mark a conversation as unread for this person.", null),
  row("PUT /v1/conversations/:id/mute", "crew_change", "conversations.read", "Stop this person's notifications about a conversation, for a while or for good.", conversationsMuteSchema, null, { withheld: ["until"] }),
  row("DELETE /v1/conversations/:id/mute", "crew_change", "conversations.read", "Let a conversation notify this person again.", null),
  row("PUT /v1/conversations/:id/follow", "crew_change", "conversations.read", "Have this person told about everything in a conversation.", null),
  row("DELETE /v1/conversations/:id/follow", "crew_change", "conversations.read", "Stop following a conversation.", null),
  row("PUT /v1/dispatch/shifts", "careful", "settings.manage", "Set a crew member's shift on a weekday.", dispatchShiftRequest),
  row("POST /v1/dispatch/publish", "customer_or_money", "conversations.note", "Publish a plan for the days: who does which task and when. The crew is told. Texts to customers are only offered.", dispatchRequest, null, VISIT),
  row("POST /v1/tasks/:id/photos/share", "customer_or_money", "conversations.send", "Make a link a customer can open to see a task's photos.", jobPhotosShareSchema),
  row("POST /v1/tasks/:id/photos/send", "customer_or_money", "conversations.send", "Text the customer the link to a task's photos.", null),
  row("PATCH /v1/tasks/:id/photos/:noteId", "crew_change", "conversations.note", "Mark a task photo as before or after.", jobPhotosPhaseSchema),
  row("DELETE /v1/tasks/:id/photos/share", "customer_or_money", "conversations.send", "Turn off the customer's link to a task's photos.", null),
  row("POST /v1/lead-sources", "careful", "settings.manage", "Add a place leads come from.", leadSourcesCreateSchema),
  row("PATCH /v1/lead-sources/:id", "careful", "settings.manage", "Rename or retire a lead source.", leadSourcesPatchSchema),
  row("PUT /v1/me/dashboard", "crew_change", "workspace.access", "Hide or show panels on this person's For you page.", meDashboardHiddenSchema),
  row("PUT /v1/me/dashboard-layout", "crew_change", "workspace.access", "Arrange the panels on this person's For you page.", meDashboardLayoutSchema),
  row("DELETE /v1/members/:id", "careful", "team.manage", "Take somebody off the team, and say who gets their open work.", null, teamOffboardSchema),
  row("DELETE /v1/invites/:id", "careful", "team.manage", "Take back an invitation nobody has used.", null),
  row("POST /v1/messages/send", "customer_or_money", "conversations.send", "Send a text to the customer in a conversation.", messagesSendSchema),
  row("POST /v1/messages/:id/retry", "customer_or_money", "conversations.send", "Send again a text that failed.", null),
  row("PATCH /v1/messages/:id", "crew_change", "conversations.note", "Mark a text done, pin it, or change the words of your own note.", messagesMessagePatchSchema, null, {
    reaches: { by: "fields", quiet: ["pinned", "body"], reach: { done: DONE } },
  }),
  row("POST /v1/conversations/:id/payments", "customer_or_money", "conversations.send", "Record money a customer paid.", moneyOwedRecordSchema),
  row("PUT /v1/notification-prefs", "careful", "workspace.access", "Set how and when this person is notified.", notificationsPrefsSchema),
  row("POST /v1/notifications/mark-all-read", "careful", "workspace.access", "Mark every one of this person's notifications as read.", null),
  row("POST /v1/notifications/:id/read", "crew_change", "workspace.access", "Mark one of this person's notifications as read.", notificationsMarkOneReadSchema),
  row("POST /v1/notifications/mark-read", "crew_change", "workspace.access", "Mark this person's notifications up to a time as read.", notificationsMarkReadSchema),
  row("POST /v1/on-call", "careful", "team.manage", "Put somebody on call for a stretch of time.", onCallShiftSchema),
  row("DELETE /v1/on-call/:id", "careful", "team.manage", "Take an on-call shift away.", null),
  row("POST /v1/payment-requests/:id/paid", "customer_or_money", "conversations.send", "Mark a payment request as paid.", moneyOwedPaidSchema),
  row("POST /v1/payment-requests/:id/unpaid", "customer_or_money", "conversations.send", "Mark a payment request as not paid after all.", null),
  row("POST /v1/payment-requests/:id/remind", "customer_or_money", "conversations.send", "Text the customer a reminder to pay.", null),
  row("POST /v1/conversations/:id/payment-requests", "customer_or_money", "conversations.send", "Ask a customer for a payment by text.", paymentsCreateSchema),
  row("POST /v1/payment-requests/:id/cancel", "customer_or_money", "conversations.send", "Cancel a payment request.", null),
  row("PUT /v1/planner/bookings", "customer_or_money", "conversations.note", "Book, move or remove visits on the planner, and say who does them.", plannerSaveRequest, null, VISIT),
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
  row("POST /v1/saved-views", "crew_change", "conversations.read", "Save a view: a list with its filters, for this person or shared with the crew.", savedViewsCreateSchema),
  row("PATCH /v1/saved-views/:id", "crew_change", "conversations.read", "Rename a saved view, change its filters or who sees it.", savedViewsPatchSchema),
  row("DELETE /v1/saved-views/:id", "crew_change", "conversations.read", "Delete a saved view.", null),
  row("POST /v1/saved-views/reorder", "crew_change", "conversations.read", "Put this person's saved views in another order.", savedViewsReorderSchema),
  row("PUT /v1/saved-views/default", "crew_change", "conversations.read", "Choose the view a list opens with for this person.", savedViewsDefaultSchema),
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
  row("POST /v1/tasks", "crew_change", "conversations.note", "Make a task.", tasksCreateSchema, null, {
    reaches: {
      by: "fields",
      quiet: ["message_id", "source_call_id", "independent_source", "title", "contact_id", "conversation_id", "description", "assignee_ids", "assigned_user_id", "address", "priority", "label_ids"],
      reach: { due_at: ["visit_time"], due_on: ["visit_time"], repeat: ["visit_time"] },
      tied: ["message_id", "source_call_id", "conversation_id"],
    },
  }),
  row("POST /v1/tasks/bulk", "careful", "conversations.note", "Mark done, assign, set the priority, label or move to the Trash a set of tasks, named by id.", tasksTaskBulkSchema, null, {
    reaches: {
      by: "choice",
      field: "action",
      values: { mark_done: DONE, mark_undone: DONE, delete: ["visit_time"], assign: [], set_priority: [], add_label: [], remove_label: [] },
    },
    withheld: ["filter"],
  }),
  row("PATCH /v1/tasks/:id", "crew_change", "conversations.note", "Change a task: title, details, when it is due, who does it, priority, or done.", tasksPatchSchema, null, {
    reaches: {
      by: "fields",
      quiet: ["title", "description", "description_was", "assignee_ids", "assigned_user_id", "address", "priority", "scope"],
      reach: { done: DONE, due_at: ["visit_time"], due_on: ["visit_time"], repeat: ["visit_time"], contact_id: ["visit_time"], conversation_id: ["visit_time"] },
    },
  }),
  row("POST /v1/tasks/:id/tags", "crew_change", "conversations.note", "Put a label on a task.", tasksTaskTagBodySchema),
  row("DELETE /v1/tasks/:id/tags/:tag_id", "crew_change", "conversations.note", "Take a label off a task.", null),
  row("POST /v1/tasks/:id/subscription", "crew_change", "conversations.read", "Have this person told about changes to a task.", null),
  row("DELETE /v1/tasks/:id/subscription", "crew_change", "conversations.read", "Stop telling this person about changes to a task.", null),
  row("PUT /v1/tasks/:id/confirmation", "customer_or_money", "conversations.note", "Record whether the customer confirmed the visit.", tasksConfirmationSchema),
  row("PUT /v1/tasks/:id/reminders", "customer_or_money", "conversations.note", "Stop or restart the texts a customer gets about a task.", tasksRemindersSchema),
  row("DELETE /v1/tasks/:id", "customer_or_money", "records.delete", "Move a task to the Trash.", null, null, VISIT),
  row("POST /v1/templates", "careful", "settings.manage", "Save a reply the crew can reuse.", templatesCreateSchema),
  row("PATCH /v1/templates/:id", "careful", "settings.manage", "Change a saved reply.", templatesPatchSchema),
  row("DELETE /v1/templates/:id", "careful", "settings.manage", "Delete a saved reply.", null),
  row("DELETE /v1/messages/:id", "customer_or_money", "conversations.note", "Move a text or note to the Trash.", null, null, VISIT),
  row("DELETE /v1/conversations/:id", "customer_or_money", "records.delete", "Move a conversation to the Trash.", null, null, VISIT),
  row("POST /v1/conversations/delete", "customer_or_money", "records.delete", "Move a set of conversations to the Trash.", trashBulkDeleteSchema, null, VISIT),
  row("DELETE /v1/calls/:id", "customer_or_money", "records.delete", "Move a call to the Trash.", null, null, VISIT),
  row("POST /v1/trash/restore", "crew_change", "conversations.note", "Bring something back from the Trash.", trashRestoreSchema, null, {
    reaches: {
      by: "choice",
      field: "kind",
      values: { task: ["visit_time"], message: ["visit_time"], call: ["visit_time"], conversation: ["visit_time", "texts_return"], voicemail: [], contact: [], file: [] },
    },
  }),
];

/**
 * Why a route that changes something is not Lou's to propose (D324). The list is short on
 * purpose, and each reason is one a person would give: it is their own account, their
 * money, who they let in, a stop that keeps somebody safe, or something only they can say.
 *
 * `says` is for the model, so that Lou can tell the person what it is instead of only
 * saying no. `section` is the settings page where the person does it themselves, by the
 * id all three apps share, or null where it is done on the record itself. An app makes
 * its own link from the id: no address and no value of Lou's is ever part of it.
 */
export type LouKeptOutWhy =
  | "own_account"
  | "billing"
  | "workspace"
  | "who_gets_in"
  | "numbers"
  | "payout_account"
  | "keys_and_apps"
  | "safety_stops"
  | "for_good"
  | "whole_lists"
  | "own_word"
  | "calls";

export const LOU_KEPT_OUT_WHY: Readonly<Record<LouKeptOutWhy, { readonly says: string; readonly section: SettingsSectionId | null; readonly where: string }>> = {
  own_account: { says: "Their own account: name, language, how they sign in, two-step sign-in, signed-in devices, deleting the account.", section: "account", where: "Settings, Account" },
  billing: { says: "The plan and what Loonext charges for it.", section: "billing", where: "Settings, Billing" },
  workspace: { says: "Closing or leaving the workspace, handing it to somebody else, and its sign-in rules.", section: "workspace", where: "Settings, Workspace" },
  who_gets_in: { says: "Who is let in and what they may do: invitations, roles, who may use which number.", section: "team", where: "Settings, Team" },
  numbers: { says: "Getting, moving, registering or giving up a phone number.", section: "numbers", where: "Settings, Numbers" },
  payout_account: { says: "The account that customers' payments are paid into.", section: "payments", where: "Settings, Getting paid" },
  keys_and_apps: { says: "Keys, connections, connected apps and calendars.", section: "webhooks", where: "Settings, Connections" },
  safety_stops: { says: "What keeps somebody safe: a customer's wish not to be texted, a file held as harmful, what AI may do.", section: null, where: "the customer's page, the file itself, or Settings, Lou" },
  for_good: { says: "Deleting something for good.", section: null, where: "the Trash or the customer's page" },
  whole_lists: { says: "Bringing in or taking out a whole list: imports, exports, a customer's whole history as a file.", section: null, where: "the Customers page" },
  own_word: { says: "What only the person can promise or say in their own name: that they will call back, that a customer said yes, a message to Loonext's support.", section: null, where: "the record itself, or Settings, Help" },
  calls: { says: "Calls and recordings: ringing somebody, a live call, a voicemail greeting.", section: null, where: "the app's phone" },
};

/**
 * Routes that change something and that Lou never proposes, by the reason. A route
 * joins one of these only for its reason. Anything else a person can do gets a row
 * above.
 */
export const LOU_KEPT_OUT: Readonly<Record<LouKeptOutWhy, readonly string[]>> = {
  own_account: [
    "DELETE /v1/account",
    "PATCH /v1/me",
    "POST /v1/mfa/proof",
    "DELETE /v1/mfa",
    "POST /v1/mfa/recovery-codes",
    "POST /v1/mfa/recover",
    "POST /v1/sessions/revoke",
    "POST /v1/recovery/vouch",
  ],
  billing: [
    "POST /v1/billing/checkout",
    "POST /v1/billing/confirm-checkout",
    "POST /v1/billing/cancellation-reason",
    "POST /v1/billing/dismiss-winback",
    "POST /v1/billing/portal",
    "POST /v1/billing/change-plan",
    "POST /v1/billing/cancel-plan-change",
    "POST /v1/billing/prepay",
    "POST /v1/billing/pause",
    "POST /v1/billing/resume",
    "POST /v1/billing/held-numbers/:id/reinstate",
    "POST /v1/billing/modules",
    "POST /v1/exports/usage",
    "POST /v1/referrals/dismiss",
  ],
  workspace: [
    "POST /v1/companies",
    "DELETE /v1/company",
    "POST /v1/company/reopen",
    "PUT /v1/company/mfa",
    "DELETE /v1/members/me",
    "POST /v1/company/ownership/backup",
    "POST /v1/company/ownership/confirm-code",
    "POST /v1/company/ownership/confirm",
    "POST /v1/company/ownership/offer",
    "POST /v1/company/ownership/claim",
    "POST /v1/company/ownership/accept",
    "POST /v1/company/ownership/cancel",
  ],
  who_gets_in: [
    "POST /v1/invites",
    "POST /v1/invites/:id/resend",
    "PATCH /v1/invites/:id",
    "POST /v1/invites/accept",
    "PATCH /v1/members/:id",
    "POST /v1/members/:id/sessions/revoke",
    "PUT /v1/numbers/:id/access/people/:userId",
    "PUT /v1/numbers/:id/access",
  ],
  numbers: [
    "POST /v1/numbers/provision",
    "DELETE /v1/numbers/:id",
    "POST /v1/numbers/:id/remediate",
    "POST /v1/port-requests/check",
    "POST /v1/port-requests",
    "PUT /v1/port-requests/:id",
    "PUT /v1/port-requests/:id/documents",
    "POST /v1/port-requests/:id/submit",
    "POST /v1/port-requests/:id/resubmit",
    "POST /v1/port-requests/:id/cancel",
    "PUT /v1/registration",
    "POST /v1/registration/submit",
    "POST /v1/registration/otp",
    "POST /v1/registration/otp/resend",
    "POST /v1/registration/enable-us",
    "POST /v1/text-enablements",
    "PUT /v1/text-enablements/:id/documents",
    "POST /v1/text-enablements/:id/resubmit",
    "POST /v1/text-enablements/:id/verification-codes",
    "POST /v1/text-enablements/:id/verification-codes/verify",
    "POST /v1/text-enablements/:id/cancel",
  ],
  payout_account: ["POST /v1/payments/account/onboarding"],
  keys_and_apps: [
    "POST /v1/api-keys",
    "DELETE /v1/api-keys/:id",
    "POST /v1/app-requests",
    "POST /v1/app-requests/:id/allow",
    "POST /v1/app-requests/look",
    "POST /v1/app-requests/:id/refuse",
    "POST /v1/calendar/connections/:provider/authorize",
    "POST /v1/calendar/connections/:provider/finish",
    "DELETE /v1/calendar/connections/:id",
    "POST /v1/calendar/feed",
    "DELETE /v1/calendar/feed",
    "POST /v1/company/widget-key/rotate",
    "POST /v1/webhooks",
    "PATCH /v1/webhooks/:id",
    "DELETE /v1/webhooks/:id",
    "POST /v1/webhooks/:id/secret",
    "POST /v1/webhooks/:id/test",
  ],
  safety_stops: [
    "POST /v1/attachments/:id/release",
    "PATCH /v1/company/ai-settings",
    "POST /v1/contacts/:id/opt-out",
    "POST /v1/contacts/:id/opt-out/revoke",
    "DELETE /v1/contacts/:id/opt-out",
    "POST /v1/conversations/:id/opt-out",
    "DELETE /v1/conversations/:id/opt-out",
    "POST /v1/conversations/:id/opt-out-hint",
  ],
  for_good: ["POST /v1/contacts/:id/erase", "DELETE /v1/trash/:kind/:id", "DELETE /v1/voicemail-greetings/:id"],
  whole_lists: ["POST /v1/contacts/import", "POST /v1/contacts/import-vcard", "POST /v1/contacts/:id/document", "POST /v1/exports"],
  own_word: ["POST /v1/on-call/alerts/:id/acknowledge", "POST /v1/quotes/:id/accept", "POST /v1/support"],
  calls: [
    "POST /v1/calls/browser",
    "POST /v1/calls/live/decline-mine",
    "POST /v1/calls/live/:sessionId/transfer",
    "POST /v1/calls/live/:sessionId/transfer/ring-me",
    "POST /v1/calls/live/:sessionId/consult",
    "POST /v1/calls/live/:sessionId/consult/complete",
    "POST /v1/calls/live/:sessionId/consult/cancel",
    "POST /v1/calls/live/:sessionId/ring-me",
    "POST /v1/calls/live/:sessionId/decline",
    "POST /v1/voicemail-greetings",
    "POST /v1/voicemail-greetings/capture-call",
    "POST /v1/webrtc/token",
  ],
};

/**
 * Routes that use POST, PUT or DELETE and that nobody would ask Lou to do: a helper that
 * only drafts or looks something up, a file on its way up, a device telling the server
 * that it is there, and Lou's own routes. A press does not press.
 */
export const LOU_NO_ACTION: readonly string[] = [
  "POST /v1/ai/outcome",
  "POST /v1/attachments",
  "POST /v1/attachments/urls",
  "POST /v1/conversations/:id/reply-suggestions",
  "POST /v1/conversations/:id/summary",
  "POST /v1/conversations/:id/wrap-up-transcript",
  "POST /v1/device-push-tokens",
  "DELETE /v1/device-push-tokens",
  "POST /v1/dispatch/preview",
  "POST /v1/lou/answers",
  "POST /v1/lou/proposals/:id/press",
  "POST /v1/lou/sets/:id/press",
  "POST /v1/lou/proposals/:id/dismiss",
  "POST /v1/lou/proposals/:id/undo",
  "POST /v1/me/oriented",
  "POST /v1/me/email/retry",
  "POST /v1/push-subscriptions",
  "DELETE /v1/push-subscriptions/:id",
  "POST /v1/ring-beacons",
  "POST /v1/tasks/enrich",
];

/**
 * Routes a person can use and Lou cannot yet, each with what is owed first. These are
 * debts and not decisions: the list only gets shorter. Until then they are the person's
 * to do in the app.
 */
export const LOU_NOT_YET: Readonly<Record<string, string>> = {
  "PATCH /v1/company": "One route sets everything about the workspace, from its name to what customers are texted when nobody answers. It needs a written list of the fields Lou may send, and which of them a customer hears.",
  "PATCH /v1/numbers/:id/identity": "The same for what a number is called and says: a list of the fields Lou may send.",
  "POST /v1/attachments/:id/report": "The route reads its note in a way the test beside this file cannot follow.",
};

/** Every route that changes something and has no row: kept out for a reason, no action at all, or not yet. */
export const LOU_NEVER: readonly string[] = [...Object.values(LOU_KEPT_OUT).flat(), ...LOU_NO_ACTION, ...Object.keys(LOU_NOT_YET)];

const KEPT_OUT_BY_OP = new Map(
  (Object.entries(LOU_KEPT_OUT) as [LouKeptOutWhy, readonly string[]][]).flatMap(([why, ops]) => ops.map((op) => [op, why] as const)),
);

/** Why a route is kept out, or undefined where it is not. */
export function louKeptOut(op: string): LouKeptOutWhy | undefined {
  return KEPT_OUT_BY_OP.get(op);
}

const BY_OP = new Map(LOU_OPERATIONS.map((operation) => [operation.op, operation]));

/** The operation behind `METHOD /v1/path`, or nothing when Lou may not propose it. */
export function louOperation(op: string): LouOperation | undefined {
  return BY_OP.get(op);
}

/** What somebody with this role may be offered. The route still decides at the press. */
export function louOperationsFor(role: MemberRole): LouOperation[] {
  return LOU_OPERATIONS.filter((operation) => roleHasCapability(role, operation.capability));
}

type Schema = Record<string, unknown>;

/** "This or nothing", and a list of fixed values, each as one short line instead of a list of schemas. */
function asOneType(schema: Schema): Schema {
  const { anyOf, ...rest } = schema;
  if (!Array.isArray(anyOf)) return schema;
  const options = anyOf as Schema[];
  const some = options.filter((option) => option.type !== "null");
  const [only] = some;
  if (options.length === 2 && some.length === 1 && typeof only?.type === "string") {
    const values = Array.isArray(only.enum) ? { enum: [...only.enum, null] } : {};
    return { ...rest, ...only, ...values, type: [only.type, "null"] };
  }
  if (only && some.every((option) => "const" in option && option.type === only.type) && some.length === options.length) {
    return { ...rest, type: only.type, enum: some.map((option) => option.const) };
  }
  return schema;
}

/**
 * The same shape in fewer words, since the model pays to read every one. A format already
 * says "a UUID" or "a time", and the pattern zod adds beside it says nothing more.
 */
function shortened(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(shortened);
  if (typeof value !== "object" || value === null) return value;
  const kept: Schema = {};
  for (const [key, inner] of Object.entries(value)) {
    if (key === "pattern" && "format" in value) continue;
    kept[key] = shortened(inner);
  }
  return asOneType(kept);
}

/** The shape with these fields gone, wherever an object lists them. */
function withoutFields(value: unknown, names: ReadonlySet<string>): unknown {
  if (Array.isArray(value)) return value.map((inner) => withoutFields(inner, names));
  if (typeof value !== "object" || value === null) return value;
  const kept: Record<string, unknown> = {};
  for (const [key, inner] of Object.entries(value)) {
    if (key === "properties" && typeof inner === "object" && inner !== null && !Array.isArray(inner)) {
      kept[key] = Object.fromEntries(
        Object.entries(inner)
          .filter(([name]) => !names.has(name))
          .map(([name, shape]) => [name, withoutFields(shape, names)]),
      );
    } else if (key === "required" && Array.isArray(inner)) {
      kept[key] = inner.filter((name) => typeof name !== "string" || !names.has(name));
    } else {
      kept[key] = withoutFields(inner, names);
    }
  }
  return kept;
}

function shapeOf(schema: z.ZodType | null, left: ReadonlySet<string>): Record<string, unknown> | null {
  if (schema === null) return null;
  const { $schema: _, ...shape } = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" });
  return withoutFields(shortened(shape), left) as Schema;
}

/**
 * What an operation takes, as JSON Schema for the model. `null` where it takes nothing.
 * The fields Lou may not send are not in it.
 */
export function louRequestShape(operation: LouOperation): {
  body: Record<string, unknown> | null;
  query: Record<string, unknown> | null;
} {
  const left = new Set([...LOU_PERSON_ONLY, ...operation.withheld]);
  return { body: shapeOf(operation.body, left), query: shapeOf(operation.query, left) };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function carries(value: unknown, names: readonly string[], found: Set<string>, depth = 0): void {
  if (depth > 12) return;
  if (Array.isArray(value)) {
    for (const inner of value) carries(inner, names, found, depth + 1);
  } else if (isRecord(value)) {
    for (const [key, inner] of Object.entries(value)) {
      if (names.includes(key)) found.add(key);
      carries(inner, names, found, depth + 1);
    }
  }
}

function withoutPersonsWord(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutPersonsWord);
  if (!isRecord(value)) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !LOU_PERSON_ONLY.includes(key))
      .map(([key, inner]) => [key, withoutPersonsWord(inner)]),
  );
}

/**
 * The fields in a request that Lou may not send. A proposal that names any is refused
 * whole: dropping the field and carrying on would send something nobody wrote.
 */
export function louFieldsNotLous(operation: LouOperation, body: unknown, query: unknown = null): string[] {
  const found = new Set<string>();
  carries(body, LOU_PERSON_ONLY, found);
  carries(query, LOU_PERSON_ONLY, found);
  if (isRecord(body)) {
    for (const name of operation.withheld) if (name in body) found.add(name);
  }
  return [...found].toSorted();
}

/** The ways this request can end in a text to a customer although it is not one. */
export function louReaches(operation: LouOperation, body: unknown): LouReach[] {
  const rule = operation.reaches;
  if (rule === null) return [];
  if (rule.by === "always") return [...rule.ways];
  // A body that is no object cannot be read field by field.
  if (!isRecord(body)) return [...LOU_REACHES];

  const ways = new Set<LouReach>();
  if (rule.by === "choice") {
    const value = body[rule.field];
    const listed = typeof value === "string" && Object.hasOwn(rule.values, value) ? rule.values[value] : undefined;
    for (const way of listed ?? LOU_REACHES) ways.add(way);
  } else {
    const present = (name: string) => body[name] !== undefined && body[name] !== null;
    for (const name of Object.keys(body)) {
      if (rule.quiet.includes(name)) continue;
      const listed = Object.hasOwn(rule.reach, name) ? rule.reach[name] : undefined;
      for (const way of listed ?? LOU_REACHES) ways.add(way);
    }
    // With nothing that ties it to a customer there is nobody to text.
    if (rule.tied !== undefined && !rule.tied.some(present)) ways.clear();
  }
  return LOU_REACHES.filter((way) => ways.has(way));
}

/**
 * What a person must see before this request happens. A request that can reach a
 * customer takes the press for one, whatever its row says.
 */
export function louPressFor(operation: LouOperation, body: unknown): LouPress {
  return louReaches(operation, body).length > 0 ? "customer_or_money" : operation.press;
}

export type LouRequestCheck =
  /** The request as the route's own schemas read it. This, and nothing else, is what may be sent. */
  | { readonly ok: true; readonly body: unknown; readonly query: unknown; readonly press: LouPress; readonly reaches: readonly LouReach[] }
  /** It carries fields Lou may not send. */
  | { readonly ok: false; readonly why: "not_lous"; readonly fields: readonly string[] }
  /**
   * The route would not take it. `problems` are the schema's own words, with no value
   * from the request. They can name a field the request made up, so they go back to the
   * model and nowhere else: not into a log, and not in front of a person.
   */
  | { readonly ok: false; readonly why: "not_valid"; readonly problems: readonly string[] };

const NOTHING = z.union([z.null(), z.undefined(), z.strictObject({})]);

function problemsOf(part: string, error: z.ZodError): string[] {
  return error.issues.slice(0, 5).map((issue) => `${[part, ...issue.path].join(".")}: ${issue.message}`.slice(0, 160));
}

/**
 * Read a request Lou wrote, before it is shown to anybody. The route's own schemas read
 * it first, so that what a person sees at the press is what the route will be sent: a
 * body that is no object, or one the route would refuse, never gets as far as a press.
 * The press and the ways it reaches a customer are told from what was written and from
 * what was read, whichever asks for more.
 */
export function louCheckRequest(operation: LouOperation, body: unknown, query: unknown = null): LouRequestCheck {
  const fields = louFieldsNotLous(operation, body, query);
  if (fields.length > 0) return { ok: false, why: "not_lous", fields };

  const readBody = (operation.body ?? NOTHING).safeParse(body);
  const readQuery = (operation.query ?? NOTHING).safeParse(query);
  if (!readBody.success || !readQuery.success) {
    return {
      ok: false,
      why: "not_valid",
      problems: [
        ...(readBody.success ? [] : problemsOf("body", readBody.error)),
        ...(readQuery.success ? [] : problemsOf("query", readQuery.error)),
      ],
    };
  }
  // A field the schema fills in or drops must not change what a person is asked to press.
  const ways = new Set([...louReaches(operation, body ?? {}), ...louReaches(operation, readBody.data ?? {})]);
  const reaches = LOU_REACHES.filter((way) => ways.has(way));
  return {
    ok: true,
    // What was written carried no person's word, so one that is here now was filled in
    // by the schema. It is taken out again: the press sets it, and what comes back from
    // this check can be checked again and reads the same.
    body: operation.body === null ? null : withoutPersonsWord(readBody.data),
    query: operation.query === null ? null : readQuery.data,
    press: reaches.length > 0 ? "customer_or_money" : operation.press,
    reaches,
  };
}

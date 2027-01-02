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
import { MEMBER_ROLES, roleHasCapability, SETTINGS_INDEX, settingsSectionCapability } from "@loonext/shared";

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
  settledSchema as quotesSettledSchema,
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
  // What was read cannot be made unread again, so it is pressed by itself, like marking all of them.
  row("POST /v1/notifications/mark-read", "careful", "workspace.access", "Mark this person's notifications up to now as read.", notificationsMarkReadSchema),
  // The app puts somebody on call for every number at once, and shows a shift as that. One for a single number is not Lou's to write.
  row("POST /v1/on-call", "careful", "team.manage", "Put somebody on call from one time to another.", onCallShiftSchema, null, { withheld: ["phone_number_id"] }),
  row("DELETE /v1/on-call/:id", "careful", "team.manage", "Take an on-call shift away.", null),
  row("POST /v1/payment-requests/:id/paid", "customer_or_money", "conversations.send", "Mark a payment request as paid.", moneyOwedPaidSchema),
  row("POST /v1/payment-requests/:id/unpaid", "customer_or_money", "conversations.send", "Money is still owed after all: take back a payment marked by hand, or a request somebody called off.", null),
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
  row("POST /v1/quotes/:id/settled", "customer_or_money", "conversations.send", "Say that an accepted quote has nothing more to be billed, or take that back.", quotesSettledSchema),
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
  row("POST /v1/tasks/:id/checklist", "crew_change", "conversations.note", "Add items to the end of a task's checklist, each with its words.", taskChecklistAddSchema, null, { withheld: ["at"] }),
  row("PATCH /v1/tasks/:id/checklist/:lineId", "crew_change", "conversations.note", "Tick, untick or reword one item of a task's checklist, named by its words.", taskChecklistChangeSchema),
  row("DELETE /v1/tasks/:id/checklist/:lineId", "crew_change", "conversations.note", "Remove one item of a task's checklist, named by its words.", null),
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

export const LOU_KEPT_OUT_WHY: Readonly<Record<LouKeptOutWhy, string>> = {
  own_account: "Their own account: name, language, how they sign in, two-step sign-in, signed-in devices, deleting the account.",
  billing: "The plan and what Loonext charges for it.",
  workspace: "Closing or leaving the workspace, handing it to somebody else, and its sign-in rules.",
  who_gets_in: "Who is let in and what they may do: invitations, roles, who may use which number.",
  numbers: "Getting, moving, registering or giving up a phone number.",
  payout_account: "The account that customers' payments are paid into.",
  keys_and_apps: "Keys, connections, connected apps and calendars.",
  safety_stops: "What keeps somebody safe: a customer's wish not to be texted, a file held as harmful, what AI may do.",
  for_good: "Deleting something for good.",
  whole_lists: "Bringing in or taking out a whole list: imports, exports, a customer's whole history as a file.",
  own_word: "What only the person can promise or say in their own name: that they will call back, that a customer said yes, a message to Loonext's support.",
  calls: "Calls and recordings: ringing somebody, a live call, a voicemail greeting.",
};

/** A name in English and in French. */
type Named = readonly [en: string, fr: string];

/**
 * What the apps call their settings pages. Lou says a page by the name on the screen, so a
 * test holds these to the website's own menu. "hours" is two pages, and a setting of the
 * second one says so by its `page`.
 */
export const LOU_SETTINGS_PAGES: Readonly<Record<SettingsSectionId, Named>> = {
  workspace: ["Workspace", "Espace de travail"],
  team: ["Team", "Équipe"],
  numbers: ["Numbers", "Numéros"],
  hours: ["Business hours", "Heures d'ouverture"],
  calling: ["Calling", "Appels"],
  templates: ["Saved replies and tags", "Réponses enregistrées et étiquettes"],
  ai: ["Lou", "Lou"],
  usage: ["Usage", "Utilisation"],
  billing: ["Billing", "Facturation"],
  payments: ["Getting paid", "Encaisser les paiements"],
  history: ["Audit log", "Journal d'audit"],
  notifications: ["Notifications", "Notifications"],
  account: ["Account", "Compte"],
  devices: ["Devices", "Appareils"],
  help: ["Help", "Aide"],
  whatsNew: ["What's new", "Nouveautés"],
  webhooks: ["Connections", "Connexions"],
  apiKeys: ["API keys", "Clés API"],
  blockedNumbers: ["Blocked numbers", "Numéros bloqués"],
};

/** The second page of "hours", by the `page` its settings carry. */
export const LOU_SETTINGS_AUTOMATIC_TEXTS: { readonly page: string; readonly name: Named } = {
  page: "automatic-texts",
  name: ["Automatic texts", "Textos automatiques"],
};

/** What the apps call the pages a place below names. Held to the website's menu by the same test. */
export const LOU_APP_PAGES = {
  settings: ["Settings", "Paramètres"],
  contacts: ["Contacts", "Clients"],
  for_you: ["For you", "Pour vous"],
  trash: ["Trash", "Corbeille"],
} as const satisfies Record<string, Named>;

/** Where a person does something that is not in Settings, in words for the model. */
export const LOU_PLACES = {
  customer: ["that customer's page", "la page de ce client"],
  customers: [`the ${LOU_APP_PAGES.contacts[0]} page`, `la page ${LOU_APP_PAGES.contacts[1]}`],
  conversation: ["the conversation itself", "la conversation elle-même"],
  quote: ["the quote itself, in its conversation", "la soumission elle-même, dans sa conversation"],
  trash: [`the ${LOU_APP_PAGES.trash[0]}`, `la ${LOU_APP_PAGES.trash[1]}`],
  for_you: [`the ${LOU_APP_PAGES.for_you[0]} page`, `la page ${LOU_APP_PAGES.for_you[1]}`],
  call: ["the Call button, or the call itself while it is on", "le bouton Appeler, ou l'appel lui-même pendant qu'il est en cours"],
  invitation: ["the link in the invitation", "le lien dans l'invitation"],
  app_asking: ["the page that app opens when it asks to connect", "la page que cette application ouvre quand elle demande à se connecter"],
  emailed_link: ["the link Loonext emailed for it", "le lien que Loonext a envoyé par courriel pour cela"],
  signing_in: ["the sign-in page", "la page de connexion"],
  signing_up: ["signing up", "l'inscription"],
  closed_workspace: ["the page a closed workspace opens with", "la page qui s'ouvre quand l'espace est fermé"],
} as const satisfies Record<string, Named>;
export type LouPlace = keyof typeof LOU_PLACES;

/** A setting, by the id the three apps share: its page and its card, or `page:*` for the page as a whole. */
type LouSetting = `${SettingsSectionId}:${string}`;

const isSetting = (where: string): where is LouSetting => where.includes(":");
const isPlace = (where: string): where is LouPlace => Object.hasOwn(LOU_PLACES, where);

/**
 * One thing a person does themselves: what it is, in words for the model, and where they
 * do it. A place belongs to the thing and not to its reason, because two things kept out
 * for one reason are often on two pages. `setting` is a card of a settings page, `place`
 * is somewhere else in the app, and a thing with neither has no place in any app yet, so
 * Lou names none. An app makes its own link from a setting's id: no address and no value
 * of Lou's is ever part of it.
 */
export interface LouKeptOutThing {
  readonly why: LouKeptOutWhy;
  readonly says: string;
  readonly setting: LouSetting | null;
  readonly place: LouPlace | null;
  /** What the person must be allowed, where seeing the page is not enough to do it. */
  readonly needs: Capability | null;
  /** The owner cannot do this while the workspace is theirs: they hand it over or close it first. */
  readonly ownerFirst: boolean;
  readonly ops: readonly string[];
}

/** `needs` is a capability, or `not_the_owner` for what everybody can do but the owner of the workspace. */
function theirs(why: LouKeptOutWhy, says: string, where: LouSetting | LouPlace | null, ops: readonly string[], needs: Capability | "not_the_owner" | null = null): LouKeptOutThing {
  return {
    why,
    says,
    setting: where !== null && isSetting(where) ? where : null,
    place: where !== null && isPlace(where) ? where : null,
    needs: needs === "not_the_owner" ? null : needs,
    ownerFirst: needs === "not_the_owner",
    ops,
  };
}

/**
 * Routes that change something and that Lou never proposes, as the things a person would
 * name, each under its reason and with its place. A route joins one only for its reason.
 * Anything else a person can do gets a row above.
 */
export const LOU_KEPT_OUT_THINGS: readonly LouKeptOutThing[] = [
  theirs("own_account", "Their own name, language and theme", "account:display-name", ["PATCH /v1/me"]),
  theirs("own_account", "Two-step sign-in on their own account", "account:two-factor", ["POST /v1/mfa/proof", "DELETE /v1/mfa", "POST /v1/mfa/recovery-codes"]),
  theirs("own_account", "Signing in with a recovery code", "signing_in", ["POST /v1/mfa/recover"]),
  theirs("own_account", "Signing one of their own devices out", "devices:my-devices", ["POST /v1/sessions/revoke"]),
  theirs("own_account", "Deleting their account", "account:delete-account", ["DELETE /v1/account"], "not_the_owner"),
  theirs("own_account", "Confirming a colleague who is getting their account back", "emailed_link", ["POST /v1/recovery/vouch"]),

  theirs("billing", "Starting the subscription", "billing:subscription", ["POST /v1/billing/checkout", "POST /v1/billing/confirm-checkout"]),
  theirs("billing", "The card on file and the invoices", "billing:payment-invoices", ["POST /v1/billing/portal"]),
  theirs("billing", "Changing the plan", "billing:plan", ["POST /v1/billing/change-plan", "POST /v1/billing/cancel-plan-change"]),
  // Only the owner's page at the payment provider can cancel, whoever else is shown Billing.
  theirs("billing", "Cancelling the subscription", "billing:cancel-subscription", ["POST /v1/billing/cancellation-reason", "POST /v1/billing/dismiss-winback"], "workspace.own"),
  theirs("billing", "Paying for a year at once", "billing:prepaid-year", ["POST /v1/billing/prepay"]),
  theirs("billing", "Pausing the plan, or starting it again", "billing:pause-plan", ["POST /v1/billing/pause", "POST /v1/billing/resume"]),
  theirs("billing", "Taking back a number that is held", "billing:held-numbers", ["POST /v1/billing/held-numbers/:id/reinstate"]),
  theirs("billing", "Add-ons to the plan", "billing:add-ons", ["POST /v1/billing/modules"]),
  theirs("billing", "Exporting the usage", "usage:usage-export", ["POST /v1/exports/usage"]),
  theirs("billing", "Putting away the ask to recommend Loonext", "for_you", ["POST /v1/referrals/dismiss"], "billing.manage"),

  theirs("workspace", "Starting a new workspace", "signing_up", ["POST /v1/companies"]),
  theirs("workspace", "Closing the workspace", "workspace:close-workspace", ["DELETE /v1/company"], "workspace.own"),
  theirs("workspace", "Opening a closed workspace again", "closed_workspace", ["POST /v1/company/reopen"]),
  theirs("workspace", "Making everybody use two-step sign-in", "team:require-two-factor", ["PUT /v1/company/mfa"], "workspace.own"),
  theirs("workspace", "Leaving the workspace", "account:leave-workspace", ["DELETE /v1/members/me"], "not_the_owner"),
  theirs("workspace", "Handing the workspace to somebody else", "team:ownership", ["POST /v1/company/ownership/backup", "POST /v1/company/ownership/offer"], "workspace.own"),
  theirs("workspace", "Taking over a workspace that is handed to them, or calling that off", "team:ownership", [
    "POST /v1/company/ownership/confirm-code",
    "POST /v1/company/ownership/confirm",
    "POST /v1/company/ownership/claim",
    "POST /v1/company/ownership/accept",
    "POST /v1/company/ownership/cancel",
  ]),

  theirs("who_gets_in", "Inviting somebody, and changing or sending an invitation again", "team:team-invites", ["POST /v1/invites", "POST /v1/invites/:id/resend", "PATCH /v1/invites/:id"], "team.manage"),
  theirs("who_gets_in", "Accepting an invitation", "invitation", ["POST /v1/invites/accept"]),
  theirs("who_gets_in", "Changing somebody's role", "team:team-members", ["PATCH /v1/members/:id"], "team.manage"),
  theirs("who_gets_in", "Signing a colleague's devices out", "devices:crew-devices", ["POST /v1/members/:id/sessions/revoke"], "team.manage"),
  theirs("who_gets_in", "Who may use which number", "numbers:numbers-list", ["PUT /v1/numbers/:id/access/people/:userId", "PUT /v1/numbers/:id/access"]),

  theirs("numbers", "Getting a new number", "numbers:add-number", ["POST /v1/numbers/provision"]),
  theirs("numbers", "Giving a number up", "numbers:numbers-list", ["DELETE /v1/numbers/:id"], "workspace.own"),
  theirs("numbers", "Choosing another number for one that could not be set up", "numbers:numbers-list", ["POST /v1/numbers/:id/remediate"]),
  theirs("numbers", "Bringing a number over from another phone company", "numbers:port-number", [
    "POST /v1/port-requests/check",
    "POST /v1/port-requests",
    "PUT /v1/port-requests/:id",
    "PUT /v1/port-requests/:id/documents",
    "POST /v1/port-requests/:id/submit",
    "POST /v1/port-requests/:id/resubmit",
  ]),
  theirs("numbers", "Calling off bringing a number over", "numbers:port-number", ["POST /v1/port-requests/:id/cancel"], "workspace.own"),
  theirs("numbers", "Registering to text in the United States", "numbers:us-registration", [
    "PUT /v1/registration",
    "POST /v1/registration/submit",
    "POST /v1/registration/otp",
    "POST /v1/registration/otp/resend",
  ]),
  theirs("numbers", "Turning texting to the United States on", "numbers:us-texting", ["POST /v1/registration/enable-us"], "workspace.own"),
  theirs("numbers", "Adding texting to a landline", "numbers:text-enable", [
    "POST /v1/text-enablements",
    "PUT /v1/text-enablements/:id/documents",
    "POST /v1/text-enablements/:id/resubmit",
    "POST /v1/text-enablements/:id/verification-codes",
    "POST /v1/text-enablements/:id/verification-codes/verify",
  ]),
  theirs("numbers", "Calling off adding texting to a landline", "numbers:text-enable", ["POST /v1/text-enablements/:id/cancel"], "workspace.own"),

  theirs("payout_account", "The account that customers' payments are paid into", "payments:payments-setup", ["POST /v1/payments/account/onboarding"], "workspace.own"),

  theirs("keys_and_apps", "API keys", "apiKeys:api-key-create", ["POST /v1/api-keys", "DELETE /v1/api-keys/:id"]),
  // Who lets an app in is the database's one rule (D364). Whoever runs the workspace always may, which is what Lou says. A crew member may for an app of their own once that is switched on, and Lou does not say that yet.
  theirs("keys_and_apps", "Letting another app connect", "app_asking", ["POST /v1/app-requests", "POST /v1/app-requests/:id/allow", "POST /v1/app-requests/look", "POST /v1/app-requests/:id/refuse"], "settings.manage"),
  // Only the website lists connected apps, and Lou names a place all three apps have, so these have none yet. Anybody may disconnect an app that works for them.
  theirs("keys_and_apps", "Disconnecting a connected app", null, ["POST /v1/app-connections/:id/disconnect"]),
  theirs("keys_and_apps", "Pausing a connected app, or turning it back on", null, ["POST /v1/app-connections/:id/pause", "POST /v1/app-connections/:id/turn-on"]),
  // Changed by whoever runs the workspace, which the database decides in the step that changes it.
  theirs("keys_and_apps", "Whether crew members may connect apps", null, ["POST /v1/app-connections/crew-apps"]),
  // Made and changed by whoever runs the workspace, which the database decides in each step. Only the website will have the page, so these have no place yet.
  theirs("keys_and_apps", "Making, changing or removing an app of your own", null, [
    "POST /v1/company-apps",
    "POST /v1/company-apps/:id/access",
    "POST /v1/company-apps/:id/token",
    "POST /v1/company-apps/:id/name",
    "POST /v1/company-apps/:id/remove",
  ]),
  theirs("keys_and_apps", "Connecting a calendar, or taking one off", "account:calendar", [
    "POST /v1/calendar/connections/:provider/authorize",
    "POST /v1/calendar/connections/:provider/finish",
    "DELETE /v1/calendar/connections/:id",
  ], "conversations.note"),
  theirs("keys_and_apps", "The link that shows their visits in a calendar app", "account:calendar", ["POST /v1/calendar/feed", "DELETE /v1/calendar/feed"], "conversations.read"),
  theirs("keys_and_apps", "The key of the website's Text us button", "numbers:website-widget", ["POST /v1/company/widget-key/rotate"]),
  theirs("keys_and_apps", "Webhooks", "webhooks:webhook-add", [
    "POST /v1/webhooks",
    "PATCH /v1/webhooks/:id",
    "DELETE /v1/webhooks/:id",
    "POST /v1/webhooks/:id/secret",
    "POST /v1/webhooks/:id/test",
  ]),

  // No app has a place for this one yet, so Lou names none.
  theirs("safety_stops", "Letting a file through again that somebody reported as harmful", null, ["POST /v1/attachments/:id/release"], "settings.manage"),
  theirs("safety_stops", "What AI may do in the workspace", "ai:*", ["PATCH /v1/company/ai-settings"]),
  theirs("safety_stops", "A customer's wish not to be texted, on the customer", "customer", [
    "POST /v1/contacts/:id/opt-out",
    "POST /v1/contacts/:id/opt-out/revoke",
    "DELETE /v1/contacts/:id/opt-out",
  ], "conversations.note"),
  theirs("safety_stops", "A customer's wish not to be texted, in a conversation", "conversation", [
    "POST /v1/conversations/:id/opt-out",
    "DELETE /v1/conversations/:id/opt-out",
    "POST /v1/conversations/:id/opt-out-hint",
  ], "conversations.note"),

  theirs("for_good", "Erasing a customer for good", "customer", ["POST /v1/contacts/:id/erase"], "records.delete"),
  theirs("for_good", "Deleting something in the Trash for good", "trash", ["DELETE /v1/trash/:kind/:id"], "records.delete"),
  theirs("for_good", "Deleting a recorded voicemail greeting", "calling:voicemail", ["DELETE /v1/voicemail-greetings/:id"]),

  theirs("whole_lists", "Importing customers from a file or an address book", "customers", ["POST /v1/contacts/import", "POST /v1/contacts/import-vcard"], "contacts.bulk"),
  theirs("whole_lists", "One customer's whole history as a file", "customer", ["POST /v1/contacts/:id/document"], "contacts.bulk"),
  theirs("whole_lists", "Exporting the workspace's data", "workspace:export-data", ["POST /v1/exports"]),

  theirs("own_word", "Saying that they will call back about an emergency alert", "conversation", ["POST /v1/on-call/alerts/:id/acknowledge"], "conversations.send"),
  theirs("own_word", "Recording that a customer said yes to a quote", "quote", ["POST /v1/quotes/:id/accept"], "conversations.send"),
  theirs("own_word", "A message to Loonext's support", "help:help-message", ["POST /v1/support"]),

  theirs("calls", "Calling somebody, and anything on a call that is on", "call", [
    "POST /v1/calls/browser",
    "POST /v1/calls/live/decline-mine",
    "POST /v1/calls/live/:sessionId/transfer",
    "POST /v1/calls/live/:sessionId/transfer/ring-me",
    "POST /v1/calls/live/:sessionId/consult",
    "POST /v1/calls/live/:sessionId/consult/complete",
    "POST /v1/calls/live/:sessionId/consult/cancel",
    "POST /v1/calls/live/:sessionId/ring-me",
    "POST /v1/calls/live/:sessionId/decline",
    "POST /v1/webrtc/token",
  ], "conversations.send"),
  theirs("calls", "Recording a voicemail greeting", "calling:voicemail", ["POST /v1/voicemail-greetings", "POST /v1/voicemail-greetings/capture-call"]),
];

const keptFor = (why: LouKeptOutWhy): readonly string[] => LOU_KEPT_OUT_THINGS.filter((thing) => thing.why === why).flatMap((thing) => thing.ops);

/** The routes kept out, by the reason. */
export const LOU_KEPT_OUT: Readonly<Record<LouKeptOutWhy, readonly string[]>> = {
  own_account: keptFor("own_account"),
  billing: keptFor("billing"),
  workspace: keptFor("workspace"),
  who_gets_in: keptFor("who_gets_in"),
  numbers: keptFor("numbers"),
  payout_account: keptFor("payout_account"),
  keys_and_apps: keptFor("keys_and_apps"),
  safety_stops: keptFor("safety_stops"),
  for_good: keptFor("for_good"),
  whole_lists: keptFor("whole_lists"),
  own_word: keptFor("own_word"),
  calls: keptFor("calls"),
};

/** In a thing's `setting`, in the place of a card: the page as a whole. */
const WHOLE_PAGE = "*";
const isSection = (section: string): section is SettingsSectionId => Object.hasOwn(LOU_SETTINGS_PAGES, section);

const ROLE_NAMES: Readonly<Record<MemberRole, Named>> = {
  owner: ["the owner", "le propriétaire"],
  admin: ["an admin", "un administrateur"],
  member: ["a member", "un membre"],
  read_only: ["somebody who can only view", "une personne en lecture seule"],
  bookkeeper: ["a bookkeeper", "un comptable"],
};

/** What an owner does before a thing that is closed to whoever owns the workspace. */
const OWNER_FIRST: Named = ["the owner hands the workspace over or closes it first", "le propriétaire transmet ou ferme d'abord l'espace de travail"];

/** Names in a row, as a sentence has them: "a, b or c". */
function either(names: readonly string[], or: string): string {
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} ${or} ${names.at(-1) ?? ""}`;
}

/**
 * Where a person does a thing, and who can where this person cannot, in the person's
 * language. `where` is null for a thing no app has a place for. `who` is null where this
 * role can do it themselves: otherwise the roles that can, read from the same table the
 * apps and the routes answer from, so Lou sends nobody to a page they are not shown.
 * `first` is what an owner does before it, where owning the workspace is what stops them.
 */
export function louWhere(
  thing: LouKeptOutThing,
  role: MemberRole,
  locale: "en" | "fr" = "en",
): { readonly where: string | null; readonly who: string | null; readonly first: string | null } {
  const at = locale === "fr" ? 1 : 0;
  const [section = "", card = ""] = (thing.setting ?? "").split(":");
  const entry = SETTINGS_INDEX.find((one) => one.id === thing.setting);
  let where: string | null = thing.place === null ? null : LOU_PLACES[thing.place][at];
  let page: Capability | null = null;
  if (entry !== undefined) {
    const name = entry.page === LOU_SETTINGS_AUTOMATIC_TEXTS.page ? LOU_SETTINGS_AUTOMATIC_TEXTS.name : LOU_SETTINGS_PAGES[entry.section];
    const label = (locale === "fr" ? entry.fr : entry.en)[0] ?? "";
    where = `${LOU_APP_PAGES.settings[at]}, ${name[at]}, ${locale === "fr" ? `« ${label} »` : `"${label}"`}`;
    page = settingsSectionCapability(entry.section);
  } else if (card === WHOLE_PAGE && isSection(section)) {
    where = `${LOU_APP_PAGES.settings[at]}, ${LOU_SETTINGS_PAGES[section][at]}`;
    page = settingsSectionCapability(section);
  }
  const needs = thing.needs ?? (page === "workspace.access" ? null : page);
  const first = thing.ownerFirst && role === "owner" ? OWNER_FIRST[at] : null;
  if (needs === null || roleHasCapability(role, needs)) return { where, who: null, first };
  const can = MEMBER_ROLES.filter((each) => roleHasCapability(each, needs)).map((each) => ROLE_NAMES[each][at]);
  return { where, who: either(can, locale === "fr" ? "ou" : "or"), first };
}

/**
 * Each thing as it is said to the person, in their language. `says` above is for the
 * model, and speaks of the person as "they": the sentence a person reads says "you".
 * Keyed by `says`, and a test holds the two lists to each other.
 */
export const LOU_THEIRS_SHOWN: Readonly<Record<string, Named>> = {
  "Their own name, language and theme": ["Your name, language and theme", "Votre nom, votre langue et votre thème"],
  "Two-step sign-in on their own account": ["Two-step sign-in on your account", "La double authentification de votre compte"],
  "Signing in with a recovery code": ["Signing in with a recovery code", "Se connecter avec un code de récupération"],
  "Signing one of their own devices out": ["Signing one of your devices out", "Déconnecter l'un de vos appareils"],
  "Deleting their account": ["Deleting your account", "Supprimer votre compte"],
  "Confirming a colleague who is getting their account back": ["Confirming a colleague who is getting their account back", "Confirmer un collègue qui récupère son compte"],
  "Starting the subscription": ["Starting the subscription", "Démarrer l'abonnement"],
  "The card on file and the invoices": ["The card on file and the invoices", "La carte enregistrée et les factures"],
  "Changing the plan": ["Changing the plan", "Changer de forfait"],
  "Cancelling the subscription": ["Cancelling the subscription", "Annuler l'abonnement"],
  "Paying for a year at once": ["Paying for a year at once", "Payer une année d'un coup"],
  "Pausing the plan, or starting it again": ["Pausing the plan, or starting it again", "Mettre le forfait en pause, ou le reprendre"],
  "Taking back a number that is held": ["Taking back a number that is held", "Reprendre un numéro retenu"],
  "Add-ons to the plan": ["Add-ons to the plan", "Les options du forfait"],
  "Exporting the usage": ["Exporting the usage", "Exporter l'utilisation"],
  "Putting away the ask to recommend Loonext": ["Putting away the ask to recommend Loonext", "Masquer l'invitation à recommander Loonext"],
  "Starting a new workspace": ["Starting a new workspace", "Créer un nouvel espace de travail"],
  "Closing the workspace": ["Closing the workspace", "Fermer l'espace de travail"],
  "Opening a closed workspace again": ["Opening a closed workspace again", "Rouvrir un espace de travail fermé"],
  "Making everybody use two-step sign-in": ["Making everybody use two-step sign-in", "Exiger la double authentification pour tout le monde"],
  "Leaving the workspace": ["Leaving the workspace", "Quitter l'espace de travail"],
  "Handing the workspace to somebody else": ["Handing the workspace to somebody else", "Transmettre l'espace de travail à quelqu'un d'autre"],
  "Taking over a workspace that is handed to them, or calling that off": ["Taking over a workspace that is handed to you, or calling that off", "Reprendre un espace de travail qu'on vous transmet, ou y renoncer"],
  "Inviting somebody, and changing or sending an invitation again": ["Inviting somebody, and changing or sending an invitation again", "Inviter quelqu'un, et modifier ou renvoyer une invitation"],
  "Accepting an invitation": ["Accepting an invitation", "Accepter une invitation"],
  "Changing somebody's role": ["Changing somebody's role", "Changer le rôle de quelqu'un"],
  "Signing a colleague's devices out": ["Signing a colleague's devices out", "Déconnecter les appareils d'un collègue"],
  "Who may use which number": ["Who may use which number", "Qui peut utiliser quel numéro"],
  "Getting a new number": ["Getting a new number", "Obtenir un nouveau numéro"],
  "Giving a number up": ["Giving a number up", "Abandonner un numéro"],
  "Choosing another number for one that could not be set up": ["Choosing another number for one that could not be set up", "Choisir un autre numéro à la place d'un numéro qui n'a pas pu être configuré"],
  "Bringing a number over from another phone company": ["Bringing a number over from another phone company", "Transférer un numéro depuis un autre fournisseur"],
  "Calling off bringing a number over": ["Calling off bringing a number over", "Annuler le transfert d'un numéro"],
  "Registering to text in the United States": ["Registering to text in the United States", "S'enregistrer pour envoyer des textos aux États-Unis"],
  "Turning texting to the United States on": ["Turning texting to the United States on", "Activer les textos vers les États-Unis"],
  "Adding texting to a landline": ["Adding texting to a landline", "Ajouter les textos à une ligne fixe"],
  "Calling off adding texting to a landline": ["Calling off adding texting to a landline", "Annuler l'ajout des textos à une ligne fixe"],
  "The account that customers' payments are paid into": ["The account that customers' payments are paid into", "Le compte sur lequel les paiements des clients sont versés"],
  "API keys": ["API keys", "Les clés API"],
  "Letting another app connect": ["Letting another app connect", "Autoriser une autre application à se connecter"],
  "Disconnecting a connected app": ["Disconnecting a connected app", "Déconnecter une application connectée"],
  "Pausing a connected app, or turning it back on": ["Pausing a connected app, or turning it back on", "Mettre en pause une application connectée, ou la réactiver"],
  "Whether crew members may connect apps": ["Whether crew members may connect apps", "Si les membres de l'équipe peuvent connecter des applications"],
  "Making, changing or removing an app of your own": ["Making, changing or removing an app of your own", "Créer, modifier ou supprimer votre propre application"],
  "Connecting a calendar, or taking one off": ["Connecting a calendar, or taking one off", "Connecter un calendrier, ou en retirer un"],
  "The link that shows their visits in a calendar app": ["The link that shows your visits in a calendar app", "Le lien qui affiche vos visites dans une application de calendrier"],
  "The key of the website's Text us button": ["The key of the website's Text us button", "La clé du bouton de textos de votre site web"],
  "Webhooks": ["Webhooks", "Les webhooks"],
  "Letting a file through again that somebody reported as harmful": ["Letting a file through again that somebody reported as harmful", "Laisser passer de nouveau un fichier signalé comme nuisible"],
  "What AI may do in the workspace": ["What AI may do in the workspace", "Ce que l'IA peut faire dans l'espace de travail"],
  "A customer's wish not to be texted, on the customer": ["A customer's wish not to be texted, on the customer", "Le souhait d'un client de ne plus recevoir de textos, sur sa page"],
  "A customer's wish not to be texted, in a conversation": ["A customer's wish not to be texted, in a conversation", "Le souhait d'un client de ne plus recevoir de textos, dans une conversation"],
  "Erasing a customer for good": ["Erasing a customer for good", "Effacer un client pour de bon"],
  "Deleting something in the Trash for good": ["Deleting something in the Trash for good", "Supprimer pour de bon un élément de la corbeille"],
  "Deleting a recorded voicemail greeting": ["Deleting a recorded voicemail greeting", "Supprimer un message d'accueil enregistré"],
  "Importing customers from a file or an address book": ["Importing customers from a file or an address book", "Importer des clients depuis un fichier ou un carnet d'adresses"],
  "One customer's whole history as a file": ["One customer's whole history as a file", "Tout l'historique d'un client dans un fichier"],
  "Exporting the workspace's data": ["Exporting the workspace's data", "Exporter les données de l'espace de travail"],
  "Saying that they will call back about an emergency alert": ["Saying that you will call back about an emergency alert", "Dire que vous rappellerez au sujet d'une alerte d'urgence"],
  "Recording that a customer said yes to a quote": ["Recording that a customer said yes to a quote", "Noter qu'un client a dit oui à une soumission"],
  "A message to Loonext's support": ["A message to Loonext's support", "Un message à l'assistance de Loonext"],
  "Calling somebody, and anything on a call that is on": ["Calling somebody, and anything on a call that is on", "Appeler quelqu'un, et tout ce qui se fait pendant un appel en cours"],
  "Recording a voicemail greeting": ["Recording a voicemail greeting", "Enregistrer un message d'accueil"],
};

/**
 * The sentence a person reads for a thing Lou never does: what it is, and where they do
 * it, with who can where their role cannot and what an owner does first. Null for a thing
 * no app has a place for. Every word is the server's: the thing's name, the roles and the
 * place as that person's screen names it. A model chooses which thing and writes none of it.
 */
export function louWhereSentence(thing: LouKeptOutThing, role: MemberRole, locale: "en" | "fr" = "en"): string | null {
  const { where, who, first } = louWhere(thing, role, locale);
  const named = Object.hasOwn(LOU_THEIRS_SHOWN, thing.says) ? LOU_THEIRS_SHOWN[thing.says] : undefined;
  if (where === null || named === undefined) return null;
  const what = named[locale === "fr" ? 1 : 0];
  if (locale === "fr") {
    if (first !== null) return `${what} : ${first}. Ensuite : ${where}.`;
    return who === null ? `${what} : ${where}.` : `${what}, c'est pour ${who} : ${where}.`;
  }
  if (first !== null) return `${what}: ${first}. Then: ${where}.`;
  return who === null ? `${what}: ${where}.` : `${what} is for ${who}: ${where}.`;
}

/** The number a thing is told and named by, as in `T9`: its place in the list. */
export function louTheirsNumber(thing: LouKeptOutThing): number {
  return LOU_KEPT_OUT_THINGS.indexOf(thing) + 1;
}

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
  "POST /v1/tasks/:id/late-text",
  "POST /v1/visit-offers/preview",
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
  "POST /v1/visit-offers": "It texts a customer times to pick from, and their answer books the visit. Its card has to show the text, each time and who is going.",
  "POST /v1/visit-offers/:id/book": "The visit is booked as the customer answered. Its card has to show the time they picked and who is going.",
  "DELETE /v1/visit-offers/:id": "A number the customer texts after it books nothing. Its card has to show who was offered which times.",
};

/** Every route that changes something and has no row: kept out for a reason, no action at all, or not yet. */
export const LOU_NEVER: readonly string[] = [...Object.values(LOU_KEPT_OUT).flat(), ...LOU_NO_ACTION, ...Object.keys(LOU_NOT_YET)];

const KEPT_OUT_BY_OP = new Map(LOU_KEPT_OUT_THINGS.flatMap((thing) => thing.ops.map((op) => [op, thing] as const)));

/** The thing a route is kept out as, or undefined where it is not. */
export function louKeptOut(op: string): LouKeptOutThing | undefined {
  return KEPT_OUT_BY_OP.get(op);
}

/**
 * Changes that set fields of something that is no record of its own: an item of a task's
 * checklist is an entry of a list the task holds. What such an entry held is not kept for
 * a way back, so there is no Undo, and Lou is not told of one.
 */
export const LOU_NOT_SET_BACK: readonly string[] = ["PATCH /v1/tasks/:id/checklist/:lineId"];

/**
 * Whether a change of this kind can have an Undo at all: only one that sets fields of a
 * record and stays inside the crew, because its way back is the same fields set to what
 * they held. Whether one change has it is decided at the press, from what was read then.
 * Marking read, following, a note, a comment, a tag and a link have none.
 */
export function louMayBeSetBack(operation: Pick<LouOperation, "op" | "press">): boolean {
  return operation.press === "crew_change" && operation.op.startsWith("PATCH ") && !LOU_NOT_SET_BACK.includes(operation.op);
}

/** What Lou is told of such a change. It promises nothing: the Undo is there after the press or it is not. */
export const LOU_UNDO_WORDS = "After the press there is an Undo where Loonext can set it back";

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
  const sets = Object.hasOwn(LOU_SERVER_SETS, operation.op) ? LOU_SERVER_SETS[operation.op] : undefined;
  const left = (part: "body" | "query") => new Set([...LOU_PERSON_ONLY, ...operation.withheld, ...(sets?.in === part ? sets.names : [])]);
  return { body: shapeOf(operation.body, left("body")), query: shapeOf(operation.query, left("query")) };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The one kind of plain value a place in a schema takes, apart from nothing: a true-or-false, a whole number or a number. Null where it takes anything else too. */
function onlyKind(shape: unknown): "boolean" | "integer" | "number" | null {
  if (!isRecord(shape) || "anyOf" in shape || "oneOf" in shape || "allOf" in shape || "not" in shape || "$ref" in shape) return null;
  const types = (Array.isArray(shape.type) ? shape.type : [shape.type]).filter((type) => type !== "null");
  const [only] = types;
  return types.length === 1 && (only === "boolean" || only === "integer" || only === "number") ? only : null;
}

/** Exactly the two words, and a number written the one plain way: no spaces, no sign but a minus, no exponent. */
const SAID = {
  boolean: /^(?:true|false)$/u,
  integer: /^-?(?:0|[1-9]\d{0,14})$/u,
  number: /^-?(?:0|[1-9]\d{0,14})(?:\.\d{1,6})?$/u,
} as const;

function typedBy(shape: unknown, value: unknown, depth = 0): unknown {
  if (depth > 12 || !isRecord(shape)) return value;
  if (typeof value === "string") {
    const kind = onlyKind(shape);
    if (kind === null || !SAID[kind].test(value)) return value;
    return kind === "boolean" ? value === "true" : Number(value);
  }
  if (Array.isArray(value)) return shape.type === "array" && isRecord(shape.items) ? value.map((inner) => typedBy(shape.items, inner, depth + 1)) : value;
  if (isRecord(value) && shape.type === "object" && isRecord(shape.properties)) {
    const fields = shape.properties;
    return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, Object.hasOwn(fields, key) ? typedBy(fields[key], inner, depth + 1) : inner]));
  }
  return value;
}

/**
 * A request as a model wrote it, with a true-or-false or a number that came in quotes read
 * as what it says. Some models write every value of a free-form object as text, and the
 * route would refuse `"true"` where it takes `true`. Only where the route's schema takes a
 * true-or-false or a number there and nothing else: in a place that takes words too,
 * "true" may be somebody's words and stays as written. Done before the request is checked,
 * so the press, the card, the mark and the kept request all come from the one value.
 */
export function louTyped(operation: LouOperation, body: unknown, query: unknown = null): { readonly body: unknown; readonly query: unknown } {
  const none: ReadonlySet<string> = new Set();
  return { body: typedBy(shapeOf(operation.body, none), body), query: typedBy(shapeOf(operation.query, none), query) };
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

const A_DAY = /^\d{4}-\d{2}-\d{2}$/u;

/** One column of one record a request names in its path. Every part is the server's own. */
export interface LouHeldAt {
  readonly table: string;
  readonly param: string;
  readonly column: string;
}

/** What a record holds there now, read as the person, or nothing where it cannot be read. */
export type LouHeld = (at: LouHeldAt, id: string) => Promise<unknown>;

/**
 * Fields a route asks for that are not the change itself: which week of the planner its
 * answer shows, and whether it is the app's own Undo, which tells nobody. The server
 * writes each. Lou is not told of them and may not write them, and a card does not show
 * them.
 */
export interface LouServerSets {
  /** The part of the request they stand in. */
  readonly in: "body" | "query";
  readonly names: readonly string[];
  /** Whether Lou wrote one of them further in than the part itself, where the server writes there. */
  readonly wrote?: (rest: Readonly<Record<string, unknown>>) => boolean;
  /**
   * What the server reads first of the record the request names, as the person: the table,
   * the part of the path that holds its id, and the column. Whatever it holds is handed to
   * `sets`, and nothing is where it could not be read.
   */
  readonly holds?: LouHeldAt;
  /**
   * What the server writes, from the rest of that part, the day it is where the workspace
   * is, the records the request names, and what `holds` read.
   */
  readonly sets: (rest: Readonly<Record<string, unknown>>, today: string, ids: Readonly<Record<string, string>>, held: unknown) => Record<string, unknown> | Promise<Record<string, unknown>>;
  /**
   * Whether that part of a request holds them exactly as the server may have written
   * them. Nothing is kept, and no press sends anything, where it does not.
   */
  readonly fits: (held: Readonly<Record<string, unknown>>) => boolean;
}

/** The week a planner route answers with: seven days from one day, and about no one task. It changes nothing. */
const WEEK = ["day", "days", "task"] as const;

/**
 * The id of a new checklist item. The app's clients make one so that the same item sent
 * twice is added once. The server makes Lou's from the task, the words, how often those
 * words came before in the request, and how many ids made this way the list already
 * holds. So the same items asked for again while the list is as it was are the same
 * request, one pressed twice adds nothing twice, and an item asked for once more after it
 * was added is a new one, whatever became of the first.
 */
async function itemId(task: string, words: string, nth: number, again: number): Promise<string> {
  const hashed = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`lou checklist item\n${task}\n${nth}\n${again}\n${words}`)));
  const bytes = hashed.slice(0, 16);
  // The two places that say what kind of id it is: one made from a name, by whoever made it.
  bytes[6] = ((bytes[6] ?? 0) & 0x0F) | 0x80;
  bytes[8] = ((bytes[8] ?? 0) & 0x3F) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const AN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

/** As many ids as are tried for one item: a list holds fifty, so one past that is free. */
const ITEM_IDS_TRIED = 64;

/** The ids a checklist holds now, as it was read. None where it was not read as a list. */
function idsOn(list: unknown): Set<string> {
  const ids = new Set<string>();
  if (!Array.isArray(list)) return ids;
  for (const item of list as unknown[]) if (isRecord(item) && typeof item.id === "string") ids.add(item.id.toLowerCase());
  return ids;
}

export const LOU_SERVER_SETS: Readonly<Record<string, LouServerSets>> = {
  // A new item is its words. Its id is the server's, and it is never added ticked.
  "POST /v1/tasks/:id/checklist": {
    in: "body",
    names: ["id", "done"],
    wrote: (rest) => Array.isArray(rest.items) && rest.items.some((item) => isRecord(item) && ("id" in item || "done" in item)),
    holds: { table: "tasks", param: "id", column: "checklist" },
    sets: async (rest, _today, ids, held) => {
      if (!Array.isArray(rest.items)) return {};
      // An id the list holds already is not made again, ticked, reworded or as it was: the database adds no id twice.
      const taken = idsOn(held);
      const came = new Map<string, number>();
      const items: unknown[] = [];
      for (const item of rest.items as unknown[]) {
        if (!isRecord(item) || typeof item.text !== "string") {
          items.push(item);
          continue;
        }
        const words = item.text.trim();
        const nth = came.get(words) ?? 0;
        came.set(words, nth + 1);
        let id = "";
        for (let again = 0; again < ITEM_IDS_TRIED; again += 1) {
          id = await itemId(ids.id ?? "", words, nth, again);
          if (!taken.has(id)) break;
        }
        items.push({ ...item, id });
      }
      return { items };
    },
    fits: (held) =>
      Array.isArray(held.items) &&
      held.items.every((item) => isRecord(item) && typeof item.id === "string" && AN_ID.test(item.id) && !("done" in item)) &&
      new Set(held.items.map((item) => (isRecord(item) ? item.id : null))).size === held.items.length,
  },
  // The answer shows the week the time off begins in. The crew is told, as for a change a person makes.
  "POST /v1/planner/time-off": {
    in: "body",
    names: [...WEEK, "undo"],
    sets: (rest) => ({ day: rest.from, days: 7, undo: false }),
    fits: (held) => typeof held.from === "string" && held.day === held.from && held.days === 7 && held.undo === false && !("task" in held),
  },
  "DELETE /v1/planner/time-off/:id": {
    in: "query",
    names: [...WEEK, "undo"],
    sets: (_rest, today) => ({ day: today, days: 7, undo: "false" }),
    fits: (held) => typeof held.day === "string" && A_DAY.test(held.day) && held.days === 7 && held.undo === "false" && !("task" in held),
  },
};

/** The request with what the server writes itself, or null where Lou wrote one of those fields. */
export async function louServerSet(
  operation: LouOperation,
  body: unknown,
  query: unknown,
  today: string,
  ids: Readonly<Record<string, string>> = {},
  read?: LouHeld,
): Promise<{ readonly body: unknown; readonly query: unknown } | null> {
  const sets = Object.hasOwn(LOU_SERVER_SETS, operation.op) ? LOU_SERVER_SETS[operation.op] : undefined;
  if (sets === undefined) return { body, query };
  const part = sets.in === "body" ? body : query;
  if (part !== null && part !== undefined && !isRecord(part)) return { body, query };
  const rest = part ?? {};
  if (sets.names.some((name) => name in rest) || sets.wrote?.(rest) === true) return null;
  const record = sets.holds === undefined ? undefined : ids[sets.holds.param];
  const held = sets.holds === undefined || record === undefined || read === undefined ? undefined : await read(sets.holds, record);
  const filled = { ...rest, ...(await sets.sets(rest, today, ids, held)) };
  return sets.in === "body" ? { body: filled, query } : { body, query: filled };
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
  // What the server writes itself is there as it writes it, or the request is not Lou's.
  const sets = Object.hasOwn(LOU_SERVER_SETS, operation.op) ? LOU_SERVER_SETS[operation.op] : undefined;
  if (sets !== undefined) {
    const held: unknown = sets.in === "body" ? readBody.data : readQuery.data;
    if (!isRecord(held) || !sets.fits(held)) return { ok: false, why: "not_lous", fields: [...sets.names] };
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

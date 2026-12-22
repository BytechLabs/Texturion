import Foundation

/// #228 — the customer record, the job, the phone call and the bill.
///
/// One section rather than four because the four surfaces share a vocabulary
/// and a translator working through them should see it settle: a *contact* is a
/// `client`, a *task* is a `tâche`, a *conversation* is a `conversation`, and
/// the same words are used on web and Android so a crew that switches devices
/// does not meet a second product. Its Android twin is
/// `core/i18n/ContactsTasksStrings.kt`, and every key that exists there is
/// spelled the same here, with the same English and the same French.
///
/// The register is the one `CommonStrings` sets out: Quebec French,
/// VOUVOIEMENT, accents spelled normally, a normal space before a colon.
/// Product names (Loonext, Stripe, Telnyx, Lou) and the carrier keywords
/// (STOP, HELP, START, URGENT) are never translated — a carrier matches on the
/// literal word, so a translated STOP is an opt-out that never registers.
///
/// ## Why a handful of keys here carry the `payments.` prefix
///
/// `PaymentsStrings` is the foundation's worked example and holds the twelve
/// strings text-to-pay shipped with. The two payment SCREENS —
/// `Features/Payments/PaymentsSection.swift` and `ThreadPayments.swift` — say
/// more than those twelve, and the rest belong under the same prefix or a
/// translator reading `payments.*` would be reading half a screen. They live in
/// this file because it is the one this extraction owns; the keys are disjoint
/// from `PaymentsStrings`, which `AppStringsTests` asserts.
///
/// ## Where iOS says something the other clients do not
///
/// Three sentences name the iOS Settings app (`Réglages`, which is what iOS
/// calls it in French — the app's own settings screen stays `paramètres`).
/// Android's twins name Android's path, so those keys are iOS-only by
/// necessity rather than by drift.
enum ContactsTasksStrings {
    static let section = AppStrings.Section(
        name: "ContactsTasksStrings",
        en: [
            "contactsTasks.dispatchPreviousDay": "Previous day",
            "contactsTasks.dispatchNextDay": "Next day",
            "contactsTasks.dispatchNotify": "Teammates selected for updates",
            "contactsTasks.planner": "Planner",
            "contactsTasks.schedule": "Schedule",
            "contactsTasks.workload": "Workload",
            "contactsTasks.routes": "Routes",
            "contactsTasks.myDay": "My day",
            "contactsTasks.dispatchDate": "Plan date",
            "contactsTasks.dispatchAssignee": "Assignee",
            "contactsTasks.dispatchQueue": "Unscheduled work",
            "contactsTasks.dispatchQueueEmpty": "No unscheduled work.",
            "contactsTasks.dispatchNewBlock": "Schedule work",
            "contactsTasks.dispatchEditBlock": "Reschedule",
            "contactsTasks.dispatchResizeBlock": "Change duration",
            "contactsTasks.dispatchDuration": "Duration (minutes)",
            "contactsTasks.dispatchEstimate": "Estimated duration (minutes)",
            "contactsTasks.dispatchEstimateMissing": "Needs an estimate",
            "contactsTasks.dispatchStart": "Start time",
            "contactsTasks.dispatchOnsite": "On-site visit",
            "contactsTasks.dispatchConfirmAddress": "Confirm this service address",
            "contactsTasks.dispatchNoAddress": "Add a service address in the task details.",
            "contactsTasks.dispatchLocked": "Locked appointment",
            "contactsTasks.dispatchLock": "Lock appointment",
            "contactsTasks.dispatchUnscheduled": "Leave unscheduled",
            "contactsTasks.dispatchFindSlot": "Find a slot",
            "contactsTasks.dispatchSlotEmpty": "No feasible slot on this day. Try a different day or assignee.",
            "contactsTasks.dispatchAddDraft": "Save to draft",
            "contactsTasks.dispatchReview": "Review changes",
            "contactsTasks.dispatchPublish": "Publish plan",
            "contactsTasks.dispatchDiscard": "Discard draft",
            "contactsTasks.dispatchReload": "Reload schedule",
            "contactsTasks.dispatchNoBookings": "No work scheduled.",
            "contactsTasks.dispatchClosedDay": "No working hours for this day.",
            "contactsTasks.dispatchInstructions": "Directions",
            "contactsTasks.dispatchAdded": "Scheduled",
            "contactsTasks.dispatchMoved": "Updated",
            "contactsTasks.dispatchRemoved": "Unscheduled",
            "contactsTasks.dispatchDetails": "Planning details updated",
            "contactsTasks.dispatchPreview": "Publish preview",
            "contactsTasks.dispatchDurationValue": "{minutes} min",
            "contactsTasks.dispatchShifts": "Shifts and breaks",
            "contactsTasks.dispatchShiftWeekday": "Repeats every {day} in the workspace time zone.",
            "contactsTasks.dispatchAvailability": "Availability",
            "contactsTasks.dispatchWorkspaceHours": "Workspace hours",
            "contactsTasks.dispatchCustomShift": "Custom shift",
            "contactsTasks.dispatchDayOff": "Day off",
            "contactsTasks.dispatchShiftStart": "Shift start",
            "contactsTasks.dispatchShiftEnd": "Shift end",
            "contactsTasks.dispatchBreakStart": "Break start",
            "contactsTasks.dispatchBreakEnd": "Break end",
            "contactsTasks.dispatchAddBreak": "Add break",
            "contactsTasks.dispatchRemoveBreak": "Remove break",
            "contactsTasks.publishedWorkTime": "Scheduled {hours} for {title}",
            "contactsTasks.scheduledWhen": "Scheduled {when}",
            "contactsTasks.noScheduledDateCount": "{count} matching tasks without a booking",
            "contactsTasks.allTasks": "All tasks",
            "contactsTasks.myWork": "My work",
            "contactsTasks.filterStatus": "Status",
            "contactsTasks.filterSchedule": "Schedule",
            "contactsTasks.scheduled": "Scheduled",
            "contactsTasks.unscheduled": "Unscheduled",
            "contactsTasks.visibleFields": "Visible fields",
            "contactsTasks.field.status": "Status",
            "contactsTasks.field.assignee": "Assignee",
            "contactsTasks.field.due": "Due date",
            "contactsTasks.field.scheduled": "Scheduled time",
            "contactsTasks.dispatchNewWindow": "Add availability window",
            "contactsTasks.dispatchWindows": "Customer availability",
            "contactsTasks.dispatchWindowStart": "Window start",
            "contactsTasks.dispatchWindowEnd": "Window end",
            "contactsTasks.dispatchWindowRemove": "Remove window",
            "contactsTasks.dispatchBooked": "Booked / available",
            "contactsTasks.dispatchAvailabilityUnknown": "Hours unavailable",
            "contactsTasks.dispatchOverload": "Over capacity",
            "contactsTasks.dispatchOptimize": "Optimize route",
            "contactsTasks.dispatchApplyRoute": "Apply to draft",
            "contactsTasks.dispatchDrive": "Estimated drive time: {before} min → {after} min",
            "contactsTasks.dispatchStopsEmpty": "No visits with confirmed addresses.",
            "contactsTasks.dispatchRouteAddress": "Confirm the address and wait for its map pin.",
            "contactsTasks.dispatchRouteCapacity": "Could not fit around the existing commitments and customer windows.",
            "contactsTasks.dispatchEarlier": "Move earlier",
            "contactsTasks.dispatchLater": "Move later",
            "contactsTasks.dispatchOtherWork": "Other commitments",
            "contactsTasks.dispatchAddBlock": "Add work block",
            "contactsTasks.dispatchSaveDetails": "Save planning details",
            "contactsTasks.dispatchTimeFormat": "Start time (HH:MM)",
            "contactsTasks.dispatchWindowFormat": "Use YYYY-MM-DD HH:MM.",
            // ── Tasks: the list, the board, the calendar and the map ─────────
            "contactsTasks.tasksTitle": "Tasks",
            "contactsTasks.taskHeading": "Task",
            "contactsTasks.searchTaskTitles": "Search task titles",
            "contactsTasks.clearSearch": "Clear search",
            // The four view pills are icon-only; these are what they SAY.
            "contactsTasks.viewList": "List view",
            "contactsTasks.viewBoard": "Board view",
            "contactsTasks.viewCalendar": "Calendar view",
            "contactsTasks.viewMap": "Map view",
            // The status tabs. `TasksTabKind.rawValue` stays an English
            // identifier — it is the reload token and the cache key, matching
            // the Android enum's `.name`; the WORDS are these four.
            "contactsTasks.tabOpen": "Open",
            "contactsTasks.tabMine": "Mine",
            "contactsTasks.tabAll": "All",
            "contactsTasks.tabDone": "Done",
            "contactsTasks.dueOverdue": "Overdue",
            "contactsTasks.dueToday": "Due today",
            "contactsTasks.dueThisWeek": "Due this week",
            "contactsTasks.assignee": "Assignee",
            "contactsTasks.clearAssigneeFilter": "Clear assignee filter",
            "contactsTasks.unassigned": "Unassigned",
            "contactsTasks.unassign": "Unassign",
            "contactsTasks.assignTo": "Assign to {who}",
            "contactsTasks.you": "You",
            "contactsTasks.youSuffix": " (you)",
            "contactsTasks.teammate": "Teammate",
            "contactsTasks.selected": "Selected",
            "contactsTasks.searchTeammates": "Search teammates",
            "contactsTasks.noTeammatesMatch": "No teammates match.",
            // Two empty lists, and the difference decides what somebody does
            // next: a filter excluded them, or there are none.
            "contactsTasks.listEmptyFiltered": "Nothing on this list.",
            "contactsTasks.listEmpty":
                "No tasks yet. Promote a message from its ⋯ menu in a conversation.",
            "contactsTasks.loadMore": "Load more",
            "contactsTasks.loading": "Loading…",
            "contactsTasks.columnToDo": "To do",
            "contactsTasks.columnToDoEmpty": "Nothing to do here.",
            "contactsTasks.columnDone": "Done",
            "contactsTasks.columnDoneEmpty": "Nothing marked done yet.",
            "contactsTasks.moveToDone": "Move to Done",
            "contactsTasks.moveToToDo": "Move to To do",
            "contactsTasks.markDone": "Mark done",
            "contactsTasks.markNotDone": "Mark not done",
            "contactsTasks.dueWhen": "Due {when}",
            "contactsTasks.overdueDot": "Overdue · {due}",
            "contactsTasks.overdueDueWhen": "Overdue · due {when}",
            "contactsTasks.today": "Today",
            "contactsTasks.tomorrow": "Tomorrow",
            "contactsTasks.clearSelection": "Clear selection",
            "contactsTasks.moreBulkActions": "More bulk actions",
            "contactsTasks.selectThese": "Select these {count}",
            "contactsTasks.selectAllMatching": "Select all matching",
            "contactsTasks.bulkFailed": "That didn't go through. Nothing was changed.",
            "contactsTasks.bulkTaskOne": "task",
            "contactsTasks.bulkTaskMany": "tasks",
            "contactsTasks.bulkMarkedDoneOne": "Marked done",
            "contactsTasks.bulkMarkedDoneMany": "Marked done",
            "contactsTasks.bulkMarkedNotDoneOne": "Marked not done",
            "contactsTasks.bulkMarkedNotDoneMany": "Marked not done",
            "contactsTasks.bulkAssignedOne": "Assigned",
            "contactsTasks.bulkAssignedMany": "Assigned",
            "contactsTasks.bulkUnassignedOne": "Unassigned",
            "contactsTasks.bulkUnassignedMany": "Unassigned",
            "contactsTasks.bulkDeletedOne": "Deleted",
            "contactsTasks.bulkDeletedMany": "Deleted",
            "contactsTasks.taskUpdateFailed": "Couldn't update the task",
            "contactsTasks.everyTaskLinksBack": "Every task links back to its message",

            // Calendar
            "contactsTasks.calendarEmptyRange":
                "Nothing is scheduled in this range. A task appears here once it has a "
                + "due date. Set one from the task's detail screen.",
            "contactsTasks.calendarScheduled": "{scheduled} scheduled",
            "contactsTasks.calendarUndated": "{undated} without a deadline or booking",
            "contactsTasks.calendarScheduledAndUndated":
                "{scheduled} scheduled · {undated} without a deadline or booking",
            "contactsTasks.calendarNothingDueThisDay": "No deadlines or bookings this day.",
            "contactsTasks.calendarCreateOnDay": "New task on {date}",
            "contactsTasks.calendarPreviousMonth": "Previous month",
            "contactsTasks.calendarNextMonth": "Next month",
            "contactsTasks.calendarDayCellOne": "{date}, {count} task",
            "contactsTasks.calendarDayCellMany": "{date}, {count} tasks",
            "contactsTasks.weekdayMon": "Mon",
            "contactsTasks.weekdayTue": "Tue",
            "contactsTasks.weekdayWed": "Wed",
            "contactsTasks.weekdayThu": "Thu",
            "contactsTasks.weekdayFri": "Fri",
            "contactsTasks.weekdaySat": "Sat",
            "contactsTasks.weekdaySun": "Sun",

            // Map
            "contactsTasks.mapCounts": "{located} on the map",
            "contactsTasks.mapCountsWithMissing":
                "{located} on the map · {missing} without a location",
            "contactsTasks.mapMissingCount": "{missing} without a location",
            "contactsTasks.mapNoLocatedTasks": "No task addresses on the map yet",
            "contactsTasks.mapAddressLookupPaused":
                "Automatic address lookup is paused, so new addresses won't appear on the map.",
            "contactsTasks.mapThisLocation": "This location",
            "contactsTasks.mapTasksHere": "{count} tasks here",
            "contactsTasks.mapOpenTask": "Open task",
            "contactsTasks.mapDirections": "Directions",
            "contactsTasks.mapToday": "Today",
            "contactsTasks.mapTomorrow": "Tomorrow",
            "contactsTasks.mapPickDay": "Pick a day",
            "contactsTasks.mapAllOpen": "All dates",
            "contactsTasks.mapOpenRoute": "Open route in Maps",
            "contactsTasks.mapRouteLimit": "The route opens with the first 9 stops.",
            "contactsTasks.mapConfirmed": "Confirmed",
            "contactsTasks.correctionQueued": "{name} will be told about the schedule change.",
            "contactsTasks.correctionQueuedAnonymous": "The customer will be told about the schedule change.",
            "contactsTasks.correctionEdit": "Edit text",
            "contactsTasks.histCustomer": "{by} changed the customer",
            "contactsTasks.histDueDay": "{by} changed the due date to {date}",
            "contactsTasks.correctionCancel": "Don't send",
            "contactsTasks.bookingCustomer": "Customer · {name}",
            "contactsTasks.removeCustomer": "Remove customer",
            "contactsTasks.pickCustomer": "Choose customer",
            "contactsTasks.searchCustomers": "Search customers",
            "contactsTasks.anyTime": "Any time",
            "contactsTasks.notConfirmed": "Not confirmed",
            "contactsTasks.markConfirmed": "Mark confirmed",
            "contactsTasks.clearConfirmation": "Clear confirmation",
            "contactsTasks.repeatTextCustomer": "Text {name} before each visit",
            "contactsTasks.repeatTextEveryVisit": "Text the customer before each visit",
            "contactsTasks.mapMore": "+{count} more",
            // A pin with no contact name is titled by its count. Android's map
            // has no marker title of its own (a Compose marker carries none),
            // so this one key is iOS's — French written here, for review.
            "contactsTasks.mapMarkerTasks": "{count} tasks",

            // Task detail
            "contactsTasks.taskGone": "This task doesn't exist or was removed.",
            "contactsTasks.taskActions": "Task actions",
            "contactsTasks.followTask": "Follow this task",
            "contactsTasks.unfollowTask": "Unfollow this task",
            "contactsTasks.deleteTask": "Delete task",
            "contactsTasks.deleteForbidden":
                "Only an admin or the owner can delete tasks.",
            "contactsTasks.deleteTaskTitle": "Delete this task?",
            "contactsTasks.deleteTaskBody":
                "It carries {what}. The conversation and its messages stay; the done "
                + "mark on the source message is kept.",
            "contactsTasks.discussionNotes": "discussion notes",
            "contactsTasks.filesLower": "files",
            "contactsTasks.andJoiner": " and ",
            "contactsTasks.keepTask": "Keep task",
            "contactsTasks.taskTitlePlaceholder": "Task title",
            "contactsTasks.createdByName": "Created by {name}",
            "contactsTasks.due": "Due",
            "contactsTasks.noDueDate": "No due date",
            "contactsTasks.calendarHold": "Calendar needs a decision",
            "contactsTasks.clearDueDate": "Clear due date",
            "contactsTasks.setDueDate": "Set due date",
            "contactsTasks.remind": "Remind",
            "contactsTasks.remindAria": "Remind this customer about this appointment",
            "contactsTasks.remindOff": "Off for this task",
            "contactsTasks.remindWorkspace": "Uses your workspace reminders",
            "contactsTasks.remindNoneConfigured": "No workspace reminders are enabled.",
            "contactsTasks.remindNoCustomerThread": "Link a customer conversation to send reminders.",
            "contactsTasks.remindNoneQueued": "No reminders are scheduled.",
            "contactsTasks.remindQueued": "Next reminder sends {when}.",
            "contactsTasks.remindSent": "A reminder was sent.",
            "contactsTasks.remindHeld": "A reminder is on hold.",
            "contactsTasks.confirmedByCustomer": "They confirmed they'll be there.",
            "contactsTasks.confirmedByCrew": "Marked confirmed by your crew.",
            "contactsTasks.taskNoAccess":
                "This task is linked to a number you don't have access to. You can see "
                + "the task, but not its messages, files, or discussion. Ask an owner or "
                + "admin for access.",
            "contactsTasks.aPhoto": "A photo",
            // D64: a task promoted from an answered call.
            "contactsTasks.fromThisCall": "From this call",
            "contactsTasks.callFrom": "Call from {name}",
            "contactsTasks.noSource": "No source",
            "contactsTasks.noSourceHint": "Created on its own, not from a text or a call.",
            "contactsTasks.callTalkTime": "Talked for {duration}",
            "contactsTasks.callVoicemailLeft": "Voicemail left",
            "contactsTasks.callUnknownCaller": "Unknown caller",
            "contactsTasks.fromThisMessage": "From this message",
            "contactsTasks.viewInConversation": "View in conversation",
            "contactsTasks.description": "Description",
            "contactsTasks.descriptionPlaceholder": "Add details teammates should know",
            "contactsTasks.files": "Files",
            "contactsTasks.activity": "Activity",
            "contactsTasks.activityEmpty":
                "No activity yet. Post a note below to start a discussion.",
            "contactsTasks.activityLine": "{sentence} · {when}",
            "contactsTasks.photo": "Photo",
            "contactsTasks.file": "File",
            "contactsTasks.couldntLoad": "Couldn't load",
            "contactsTasks.attachFiles": "Attach files",
            "contactsTasks.postNote": "Post note",
            "contactsTasks.noteComposerTeam": "Add a note for your team",
            "contactsTasks.histCreated": "{by} created this task",
            "contactsTasks.histTitle": "{by} renamed this task to {title}",
            "contactsTasks.histDescription": "{by} changed the notes",
            "contactsTasks.histAddress": "{by} changed the address",
            "contactsTasks.histAddressCleared": "{by} cleared the address",
            "contactsTasks.histAssigned": "{by} assigned this to {name}",
            "contactsTasks.histUnassigned": "{by} unassigned this task",
            "contactsTasks.histReassigned": "{by} reassigned this task",
            "contactsTasks.histAssigneeAdded": "{by} added {name} to this task",
            "contactsTasks.histAssigneeRemoved": "{by} removed {name} from this task",
            "contactsTasks.assignees": "Assignees",
            "contactsTasks.assigneesTitle": "Who is on this task",
            "contactsTasks.assigneesBulkTitle": "Add people",
            "contactsTasks.assigneesBulkNote": "Adds these people to every selected task. Nobody is removed.",
            "contactsTasks.assigneesApply": "Apply",
            "contactsTasks.assigneesCount": "{count} of {max} selected",
            "contactsTasks.assigneesCap": "A task can have up to {max} people. Remove someone to add another.",
            "contactsTasks.assigneesSummaryMore": "{names} and {count} more",
            "contactsTasks.assignedTo": "Assigned to {names}",
            "contactsTasks.assignedToMore": "Assigned to {names} and {count} more",
            "contactsTasks.addPeople": "Add people…",
            "contactsTasks.bulkTooManyAssignees": " Some tasks already have {max} people, so nobody was added to them.",
            "contactsTasks.histDue": "{by} changed the due time to {due}",
            "contactsTasks.histDueCleared": "{by} cleared the due time",
            "contactsTasks.histRemindersOff": "{by} turned reminders off",
            "contactsTasks.histRemindersOn": "{by} turned reminders on",
            "contactsTasks.histConfirmed": "{by} confirmed this task",
            "contactsTasks.histConfirmationCleared": "{by} cleared the confirmation",
            "contactsTasks.histDone": "{by} marked this done",
            "contactsTasks.histReopened": "{by} reopened this task",
            "contactsTasks.histDeleted": "{by} removed this task",
            "contactsTasks.histUpdated": "{by} updated this task",
            "contactsTasks.commentPlaceholder": "Write a comment…",
            "contactsTasks.postComment": "Post comment",
            "contactsTasks.commentEdited": "edited",
            "contactsTasks.commentEdit": "Edit",
            "contactsTasks.commentDelete": "Delete",
            "contactsTasks.commentSave": "Save",
            "contactsTasks.commentActions": "Comment actions",
            "contactsTasks.activityEmptyComment": "Nothing yet. Add a comment below.",
            "contactsTasks.activityEarlier": "Show earlier",
            "contactsTasks.activityLoadFailed": "Couldn't load the activity.",
            "contactsTasks.removeNamed": "Remove {name}",
            "contactsTasks.noteFilesCap": "Up to {count} files per note.",
            "contactsTasks.noteFileTooBig": "Files must be 25 MB or less.",
            "contactsTasks.noteUploadFailedOne":
                "The note posted, but {count} file didn't upload. Retry from the note "
                + "in the conversation.",
            "contactsTasks.noteUploadFailedMany":
                "The note posted, but {count} files didn't upload. Retry from the note "
                + "in the conversation.",

            // The visit a strip of photos arrived on (#294)
            "contactsTasks.photosFromCustomer": "From the customer",
            "contactsTasks.photosFromCrew": "Added by the crew",

            // The task's job address
            "contactsTasks.address": "Address",
            "contactsTasks.clear": "Clear",
            "contactsTasks.clearAddress": "Clear address",
            "contactsTasks.addrStreet": "Street",
            "contactsTasks.addrUnit": "Unit / suite",
            "contactsTasks.addrCity": "City",
            "contactsTasks.addrState": "State / province",
            "contactsTasks.addrPostalCode": "Postal code",

            // Job photos (#294)
            "contactsTasks.jobPhotosShare": "Share these photos",
            "contactsTasks.jobPhotosMakingLink": "Making a link…",
            "contactsTasks.jobPhotosExpiry":
                "Anyone with this link can see the photos until {when}.",
            "contactsTasks.jobPhotosTurnOff": "Turn this link off",
            "contactsTasks.copy": "Copy",

            // ── Contacts: the list, the record and the merge ─────────────────
            "contactsTasks.contactsTitle": "Contacts",
            "contactsTasks.contactHeading": "Contact",
            "contactsTasks.newContact": "New contact",
            "contactsTasks.addContact": "Add contact",
            "contactsTasks.adding": "Adding…",
            "contactsTasks.add": "Add",
            // The FINISH-EDITING button, and Android carries the same key
            // beside the same `columnDone`: one is a verb somebody presses,
            // the other is a status a task is in. They read alike in both
            // languages today and are still two different sentences.
            "contactsTasks.done": "Done",
            "contactsTasks.change": "Change",
            "contactsTasks.changeTimezone": "Change timezone",
            "contactsTasks.changeLanguage": "Change language",
            "contactsTasks.working": "Working…",
            "contactsTasks.saveFailed": "Couldn't save. Check your connection.",
            "contactsTasks.optional": "Optional",
            "contactsTasks.labelField": "Label",
            "contactsTasks.numberField": "Number",
            "contactsTasks.phoneField": "Phone",
            "contactsTasks.nameField": "Name",
            "contactsTasks.notesField": "Notes",
            "contactsTasks.businessField": "Business",
            "contactsTasks.emailField": "Email",
            "contactsTasks.nanpHint": "Enter a 10-digit US or Canada number.",
            "contactsTasks.addAName": "Add a name",
            "contactsTasks.addAnAddress": "Add an address",
            "contactsTasks.businessPlaceholder": "Who they work for, if anyone",
            "contactsTasks.emailPlaceholder": "For quotes and receipts",
            "contactsTasks.notesPlaceholder":
                "Gate code, dog's name, preferred arrival window…",
            "contactsTasks.searchNameOrNumber": "Search name, number or address",
            "contactsTasks.sort": "Sort contacts",
            "contactsTasks.sortName": "Name",
            "contactsTasks.sortRecent": "Recent activity",
            "contactsTasks.sortAdded": "Recently added",
            "contactsTasks.noMatchesFor": "No matches for \"{query}\".",
            "contactsTasks.noContactsYet":
                "No contacts yet. They're added automatically when someone texts you, "
                + "or add one yourself.",
            // The filtered-empty list (#291). NOT `noContactsYet`: under a
            // filter those customers are excluded, not missing, and "they're
            // added automatically" reads as having none at all.
            "contactsTasks.filterEmptyTitle": "Nobody matches that yet",
            "contactsTasks.filterEmptyBody":
                "No customer has that answer on file. Clear the filter to see everyone.",
            "contactsTasks.optedOut": "Opted out",
            "contactsTasks.contactGone": "This contact doesn't exist or was removed.",

            // Who put this record here, and who last touched it (#191)
            "contactsTasks.addedBy": "Added by {who}",
            "contactsTasks.addedByOn": "Added by {who} on {date}",
            "contactsTasks.editedBy": "Edited by {who}",

            // The consent card (#226). Same words as web's `appShell.ts`, so a
            // crew reading it on the phone and then on the laptop is not told
            // two things about one customer.
            "contactsTasks.consentNone":
                "No consent recorded yet. It's recorded when they text you first, "
                + "or when you send them their first text, which attests they asked "
                + "for it.",
            "contactsTasks.consentTextedFirst": "Texted you first",
            "contactsTasks.consentCalledFirst": "Called you first",
            "contactsTasks.consentRecorded": "Consent recorded",
            "contactsTasks.consentRecordedBy": "Consent recorded by {name}",
            "contactsTasks.copyNumber": "Copy number",
            "contactsTasks.openConversation": "Open conversation",
            "contactsTasks.linkFromText": "From a text from {name}",
            "contactsTasks.linkFromTextUnnamed": "From a text",
            "contactsTasks.linkFromCall": "From a call with {name}",
            "contactsTasks.linkNote": "Mentioned in a note",
            "contactsTasks.openTheConversation": "Open the conversation",
            "contactsTasks.messageAria": "Message",
            "contactsTasks.conversationsSection": "Conversations",
            "contactsTasks.textAction": "Text",
            "contactsTasks.call": "Call",
            "contactsTasks.callWithPhone": "Call with your phone",
            "contactsTasks.emergencyCallsUnavailable": "Loonext can't place emergency calls.",
            "contactsTasks.calling": "Calling…",
            "contactsTasks.callingAria": "Calling",
            "contactsTasks.optedOutBanner":
                "This customer opted out of texting. Sends to them are blocked.",
            // STOP and START are carrier keywords: a carrier matches on the
            // literal word, so they are never translated.
            "contactsTasks.optedOutByCarrier":
                "They texted STOP, so their carrier is blocking your texts. Only they "
                + "can undo it, by texting START to your number.",
            "contactsTasks.optedOutByHand":
                "Someone recorded this by hand, so undoing it here is all it takes.",
            "contactsTasks.markOptedInAgain": "Mark opted in again",
            "contactsTasks.optOut": "Opt out",
            "contactsTasks.optOutContact": "Opt out this contact",
            "contactsTasks.optOutTitle": "Opt out this contact?",
            "contactsTasks.optOutBody":
                "All texting to {number} is blocked until they're opted back in. Use "
                + "this when a customer asks you to stop texting them.",
            "contactsTasks.manageThisContact": "Manage this contact",
            "contactsTasks.stopAllTexting": "Stop all texting to this customer.",
            "contactsTasks.hideThisContact":
                "Hide this contact from your list. Texting history stays, and they "
                + "reappear if they text you again.",
            "contactsTasks.deleteContact": "Delete contact",
            "contactsTasks.customerErasureAction": "Erase customer",
            "contactsTasks.customerErasureHint": "Permanently erase this customer's profile, conversations, calls, tasks and files.",
            "contactsTasks.customerErasureConfirm": "Type ERASE to confirm",
            "contactsTasks.customerErasureCounts": "Conversations {conversations}, messages {messages}, calls {calls}, tasks {tasks}",
            "contactsTasks.customerErasureInProgress": "Erasing customer data",
            "contactsTasks.customerErasureDone": "Customer data erased",
            "contactsTasks.customerErasureKept": "We keep the number and consent record, opt-outs and billing totals.",
            "contactsTasks.customerErasureHeld": "This workspace is under a legal hold. Erasure is paused.",
            "contactsTasks.deleteContactTitle": "Delete this contact?",
            "contactsTasks.deleteContactBody":
                "They disappear from your contact list. Conversations and messages "
                + "stay, and the contact comes back automatically if they text you again.",
            "contactsTasks.keepContact": "Keep contact",
            "contactsTasks.theirTime": "Their time",
            "contactsTasks.theirLanguage": "Their language",
            // #228: this entry existed and was bypassed by a hardcoded
            // literal in ContactDetailView, which is why the two disagreed
            // without anything noticing. #717: "Workspace default", matching web.
            "contactsTasks.sameAsWorkspace": "Workspace default",
            "contactsTasks.sameAsWorkspaceNamed": "Workspace default ({language})",
            "contactsTasks.setOnThisContact": "Set on this contact",
            "contactsTasks.useAreaCode": "Use their area code",

            // The other numbers and addresses this customer has (#291)
            "contactsTasks.phoneAddAnother": "Add another number",
            "contactsTasks.phoneLabelPlaceholder": "Landline, the wife, the shop…",
            "contactsTasks.phonePlaceholder": "Another number they answer",
            "contactsTasks.phoneMatchNote":
                "Texts and calls from this number will show up under this customer, in "
                + "their own conversation.",
            "contactsTasks.phoneRemove": "Remove {number}",
            "contactsTasks.phoneMakeMain": "Make main number",
            "contactsTasks.phoneOptedOut": "Opted out of texts",
            "contactsTasks.phoneMain": "Main number",
            "contactsTasks.phoneActions": "Number actions",
            "contactsTasks.phoneText": "Message",
            "contactsTasks.phoneCall": "Call",
            "contactsTasks.addressPrimary": "Where the van goes",
            "contactsTasks.addressMakePrimary": "Make it the main one",
            "contactsTasks.addressLabelPlaceholder": "Unit 4, Billing, the rooftop…",
            "contactsTasks.addressPlaceholder": "Where the work is",
            "contactsTasks.addressAddAnother": "Add another address",
            "contactsTasks.addressRemove": "Remove {address}",

            // The phone's own address book (#459)
            "contactsTasks.onThisPhone": "On this phone",
            "contactsTasks.devicePhoneNoMatch": "Nobody here matches.",
            "contactsTasks.devicePhoneOwn":
                "Your own contacts. They stay on your phone.",
            "contactsTasks.devicePhoneAsk":
                "Let Loonext read your phone's contacts and they show up here, so you "
                + "can text somebody without adding them first. They stay on your phone.",
            "contactsTasks.showMyPhoneContacts": "Show my phone contacts",
            "contactsTasks.showAllFromPhone": "Show all from this phone",
            // #228 — the four value-list controls on the import mapping screen.
            // Named by packages/shared/src/contact-import.ts and by Android from the
            // same keys; iOS was the one client still holding them as literals.
            "contactsTasks.importHiddenValues": "and {count} more",
            "contactsTasks.importShowAllValues": "Show all {count} values",
            "contactsTasks.importShowFewerValues": "Show fewer values",
            "contactsTasks.importValueCeiling": "Showing {shown} of the {total} different answers in this column.",
            // The whole CSV/vCard review contract. These keys deliberately
            // include the short labels too: a French explanation followed by
            // an English menu choice is still an untranslated decision.
            "contactsTasks.importActionFirstName": "First name",
            "contactsTasks.importActionLastName": "Last name",
            "contactsTasks.importActionOtherPhone": "Other phone numbers",
            "contactsTasks.importActionEmail": "Email",
            "contactsTasks.importActionBusinessName": "Business name",
            "contactsTasks.importActionTags": "Tags",
            "contactsTasks.importActionCustomFields": "Custom fields",
            "contactsTasks.importActionOptedOut": "Do not text",
            "contactsTasks.importIgnore": "Ignore",
            "contactsTasks.importColumnNoHeading": "Column {number} — no heading",
            "contactsTasks.importEmptyColumn": "every row leaves this blank",
            "contactsTasks.importFlagBlockRows": "{value} on the rows to block",
            "contactsTasks.importFlagOr": "or",
            "contactsTasks.importBlockerTitle":
                "We can't read the do-not-text column",
            "contactsTasks.importBlockerDetail":
                "{column} is the column you marked as do-not-text, and it holds "
                + "answers we can't read as yes or no: {shown}{rest}. Reading one of "
                + "those as a blank would text somebody who asked this business to "
                + "stop. Marking it {ignore} instead would import all of them as "
                + "textable. Use {vocabulary} in the file, then import again.",
            "contactsTasks.importBlockerWayOut":
                "Fix the do-not-text column in the file, then import it again.",
            "contactsTasks.importIgnoreAssertion":
                "says nothing about who may be texted",
            "contactsTasks.importIgnoreMeaning":
                "{ignore} means the column {assertion}.",
            "contactsTasks.importColumnsHeading": "Every column, accounted for",
            "contactsTasks.importColumnsExplanation":
                "Nothing here is dropped without somebody looking at it. A column read "
                + "as nothing is how a \"Do Not Call\" list gets texted, so every "
                + "column needs an answer — including the ones we guessed.",
            "contactsTasks.importIgnoreColumnOne": "Ignore the 1 column left",
            "contactsTasks.importIgnoreColumnsMany":
                "Ignore the {count} columns left",
            "contactsTasks.importProgress": "{answered} of {total} answered",
            "contactsTasks.importUnansweredColumnOne":
                "1 column still needs an answer.",
            "contactsTasks.importUnansweredColumnsMany":
                "{count} columns still need an answer.",
            "contactsTasks.importUnnamedColumn": "The unnamed column",
            "contactsTasks.importColumnQuoted": "“{header}”",
            "contactsTasks.importVCardOptedOut":
                "Don't text any card with it",
            "contactsTasks.importVCardNoName": "A property with no name",
            "contactsTasks.importVCardOnOne": "on 1 card",
            "contactsTasks.importVCardOnMany": "on {count} cards",
            "contactsTasks.importPropertiesHeading": "Every property, accounted for",
            "contactsTasks.importPropertiesExplanation":
                "These cards carry fields this import doesn't read. A card's "
                + "CATEGORIES or a NOTE saying they asked us to stop is the only "
                + "place a vCard can say do-not-text, so each one needs an answer.",
            "contactsTasks.importUnansweredPropertyOne":
                "1 property still needs an answer.",
            "contactsTasks.importUnansweredPropertiesMany":
                "{count} properties still need an answer.",
            "contactsTasks.importIgnorePropertyOne": "Ignore the 1 property left",
            "contactsTasks.importIgnorePropertiesMany":
                "Ignore the {count} properties left",
            "contactsTasks.importConfirmed": "Confirmed",
            "contactsTasks.importNotConfirmed": "Not confirmed",
            "contactsTasks.importChoose": "Choose",
            "contactsTasks.importColumnAccessibility":
                "{title} — what this column holds",
            "contactsTasks.importPropertyAccessibility":
                "{title} — what this property means",
            "contactsTasks.contactsNeedSettings":
                "Turn Contacts on for Loonext in Settings.",
            "contactsTasks.addToContacts": "Add {name} to contacts",

            // Import and export
            "contactsTasks.importing": "Importing…",
            "contactsTasks.importCsvOrVcard": "Import CSV or vCard",
            "contactsTasks.csvFile": "CSV file",
            "contactsTasks.vcardFile": "vCard file (.vcf)",
            "contactsTasks.exporting": "Exporting…",
            "contactsTasks.exportCsv": "Export CSV",
            "contactsTasks.beforeImporting": "Before importing",
            "contactsTasks.importAction": "Import",
            "contactsTasks.importFinished": "Import finished",
            "contactsTasks.replaceExistingDetails": "Replace existing details",
            "contactsTasks.vcardImportDetail": "Import this detail",
            "contactsTasks.importKept": "Existing details kept for {count} contacts",
            "contactsTasks.importDetailWarnings": "Details that could not be imported",
            "contactsTasks.skippedRowsHeading": "Skipped rows",
            "contactsTasks.andMore": "…and {count} more.",
            "contactsTasks.nothingWasImported": "Nothing was imported",
            "contactsTasks.noContactsAddedOrChanged":
                " · no contacts were added or changed",
            "contactsTasks.exportFailed": "The export didn't go through. Try again.",
            "contactsTasks.fileUnreadable": "Couldn't read that file. Try again.",

            // THE CLAIM, copied from web's `consentLabelFile` through Android's
            // `importAttestation`. It is never pre-ticked on any surface. What
            // travels is `consent_attested=true`, never this sentence, so a
            // translation here cannot change what a workspace attested to.
            "contactsTasks.importAttestation":
                "Everyone in this file agreed to be texted by this business.",
            // The three facts under it, in the order somebody worries about
            // them. iOS-only wording — Android says the second of these
            // differently, and changing either to match would be a copy change
            // wearing a translation's clothes. French written here, for review.
            "contactsTasks.importRecordsYourName":
                "We record your name and today's date against everyone in this file "
                + "who has no consent recorded yet.",
            "contactsTasks.importKeepsExistingConsent":
                "Anyone who already has consent recorded keeps the one they have.",
            // STOP is a carrier keyword: a carrier matches on the literal word.
            "contactsTasks.importStopStaysBlocked":
                "Anyone who has texted STOP stays blocked. Importing them again does "
                + "not undo that.",
            "contactsTasks.importConfirmStatement":
                "Confirm the statement above to import.",
            "contactsTasks.importConsentMissingOne":
                "Consent not recorded for 1 person",
            "contactsTasks.importConsentMissingMany":
                "Consent not recorded for {count} people",
            "contactsTasks.importConsentUnlisted":
                "{count} more were refused and this answer did not name them.",
            "contactsTasks.importConsentRefusedNote":
                "Some of these customers have already asked this business to stop texting "
                + "them. They were imported and their opt-out still stands — your consent "
                + "statement was not recorded against them.",
            "contactsTasks.localeContactScopeNote":
                "Only automated texts follow this: the away reply, the missed-call "
                + "text-back, the emergency reply and the rating ask. It does not change "
                + "the app's language, and what your crew types is sent as typed.",

            // Duplicates and merging (#246)
            "contactsTasks.duplicatesOnePair": "These two look like the same customer",
            "contactsTasks.duplicatesManyPairs":
                "{count} pairs look like the same customer",
            "contactsTasks.duplicatesBlurb":
                "Merging keeps every message, task and photo from both, under one record.",
            "contactsTasks.duplicatesPair": "{a} and {b}",
            "contactsTasks.merge": "Merge",
            "contactsTasks.mergeAria": "Merge {a} and {b}",
            "contactsTasks.merging": "Merging…",
            "contactsTasks.merged": "Merged.",
            "contactsTasks.mergedOptedOut":
                "Merged. This customer is opted out, so nothing sends to either number.",
            "contactsTasks.mergeDialogTitle": "Merge these two customers",
            "contactsTasks.mergeDialogBody":
                "Everything from both — messages, tasks, photos, notes — ends up under "
                + "the record you keep. Both phone numbers keep working.",
            "contactsTasks.mergeWhichToKeep": "Which one to keep",
            "contactsTasks.mergeDirection":
                "{folded} stops being a separate customer. Its history moves to {survivor}.",

            // Undoing a merge, and tags on a customer (#695)
            "contactsTasks.mergedUndone": "Merge undone.",
            "contactsTasks.mergedFromLine": "Merged from {name} ({date})",
            "contactsTasks.unmergeAction": "Unmerge",
            "contactsTasks.unmergeTitle": "Unmerge {name}?",
            "contactsTasks.unmergeBody":
                "{name} comes back as its own customer, with its own number. Their "
                + "conversations stay under this contact, because there is no telling "
                + "which conversation came from which record. If either number was opted "
                + "out, it stays opted out.",
            "contactsTasks.unmergeConfirm": "Unmerge",
            "contactsTasks.tagsHeading": "Tags",
            "contactsTasks.tagAdd": "Tag",
            "contactsTasks.tagNew": "New tag…",
            "contactsTasks.tagRemove": "Remove tag {name}",
            "contactsTasks.tagFindOrCreate": "Find or create a tag…",
            "contactsTasks.tagCreate": "Add",

            // The contact's calls and history sections
            "contactsTasks.callsSection": "Calls",
            "contactsTasks.noCallsYet": "No calls with this contact yet.",
            "contactsTasks.timelineEmpty":
                "Texts, calls and tasks for this customer will collect here.",
            "contactsTasks.timelineJob": "Task",
            "contactsTasks.timelineCallAnsweredBy": "Call answered by {name}",
            "contactsTasks.timelineCallAnswered": "Call answered",
            "contactsTasks.timelineVoicemail": "Voicemail",
            "contactsTasks.timelineMissedCall": "Missed call",
            "contactsTasks.timelineConversation": "Conversation",
            "contactsTasks.timelineDone": "Done",
            "contactsTasks.timelineDue": "Due {date}",
            "contactsTasks.timelineOpen": "Open",
            "contactsTasks.timelineTalkedFor": "Talked for {duration}",
            "contactsTasks.timelineNoAnswer": "No answer",
            "contactsTasks.timelineClosed": "Closed",
            "contactsTasks.timelineYesterday": "Yesterday",
            "contactsTasks.timelineSoon": "soon",
            "contactsTasks.timelineDurationMinutes": "{minutes}m {seconds}s",
            "contactsTasks.timelineDurationSeconds": "{seconds}s",
            "contactsTasks.showMore": "Show more",
            "contactsTasks.tabDetails": "Details",
            "contactsTasks.tabActivity": "Activity",
            "contactsTasks.tabTimeline": "Timeline",
            "contactsTasks.tabConversations": "Conversations",
            "contactsTasks.tabCalls": "Calls",
            "contactsTasks.tabTasks": "Tasks",
            "contactsTasks.tabFiles": "Files",
            "contactsTasks.addDetails": "Add details",
            "contactsTasks.showAll": "Show all ({count})",
            "contactsTasks.noConversationsYet": "No conversations yet",
            "contactsTasks.noFilesYet": "No files yet",
            "contactsTasks.noFilesYetDetail": "Photos and files shared in this contact's conversation are collected here.",
            "contactsTasks.showEarlier": "Show earlier",
            "contactsTasks.playVoicemail": "Play voicemail",
            "contactsTasks.pauseVoicemail": "Pause voicemail",
            "contactsTasks.voicemailPlayFailed": "Couldn't play this voicemail.",

            // ── Calls: the log, the keypad, the ring and the live call ───────
            "contactsTasks.callsTitle": "Calls",
            "contactsTasks.callsRingWhileOpen": "Calls ring here while the app is open.",
            "contactsTasks.callHistoryFilter": "Call history filter",
            "contactsTasks.filterAll": "All",
            "contactsTasks.filterMissed": "Missed",
            "contactsTasks.filterVoicemail": "Voicemail",
            "contactsTasks.noMissedCalls": "No missed calls.",
            "contactsTasks.noVoicemailsYet": "No voicemails yet.",
            "contactsTasks.noCallsYetLog":
                "No calls yet. When customers call your number, they land here.",
            "contactsTasks.dialANumber": "Dial a number",
            "contactsTasks.readyToRing": "Ready to ring",
            "contactsTasks.offlineRetry": "Offline · retry",
            "contactsTasks.connecting": "Connecting…",
            "contactsTasks.ongoing": "Ongoing",
            "contactsTasks.decline": "Decline",
            "contactsTasks.answer": "Answer",
            "contactsTasks.hangUp": "Hang up",
            "contactsTasks.dismiss": "Dismiss",
            "contactsTasks.phaseIncoming": "Incoming call",
            "contactsTasks.phaseCalling": "Calling…",
            "contactsTasks.phaseActive": "On a call",
            "contactsTasks.phaseOnHold": "On hold",
            "contactsTasks.phaseEnded": "Call ended",
            "contactsTasks.timerOnHold": "{timer} · {count} on hold",
            // The iOS Settings app, which is not where Android sends anybody —
            // hence a key of its own rather than Android's `micNeeded`.
            "contactsTasks.micNeededToAnswer":
                "Loonext needs the microphone to answer calls. "
                + "Allow it in Settings › Loonext.",
            "contactsTasks.micNeededToPlace":
                "Loonext needs the microphone to place calls. "
                + "Allow it in Settings › Loonext.",

            // The keypad
            "contactsTasks.fromNumber": "From {number}",
            "contactsTasks.enterANumber": "Enter a number",
            "contactsTasks.sendMessageInstead": "Send a message instead",
            "contactsTasks.deleteLastDigit": "Delete last digit",
            "contactsTasks.openContact": "Open contact",

            // The live call
            "contactsTasks.hide": "Hide",
            "contactsTasks.hideCallScreen": "Hide call screen",
            "contactsTasks.mute": "Mute",
            "contactsTasks.unmute": "Unmute",
            "contactsTasks.keypad": "Keypad",
            "contactsTasks.hold": "Hold",
            "contactsTasks.resume": "Resume",
            "contactsTasks.transfer": "Transfer",
            "contactsTasks.swap": "Swap",
            "contactsTasks.speaker": "Speaker",
            "contactsTasks.endCall": "End call",
            "contactsTasks.addNoteAction": "Add a note in the conversation",
            "contactsTasks.transferThisCall": "Transfer this call",
            "contactsTasks.transferHoldNote":
                "Talk first puts the caller on hold during your consultation.",
            "contactsTasks.noTeammatesAvailable":
                "No teammates can take this call right now.",
            "contactsTasks.transferAlertsAvailable": "Push alerts set up",
            "contactsTasks.transferNoAlerts": "No push alerts",
            "contactsTasks.directTransferNote":
                "The caller stays with you until your teammate answers a direct transfer.",
            "contactsTasks.talkFirst": "Talk first",
            "contactsTasks.consultingWith": "Consult with {who}",
            "contactsTasks.handOver": "Hand over",
            "contactsTasks.backToCaller": "Back to caller",
            "contactsTasks.consultUnavailable": "Couldn't start the consult.",
            "contactsTasks.onACall": "On a call",
            "contactsTasks.available": "Available",

            // ── Getting paid, and asking for it ──────────────────────────────
            // The prefix is PaymentsStrings'; these keys are the rest of the
            // two payment screens. See the note at the top of this file.
            "payments.opening": "Opening…",
            "payments.opensStripeInBrowser": "Opens Stripe in your browser.",
            "payments.onlyOwnerConnectsStripe":
                "Only the account owner can connect Stripe — it needs their "
                + "business details and their bank account.",
            "payments.whereMoneyGoes": "Where the money goes",
            "payments.payouts": "Payouts",
            "payments.payoutsOn": "On — money reaches your bank",
            "payments.payoutsOff": "Stripe has not switched payouts on yet",
            "payments.chargedIn": "Charged in",
            "payments.stripeDashboardNote":
                "Refunds, receipts and payout history all live in your Stripe "
                + "dashboard. We never hold your money and we take nothing on top "
                + "of what you charge — Stripe's own card fee is the only deduction.",
            "payments.deposit": "Deposit",
            "payments.previewLabel": "What the customer receives",
            "payments.sending": "Sending…",
            "payments.yourBusiness": "Your business",
            "payments.goesOutAsText":
                "Goes out as a text with a secure payment link. The money lands "
                + "in your bank account — we take nothing on top.",

            // Priority, sort and labels (#693)
            "contactsTasks.priority": "Priority",
            "contactsTasks.priorityNone": "None",
            "contactsTasks.priorityLow": "Low",
            "contactsTasks.priorityNormal": "Normal",
            "contactsTasks.priorityHigh": "High",
            "contactsTasks.priorityUrgent": "Urgent",
            "contactsTasks.priorityMany": "Priority · {count}",
            "contactsTasks.sortTitle": "Sort tasks",
            "contactsTasks.sortedBy": "Sort: {sort}",
            "contactsTasks.sortCreated": "Newest",
            "contactsTasks.sortDue": "Due date",
            "contactsTasks.sortPriority": "Priority",
            "contactsTasks.labels": "Tags",
            "contactsTasks.label": "Tag",
            "contactsTasks.labelAdd": "Tag",
            "contactsTasks.labelNew": "New tag…",
            "contactsTasks.labelFindOrCreate": "Find or create a tag…",
            "contactsTasks.labelRemove": "Remove the tag {name}",
            "contactsTasks.clearLabelFilter": "Clear tag filter",
            "contactsTasks.taskCreatedLabelFailed": "Task created, but a tag could not be added.",
            "contactsTasks.bulkSetPriority": "Set priority",
            "contactsTasks.bulkLabels": "Tags",
            "contactsTasks.bulkPrioritySetOne": "Priority set on",
            "contactsTasks.bulkPrioritySetMany": "Priority set on",
            "contactsTasks.bulkLabelAddedOne": "Tag added to",
            "contactsTasks.bulkLabelAddedMany": "Tag added to",
            "contactsTasks.bulkLabelRemovedOne": "Tag removed from",
            "contactsTasks.bulkLabelRemovedMany": "Tag removed from",

            // Repeat (#693)
            "contactsTasks.repeat": "Repeat",
            "contactsTasks.repeatNone": "Never",
            "contactsTasks.repeatEnded": "Repeat ended",
            "contactsTasks.repeatingTask": "Repeating task",
            "contactsTasks.repeatPausedTag": "Paused",
            "contactsTasks.repeatStop": "Stop repeating",
            "contactsTasks.repeatPause": "Pause",
            "contactsTasks.repeatPauseHint": "No new ones are made until you resume.",
            "contactsTasks.repeatKindSchedule": "On a schedule",
            "contactsTasks.repeatKindScheduleHint": "Fixed dates on the calendar, counted from the due date.",
            "contactsTasks.repeatKindAfterDone": "After it's done",
            "contactsTasks.repeatKindAfterDoneHint": "The next one is made once you mark this done, counted from that day.",
            "contactsTasks.repeatNeedsDue": "A schedule needs a due date. Set one first, or choose After it's done.",
            "contactsTasks.repeatNeedsWeekday": "Pick at least one day of the week.",
            "contactsTasks.repeatEveryLabel": "Every",
            "contactsTasks.repeatAfterLabel": "How long after it's done",
            "contactsTasks.repeatUnitDays": "Days",
            "contactsTasks.repeatUnitWeeks": "Weeks",
            "contactsTasks.repeatUnitMonths": "Months",
            "contactsTasks.repeatUnitYears": "Years",
            "contactsTasks.repeatOnDays": "On these days",
            "contactsTasks.repeatOnLabel": "On",
            "contactsTasks.repeatModeDay": "Day of the month",
            "contactsTasks.repeatModeNth": "Weekday of the month",
            "contactsTasks.repeatDayN": "Day {day}",
            "contactsTasks.repeatEnds": "Ends",
            "contactsTasks.repeatEndsNever": "Never",
            "contactsTasks.repeatEndsOn": "On a date",
            "contactsTasks.repeatEndsAfter": "After a number of times",
            "contactsTasks.repeatTimes": "{count} times",
            "contactsTasks.repeatUntil": "until {date}",
            "contactsTasks.repeatDayMon": "Monday",
            "contactsTasks.repeatDayTue": "Tuesday",
            "contactsTasks.repeatDayWed": "Wednesday",
            "contactsTasks.repeatDayThu": "Thursday",
            "contactsTasks.repeatDayFri": "Friday",
            "contactsTasks.repeatDaySat": "Saturday",
            "contactsTasks.repeatDaySun": "Sunday",
            "contactsTasks.nthFirst": "first",
            "contactsTasks.nthSecond": "second",
            "contactsTasks.nthThird": "third",
            "contactsTasks.nthFourth": "fourth",
            "contactsTasks.nthLast": "last",
            "contactsTasks.repeatEveryDay": "Repeats every day",
            "contactsTasks.repeatEveryNDays": "Repeats every {n} days",
            "contactsTasks.repeatEveryWeek": "Repeats every week",
            "contactsTasks.repeatEveryNWeeks": "Repeats every {n} weeks",
            "contactsTasks.repeatEveryDays": "Repeats every {days}",
            "contactsTasks.repeatEveryNWeeksOn": "Repeats every {n} weeks on {days}",
            "contactsTasks.repeatEveryMonth": "Repeats every month",
            "contactsTasks.repeatEveryNMonths": "Repeats every {n} months",
            "contactsTasks.repeatMonthlyDay": "Repeats on day {day} of every month",
            "contactsTasks.repeatEveryNMonthsDay": "Repeats on day {day} every {n} months",
            "contactsTasks.repeatMonthlyNth": "Repeats on the {nth} {weekday} of every month",
            "contactsTasks.repeatEveryNMonthsNth": "Repeats on the {nth} {weekday} every {n} months",
            "contactsTasks.repeatEveryYear": "Repeats every year",
            "contactsTasks.repeatEveryNYears": "Repeats every {n} years",
            "contactsTasks.repeatAfterDayOne": "Repeats 1 day after it's done",
            "contactsTasks.repeatAfterDayMany": "Repeats {n} days after it's done",
            "contactsTasks.repeatAfterWeekOne": "Repeats 1 week after it's done",
            "contactsTasks.repeatAfterWeekMany": "Repeats {n} weeks after it's done",
            "contactsTasks.repeatAfterMonthOne": "Repeats 1 month after it's done",
            "contactsTasks.repeatAfterMonthMany": "Repeats {n} months after it's done",

            // Which occurrences (#693)
            "contactsTasks.scopeTitle": "Repeating task",
            "contactsTasks.scopeBody": "This task repeats. Which ones should this apply to?",
            "contactsTasks.scopeThis": "This one",
            "contactsTasks.scopeFuture": "This and future",
            "contactsTasks.scopeNotSaved": "Not saved.",
            "contactsTasks.deleteScopeTitle": "Delete a repeating task",
            "contactsTasks.deleteScopeThis": "Delete this one",
            "contactsTasks.deleteScopeFuture": "Delete this and future",

            // History lines (#693)
            "contactsTasks.histPriority": "{by} set the priority to {priority}",
            "contactsTasks.histLabelAdded": "{by} added the tag {name}",
            "contactsTasks.histLabelRemoved": "{by} removed the tag {name}",
            "contactsTasks.histRepeat": "{by} set this to repeat: {rule}",
            "contactsTasks.histRepeatCleared": "{by} stopped this repeating",
        ],
        frCA: [
            "contactsTasks.dispatchPreviousDay": "Jour précédent",
            "contactsTasks.dispatchNextDay": "Jour suivant",
            "contactsTasks.dispatchNotify": "Collègues visés par les mises à jour",
            "contactsTasks.planner": "Planificateur",
            "contactsTasks.schedule": "Horaire",
            "contactsTasks.workload": "Charge de travail",
            "contactsTasks.routes": "Tournées",
            "contactsTasks.myDay": "Ma journée",
            "contactsTasks.dispatchDate": "Date de planification",
            "contactsTasks.dispatchAssignee": "Responsable",
            "contactsTasks.dispatchQueue": "Travail à planifier",
            "contactsTasks.dispatchQueueEmpty": "Aucun travail à planifier.",
            "contactsTasks.dispatchNewBlock": "Planifier le travail",
            "contactsTasks.dispatchEditBlock": "Replanifier",
            "contactsTasks.dispatchResizeBlock": "Modifier la durée",
            "contactsTasks.dispatchDuration": "Durée (minutes)",
            "contactsTasks.dispatchEstimate": "Durée estimée (minutes)",
            "contactsTasks.dispatchEstimateMissing": "Estimation requise",
            "contactsTasks.dispatchStart": "Heure de début",
            "contactsTasks.dispatchOnsite": "Visite sur place",
            "contactsTasks.dispatchConfirmAddress": "Confirmer cette adresse de service",
            "contactsTasks.dispatchNoAddress": "Ajoutez une adresse de service dans les détails de la tâche.",
            "contactsTasks.dispatchLocked": "Rendez-vous verrouillé",
            "contactsTasks.dispatchLock": "Verrouiller le rendez-vous",
            "contactsTasks.dispatchUnscheduled": "Laisser non planifié",
            "contactsTasks.dispatchFindSlot": "Trouver un créneau",
            "contactsTasks.dispatchSlotEmpty": "Aucun créneau possible ce jour-là. Essayez un autre jour ou un autre responsable.",
            "contactsTasks.dispatchAddDraft": "Enregistrer dans le brouillon",
            "contactsTasks.dispatchReview": "Vérifier les modifications",
            "contactsTasks.dispatchPublish": "Publier le plan",
            "contactsTasks.dispatchDiscard": "Supprimer le brouillon",
            "contactsTasks.dispatchReload": "Recharger l’horaire",
            "contactsTasks.dispatchNoBookings": "Aucun travail planifié.",
            "contactsTasks.dispatchClosedDay": "Aucune plage de travail pour cette journée.",
            "contactsTasks.dispatchInstructions": "Itinéraire",
            "contactsTasks.dispatchAdded": "Planifié",
            "contactsTasks.dispatchMoved": "Mis à jour",
            "contactsTasks.dispatchRemoved": "Non planifié",
            "contactsTasks.dispatchDetails": "Détails de planification mis à jour",
            "contactsTasks.dispatchPreview": "Aperçu de la publication",
            "contactsTasks.dispatchDurationValue": "{minutes} min",
            "contactsTasks.dispatchShifts": "Quarts et pauses",
            "contactsTasks.dispatchShiftWeekday": "Se répète chaque {day} dans le fuseau horaire de l’espace de travail.",
            "contactsTasks.dispatchAvailability": "Disponibilité",
            "contactsTasks.dispatchWorkspaceHours": "Heures de l’espace de travail",
            "contactsTasks.dispatchCustomShift": "Quart personnalisé",
            "contactsTasks.dispatchDayOff": "Jour de congé",
            "contactsTasks.dispatchShiftStart": "Début du quart",
            "contactsTasks.dispatchShiftEnd": "Fin du quart",
            "contactsTasks.dispatchBreakStart": "Début de la pause",
            "contactsTasks.dispatchBreakEnd": "Fin de la pause",
            "contactsTasks.dispatchAddBreak": "Ajouter une pause",
            "contactsTasks.dispatchRemoveBreak": "Retirer la pause",
            "contactsTasks.publishedWorkTime": "{title}, prévu de {hours}",
            "contactsTasks.scheduledWhen": "Planifié {when}",
            "contactsTasks.noScheduledDateCount": "{count} tâches correspondantes sans réservation",
            "contactsTasks.allTasks": "Toutes les tâches",
            "contactsTasks.myWork": "Mon travail",
            "contactsTasks.filterStatus": "État",
            "contactsTasks.filterSchedule": "Horaire",
            "contactsTasks.scheduled": "Planifié",
            "contactsTasks.unscheduled": "Non planifié",
            "contactsTasks.visibleFields": "Champs visibles",
            "contactsTasks.field.status": "État",
            "contactsTasks.field.assignee": "Responsable",
            "contactsTasks.field.due": "Échéance",
            "contactsTasks.field.scheduled": "Heure prévue",
            "contactsTasks.dispatchNewWindow": "Ajouter une plage de disponibilité",
            "contactsTasks.dispatchWindows": "Disponibilités du client",
            "contactsTasks.dispatchWindowStart": "Début de la plage",
            "contactsTasks.dispatchWindowEnd": "Fin de la plage",
            "contactsTasks.dispatchWindowRemove": "Supprimer la plage",
            "contactsTasks.dispatchBooked": "Réservé / disponible",
            "contactsTasks.dispatchAvailabilityUnknown": "Heures inconnues",
            "contactsTasks.dispatchOverload": "Capacité dépassée",
            "contactsTasks.dispatchOptimize": "Optimiser la tournée",
            "contactsTasks.dispatchApplyRoute": "Appliquer au brouillon",
            "contactsTasks.dispatchDrive": "Conduite estimée : {before} min → {after} min",
            "contactsTasks.dispatchStopsEmpty": "Aucune visite à une adresse confirmée.",
            "contactsTasks.dispatchRouteAddress": "Confirmez l’adresse et attendez son repère sur la carte.",
            "contactsTasks.dispatchRouteCapacity": "Impossible à placer parmi les engagements et les disponibilités du client.",
            "contactsTasks.dispatchEarlier": "Déplacer plus tôt",
            "contactsTasks.dispatchLater": "Déplacer plus tard",
            "contactsTasks.dispatchOtherWork": "Autres engagements",
            "contactsTasks.dispatchAddBlock": "Ajouter un bloc de travail",
            "contactsTasks.dispatchSaveDetails": "Enregistrer les détails de planification",
            "contactsTasks.dispatchTimeFormat": "Heure de début (HH:MM)",
            "contactsTasks.dispatchWindowFormat": "Utilisez AAAA-MM-JJ HH:MM.",
            // ── Tâches : la liste, le tableau, le calendrier et la carte ─────
            "contactsTasks.tasksTitle": "Tâches",
            "contactsTasks.taskHeading": "Tâche",
            "contactsTasks.searchTaskTitles": "Rechercher un titre de tâche",
            "contactsTasks.clearSearch": "Effacer la recherche",
            "contactsTasks.viewList": "Vue liste",
            "contactsTasks.viewBoard": "Vue tableau",
            "contactsTasks.viewCalendar": "Vue calendrier",
            "contactsTasks.viewMap": "Vue carte",
            "contactsTasks.tabOpen": "Ouvertes",
            "contactsTasks.tabMine": "Les miennes",
            "contactsTasks.tabAll": "Toutes",
            "contactsTasks.tabDone": "Terminées",
            "contactsTasks.dueOverdue": "En retard",
            "contactsTasks.dueToday": "Échéance aujourd'hui",
            "contactsTasks.dueThisWeek": "Échéance cette semaine",
            "contactsTasks.assignee": "Assignée à",
            "contactsTasks.clearAssigneeFilter": "Effacer le filtre d'assignation",
            "contactsTasks.unassigned": "Non assignée",
            "contactsTasks.unassign": "Désassigner",
            "contactsTasks.assignTo": "Assigner à {who}",
            "contactsTasks.you": "Vous",
            "contactsTasks.youSuffix": " (vous)",
            "contactsTasks.teammate": "Coéquipier",
            "contactsTasks.selected": "Sélectionné",
            "contactsTasks.searchTeammates": "Rechercher un coéquipier",
            "contactsTasks.noTeammatesMatch": "Aucun coéquipier ne correspond.",
            "contactsTasks.listEmptyFiltered": "Rien dans cette liste.",
            "contactsTasks.listEmpty":
                "Aucune tâche pour l'instant. Transformez un texto en tâche depuis son "
                + "menu ⋯ dans une conversation.",
            "contactsTasks.loadMore": "Charger plus",
            "contactsTasks.loading": "Chargement…",
            "contactsTasks.columnToDo": "À faire",
            "contactsTasks.columnToDoEmpty": "Rien à faire ici.",
            "contactsTasks.columnDone": "Terminé",
            "contactsTasks.columnDoneEmpty": "Rien n'est encore marqué comme terminé.",
            "contactsTasks.moveToDone": "Déplacer vers Terminé",
            "contactsTasks.moveToToDo": "Déplacer vers À faire",
            "contactsTasks.markDone": "Marquer comme terminée",
            "contactsTasks.markNotDone": "Marquer comme non terminée",
            "contactsTasks.dueWhen": "Échéance {when}",
            "contactsTasks.overdueDot": "En retard · {due}",
            "contactsTasks.overdueDueWhen": "En retard · échéance {when}",
            "contactsTasks.today": "Aujourd'hui",
            "contactsTasks.tomorrow": "Demain",
            "contactsTasks.clearSelection": "Effacer la sélection",
            "contactsTasks.moreBulkActions": "Plus d'actions groupées",
            "contactsTasks.selectThese": "Sélectionner ces {count}",
            "contactsTasks.selectAllMatching": "Tout sélectionner",
            "contactsTasks.bulkFailed": "L'opération n'a pas abouti. Rien n'a été modifié.",
            "contactsTasks.bulkTaskOne": "tâche",
            "contactsTasks.bulkTaskMany": "tâches",
            "contactsTasks.bulkMarkedDoneOne": "Terminée",
            "contactsTasks.bulkMarkedDoneMany": "Terminées",
            "contactsTasks.bulkMarkedNotDoneOne": "Marquée non terminée",
            "contactsTasks.bulkMarkedNotDoneMany": "Marquées non terminées",
            "contactsTasks.bulkAssignedOne": "Assignée",
            "contactsTasks.bulkAssignedMany": "Assignées",
            "contactsTasks.bulkUnassignedOne": "Désassignée",
            "contactsTasks.bulkUnassignedMany": "Désassignées",
            "contactsTasks.bulkDeletedOne": "Supprimée",
            "contactsTasks.bulkDeletedMany": "Supprimées",
            "contactsTasks.taskUpdateFailed": "Impossible de mettre à jour la tâche",
            "contactsTasks.everyTaskLinksBack": "Chaque tâche renvoie à son texto",

            // Calendrier
            "contactsTasks.calendarEmptyRange":
                "Rien n'est prévu dans cette période. Une tâche apparaît ici une fois "
                + "qu'elle a une date d'échéance. Fixez-la depuis l'écran de la tâche.",
            "contactsTasks.calendarScheduled": "{scheduled} prévues",
            "contactsTasks.calendarUndated": "{undated} sans échéance ni réservation",
            "contactsTasks.calendarScheduledAndUndated":
                "{scheduled} prévues · {undated} sans échéance ni réservation",
            "contactsTasks.calendarNothingDueThisDay": "Aucune échéance ni réservation ce jour-là.",
            "contactsTasks.calendarCreateOnDay": "Nouvelle tâche le {date}",
            "contactsTasks.calendarPreviousMonth": "Mois précédent",
            "contactsTasks.calendarNextMonth": "Mois suivant",
            "contactsTasks.calendarDayCellOne": "{date}, {count} tâche",
            "contactsTasks.calendarDayCellMany": "{date}, {count} tâches",
            "contactsTasks.weekdayMon": "lun",
            "contactsTasks.weekdayTue": "mar",
            "contactsTasks.weekdayWed": "mer",
            "contactsTasks.weekdayThu": "jeu",
            "contactsTasks.weekdayFri": "ven",
            "contactsTasks.weekdaySat": "sam",
            "contactsTasks.weekdaySun": "dim",

            // Carte
            "contactsTasks.mapCounts": "{located} sur la carte",
            "contactsTasks.mapCountsWithMissing":
                "{located} sur la carte · {missing} sans emplacement",
            "contactsTasks.mapMissingCount": "{missing} sans emplacement",
            "contactsTasks.mapNoLocatedTasks": "Aucune adresse de tâche sur la carte pour l'instant",
            "contactsTasks.mapAddressLookupPaused":
                "La recherche automatique d'adresses est suspendue. Les nouvelles adresses ne s'affichent pas sur la carte.",
            "contactsTasks.mapThisLocation": "Cet emplacement",
            "contactsTasks.mapTasksHere": "{count} tâches ici",
            "contactsTasks.mapOpenTask": "Ouvrir la tâche",
            "contactsTasks.mapDirections": "Itinéraire",
            "contactsTasks.mapToday": "Aujourd’hui",
            "contactsTasks.mapTomorrow": "Demain",
            "contactsTasks.mapPickDay": "Choisir une date",
            "contactsTasks.mapAllOpen": "Toutes les dates",
            "contactsTasks.mapOpenRoute": "Ouvrir l’itinéraire dans Maps",
            "contactsTasks.mapRouteLimit": "L’itinéraire s’ouvre avec les 9 premiers arrêts.",
            "contactsTasks.mapConfirmed": "Confirmée",
            "contactsTasks.correctionQueued": "{name} sera avisé du changement d’horaire.",
            "contactsTasks.correctionQueuedAnonymous": "Le client sera avisé du changement d’horaire.",
            "contactsTasks.correctionEdit": "Modifier le texto",
            "contactsTasks.histCustomer": "{by} a changé le client",
            "contactsTasks.histDueDay": "{by} a changé la date d’échéance pour le {date}",
            "contactsTasks.correctionCancel": "Ne pas envoyer",
            "contactsTasks.bookingCustomer": "Client · {name}",
            "contactsTasks.removeCustomer": "Retirer le client",
            "contactsTasks.pickCustomer": "Choisir un client",
            "contactsTasks.searchCustomers": "Rechercher des clients",
            "contactsTasks.anyTime": "À toute heure",
            "contactsTasks.notConfirmed": "Non confirmée",
            "contactsTasks.markConfirmed": "Marquer comme confirmée",
            "contactsTasks.clearConfirmation": "Effacer la confirmation",
            "contactsTasks.repeatTextCustomer": "Envoyer un texto à {name} avant chaque visite",
            "contactsTasks.repeatTextEveryVisit": "Envoyer un texto au client avant chaque visite",
            "contactsTasks.mapMore": "+{count} de plus",
            "contactsTasks.mapMarkerTasks": "{count} tâches",

            // Détail de la tâche
            "contactsTasks.taskGone": "Cette tâche n'existe pas ou a été supprimée.",
            "contactsTasks.taskActions": "Actions de la tâche",
            "contactsTasks.followTask": "Suivre cette tâche",
            "contactsTasks.unfollowTask": "Ne plus suivre cette tâche",
            "contactsTasks.deleteTask": "Supprimer la tâche",
            "contactsTasks.deleteForbidden":
                "Seul un administrateur ou le propriétaire peut supprimer des tâches.",
            "contactsTasks.deleteTaskTitle": "Supprimer cette tâche ?",
            "contactsTasks.deleteTaskBody":
                "Elle contient {what}. La conversation et ses textos restent ; la "
                + "marque « terminé » sur le texto d'origine est conservée.",
            "contactsTasks.discussionNotes": "des notes de discussion",
            "contactsTasks.filesLower": "des fichiers",
            "contactsTasks.andJoiner": " et ",
            "contactsTasks.keepTask": "Conserver la tâche",
            "contactsTasks.taskTitlePlaceholder": "Titre de la tâche",
            "contactsTasks.createdByName": "Créée par {name}",
            "contactsTasks.due": "Échéance",
            "contactsTasks.noDueDate": "Aucune date d'échéance",
            "contactsTasks.calendarHold": "Décision de calendrier requise",
            "contactsTasks.clearDueDate": "Effacer la date d'échéance",
            "contactsTasks.setDueDate": "Fixer l'échéance",
            "contactsTasks.remind": "Rappel",
            "contactsTasks.remindAria": "Rappeler ce rendez-vous à ce client",
            "contactsTasks.remindOff": "Désactivé pour cette tâche",
            "contactsTasks.remindWorkspace":
                "Utilise les rappels de votre espace de travail",
            "contactsTasks.remindNoneConfigured": "Aucun rappel n’est activé dans cet espace de travail.",
            "contactsTasks.remindNoCustomerThread": "Liez une conversation avec le client pour envoyer des rappels.",
            "contactsTasks.remindNoneQueued": "Aucun rappel n’est prévu.",
            "contactsTasks.remindQueued": "Prochain rappel prévu {when}.",
            "contactsTasks.remindSent": "Un rappel a été envoyé.",
            "contactsTasks.remindHeld": "Un rappel est en attente.",
            "contactsTasks.confirmedByCustomer": "Le client a confirmé sa présence.",
            "contactsTasks.confirmedByCrew": "Confirmée par votre équipe.",
            "contactsTasks.taskNoAccess":
                "Cette tâche est liée à un numéro auquel vous n'avez pas accès. Vous "
                + "voyez la tâche, mais pas ses textos, ses fichiers ni sa discussion. "
                + "Demandez l'accès à un propriétaire ou à un administrateur.",
            "contactsTasks.aPhoto": "Une photo",
            "contactsTasks.fromThisCall": "À partir de cet appel",
            "contactsTasks.callFrom": "Appel de {name}",
            "contactsTasks.noSource": "Aucune origine",
            "contactsTasks.noSourceHint": "Créée seule, sans texto ni appel.",
            "contactsTasks.callTalkTime": "Appel de {duration}",
            "contactsTasks.callVoicemailLeft": "Message vocal laissé",
            "contactsTasks.callUnknownCaller": "Appelant inconnu",
            "contactsTasks.fromThisMessage": "À partir de ce texto",
            "contactsTasks.viewInConversation": "Voir dans la conversation",
            "contactsTasks.description": "Description",
            "contactsTasks.descriptionPlaceholder":
                "Ajoutez les détails que l'équipe doit connaître",
            "contactsTasks.files": "Fichiers",
            "contactsTasks.activity": "Activité",
            "contactsTasks.activityEmpty":
                "Aucune activité pour l'instant. Publiez une note ci-dessous pour "
                + "lancer la discussion.",
            "contactsTasks.activityLine": "{sentence} · {when}",
            "contactsTasks.photo": "Photo",
            "contactsTasks.file": "Fichier",
            "contactsTasks.couldntLoad": "Chargement impossible",
            "contactsTasks.attachFiles": "Joindre des fichiers",
            "contactsTasks.postNote": "Publier la note",
            "contactsTasks.noteComposerTeam": "Ajoutez une note pour votre équipe",
            "contactsTasks.histCreated": "{by} a créé cette tâche",
            "contactsTasks.histTitle": "{by} a renommé cette tâche en {title}",
            "contactsTasks.histDescription": "{by} a modifié les notes",
            "contactsTasks.histAddress": "{by} a modifié l'adresse",
            "contactsTasks.histAddressCleared": "{by} a effacé l'adresse",
            "contactsTasks.histAssigned": "{by} a assigné ceci à {name}",
            "contactsTasks.histUnassigned": "{by} a retiré l'assignation de cette tâche",
            "contactsTasks.histReassigned": "{by} a réassigné cette tâche",
            "contactsTasks.histAssigneeAdded": "{by} a ajouté {name} à cette tâche",
            "contactsTasks.histAssigneeRemoved": "{by} a retiré {name} de cette tâche",
            "contactsTasks.assignees": "Assignée à",
            "contactsTasks.assigneesTitle": "Qui est sur cette tâche",
            "contactsTasks.assigneesBulkTitle": "Ajouter des personnes",
            "contactsTasks.assigneesBulkNote": "Ajoute ces personnes à chaque tâche sélectionnée. Personne n'est retiré.",
            "contactsTasks.assigneesApply": "Appliquer",
            "contactsTasks.assigneesCount": "{count} sur {max} sélectionnées",
            "contactsTasks.assigneesCap": "Une tâche peut compter jusqu'à {max} personnes. Retirez quelqu'un pour en ajouter une autre.",
            "contactsTasks.assigneesSummaryMore": "{names} et {count} autres",
            "contactsTasks.assignedTo": "Assignée à {names}",
            "contactsTasks.assignedToMore": "Assignée à {names} et {count} autres",
            "contactsTasks.addPeople": "Ajouter des personnes…",
            "contactsTasks.bulkTooManyAssignees": " Certaines tâches ont déjà {max} personnes, personne n'y a donc été ajouté.",
            "contactsTasks.histDue": "{by} a changé l'heure d'échéance pour {due}",
            "contactsTasks.histDueCleared": "{by} a effacé l'heure d'échéance",
            "contactsTasks.histRemindersOff": "{by} a désactivé les rappels",
            "contactsTasks.histRemindersOn": "{by} a activé les rappels",
            "contactsTasks.histConfirmed": "{by} a confirmé cette tâche",
            "contactsTasks.histConfirmationCleared": "{by} a effacé la confirmation",
            "contactsTasks.histDone": "{by} a marqué ceci comme terminé",
            "contactsTasks.histReopened": "{by} a rouvert cette tâche",
            "contactsTasks.histDeleted": "{by} a supprimé cette tâche",
            "contactsTasks.histUpdated": "{by} a modifié cette tâche",
            "contactsTasks.commentPlaceholder": "Écrivez un commentaire…",
            "contactsTasks.postComment": "Publier le commentaire",
            "contactsTasks.commentEdited": "modifié",
            "contactsTasks.commentEdit": "Modifier",
            "contactsTasks.commentDelete": "Supprimer",
            "contactsTasks.commentSave": "Enregistrer",
            "contactsTasks.commentActions": "Actions du commentaire",
            "contactsTasks.activityEmptyComment": "Rien pour l'instant. Ajoutez un commentaire ci-dessous.",
            "contactsTasks.activityEarlier": "Afficher les plus anciens",
            "contactsTasks.activityLoadFailed": "Impossible de charger l'activité.",
            "contactsTasks.removeNamed": "Retirer {name}",
            "contactsTasks.noteFilesCap": "Jusqu'à {count} fichiers par note.",
            "contactsTasks.noteFileTooBig": "Les fichiers doivent faire 25 Mo ou moins.",
            "contactsTasks.noteUploadFailedOne":
                "La note a été publiée, mais {count} fichier n'a pas été téléversé. "
                + "Réessayez depuis la note dans la conversation.",
            "contactsTasks.noteUploadFailedMany":
                "La note a été publiée, mais {count} fichiers n'ont pas été téléversés. "
                + "Réessayez depuis la note dans la conversation.",

            // La visite dont provient une bande de photos (#294)
            "contactsTasks.photosFromCustomer": "Du client",
            "contactsTasks.photosFromCrew": "Ajoutées par l'équipe",

            // L'adresse du travail
            "contactsTasks.address": "Adresse",
            "contactsTasks.clear": "Effacer",
            "contactsTasks.clearAddress": "Effacer l'adresse",
            "contactsTasks.addrStreet": "Rue",
            "contactsTasks.addrUnit": "Unité / bureau",
            "contactsTasks.addrCity": "Ville",
            "contactsTasks.addrState": "État / province",
            "contactsTasks.addrPostalCode": "Code postal",

            // Photos du travail (#294)
            "contactsTasks.jobPhotosShare": "Partager ces photos",
            "contactsTasks.jobPhotosMakingLink": "Création du lien…",
            "contactsTasks.jobPhotosExpiry":
                "Toute personne ayant ce lien peut voir les photos jusqu'au {when}.",
            "contactsTasks.jobPhotosTurnOff": "Désactiver ce lien",
            "contactsTasks.copy": "Copier",

            // ── Clients : la liste, la fiche et la fusion ────────────────────
            "contactsTasks.contactsTitle": "Clients",
            "contactsTasks.contactHeading": "Client",
            "contactsTasks.newContact": "Nouveau client",
            "contactsTasks.addContact": "Ajouter le client",
            "contactsTasks.adding": "Ajout…",
            "contactsTasks.add": "Ajouter",
            "contactsTasks.done": "Terminé",
            "contactsTasks.change": "Modifier",
            "contactsTasks.changeTimezone": "Changer le fuseau horaire",
            "contactsTasks.changeLanguage": "Changer la langue",
            "contactsTasks.working": "Traitement…",
            "contactsTasks.saveFailed":
                "Enregistrement impossible. Vérifiez votre connexion.",
            "contactsTasks.optional": "Facultatif",
            "contactsTasks.labelField": "Étiquette",
            "contactsTasks.numberField": "Numéro",
            "contactsTasks.phoneField": "Téléphone",
            "contactsTasks.nameField": "Nom",
            "contactsTasks.notesField": "Notes",
            "contactsTasks.businessField": "Entreprise",
            "contactsTasks.emailField": "Courriel",
            "contactsTasks.nanpHint":
                "Entrez un numéro à 10 chiffres des États-Unis ou du Canada.",
            "contactsTasks.addAName": "Ajouter un nom",
            "contactsTasks.addAnAddress": "Ajouter une adresse",
            "contactsTasks.businessPlaceholder": "Pour qui il travaille, le cas échéant",
            "contactsTasks.emailPlaceholder": "Pour les devis et les reçus",
            "contactsTasks.notesPlaceholder":
                "Code de portail, nom du chien, plage d'arrivée préférée…",
            "contactsTasks.searchNameOrNumber": "Rechercher un nom, un numéro ou une adresse",
            "contactsTasks.sort": "Trier les contacts",
            "contactsTasks.sortName": "Nom",
            "contactsTasks.sortRecent": "Activité récente",
            "contactsTasks.sortAdded": "Ajouts récents",
            "contactsTasks.noMatchesFor": "Aucun résultat pour « {query} ».",
            "contactsTasks.noContactsYet":
                "Aucun client pour l'instant. Ils sont ajoutés automatiquement quand "
                + "quelqu'un vous texte, ou ajoutez-en un vous-même.",
            // La liste vidée par un filtre (#291)
            "contactsTasks.filterEmptyTitle": "Personne ne correspond pour l'instant",
            "contactsTasks.filterEmptyBody":
                "Aucun client n'a cette réponse au dossier. Retirez le filtre pour "
                + "voir tout le monde.",
            "contactsTasks.optedOut": "Désabonné",
            "contactsTasks.contactGone": "Ce client n'existe pas ou a été supprimé.",

            // Qui a créé cette fiche, et qui l'a modifiée en dernier (#191)
            "contactsTasks.addedBy": "Ajouté par {who}",
            "contactsTasks.addedByOn": "Ajouté par {who} le {date}",
            "contactsTasks.editedBy": "Modifié par {who}",

            // La carte de consentement (#226)
            "contactsTasks.consentNone":
                "Aucun consentement enregistré pour l'instant. Il est enregistré quand "
                + "le client vous texte en premier, ou quand vous lui envoyez son "
                + "premier texto, ce qui atteste qu'il l'a demandé.",
            "contactsTasks.consentTextedFirst": "Vous a texté en premier",
            "contactsTasks.consentCalledFirst": "Vous a appelé en premier",
            "contactsTasks.consentRecorded": "Consentement enregistré",
            "contactsTasks.consentRecordedBy": "Consentement enregistré par {name}",
            "contactsTasks.copyNumber": "Copier le numéro",
            "contactsTasks.openConversation": "Ouvrir la conversation",
            "contactsTasks.linkFromText": "À partir d'un texto de {name}",
            "contactsTasks.linkFromTextUnnamed": "À partir d'un texto",
            "contactsTasks.linkFromCall": "À partir d'un appel avec {name}",
            "contactsTasks.linkNote": "Mentionnée dans une note",
            "contactsTasks.openTheConversation": "Ouvrir la conversation",
            "contactsTasks.messageAria": "Écrire un texto",
            "contactsTasks.conversationsSection": "Conversations",
            "contactsTasks.textAction": "Texter",
            "contactsTasks.call": "Appeler",
            "contactsTasks.callWithPhone": "Appeler avec votre téléphone",
            "contactsTasks.emergencyCallsUnavailable": "Loonext ne peut pas passer d’appels d’urgence.",
            "contactsTasks.calling": "Appel…",
            "contactsTasks.callingAria": "Appel en cours",
            "contactsTasks.optedOutBanner":
                "Ce client s'est désabonné des textos. Les envois vers lui sont bloqués.",
            "contactsTasks.optedOutByCarrier":
                "Il a texté STOP, alors son fournisseur bloque vos textos. Lui seul "
                + "peut annuler cela, en textant START à votre numéro.",
            "contactsTasks.optedOutByHand":
                "Quelqu'un l'a inscrit à la main, alors il suffit de l'annuler ici.",
            "contactsTasks.markOptedInAgain": "Marquer comme réabonné",
            "contactsTasks.optOut": "Désabonner",
            "contactsTasks.optOutContact": "Désabonner ce client",
            "contactsTasks.optOutTitle": "Désabonner ce client ?",
            "contactsTasks.optOutBody":
                "Tous les textos vers {number} sont bloqués jusqu'au réabonnement. "
                + "Utilisez ceci quand un client vous demande d'arrêter de lui texter.",
            "contactsTasks.manageThisContact": "Gérer ce client",
            "contactsTasks.stopAllTexting": "Cesser tous les textos vers ce client.",
            "contactsTasks.hideThisContact":
                "Masquer ce client de votre liste. L'historique des textos reste, et "
                + "il réapparaît s'il vous texte de nouveau.",
            "contactsTasks.deleteContact": "Supprimer le client",
            "contactsTasks.customerErasureAction": "Effacer les données du client",
            "contactsTasks.customerErasureHint": "Effacez définitivement le profil, les conversations, les appels, les tâches et les fichiers de ce client.",
            "contactsTasks.customerErasureConfirm": "Tapez ERASE pour confirmer",
            "contactsTasks.customerErasureCounts": "Conversations {conversations}, messages {messages}, appels {calls}, tâches {tasks}",
            "contactsTasks.customerErasureInProgress": "Effacement des données du client en cours",
            "contactsTasks.customerErasureDone": "Données du client effacées",
            "contactsTasks.customerErasureKept": "Nous gardons le numéro et la preuve de consentement, les désabonnements et les totaux de facturation.",
            "contactsTasks.customerErasureHeld": "Cet espace de travail est soumis à une obligation de conservation. L’effacement est suspendu.",
            "contactsTasks.deleteContactTitle": "Supprimer ce client ?",
            "contactsTasks.deleteContactBody":
                "Il disparaît de votre liste de clients. Les conversations et les "
                + "textos restent, et le client revient automatiquement s'il vous texte "
                + "de nouveau.",
            "contactsTasks.keepContact": "Conserver le client",
            "contactsTasks.theirTime": "Son heure",
            "contactsTasks.theirLanguage": "Sa langue",
            "contactsTasks.sameAsWorkspace": "Langue de l'espace de travail",
            "contactsTasks.sameAsWorkspaceNamed":
                "Langue de l'espace de travail ({language})",
            "contactsTasks.setOnThisContact": "Défini sur cette fiche",
            "contactsTasks.useAreaCode": "Utiliser son indicatif régional",

            // Les autres numéros et adresses de ce client (#291)
            "contactsTasks.phoneAddAnother": "Ajouter un autre numéro",
            "contactsTasks.phoneLabelPlaceholder": "Fixe, la conjointe, l'atelier…",
            "contactsTasks.phonePlaceholder": "Un autre numéro auquel il répond",
            "contactsTasks.phoneMatchNote":
                "Les textos et les appels provenant de ce numéro apparaîtront sous ce "
                + "client, dans sa propre conversation.",
            "contactsTasks.phoneRemove": "Retirer {number}",
            "contactsTasks.phoneMakeMain": "Définir comme numéro principal",
            "contactsTasks.phoneOptedOut": "Désabonné des textos",
            "contactsTasks.phoneMain": "Numéro principal",
            "contactsTasks.phoneActions": "Actions du numéro",
            "contactsTasks.phoneText": "Texto",
            "contactsTasks.phoneCall": "Appeler",
            "contactsTasks.addressPrimary": "Où le camion se rend",
            "contactsTasks.addressMakePrimary": "En faire l'adresse principale",
            "contactsTasks.addressLabelPlaceholder": "Unité 4, Facturation, le toit…",
            "contactsTasks.addressPlaceholder": "Où se fait le travail",
            "contactsTasks.addressAddAnother": "Ajouter une autre adresse",
            "contactsTasks.addressRemove": "Retirer {address}",

            // Le carnet d'adresses du téléphone (#459)
            "contactsTasks.onThisPhone": "Sur ce téléphone",
            "contactsTasks.devicePhoneNoMatch": "Personne ne correspond ici.",
            "contactsTasks.devicePhoneOwn":
                "Vos propres contacts. Ils restent sur votre téléphone.",
            "contactsTasks.devicePhoneAsk":
                "Laissez Loonext lire les contacts de votre téléphone pour qu'ils "
                + "s'affichent ici, afin de texter quelqu'un sans l'ajouter d'abord. "
                + "Ils restent sur votre téléphone.",
            "contactsTasks.showMyPhoneContacts":
                "Afficher les contacts de mon téléphone",
            "contactsTasks.showAllFromPhone": "Tout afficher depuis ce téléphone",
            "contactsTasks.importHiddenValues": "et {count} de plus",
            "contactsTasks.importShowAllValues": "Afficher les {count} valeurs",
            "contactsTasks.importShowFewerValues": "Afficher moins de valeurs",
            "contactsTasks.importValueCeiling": "Affichage de {shown} des {total} réponses différentes de cette colonne.",
            "contactsTasks.importActionFirstName": "Prénom",
            "contactsTasks.importActionLastName": "Nom de famille",
            "contactsTasks.importActionOtherPhone": "Autres numéros de téléphone",
            "contactsTasks.importActionEmail": "Courriel",
            "contactsTasks.importActionBusinessName": "Nom de l'entreprise",
            "contactsTasks.importActionTags": "Étiquettes",
            "contactsTasks.importActionCustomFields": "Champs personnalisés",
            "contactsTasks.importActionOptedOut": "Ne pas texter",
            "contactsTasks.importIgnore": "Ignorer",
            "contactsTasks.importColumnNoHeading":
                "Colonne {number} — sans en-tête",
            "contactsTasks.importEmptyColumn":
                "chaque ligne laisse cette colonne vide",
            "contactsTasks.importFlagBlockRows":
                "{value} pour les lignes à bloquer",
            "contactsTasks.importFlagOr": "ou",
            "contactsTasks.importBlockerTitle":
                "Nous ne pouvons pas lire la colonne « ne pas texter »",
            "contactsTasks.importBlockerDetail":
                "{column} est la colonne que vous avez marquée « ne pas texter » : "
                + "elle contient des réponses que nous ne pouvons pas interpréter "
                + "comme oui ou non : {shown}{rest}. Lire l'une d'elles comme une "
                + "case vide enverrait un texto à quelqu'un qui a demandé à cette "
                + "entreprise d'arrêter. La marquer {ignore} à la place les "
                + "importerait toutes comme pouvant être textées. Utilisez "
                + "{vocabulary} dans le fichier, puis recommencez l'importation.",
            "contactsTasks.importBlockerWayOut":
                "Corrigez la colonne « ne pas texter » dans le fichier, puis "
                + "recommencez l'importation.",
            "contactsTasks.importIgnoreAssertion":
                "n'indique rien sur qui peut être texté",
            "contactsTasks.importIgnoreMeaning":
                "{ignore} signifie que la colonne {assertion}.",
            "contactsTasks.importColumnsHeading":
                "Chaque colonne est prise en compte",
            "contactsTasks.importColumnsExplanation":
                "Rien n'est écarté ici sans que quelqu'un l'examine. Lire une "
                + "colonne comme si elle ne contenait rien, c'est texter une liste "
                + "« DO NOT CALL » : chaque colonne doit donc avoir une réponse — "
                + "y compris celles que nous avons devinées.",
            "contactsTasks.importIgnoreColumnOne":
                "Ignorer la colonne restante",
            "contactsTasks.importIgnoreColumnsMany":
                "Ignorer les {count} colonnes restantes",
            "contactsTasks.importProgress": "{answered} sur {total} répondues",
            "contactsTasks.importUnansweredColumnOne":
                "1 colonne doit encore avoir une réponse.",
            "contactsTasks.importUnansweredColumnsMany":
                "{count} colonnes doivent encore avoir une réponse.",
            "contactsTasks.importUnnamedColumn": "La colonne sans nom",
            "contactsTasks.importColumnQuoted": "« {header} »",
            "contactsTasks.importVCardOptedOut":
                "Ne texter aucune fiche qui le contient",
            "contactsTasks.importVCardNoName": "Un élément sans nom",
            "contactsTasks.importVCardOnOne": "sur 1 fiche",
            "contactsTasks.importVCardOnMany": "sur {count} fiches",
            "contactsTasks.importPropertiesHeading":
                "Chaque élément est pris en compte",
            "contactsTasks.importPropertiesExplanation":
                "Ces fiches contiennent des champs que cette importation ne lit "
                + "pas. Les CATEGORIES ou une NOTE disant qu'une personne a demandé "
                + "d'arrêter sont les seuls endroits où une vCard peut dire « ne "
                + "pas texter » : chaque élément doit donc avoir une réponse.",
            "contactsTasks.importUnansweredPropertyOne":
                "1 élément doit encore avoir une réponse.",
            "contactsTasks.importUnansweredPropertiesMany":
                "{count} éléments doivent encore avoir une réponse.",
            "contactsTasks.importIgnorePropertyOne":
                "Ignorer l'élément restant",
            "contactsTasks.importIgnorePropertiesMany":
                "Ignorer les {count} éléments restants",
            "contactsTasks.importConfirmed": "Confirmé",
            "contactsTasks.importNotConfirmed": "Non confirmé",
            "contactsTasks.importChoose": "Choisir",
            "contactsTasks.importColumnAccessibility":
                "{title} — ce que contient cette colonne",
            "contactsTasks.importPropertyAccessibility":
                "{title} — ce que signifie cet élément",
            "contactsTasks.contactsNeedSettings":
                "Activez les contacts pour Loonext dans les Réglages.",
            "contactsTasks.addToContacts": "Ajouter {name} aux clients",

            // Importation et exportation
            "contactsTasks.importing": "Importation…",
            "contactsTasks.importCsvOrVcard": "Importer un CSV ou une vCard",
            "contactsTasks.csvFile": "Fichier CSV",
            "contactsTasks.vcardFile": "Fichier vCard (.vcf)",
            "contactsTasks.exporting": "Exportation…",
            "contactsTasks.exportCsv": "Exporter en CSV",
            "contactsTasks.beforeImporting": "Avant l'importation",
            "contactsTasks.importAction": "Importer",
            "contactsTasks.importFinished": "Importation terminée",
            "contactsTasks.replaceExistingDetails": "Remplacer les renseignements existants",
            "contactsTasks.vcardImportDetail": "Importer ce renseignement",
            "contactsTasks.importKept": "Renseignements existants conservés pour {count} contacts",
            "contactsTasks.importDetailWarnings": "Renseignements qui n’ont pas pu être importés",
            "contactsTasks.skippedRowsHeading": "Lignes ignorées",
            "contactsTasks.andMore": "…et {count} de plus.",
            "contactsTasks.nothingWasImported": "Rien n'a été importé",
            "contactsTasks.noContactsAddedOrChanged":
                " · aucun client n'a été ajouté ni modifié",
            "contactsTasks.exportFailed": "L'exportation n'a pas abouti. Réessayez.",
            "contactsTasks.fileUnreadable": "Impossible de lire ce fichier. Réessayez.",

            // LA déclaration : sa formulation est ce qui autorise l'envoi.
            "contactsTasks.importAttestation":
                "Toutes les personnes de ce fichier ont accepté de recevoir des textos "
                + "de cette entreprise.",
            "contactsTasks.importRecordsYourName":
                "Nous enregistrons votre nom et la date d'aujourd'hui pour toutes les "
                + "personnes de ce fichier qui n'ont pas encore de consentement "
                + "enregistré.",
            "contactsTasks.importKeepsExistingConsent":
                "Toute personne qui a déjà un consentement enregistré conserve celui-ci.",
            // STOP est un mot-clé de fournisseur : jamais traduit.
            "contactsTasks.importStopStaysBlocked":
                "Toute personne qui a texté STOP reste bloquée. L'importer de nouveau "
                + "n'annule pas cela.",
            "contactsTasks.importConfirmStatement":
                "Confirmez la déclaration ci-dessus pour importer.",
            "contactsTasks.importConsentMissingOne":
                "Consentement non enregistré pour 1 personne",
            "contactsTasks.importConsentMissingMany":
                "Consentement non enregistré pour {count} personnes",
            "contactsTasks.importConsentUnlisted":
                "{count} autres refus n'étaient pas nommés dans cette réponse.",
            "contactsTasks.importConsentRefusedNote":
                "Certains de ces clients ont déjà demandé à cette entreprise de cesser "
                + "de leur envoyer des textos. Ils ont été importés et leur désabonnement "
                + "demeure en vigueur — votre déclaration de consentement n'a pas été "
                + "enregistrée pour eux.",
            "contactsTasks.localeContactScopeNote":
                "Seuls les textos automatisés suivent ce réglage : la réponse d'absence, "
                + "le texto après un appel manqué, la réponse d'urgence et la demande "
                + "d'évaluation. Il ne change pas la langue de l'app, et les messages "
                + "rédigés par votre équipe sont envoyés tels quels.",

            // Doublons et fusion (#246)
            "contactsTasks.duplicatesOnePair":
                "Ces deux fiches semblent être le même client",
            "contactsTasks.duplicatesManyPairs":
                "{count} paires semblent être le même client",
            "contactsTasks.duplicatesBlurb":
                "La fusion conserve tous les textos, tâches et photos des deux, sous "
                + "une seule fiche.",
            "contactsTasks.duplicatesPair": "{a} et {b}",
            "contactsTasks.merge": "Fusionner",
            "contactsTasks.mergeAria": "Fusionner {a} et {b}",
            "contactsTasks.merging": "Fusion…",
            "contactsTasks.merged": "Fusionné.",
            "contactsTasks.mergedOptedOut":
                "Fusionné. Ce client s'est désabonné, alors rien n'est envoyé à l'un "
                + "ou l'autre numéro.",
            "contactsTasks.mergeDialogTitle": "Fusionner ces deux clients",
            "contactsTasks.mergeDialogBody":
                "Tout des deux — textos, tâches, photos, notes — se retrouve sous la "
                + "fiche que vous gardez. Les deux numéros continuent de fonctionner.",
            "contactsTasks.mergeWhichToKeep": "Laquelle garder",
            "contactsTasks.mergeDirection":
                "{folded} cesse d'être un client distinct. Son historique passe à "
                + "{survivor}.",

            // Annuler une fusion, et les étiquettes d'un client (#695)
            "contactsTasks.mergedUndone": "Fusion annulée.",
            "contactsTasks.mergedFromLine": "Fusionné depuis {name} ({date})",
            "contactsTasks.unmergeAction": "Défusionner",
            "contactsTasks.unmergeTitle": "Défusionner {name} ?",
            "contactsTasks.unmergeBody":
                "{name} redevient un client distinct, avec son propre numéro. Ses "
                + "conversations restent sous cette fiche, car on ne peut pas savoir "
                + "quel fil venait de quelle fiche. Si l'un des numéros était "
                + "désabonné, il le reste.",
            "contactsTasks.unmergeConfirm": "Défusionner",
            "contactsTasks.tagsHeading": "Étiquettes",
            "contactsTasks.tagAdd": "Étiquette",
            "contactsTasks.tagNew": "Nouvelle étiquette…",
            "contactsTasks.tagRemove": "Retirer l'étiquette {name}",
            "contactsTasks.tagFindOrCreate": "Trouver ou créer une étiquette…",
            "contactsTasks.tagCreate": "Ajouter",

            // Les sections Appels et Historique de la fiche
            "contactsTasks.callsSection": "Appels",
            "contactsTasks.noCallsYet": "Aucun appel avec ce client pour l'instant.",
            "contactsTasks.timelineEmpty":
                "Les textos, les appels et les tâches de ce client s'accumuleront ici.",
            "contactsTasks.timelineJob": "Tâche",
            "contactsTasks.timelineCallAnsweredBy": "Appel pris par {name}",
            "contactsTasks.timelineCallAnswered": "Appel pris",
            "contactsTasks.timelineVoicemail": "Message vocal",
            "contactsTasks.timelineMissedCall": "Appel manqué",
            "contactsTasks.timelineConversation": "Conversation",
            "contactsTasks.timelineDone": "Faite",
            "contactsTasks.timelineDue": "Échéance {date}",
            "contactsTasks.timelineOpen": "Ouverte",
            "contactsTasks.timelineTalkedFor": "Durée de l'appel : {duration}",
            "contactsTasks.timelineNoAnswer": "Sans réponse",
            "contactsTasks.timelineClosed": "Fermée",
            "contactsTasks.timelineYesterday": "Hier",
            "contactsTasks.timelineSoon": "bientôt",
            "contactsTasks.timelineDurationMinutes": "{minutes} min {seconds} s",
            "contactsTasks.timelineDurationSeconds": "{seconds} s",
            "contactsTasks.showMore": "Voir plus",
            "contactsTasks.tabDetails": "Détails",
            "contactsTasks.tabActivity": "Activité",
            "contactsTasks.tabTimeline": "Chronologie",
            "contactsTasks.tabConversations": "Conversations",
            "contactsTasks.tabCalls": "Appels",
            "contactsTasks.tabTasks": "Tâches",
            "contactsTasks.tabFiles": "Fichiers",
            "contactsTasks.addDetails": "Ajouter des détails",
            "contactsTasks.showAll": "Tout afficher ({count})",
            "contactsTasks.noConversationsYet": "Aucune conversation pour l'instant",
            "contactsTasks.noFilesYet": "Aucun fichier pour l'instant",
            "contactsTasks.noFilesYetDetail": "Les photos et fichiers partagés dans la conversation de ce contact sont regroupés ici.",
            "contactsTasks.showEarlier": "Voir plus ancien",
            "contactsTasks.playVoicemail": "Lire le message vocal",
            "contactsTasks.pauseVoicemail": "Mettre le message vocal en pause",
            "contactsTasks.voicemailPlayFailed": "Impossible de lire ce message vocal.",

            // ── Appels : le journal, le clavier, la sonnerie et l'appel ──────
            "contactsTasks.callsTitle": "Appels",
            "contactsTasks.callHistoryFilter": "Filtre de l’historique des appels",
            "contactsTasks.callsRingWhileOpen":
                "Les appels sonnent ici quand l'application est ouverte.",
            "contactsTasks.filterAll": "Tous",
            "contactsTasks.filterMissed": "Manqués",
            "contactsTasks.filterVoicemail": "Messages vocaux",
            "contactsTasks.noMissedCalls": "Aucun appel manqué.",
            "contactsTasks.noVoicemailsYet": "Aucun message vocal pour l'instant.",
            "contactsTasks.noCallsYetLog":
                "Aucun appel pour l'instant. Quand des clients appellent votre numéro, "
                + "les appels arrivent ici.",
            "contactsTasks.dialANumber": "Composer un numéro",
            "contactsTasks.readyToRing": "Prêt à sonner",
            "contactsTasks.offlineRetry": "Hors ligne · réessayer",
            "contactsTasks.connecting": "Connexion…",
            "contactsTasks.ongoing": "En cours",
            "contactsTasks.decline": "Refuser",
            "contactsTasks.answer": "Répondre",
            "contactsTasks.hangUp": "Raccrocher",
            "contactsTasks.dismiss": "Ignorer",
            "contactsTasks.phaseIncoming": "Appel entrant",
            "contactsTasks.phaseCalling": "Appel en cours…",
            "contactsTasks.phaseActive": "En appel",
            "contactsTasks.phaseOnHold": "En attente",
            "contactsTasks.phaseEnded": "Appel terminé",
            "contactsTasks.timerOnHold": "{timer} · {count} en attente",
            "contactsTasks.micNeededToAnswer":
                "Loonext a besoin du microphone pour répondre aux appels. "
                + "Autorisez-le dans Réglages › Loonext.",
            "contactsTasks.micNeededToPlace":
                "Loonext a besoin du microphone pour passer des appels. "
                + "Autorisez-le dans Réglages › Loonext.",

            // Le clavier
            "contactsTasks.fromNumber": "Depuis {number}",
            "contactsTasks.enterANumber": "Entrez un numéro",
            "contactsTasks.sendMessageInstead": "Envoyer un texto à la place",
            "contactsTasks.deleteLastDigit": "Effacer le dernier chiffre",
            "contactsTasks.openContact": "Ouvrir la fiche",

            // L'appel en cours
            "contactsTasks.hide": "Masquer",
            "contactsTasks.hideCallScreen": "Masquer l'écran d'appel",
            "contactsTasks.mute": "Couper le micro",
            "contactsTasks.unmute": "Réactiver le micro",
            "contactsTasks.keypad": "Clavier",
            "contactsTasks.hold": "Mettre en attente",
            "contactsTasks.resume": "Reprendre",
            "contactsTasks.transfer": "Transférer",
            "contactsTasks.swap": "Permuter",
            "contactsTasks.speaker": "Haut-parleur",
            "contactsTasks.endCall": "Terminer l'appel",
            "contactsTasks.addNoteAction": "Ajouter une note dans la conversation",
            "contactsTasks.transferThisCall": "Transférer cet appel",
            "contactsTasks.transferHoldNote":
                "L'appelant reste en attente pendant la consultation.",
            "contactsTasks.noTeammatesAvailable":
                "Aucun coéquipier ne peut prendre cet appel en ce moment.",
            "contactsTasks.transferAlertsAvailable": "Alertes push configurées",
            "contactsTasks.transferNoAlerts": "Aucune alerte push",
            "contactsTasks.directTransferNote":
                "Lors d'un transfert direct, l'appel reste avec vous jusqu'à la réponse de votre collègue.",
            "contactsTasks.talkFirst": "Consulter d'abord",
            "contactsTasks.consultingWith": "Consultation avec {who}",
            "contactsTasks.handOver": "Confier l'appel",
            "contactsTasks.backToCaller": "Reprendre l'appel",
            "contactsTasks.consultUnavailable": "Impossible de démarrer la consultation.",
            "contactsTasks.onACall": "En appel",
            "contactsTasks.available": "Disponible",

            // ── Encaisser les paiements, et les demander ─────────────────────
            "payments.opening": "Ouverture…",
            "payments.opensStripeInBrowser": "Ouvre Stripe dans votre navigateur.",
            "payments.onlyOwnerConnectsStripe":
                "Seul le propriétaire du compte peut relier Stripe — cela exige ses "
                + "renseignements d'entreprise et son compte bancaire.",
            "payments.whereMoneyGoes": "Où va l'argent",
            "payments.payouts": "Versements",
            "payments.payoutsOn": "Activés — l'argent se rend à votre banque",
            "payments.payoutsOff": "Stripe n'a pas encore activé les versements",
            "payments.chargedIn": "Facturé en",
            "payments.stripeDashboardNote":
                "Les remboursements, les reçus et l'historique des versements se "
                + "trouvent tous dans votre tableau de bord Stripe. Nous ne gardons "
                + "jamais votre argent et nous ne prenons rien de plus que ce que vous "
                + "facturez — les frais de carte de Stripe sont la seule retenue.",
            "payments.deposit": "Acompte",
            "payments.previewLabel": "Ce que le client reçoit",
            "payments.sending": "Envoi…",
            "payments.yourBusiness": "Votre entreprise",
            "payments.goesOutAsText":
                "Envoyé par texto avec un lien de paiement sécurisé. L'argent se rend "
                + "dans votre compte bancaire — nous ne prenons rien de plus.",

            // Priority, sort and labels (#693)
            "contactsTasks.priority": "Priorité",
            "contactsTasks.priorityNone": "Aucune",
            "contactsTasks.priorityLow": "Basse",
            "contactsTasks.priorityNormal": "Normale",
            "contactsTasks.priorityHigh": "Élevée",
            "contactsTasks.priorityUrgent": "Urgente",
            "contactsTasks.priorityMany": "Priorité · {count}",
            "contactsTasks.sortTitle": "Trier les tâches",
            "contactsTasks.sortedBy": "Tri : {sort}",
            "contactsTasks.sortCreated": "Plus récentes",
            "contactsTasks.sortDue": "Échéance",
            "contactsTasks.sortPriority": "Priorité",
            "contactsTasks.labels": "Étiquettes",
            "contactsTasks.label": "Étiquette",
            "contactsTasks.labelAdd": "Étiquette",
            "contactsTasks.labelNew": "Nouvelle étiquette…",
            "contactsTasks.labelFindOrCreate": "Trouver ou créer une étiquette…",
            "contactsTasks.labelRemove": "Retirer l'étiquette {name}",
            "contactsTasks.clearLabelFilter": "Effacer le filtre d'étiquette",
            "contactsTasks.taskCreatedLabelFailed": "Tâche créée, mais une étiquette n'a pas pu être ajoutée.",
            "contactsTasks.bulkSetPriority": "Définir la priorité",
            "contactsTasks.bulkLabels": "Étiquettes",
            "contactsTasks.bulkPrioritySetOne": "Priorité définie pour",
            "contactsTasks.bulkPrioritySetMany": "Priorité définie pour",
            "contactsTasks.bulkLabelAddedOne": "Étiquette ajoutée à",
            "contactsTasks.bulkLabelAddedMany": "Étiquette ajoutée à",
            "contactsTasks.bulkLabelRemovedOne": "Étiquette retirée de",
            "contactsTasks.bulkLabelRemovedMany": "Étiquette retirée de",

            // Repeat (#693)
            "contactsTasks.repeat": "Répéter",
            "contactsTasks.repeatNone": "Jamais",
            "contactsTasks.repeatEnded": "Récurrence terminée",
            "contactsTasks.repeatingTask": "Tâche récurrente",
            "contactsTasks.repeatPausedTag": "En pause",
            "contactsTasks.repeatStop": "Arrêter la récurrence",
            "contactsTasks.repeatPause": "Mettre en pause",
            "contactsTasks.repeatPauseHint": "Aucune nouvelle tâche n'est créée tant que vous ne reprenez pas.",
            "contactsTasks.repeatKindSchedule": "Selon un horaire",
            "contactsTasks.repeatKindScheduleHint": "Des dates fixes au calendrier, calculées à partir de l'échéance.",
            "contactsTasks.repeatKindAfterDone": "Après avoir été terminée",
            "contactsTasks.repeatKindAfterDoneHint": "La suivante est créée quand vous terminez celle-ci, à compter de ce jour-là.",
            "contactsTasks.repeatNeedsDue": "Un horaire exige une échéance. Ajoutez-en une, ou choisissez Après avoir été terminée.",
            "contactsTasks.repeatNeedsWeekday": "Choisissez au moins un jour de la semaine.",
            "contactsTasks.repeatEveryLabel": "Chaque",
            "contactsTasks.repeatAfterLabel": "Délai après qu'elle est terminée",
            "contactsTasks.repeatUnitDays": "Jours",
            "contactsTasks.repeatUnitWeeks": "Semaines",
            "contactsTasks.repeatUnitMonths": "Mois",
            "contactsTasks.repeatUnitYears": "Années",
            "contactsTasks.repeatOnDays": "Ces jours-là",
            "contactsTasks.repeatOnLabel": "Le",
            "contactsTasks.repeatModeDay": "Jour du mois",
            "contactsTasks.repeatModeNth": "Jour de la semaine du mois",
            "contactsTasks.repeatDayN": "Jour {day}",
            "contactsTasks.repeatEnds": "Fin",
            "contactsTasks.repeatEndsNever": "Jamais",
            "contactsTasks.repeatEndsOn": "À une date",
            "contactsTasks.repeatEndsAfter": "Après un nombre de fois",
            "contactsTasks.repeatTimes": "{count} fois",
            "contactsTasks.repeatUntil": "jusqu'au {date}",
            "contactsTasks.repeatDayMon": "lundi",
            "contactsTasks.repeatDayTue": "mardi",
            "contactsTasks.repeatDayWed": "mercredi",
            "contactsTasks.repeatDayThu": "jeudi",
            "contactsTasks.repeatDayFri": "vendredi",
            "contactsTasks.repeatDaySat": "samedi",
            "contactsTasks.repeatDaySun": "dimanche",
            "contactsTasks.nthFirst": "premier",
            "contactsTasks.nthSecond": "deuxième",
            "contactsTasks.nthThird": "troisième",
            "contactsTasks.nthFourth": "quatrième",
            "contactsTasks.nthLast": "dernier",
            "contactsTasks.repeatEveryDay": "Se répète chaque jour",
            "contactsTasks.repeatEveryNDays": "Se répète tous les {n} jours",
            "contactsTasks.repeatEveryWeek": "Se répète chaque semaine",
            "contactsTasks.repeatEveryNWeeks": "Se répète toutes les {n} semaines",
            "contactsTasks.repeatEveryDays": "Se répète chaque {days}",
            "contactsTasks.repeatEveryNWeeksOn": "Se répète toutes les {n} semaines : {days}",
            "contactsTasks.repeatEveryMonth": "Se répète chaque mois",
            "contactsTasks.repeatEveryNMonths": "Se répète tous les {n} mois",
            "contactsTasks.repeatMonthlyDay": "Se répète le jour {day} de chaque mois",
            "contactsTasks.repeatEveryNMonthsDay": "Se répète le jour {day} tous les {n} mois",
            "contactsTasks.repeatMonthlyNth": "Se répète le {nth} {weekday} de chaque mois",
            "contactsTasks.repeatEveryNMonthsNth": "Se répète le {nth} {weekday} tous les {n} mois",
            "contactsTasks.repeatEveryYear": "Se répète chaque année",
            "contactsTasks.repeatEveryNYears": "Se répète tous les {n} ans",
            "contactsTasks.repeatAfterDayOne": "Se répète 1 jour après avoir été terminée",
            "contactsTasks.repeatAfterDayMany": "Se répète {n} jours après avoir été terminée",
            "contactsTasks.repeatAfterWeekOne": "Se répète 1 semaine après avoir été terminée",
            "contactsTasks.repeatAfterWeekMany": "Se répète {n} semaines après avoir été terminée",
            "contactsTasks.repeatAfterMonthOne": "Se répète 1 mois après avoir été terminée",
            "contactsTasks.repeatAfterMonthMany": "Se répète {n} mois après avoir été terminée",

            // Which occurrences (#693)
            "contactsTasks.scopeTitle": "Tâche récurrente",
            "contactsTasks.scopeBody": "Cette tâche est récurrente. À quelles occurrences ce changement s'applique-t-il ?",
            "contactsTasks.scopeThis": "Celle-ci",
            "contactsTasks.scopeFuture": "Celle-ci et les suivantes",
            "contactsTasks.scopeNotSaved": "Non enregistré.",
            "contactsTasks.deleteScopeTitle": "Supprimer une tâche récurrente",
            "contactsTasks.deleteScopeThis": "Supprimer celle-ci",
            "contactsTasks.deleteScopeFuture": "Supprimer celle-ci et les suivantes",

            // History lines (#693)
            "contactsTasks.histPriority": "{by} a réglé la priorité à {priority}",
            "contactsTasks.histLabelAdded": "{by} a ajouté l'étiquette {name}",
            "contactsTasks.histLabelRemoved": "{by} a retiré l'étiquette {name}",
            "contactsTasks.histRepeat": "{by} a rendu cette tâche récurrente : {rule}",
            "contactsTasks.histRepeatCleared": "{by} a arrêté la récurrence de cette tâche",
        ]
    )
}

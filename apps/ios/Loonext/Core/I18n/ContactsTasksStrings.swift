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
            "contactsTasks.planner": "Planner",
            "contactsTasks.planWaitingOne": "1 task to book",
            "contactsTasks.planWaitingMany": "{count} tasks to book",
            "contactsTasks.planMoreTasks": "Showing the tasks due first.",
            "contactsTasks.planDue": "Due {day}",
            "contactsTasks.planBook": "Book",
            "contactsTasks.planBookTask": "Book a task",
            "contactsTasks.planBookAll": "Book all",
            "contactsTasks.planBookAllTitle": "Book all tasks",
            "contactsTasks.planBookAllPeople": "Share the tasks nobody is on between",
            "contactsTasks.planBookAllOne": "Book 1 visit",
            "contactsTasks.planBookAllMany": "Book {count} visits",
            "contactsTasks.planBookedAllOne": "1 visit booked.",
            "contactsTasks.planBookedAllMany": "{count} visits booked.",
            "contactsTasks.planNoRoom": "No room in these two weeks",
            "contactsTasks.planTextBooked": "Text the customers about their visit",
            "contactsTasks.planTaskSearch": "Search or type a new task",
            "contactsTasks.planWho": "Who",
            "contactsTasks.planEarlier": "Earlier days",
            "contactsTasks.planLater": "Later days",
            "contactsTasks.planAddDay": "Add a day",
            "contactsTasks.planAddDayOrPerson": "Add a day or person",
            "contactsTasks.planMove": "Move",
            "contactsTasks.planMoveDay": "Move day",
            "contactsTasks.planMoveVisits": "Move visits",
            "contactsTasks.planMoveDayTitle": "Move {day}",
            "contactsTasks.planMoveVisitsTitle": "Move {name}'s visits",
            "contactsTasks.planWhose": "Whose visits",
            "contactsTasks.planEverybody": "Everybody",
            "contactsTasks.planWhoGoes": "Who goes",
            "contactsTasks.planGiveTo": "Give to {name}",
            "contactsTasks.planWas": "Was {time}",
            "contactsTasks.planMoveNone": "Nothing left to move on this day.",
            "contactsTasks.planTextCustomers": "Text the customers about the change",
            "contactsTasks.planMoved": "Moved to {when}.",
            "contactsTasks.planGiven": "{name} has these visits now.",
            "contactsTasks.planFrom": "From",
            "contactsTasks.planTo": "To",
            "contactsTasks.planOpenTask": "Open task",
            "contactsTasks.planRemove": "Remove this visit",
            "contactsTasks.planRemoveLater": "Remove this and later visits",
            "contactsTasks.planRemoveAll": "Remove all {count} visits",
            "contactsTasks.planBooked": "Booked {who} for {when}.",
            "contactsTasks.planBookedNobody": "Booked for {when}. Nobody is going yet.",
            "contactsTasks.planText": "Text {name} about this visit",
            "contactsTasks.planTextCustomer": "Text the customer about this visit",
            "contactsTasks.planTheCustomer": "The customer",
            "contactsTasks.planTextToday": "{name} gets a text at {time}.",
            "contactsTasks.planTextTomorrow": "{name} gets a text tomorrow at {time}.",
            "contactsTasks.planLaterToo": "Change the later visits too",
            "contactsTasks.planEveryTime": "Same every time it repeats.",
            "contactsTasks.planNobody": "Nobody yet",
            "contactsTasks.planDayCount": "{count} days",
            "contactsTasks.planRemoved": "Booking removed.",
            "contactsTasks.planOff": "Day off",
            "contactsTasks.planOffUntil": "Day off until {day}",
            "contactsTasks.planNotWorking": "Not working: {names}",
            "contactsTasks.planNeverWorks": "Not working",
            "contactsTasks.planNeedsLook": "Needs a look",
            "contactsTasks.planNothing": "Nothing booked",
            "contactsTasks.planTimeOff": "Time off",
            "contactsTasks.planTimeOffTitle": "Time off for {name}",
            "contactsTasks.planTimeOffHint": "Pick a day, or the first and last day.",
            "contactsTasks.planTimeOffSave": "Take {days} off",
            "contactsTasks.planTimeOffSaved": "Time off saved.",
            "contactsTasks.planTimeOffRemoved": "Time off removed.",
            "contactsTasks.planTimeOffRemove": "Remove {days}",
            "contactsTasks.planStillBookedOne": "1 visit is still booked.",
            "contactsTasks.planStillBookedMany": "{count} visits are still booked.",
            "contactsTasks.planWeeklyHours": "Weekly hours",
            "contactsTasks.planHoursTitle": "Hours for {name}",
            "contactsTasks.planCompanyHours": "Use company hours",
            "contactsTasks.planPrevWeek": "Previous week",
            "contactsTasks.planNextWeek": "Next week",
            "contactsTasks.planWarnOverlap": "Overlaps {title}",
            "contactsTasks.planWarnHours": "Outside working hours",
            "contactsTasks.planWarnTravel": "Needs {minutes} more min to drive there",
            "contactsTasks.planWarnWindow": "Outside the customer's hours",
            // ── Tasks ────────────────────────────────────────────────────────
            "contactsTasks.tasksTitle": "Tasks",
            "contactsTasks.searchTasks": "Search tasks",
            "contactsTasks.everyone": "Everyone",
            "contactsTasks.justMe": "Just me",
            "contactsTasks.clearFilters": "Clear filters",
            "contactsTasks.overdue": "Overdue",
            "contactsTasks.thisWeek": "This week",
            "contactsTasks.nextWeek": "Next week",
            "contactsTasks.later": "Later",
            "contactsTasks.noDate": "No date",
            "contactsTasks.onToday": "today",
            "contactsTasks.onTomorrow": "tomorrow",
            "contactsTasks.assign": "Assign",
            "contactsTasks.directions": "Directions",
            "contactsTasks.directionsFirst": "Directions to the first {count}",
            "contactsTasks.showCount": "Show {count} more",
            "contactsTasks.showDone": "Show done",
            "contactsTasks.hideDone": "Hide done",
            "contactsTasks.nothingDone": "Nothing is done yet.",
            "contactsTasks.markedDone": "Marked done.",
            "contactsTasks.emptyTitle": "No open tasks.",
            "contactsTasks.emptyBody": "Add one with New task, or hold a customer's text and choose Make a task.",
            "contactsTasks.emptyFiltered": "No tasks match.",
            "contactsTasks.showAllTasks": "Show all tasks",
            "contactsTasks.selectTasks": "Select tasks",
            "contactsTasks.selectedCount": "{count} selected",
            "contactsTasks.selectAll": "Select all {count}",
            "contactsTasks.selectRow": "Select {title}",
            "contactsTasks.bulkMore": "More",
            "contactsTasks.taskHeading": "Task",
            "contactsTasks.clearSearch": "Clear search",
            "contactsTasks.tabOpen": "Open",
            "contactsTasks.tabDone": "Done",
            "contactsTasks.assignee": "Assignee",
            "contactsTasks.unassigned": "Unassigned",
            "contactsTasks.unassign": "Unassign",
            "contactsTasks.you": "You",
            "contactsTasks.youSuffix": " (you)",
            "contactsTasks.teammate": "Teammate",
            "contactsTasks.searchTeammates": "Search teammates",
            "contactsTasks.noTeammatesMatch": "No teammates match.",
            "contactsTasks.loadMore": "Load more",
            "contactsTasks.loading": "Loading…",
            "contactsTasks.columnDone": "Done",
            "contactsTasks.markDone": "Mark done",
            "contactsTasks.markNotDone": "Mark not done",
            "contactsTasks.dueWhen": "Due {when}",
            "contactsTasks.today": "Today",
            "contactsTasks.tomorrow": "Tomorrow",
            "contactsTasks.bulkFailed": "That didn't go through. Nothing was changed.",
            "contactsTasks.bulkMarkedDoneOne": "Marked {count} task done",
            "contactsTasks.bulkMarkedDoneMany": "Marked {count} tasks done",
            "contactsTasks.bulkMarkedNotDoneOne": "Marked {count} task not done",
            "contactsTasks.bulkMarkedNotDoneMany": "Marked {count} tasks not done",
            "contactsTasks.bulkAssignedOne": "Assigned {count} task",
            "contactsTasks.bulkAssignedMany": "Assigned {count} tasks",
            "contactsTasks.bulkUnassignedOne": "Unassigned {count} task",
            "contactsTasks.bulkUnassignedMany": "Unassigned {count} tasks",
            "contactsTasks.bulkPrioritySetOne": "Set the priority of {count} task",
            "contactsTasks.bulkPrioritySetMany": "Set the priority of {count} tasks",
            "contactsTasks.bulkLabelAddedOne": "Tagged {count} task",
            "contactsTasks.bulkLabelAddedMany": "Tagged {count} tasks",
            "contactsTasks.bulkLabelRemovedOne": "Removed the tag from {count} task",
            "contactsTasks.bulkLabelRemovedMany": "Removed the tag from {count} tasks",
            "contactsTasks.bulkDeletedOne": "Deleted {count} task",
            "contactsTasks.bulkDeletedMany": "Deleted {count} tasks",

            // Weekdays
            "contactsTasks.weekdayMon": "Mon",
            "contactsTasks.weekdayTue": "Tue",
            "contactsTasks.weekdayWed": "Wed",
            "contactsTasks.weekdayThu": "Thu",
            "contactsTasks.weekdayFri": "Fri",
            "contactsTasks.weekdaySat": "Sat",
            "contactsTasks.weekdaySun": "Sun",

            // Bookings
            "contactsTasks.confirmed": "Confirmed",
            "contactsTasks.correctionText": "{name} will get this text unless you stop it.",
            "contactsTasks.correctionTextAnonymous": "The customer will get this text unless you stop it.",
            "contactsTasks.correctionEdit": "Edit text",
            "contactsTasks.histCustomer": "{by} changed the customer",
            "contactsTasks.histDueDay": "{by} changed the due date to {date}",
            "contactsTasks.correctionCancel": "Don't send",
            "contactsTasks.removeCustomer": "Remove customer",
            "contactsTasks.searchCustomers": "Search customers",
            "contactsTasks.repeatTextCustomer": "Text {name} before each visit",
            "contactsTasks.repeatTextEveryVisit": "Text the customer before each visit",

            // The New task form and a task's rows
            "contactsTasks.newTaskTitleLabel": "What needs doing?",
            "contactsTasks.newTaskTitlePlaceholder": "Fix Maria's sink tomorrow 9am",
            "contactsTasks.newTaskTitleRequired": "Give the task a title.",
            "contactsTasks.newTaskCreate": "Create task",
            "contactsTasks.newTaskCreating": "Creating…",
            "contactsTasks.newTaskCreated": "Task created.",
            "contactsTasks.newTaskFailed": "Couldn't create the task. Try again.",
            "contactsTasks.newTaskInThisConversation": "Linked to this conversation",
            "contactsTasks.alreadyMade": "Already made from this:",
            "contactsTasks.alreadyATask": "This is already a task.",
            "contactsTasks.bookTime": "Book a time",
            "contactsTasks.addMore": "More",
            "contactsTasks.bookedWhen": "Booked {when}",
            "contactsTasks.bookAgain": "Book again",
            "contactsTasks.dueDate": "Due date",
            "contactsTasks.addDueDate": "Add a due date",
            "contactsTasks.dueTime": "Time",
            "contactsTasks.dueDone": "Done",
            "contactsTasks.removeDate": "Remove date",
            "contactsTasks.assignSomeone": "Assign someone",
            "contactsTasks.addCustomer": "Add a customer",
            "contactsTasks.noCustomerFound": "No customer found.",
            "contactsTasks.addAddress": "Add an address",
            "contactsTasks.addNotes": "Add notes",
            "contactsTasks.checklist": "Checklist",
            "contactsTasks.checklistAdd": "Add an item",
            "contactsTasks.checklistProgress": "{done} of {total} done",
            "contactsTasks.checklistRemove": "Remove {item}",
            "contactsTasks.checklistRemoved": "Item removed",
            "contactsTasks.addLabel": "Add tag",
            "contactsTasks.addOrCreateLabel": "Add or create a tag",
            "contactsTasks.createLabelNamed": "Create “{name}”",
            "contactsTasks.labelAddFailed": "Couldn't add that tag. Try again.",
            "contactsTasks.remindCustomer": "Remind this customer",
            "contactsTasks.notePlaceholder": "Add a note",
            "contactsTasks.notePost": "Post",
            "contactsTasks.deleted": "Task deleted.",
            "contactsTasks.deleteSummaryNote": "a note",
            "contactsTasks.deleteSummaryNotes": "{count} notes",
            "contactsTasks.deleteSummaryFile": "a file",
            "contactsTasks.deleteSummaryFiles": "{count} files",
            "contactsTasks.deleteSummaryAnd": "{first} and {second}",

            // Task detail
            "contactsTasks.taskGone": "This task doesn't exist or was removed.",
            "contactsTasks.taskActions": "Task actions",
            "contactsTasks.deleteTask": "Delete task",
            "contactsTasks.deleteForbidden":
                "Only an admin or the owner can delete tasks.",
            "contactsTasks.deleteTaskTitle": "Delete this task?",
            "contactsTasks.deleteTaskBody":
                "This task has {summary}. Deleting it removes the task and its activity "
                + "for everyone. This can't be undone.",
            "contactsTasks.andJoiner": " and ",
            "contactsTasks.taskTitlePlaceholder": "Task title",
            "contactsTasks.calendarHold": "Calendar needs a decision",
            "contactsTasks.remindNoneQueued": "No reminders are scheduled.",
            "contactsTasks.remindQueued": "Next reminder sends {when}.",
            "contactsTasks.remindSent": "A reminder was sent.",
            "contactsTasks.remindHeld": "A reminder is on hold.",
            "contactsTasks.taskNoAccess":
                "Its messages and notes are hidden because you don't have access to its number.",
            "contactsTasks.aPhoto": "A photo",
            // D64: a task promoted from an answered call.
            "contactsTasks.callTalkTime": "Talked for {duration}",
            "contactsTasks.callVoicemailLeft": "Voicemail left",
            "contactsTasks.callUnknownCaller": "Unknown caller",
            "contactsTasks.files": "Photos and files",
            "contactsTasks.addedPhoto": "Added a photo",
            "contactsTasks.addedPhotos": "Added {count} photos",
            "contactsTasks.addedFile": "Added a file",
            "contactsTasks.addedFiles": "Added {count} files",
            "contactsTasks.activity": "Activity",
            "contactsTasks.photo": "Photo",
            "contactsTasks.couldntLoad": "Couldn't load",
            "contactsTasks.attachFiles": "Attach files",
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
            "contactsTasks.commentEdited": "edited",
            "contactsTasks.commentEdit": "Edit",
            "contactsTasks.commentDelete": "Delete",
            "contactsTasks.commentSave": "Save",
            "contactsTasks.commentActions": "Comment actions",
            "contactsTasks.removeNamed": "Remove {name}",
            "contactsTasks.noteFileTooBig": "Files must be 25 MB or less.",

            // The visit a strip of photos arrived on (#294)
            "contactsTasks.photosFromCustomer": "From the customer",
            "contactsTasks.photosFromCrew": "Added by the crew",

            // The task's job address
            "contactsTasks.address": "Address",

            // Job photos (#294)
            "contactsTasks.jobPhotosSendTo": "Text the photos to {name}",
            "contactsTasks.jobPhotosSendToCustomer": "Text the photos to the customer",
            "contactsTasks.jobPhotosSending": "Sending…",
            "contactsTasks.jobPhotosSent": "Photos sent.",
            "contactsTasks.jobPhotosShare": "Share link",
            "contactsTasks.jobPhotosNotDelivered": "The photos weren't delivered.",
            "contactsTasks.jobPhotosTextedTo": "Texted to {name}",
            "contactsTasks.jobPhotosTexted": "Texted to the customer",
            "contactsTasks.jobPhotosTurnOff": "Stop sharing",
            "contactsTasks.jobPhotosMore": "More ways to share",
            "contactsTasks.jobPhotosOff": "The photo link no longer opens.",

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
                "No consent recorded yet. Texting them first records that they "
                + "asked for it.",
            "contactsTasks.consentTextedFirst": "Consent: they texted you first",
            "contactsTasks.consentCalledFirst": "Consent: they called you first",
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
            "contactsTasks.optOutTitle": "Opt out this contact?",
            "contactsTasks.optOutBody":
                "All texting to {number} is blocked until they're opted back in. Use "
                + "this when a customer asks you to stop texting them.",
            "contactsTasks.customerErasureAction": "Erase all their data",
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
            "contactsTasks.theirLanguage": "Language of automatic texts",
            // #228: this entry existed and was bypassed by a hardcoded
            // literal in ContactDetailView, which is why the two disagreed
            // without anything noticing. #717: "Workspace default", matching web.
            "contactsTasks.sameAsWorkspace": "Workspace default",
            "contactsTasks.sameAsWorkspaceNamed": "Workspace default ({language})",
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
            "contactsTasks.importColumnNoHeading": "Column {number}, no heading",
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
                + "column needs an answer, including the ones we guessed.",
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
                "{title}: what this column holds",
            "contactsTasks.importPropertyAccessibility":
                "{title}: what this property means",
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
                ", no contacts were added or changed",
            "contactsTasks.contactsExported": "Contacts exported.",
            "contactsTasks.tasksExported": "Tasks exported.",
            "contactsTasks.exportFailed": "The export didn't go through. Try again.",
            "contactsTasks.exportHistoryNote":
                "Opens your texts, photos and calls with them as one page you can print or send.",
            "contactsTasks.exportHistoryNoteOwnerTold":
                "Opens your texts, photos and calls with them as one page you can print or send. "
                + "The owner gets an email about it.",
            "contactsTasks.exportAll": "All of them",
            "contactsTasks.exportDates": "Choose dates",
            "contactsTasks.exportHistoryConfirm": "Export",

            // Several contacts at once
            "contactsTasks.selectContact": "Select",
            "contactsTasks.contactsSelected": "{count} selected",
            "contactsTasks.selectAllContacts": "Select all {count}",
            "contactsTasks.contactsTaggedOne": "{tag} added to 1 contact.",
            "contactsTasks.contactsTaggedMany": "{tag} added to {count} contacts.",
            "contactsTasks.contactsUntaggedOne": "{tag} removed from 1 contact.",
            "contactsTasks.contactsUntaggedMany": "{tag} removed from {count} contacts.",
            "contactsTasks.deleteContactsTitle": "Delete {count} contacts?",
            "contactsTasks.deleteContactsBody":
                "They disappear from your contact list. Conversations and messages "
                    + "stay, and a contact comes back automatically if they text you again.",
            "contactsTasks.contactsDeletedMany": "{count} contacts moved to Trash",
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
                + "them. They were imported and their opt-out still stands. Your consent "
                + "statement was not recorded against them.",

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
                "Everything from both (messages, tasks, photos, notes) ends up under "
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
            "contactsTasks.seeAllFiles": "See all photos and files",
            "contactsTasks.noFilesYetDetail": "Photos and files from their texts, notes and tasks show here.",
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
            "contactsTasks.offlineRetry": "Offline. Tap to retry.",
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
            "contactsTasks.timerOnHold": "{timer}, {count} on hold",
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
                "Only the account owner can connect Stripe. It needs their "
                + "business details and their bank account.",
            "payments.whereMoneyGoes": "Where the money goes",
            "payments.payouts": "Payouts",
            "payments.payoutsOn": "On. Money reaches your bank",
            "payments.payoutsOff": "Stripe has not switched payouts on yet",
            "payments.chargedIn": "Charged in",
            "payments.stripeDashboardNote":
                "Refunds, receipts and payout history all live in your Stripe "
                + "dashboard. We never hold your money and we take nothing on top "
                + "of what you charge. Stripe's own card fee is the only deduction.",
            "payments.deposit": "Deposit",
            "payments.previewLabel": "What the customer receives",
            "payments.sending": "Sending…",
            "payments.yourBusiness": "Your business",

            // Priority and labels (#693)
            "contactsTasks.priority": "Priority",
            "contactsTasks.priorityNone": "None",
            "contactsTasks.priorityLow": "Low",
            "contactsTasks.priorityNormal": "Normal",
            "contactsTasks.priorityHigh": "High",
            "contactsTasks.priorityUrgent": "Urgent",
            "contactsTasks.labels": "Tags",
            "contactsTasks.label": "Tag",
            "contactsTasks.labelRemove": "Remove the tag {name}",
            "contactsTasks.bulkSetPriority": "Set priority",

            // Repeat (#693)
            "contactsTasks.repeat": "Repeat",
            "contactsTasks.repeatingTask": "Repeating task",
            "contactsTasks.everyDay": "Every day",
            "contactsTasks.everyWeek": "Every week",
            "contactsTasks.everyTwoWeeks": "Every 2 weeks",
            "contactsTasks.everyMonth": "Every month",
            "contactsTasks.everyYear": "Every year",
            "contactsTasks.repeatCustom": "Custom…",
            "contactsTasks.repeatDays": "Days",
            "contactsTasks.repeatOnDay": "On day {date}",
            "contactsTasks.repeatOnNth": "On the {nth} {day}",
            "contactsTasks.repeatPausedTag": "Paused",
            "contactsTasks.repeatStop": "Stop repeating",
            "contactsTasks.repeatPause": "Pause",
            "contactsTasks.repeatKindSchedule": "On a schedule",
            "contactsTasks.repeatKindAfterDone": "After it's done",
            "contactsTasks.repeatEveryLabel": "Every",
            "contactsTasks.repeatUnitDays": "Days",
            "contactsTasks.repeatUnitWeeks": "Weeks",
            "contactsTasks.repeatUnitMonths": "Months",
            "contactsTasks.repeatUnitYears": "Years",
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
            "contactsTasks.planner": "Planificateur",
            "contactsTasks.planWaitingOne": "1 tâche à planifier",
            "contactsTasks.planWaitingMany": "{count} tâches à planifier",
            "contactsTasks.planMoreTasks": "Les tâches à échéance la plus proche sont affichées.",
            "contactsTasks.planDue": "Échéance : {day}",
            "contactsTasks.planBook": "Planifier",
            "contactsTasks.planBookTask": "Planifier une tâche",
            "contactsTasks.planBookAll": "Tout planifier",
            "contactsTasks.planBookAllTitle": "Planifier toutes les tâches",
            "contactsTasks.planBookAllPeople": "Partager les tâches sans personne entre",
            "contactsTasks.planBookAllOne": "Planifier 1 visite",
            "contactsTasks.planBookAllMany": "Planifier {count} visites",
            "contactsTasks.planBookedAllOne": "1 visite planifiée.",
            "contactsTasks.planBookedAllMany": "{count} visites planifiées.",
            "contactsTasks.planNoRoom": "Pas de place dans ces deux semaines",
            "contactsTasks.planTextBooked": "Aviser les clients de leur visite par texto",
            "contactsTasks.planTaskSearch": "Rechercher ou saisir une nouvelle tâche",
            "contactsTasks.planWho": "Qui",
            "contactsTasks.planEarlier": "Jours précédents",
            "contactsTasks.planLater": "Jours suivants",
            "contactsTasks.planAddDay": "Ajouter un jour",
            "contactsTasks.planAddDayOrPerson": "Autre jour ou personne",
            "contactsTasks.planMove": "Déplacer",
            "contactsTasks.planMoveDay": "Déplacer",
            "contactsTasks.planMoveVisits": "Déplacer les visites",
            "contactsTasks.planMoveDayTitle": "Déplacer le {day}",
            "contactsTasks.planMoveVisitsTitle": "Déplacer les visites de {name}",
            "contactsTasks.planWhose": "Visites de qui",
            "contactsTasks.planEverybody": "Tout le monde",
            "contactsTasks.planWhoGoes": "Qui y va",
            "contactsTasks.planGiveTo": "Donner à {name}",
            "contactsTasks.planWas": "Avant : {time}",
            "contactsTasks.planMoveNone": "Il ne reste rien à déplacer ce jour-là.",
            "contactsTasks.planTextCustomers": "Aviser les clients du changement par texto",
            "contactsTasks.planMoved": "Déplacé : {when}.",
            "contactsTasks.planGiven": "{name} a maintenant ces visites.",
            "contactsTasks.planFrom": "De",
            "contactsTasks.planTo": "À",
            "contactsTasks.planOpenTask": "Ouvrir la tâche",
            "contactsTasks.planRemove": "Retirer cette visite",
            "contactsTasks.planRemoveLater": "Retirer celle-ci et les suivantes",
            "contactsTasks.planRemoveAll": "Retirer les {count} visites",
            "contactsTasks.planBooked": "Planifié pour {when} avec {who}.",
            "contactsTasks.planBookedNobody": "Planifié pour {when}, sans personne pour le moment.",
            "contactsTasks.planText": "Aviser {name} de cette visite par texto",
            "contactsTasks.planTextCustomer": "Aviser le client de cette visite par texto",
            "contactsTasks.planTheCustomer": "Le client",
            "contactsTasks.planTextToday": "{name} recevra un texto à {time}.",
            "contactsTasks.planTextTomorrow": "{name} recevra un texto demain à {time}.",
            "contactsTasks.planLaterToo": "Modifier aussi les visites suivantes",
            "contactsTasks.planEveryTime": "Pareil à chaque répétition.",
            "contactsTasks.planNobody": "Personne pour le moment",
            "contactsTasks.planDayCount": "{count} jours",
            "contactsTasks.planRemoved": "Réservation retirée.",
            "contactsTasks.planOff": "Jour de congé",
            "contactsTasks.planOffUntil": "En congé jusqu'au {day}",
            "contactsTasks.planNotWorking": "Pas au travail : {names}",
            "contactsTasks.planNeverWorks": "Ne travaille pas",
            "contactsTasks.planNeedsLook": "À vérifier",
            "contactsTasks.planNothing": "Rien de planifié",
            "contactsTasks.planTimeOff": "Congés",
            "contactsTasks.planTimeOffTitle": "Congés de {name}",
            "contactsTasks.planTimeOffHint": "Choisissez un jour, ou le premier et le dernier.",
            "contactsTasks.planTimeOffSave": "Congé {days}",
            "contactsTasks.planTimeOffSaved": "Congé enregistré.",
            "contactsTasks.planTimeOffRemoved": "Congé retiré.",
            "contactsTasks.planTimeOffRemove": "Retirer {days}",
            "contactsTasks.planStillBookedOne": "1 visite est encore prévue.",
            "contactsTasks.planStillBookedMany": "{count} visites sont encore prévues.",
            "contactsTasks.planWeeklyHours": "Heures de la semaine",
            "contactsTasks.planHoursTitle": "Heures de {name}",
            "contactsTasks.planCompanyHours": "Utiliser les heures de l'entreprise",
            "contactsTasks.planPrevWeek": "Semaine précédente",
            "contactsTasks.planNextWeek": "Semaine suivante",
            "contactsTasks.planWarnOverlap": "Chevauche {title}",
            "contactsTasks.planWarnHours": "Hors des heures de travail",
            "contactsTasks.planWarnTravel": "Il manque {minutes} min pour s'y rendre",
            "contactsTasks.planWarnWindow": "Hors des disponibilités du client",
            // ── Tâches ───────────────────────────────────────────────────────
            "contactsTasks.tasksTitle": "Tâches",
            "contactsTasks.searchTasks": "Rechercher des tâches",
            "contactsTasks.everyone": "Tout le monde",
            "contactsTasks.justMe": "Moi seulement",
            "contactsTasks.clearFilters": "Effacer les filtres",
            "contactsTasks.overdue": "En retard",
            "contactsTasks.thisWeek": "Cette semaine",
            "contactsTasks.nextWeek": "La semaine prochaine",
            "contactsTasks.later": "Plus tard",
            "contactsTasks.noDate": "Sans date",
            "contactsTasks.onToday": "aujourd'hui",
            "contactsTasks.onTomorrow": "demain",
            "contactsTasks.assign": "Assigner",
            "contactsTasks.directions": "Itinéraire",
            "contactsTasks.directionsFirst": "Itinéraire des {count} premières",
            "contactsTasks.showCount": "Afficher {count} de plus",
            "contactsTasks.showDone": "Afficher les tâches terminées",
            "contactsTasks.hideDone": "Masquer les tâches terminées",
            "contactsTasks.nothingDone": "Rien n'est encore terminé.",
            "contactsTasks.markedDone": "Tâche terminée.",
            "contactsTasks.emptyTitle": "Aucune tâche ouverte.",
            "contactsTasks.emptyBody": "Ajoutez-en une avec Nouvelle tâche, ou maintenez le doigt sur le texto d'un client et choisissez Créer une tâche.",
            "contactsTasks.emptyFiltered": "Aucune tâche ne correspond.",
            "contactsTasks.showAllTasks": "Afficher toutes les tâches",
            "contactsTasks.selectTasks": "Sélectionner des tâches",
            "contactsTasks.selectedCount": "Sélection : {count}",
            "contactsTasks.selectAll": "Tout sélectionner ({count})",
            "contactsTasks.selectRow": "Sélectionner {title}",
            "contactsTasks.bulkMore": "Plus",
            "contactsTasks.taskHeading": "Tâche",
            "contactsTasks.clearSearch": "Effacer la recherche",
            "contactsTasks.tabOpen": "Ouvertes",
            "contactsTasks.tabDone": "Terminées",
            "contactsTasks.assignee": "Responsable",
            "contactsTasks.unassigned": "Non assignée",
            "contactsTasks.unassign": "Désassigner",
            "contactsTasks.you": "Vous",
            "contactsTasks.youSuffix": " (vous)",
            "contactsTasks.teammate": "Coéquipier",
            "contactsTasks.searchTeammates": "Rechercher un coéquipier",
            "contactsTasks.noTeammatesMatch": "Aucun coéquipier ne correspond.",
            "contactsTasks.loadMore": "Charger plus",
            "contactsTasks.loading": "Chargement…",
            "contactsTasks.columnDone": "Terminé",
            "contactsTasks.markDone": "Marquer comme terminée",
            "contactsTasks.markNotDone": "Marquer comme non terminée",
            "contactsTasks.dueWhen": "Échéance {when}",
            "contactsTasks.today": "Aujourd'hui",
            "contactsTasks.tomorrow": "Demain",
            "contactsTasks.bulkFailed": "L'opération n'a pas abouti. Rien n'a été modifié.",
            "contactsTasks.bulkMarkedDoneOne": "{count} tâche terminée",
            "contactsTasks.bulkMarkedDoneMany": "{count} tâches terminées",
            "contactsTasks.bulkMarkedNotDoneOne": "{count} tâche marquée non terminée",
            "contactsTasks.bulkMarkedNotDoneMany": "{count} tâches marquées non terminées",
            "contactsTasks.bulkAssignedOne": "{count} tâche assignée",
            "contactsTasks.bulkAssignedMany": "{count} tâches assignées",
            "contactsTasks.bulkUnassignedOne": "{count} tâche désassignée",
            "contactsTasks.bulkUnassignedMany": "{count} tâches désassignées",
            "contactsTasks.bulkPrioritySetOne": "Priorité définie pour {count} tâche",
            "contactsTasks.bulkPrioritySetMany": "Priorité définie pour {count} tâches",
            "contactsTasks.bulkLabelAddedOne": "{count} tâche étiquetée",
            "contactsTasks.bulkLabelAddedMany": "{count} tâches étiquetées",
            "contactsTasks.bulkLabelRemovedOne": "Étiquette retirée de {count} tâche",
            "contactsTasks.bulkLabelRemovedMany": "Étiquette retirée de {count} tâches",
            "contactsTasks.bulkDeletedOne": "{count} tâche supprimée",
            "contactsTasks.bulkDeletedMany": "{count} tâches supprimées",

            // Jours de la semaine
            "contactsTasks.weekdayMon": "lun",
            "contactsTasks.weekdayTue": "mar",
            "contactsTasks.weekdayWed": "mer",
            "contactsTasks.weekdayThu": "jeu",
            "contactsTasks.weekdayFri": "ven",
            "contactsTasks.weekdaySat": "sam",
            "contactsTasks.weekdaySun": "dim",

            // Rendez-vous
            "contactsTasks.confirmed": "Confirmée",
            "contactsTasks.correctionText": "{name} recevra ce texto, sauf si vous l’arrêtez.",
            "contactsTasks.correctionTextAnonymous": "Le client recevra ce texto, sauf si vous l’arrêtez.",
            "contactsTasks.correctionEdit": "Modifier le texto",
            "contactsTasks.histCustomer": "{by} a changé le client",
            "contactsTasks.histDueDay": "{by} a changé la date d’échéance pour le {date}",
            "contactsTasks.correctionCancel": "Ne pas envoyer",
            "contactsTasks.removeCustomer": "Retirer le client",
            "contactsTasks.searchCustomers": "Rechercher des clients",
            "contactsTasks.repeatTextCustomer": "Envoyer un texto à {name} avant chaque visite",
            "contactsTasks.repeatTextEveryVisit": "Envoyer un texto au client avant chaque visite",

            // Le formulaire de nouvelle tâche et les lignes d'une tâche
            "contactsTasks.newTaskTitleLabel": "Que faut-il faire ?",
            "contactsTasks.newTaskTitlePlaceholder": "Réparer l'évier de Maria demain à 9h",
            "contactsTasks.newTaskTitleRequired": "Donnez un titre à la tâche.",
            "contactsTasks.newTaskCreate": "Créer la tâche",
            "contactsTasks.newTaskCreating": "Création…",
            "contactsTasks.newTaskCreated": "Tâche créée.",
            "contactsTasks.newTaskFailed": "Impossible de créer la tâche. Réessayez.",
            "contactsTasks.newTaskInThisConversation": "Liée à cette conversation",
            "contactsTasks.alreadyMade": "Déjà créé à partir d'ici :",
            "contactsTasks.alreadyATask": "C'est déjà une tâche.",
            "contactsTasks.bookTime": "Planifier une visite",
            "contactsTasks.addMore": "Plus",
            "contactsTasks.bookedWhen": "Planifiée : {when}",
            "contactsTasks.bookAgain": "Planifier de nouveau",
            "contactsTasks.dueDate": "Échéance",
            "contactsTasks.addDueDate": "Ajouter une échéance",
            "contactsTasks.dueTime": "Heure",
            "contactsTasks.dueDone": "Terminé",
            "contactsTasks.removeDate": "Retirer la date",
            "contactsTasks.assignSomeone": "Assigner quelqu'un",
            "contactsTasks.addCustomer": "Ajouter un client",
            "contactsTasks.noCustomerFound": "Aucun client trouvé.",
            "contactsTasks.addAddress": "Ajouter une adresse",
            "contactsTasks.addNotes": "Ajouter des notes",
            "contactsTasks.checklist": "Liste de contrôle",
            "contactsTasks.checklistAdd": "Ajouter un élément",
            "contactsTasks.checklistProgress": "{done} sur {total} de fait",
            "contactsTasks.checklistRemove": "Retirer {item}",
            "contactsTasks.checklistRemoved": "Élément retiré",
            "contactsTasks.addLabel": "Ajouter une étiquette",
            "contactsTasks.addOrCreateLabel": "Ajouter ou créer une étiquette",
            "contactsTasks.createLabelNamed": "Créer « {name} »",
            "contactsTasks.labelAddFailed": "Impossible d'ajouter cette étiquette. Réessayez.",
            "contactsTasks.remindCustomer": "Rappeler au client",
            "contactsTasks.notePlaceholder": "Ajouter une note",
            "contactsTasks.notePost": "Publier",
            "contactsTasks.deleted": "Tâche supprimée.",
            "contactsTasks.deleteSummaryNote": "une note",
            "contactsTasks.deleteSummaryNotes": "{count} notes",
            "contactsTasks.deleteSummaryFile": "un fichier",
            "contactsTasks.deleteSummaryFiles": "{count} fichiers",
            "contactsTasks.deleteSummaryAnd": "{first} et {second}",

            // Détail de la tâche
            "contactsTasks.taskGone": "Cette tâche n'existe pas ou a été supprimée.",
            "contactsTasks.taskActions": "Actions de la tâche",
            "contactsTasks.deleteTask": "Supprimer la tâche",
            "contactsTasks.deleteForbidden":
                "Seul un administrateur ou le propriétaire peut supprimer des tâches.",
            "contactsTasks.deleteTaskTitle": "Supprimer cette tâche ?",
            "contactsTasks.deleteTaskBody":
                "Cette tâche contient {summary}. La supprimer retire la tâche et son "
                + "activité pour tout le monde. Cette action est irréversible.",
            "contactsTasks.andJoiner": " et ",
            "contactsTasks.taskTitlePlaceholder": "Titre de la tâche",
            "contactsTasks.calendarHold": "Décision de calendrier requise",
            "contactsTasks.remindNoneQueued": "Aucun rappel n’est prévu.",
            "contactsTasks.remindQueued": "Prochain rappel prévu {when}.",
            "contactsTasks.remindSent": "Un rappel a été envoyé.",
            "contactsTasks.remindHeld": "Un rappel est en attente.",
            "contactsTasks.taskNoAccess":
                "Ses messages et ses notes sont masqués, car vous n'avez pas accès à son numéro.",
            "contactsTasks.aPhoto": "Une photo",
            "contactsTasks.callTalkTime": "Appel de {duration}",
            "contactsTasks.callVoicemailLeft": "Message vocal laissé",
            "contactsTasks.callUnknownCaller": "Appelant inconnu",
            "contactsTasks.files": "Photos et fichiers",
            "contactsTasks.addedPhoto": "A ajouté une photo",
            "contactsTasks.addedPhotos": "A ajouté {count} photos",
            "contactsTasks.addedFile": "A ajouté un fichier",
            "contactsTasks.addedFiles": "A ajouté {count} fichiers",
            "contactsTasks.activity": "Activité",
            "contactsTasks.photo": "Photo",
            "contactsTasks.couldntLoad": "Chargement impossible",
            "contactsTasks.attachFiles": "Joindre des fichiers",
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
            "contactsTasks.assignees": "Responsables",
            "contactsTasks.assigneesTitle": "Qui est sur cette tâche",
            "contactsTasks.assigneesBulkTitle": "Ajouter des personnes",
            "contactsTasks.assigneesBulkNote": "Ajoute ces personnes à chaque tâche sélectionnée. Personne n'est retiré.",
            "contactsTasks.assigneesApply": "Appliquer",
            "contactsTasks.assigneesCount": "{count} sur {max} sélectionnées",
            "contactsTasks.assigneesCap": "Une tâche peut compter jusqu'à {max} personnes. Retirez quelqu'un pour en ajouter une autre.",
            "contactsTasks.assigneesSummaryMore": "{names} et {count} autres",
            "contactsTasks.assignedTo": "Assignée à {names}",
            "contactsTasks.assignedToMore": "Assignée à {names} et {count} autres",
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
            "contactsTasks.commentEdited": "modifié",
            "contactsTasks.commentEdit": "Modifier",
            "contactsTasks.commentDelete": "Supprimer",
            "contactsTasks.commentSave": "Enregistrer",
            "contactsTasks.commentActions": "Actions du commentaire",
            "contactsTasks.removeNamed": "Retirer {name}",
            "contactsTasks.noteFileTooBig": "Les fichiers doivent faire 25 Mo ou moins.",

            // La visite dont provient une bande de photos (#294)
            "contactsTasks.photosFromCustomer": "Du client",
            "contactsTasks.photosFromCrew": "Ajoutées par l'équipe",

            // L'adresse du travail
            "contactsTasks.address": "Adresse",

            // Photos du travail (#294)
            "contactsTasks.jobPhotosSendTo": "Envoyer les photos à {name}",
            "contactsTasks.jobPhotosSendToCustomer": "Envoyer les photos au client",
            "contactsTasks.jobPhotosSending": "Envoi…",
            "contactsTasks.jobPhotosSent": "Photos envoyées.",
            "contactsTasks.jobPhotosShare": "Partager le lien",
            "contactsTasks.jobPhotosNotDelivered": "Les photos n'ont pas été remises.",
            "contactsTasks.jobPhotosTextedTo": "Envoyées à {name}",
            "contactsTasks.jobPhotosTexted": "Envoyées au client",
            "contactsTasks.jobPhotosTurnOff": "Arrêter le partage",
            "contactsTasks.jobPhotosMore": "Autres façons de partager",
            "contactsTasks.jobPhotosOff": "Le lien vers les photos ne s'ouvre plus.",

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
                "Aucun consentement enregistré. Texter ce client en premier "
                + "atteste qu'il l'a demandé.",
            "contactsTasks.consentTextedFirst":
                "Consentement : vous a texté en premier",
            "contactsTasks.consentCalledFirst":
                "Consentement : vous a appelé en premier",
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
            "contactsTasks.optOutTitle": "Désabonner ce client ?",
            "contactsTasks.optOutBody":
                "Tous les textos vers {number} sont bloqués jusqu'au réabonnement. "
                + "Utilisez ceci quand un client vous demande d'arrêter de lui texter.",
            "contactsTasks.customerErasureAction": "Effacer toutes ses données",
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
            "contactsTasks.theirLanguage": "Langue des textos automatiques",
            "contactsTasks.sameAsWorkspace": "Langue de l'espace de travail",
            "contactsTasks.sameAsWorkspaceNamed":
                "Langue de l'espace de travail ({language})",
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
                "Colonne {number}, sans en-tête",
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
                + "« DO NOT CALL » : chaque colonne doit donc avoir une réponse, "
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
                "{title} : ce que contient cette colonne",
            "contactsTasks.importPropertyAccessibility":
                "{title} : ce que signifie cet élément",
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
                ", aucun client n'a été ajouté ni modifié",
            "contactsTasks.contactsExported": "Clients exportés.",
            "contactsTasks.tasksExported": "Tâches exportées.",
            "contactsTasks.exportFailed": "L'exportation n'a pas abouti. Réessayez.",
            "contactsTasks.exportHistoryNote":
                "Ouvre vos textos, photos et appels avec ce client sur une page à imprimer ou à envoyer.",
            "contactsTasks.exportHistoryNoteOwnerTold":
                "Ouvre vos textos, photos et appels avec ce client sur une page à imprimer ou à envoyer. "
                + "Le propriétaire en est avisé par courriel.",
            "contactsTasks.exportAll": "Tous",
            "contactsTasks.exportDates": "Choisir les dates",
            "contactsTasks.exportHistoryConfirm": "Exporter",

            // Plusieurs clients à la fois
            "contactsTasks.selectContact": "Sélectionner",
            "contactsTasks.contactsSelected": "Sélection : {count}",
            "contactsTasks.selectAllContacts": "Tout sélectionner ({count})",
            "contactsTasks.contactsTaggedOne": "Étiquette {tag} ajoutée à 1 client.",
            "contactsTasks.contactsTaggedMany": "Étiquette {tag} ajoutée à {count} clients.",
            "contactsTasks.contactsUntaggedOne": "Étiquette {tag} retirée de 1 client.",
            "contactsTasks.contactsUntaggedMany": "Étiquette {tag} retirée de {count} clients.",
            "contactsTasks.deleteContactsTitle": "Supprimer {count} clients ?",
            "contactsTasks.deleteContactsBody":
                "Ils disparaissent de votre liste de clients. Les conversations et les "
                    + "textos restent, et un client revient automatiquement s'il vous texte "
                    + "de nouveau.",
            "contactsTasks.contactsDeletedMany": "{count} clients déplacés dans la corbeille",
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
                + "demeure en vigueur. Votre déclaration de consentement n'a pas été "
                + "enregistrée pour eux.",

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
                "Tout des deux (textos, tâches, photos, notes) se retrouve sous la "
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
            "contactsTasks.seeAllFiles": "Voir les photos et fichiers",
            "contactsTasks.noFilesYetDetail": "Les photos et fichiers de leurs textos, notes et tâches s’affichent ici.",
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
            "contactsTasks.offlineRetry": "Hors ligne. Touchez pour réessayer.",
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
            "contactsTasks.timerOnHold": "{timer}, {count} en attente",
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
                "Seul le propriétaire du compte peut relier Stripe. Cela exige ses "
                + "renseignements d'entreprise et son compte bancaire.",
            "payments.whereMoneyGoes": "Où va l'argent",
            "payments.payouts": "Versements",
            "payments.payoutsOn": "Activés. L'argent se rend à votre banque",
            "payments.payoutsOff": "Stripe n'a pas encore activé les versements",
            "payments.chargedIn": "Facturé en",
            "payments.stripeDashboardNote":
                "Les remboursements, les reçus et l'historique des versements se "
                + "trouvent tous dans votre tableau de bord Stripe. Nous ne gardons "
                + "jamais votre argent et nous ne prenons rien de plus que ce que vous "
                + "facturez. Les frais de carte de Stripe sont la seule retenue.",
            "payments.deposit": "Acompte",
            "payments.previewLabel": "Ce que le client reçoit",
            "payments.sending": "Envoi…",
            "payments.yourBusiness": "Votre entreprise",

            // Priority and labels (#693)
            "contactsTasks.priority": "Priorité",
            "contactsTasks.priorityNone": "Aucune",
            "contactsTasks.priorityLow": "Basse",
            "contactsTasks.priorityNormal": "Normale",
            "contactsTasks.priorityHigh": "Élevée",
            "contactsTasks.priorityUrgent": "Urgente",
            "contactsTasks.labels": "Étiquettes",
            "contactsTasks.label": "Étiquette",
            "contactsTasks.labelRemove": "Retirer l'étiquette {name}",
            "contactsTasks.bulkSetPriority": "Définir la priorité",

            // Repeat (#693)
            "contactsTasks.repeat": "Répéter",
            "contactsTasks.repeatingTask": "Tâche récurrente",
            "contactsTasks.everyDay": "Chaque jour",
            "contactsTasks.everyWeek": "Chaque semaine",
            "contactsTasks.everyTwoWeeks": "Toutes les 2 semaines",
            "contactsTasks.everyMonth": "Chaque mois",
            "contactsTasks.everyYear": "Chaque année",
            "contactsTasks.repeatCustom": "Personnaliser…",
            "contactsTasks.repeatDays": "Jours",
            "contactsTasks.repeatOnDay": "Le {date}",
            "contactsTasks.repeatOnNth": "Le {nth} {day}",
            "contactsTasks.repeatPausedTag": "En pause",
            "contactsTasks.repeatStop": "Arrêter la récurrence",
            "contactsTasks.repeatPause": "Mettre en pause",
            "contactsTasks.repeatKindSchedule": "Selon un horaire",
            "contactsTasks.repeatKindAfterDone": "Après sa fin",
            "contactsTasks.repeatEveryLabel": "Chaque",
            "contactsTasks.repeatUnitDays": "Jours",
            "contactsTasks.repeatUnitWeeks": "Semaines",
            "contactsTasks.repeatUnitMonths": "Mois",
            "contactsTasks.repeatUnitYears": "Années",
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

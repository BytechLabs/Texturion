import Foundation

/// #228 — the conversation: its timeline, its composer, and the files that ride
/// on both (`Features/Thread`, `Features/Compose`, `Features/Attachments`).
///
/// The busiest surface in the product, so it is also the one where a half-English
/// screen is most obvious: a crew member reads this all day and reads the
/// settings index twice a year.
///
/// ## It is the Android catalogue's twin, on purpose
///
/// Every key here that Android's `ThreadStrings.kt` already has keeps that key's
/// NAME and its exact English and French. A crew that switches devices must not
/// meet a different product, and two catalogues that agree about the sentence
/// but disagree about the key are two catalogues that drift the next time one of
/// them is edited.
///
/// The keys Android does not have are the ones iOS says something Android does
/// not — a permission path that reads `Settings › Loonext` rather than
/// `Paramètres › Applis`, a wrap-up status line written for a press-and-hold
/// mic, the make-a-task placeholders. Those are named by MEANING in the same
/// `thread.camelCase` shape, so a later Android change can adopt them.
///
/// ## The register
///
/// `CommonStrings`': Quebec French, VOUVOIEMENT, accents spelled normally, a
/// normal space before `:`. Product names (Loonext, Lou, Stripe, Telnyx) and the
/// carrier keywords (STOP / START / HELP / URGENT) are never translated — a
/// carrier matches on the keyword, and a customer told to text "ARRÊT" will not
/// be unsubscribed by anybody.
///
/// The shared vocabulary, so the phone and the laptop agree word for word:
/// texto · conversation · client · équipe · espace de travail · numéro · tâche ·
/// rappel · soumission · acompte · forfait · facturation · paramètres ·
/// boîte de réception.
enum ThreadStrings {
    static let section = AppStrings.Section(
        name: "ThreadStrings",
        en: [
            // #287 — the quote strip. Lifted verbatim from web's catalogue
            // so the three clients say one thing; pinned by
            // quote-copy-parity.test.ts.
            "quotes.statusDraft":
                "Not sent",
            "quotes.statusSent":
                "Not opened yet",
            "quotes.statusViewed":
                "Opened, no answer",
            "quotes.statusAccepted":
                "Said yes",
            "quotes.statusDeclined":
                "Said no",
            "quotes.statusWithdrawn": "Withdrawn",
            "quotes.withdraw": "Withdraw",
            "quotes.withdrawTitle": "Withdraw this quote?",
            "quotes.withdrawDetail": "The customer will no longer be able to accept it.",
            "quotes.undoAcceptance": "Undo their yes",
            "quotes.undoAcceptanceDetail": "The quote goes back to how it was.",
            "quotes.markAccepted": "They said yes",
            "quotes.nameSaidYes": "{name} said yes",
            "quotes.markDeclined": "They said no",
            "quotes.declineReason": "Why they said no",
            "quotes.declineCrewDetail": "The customer will no longer be able to accept this quote.",
            "quotes.deleteDraft": "Delete quote",
            "quotes.deleteDraftDetail": "This removes the unsent quote from the conversation.",
            "quotes.statusExpired":
                "Expired",
            "quotes.outstandingTitle":
                "Quotes to follow up",
            "quotes.showAll": "Show all {count}",
            "quotes.remind": "Send a reminder",
            "quotes.reminded": "Reminded",
            "quotes.reminderLost": "Reminder not delivered",
            "quotes.remindChoice": "Remind them after {first} and {last} days",
            "quotes.reminderOn": "reminder {day}",
            "quotes.stopReminders": "Stop reminders",
            "quotes.remindersStopped": "Reminders stopped",
            "quotes.opened": "Opened",
            "quotes.change": "Change",
            "quotes.quoteAgain": "Quote again",
            "quotes.replaces": "Sending this withdraws the quote they have now.",
            "quotes.bookWork": "Book the work",
            "quotes.lineFor": "Quote for {amount}",
            "quotes.booked": "Booked",
            "quotes.settledAt": "{amount}, nothing left to bill",
            "quotes.sendQuote": "Send quote",
            "quotes.askForPayment": "Ask for payment",
            "quotes.toBill": "{amount} to bill",
            "quotes.unbilled": "To bill",
            "quotes.waiting": "Waiting",
            "quotes.settle": "Nothing left to bill",
            "quotes.unsettle": "Still to bill",
            "quotes.newQuote":
                "New quote",
            "quotes.quoteFor": "Quote for {name}",
            "quotes.sendFor":
                "Send for {amount}",
            "quotes.addPrice": "Add another price",
            "quotes.priceName": "Option",
            "quotes.priceNameOf": "Name of price {number}",
            "quotes.priceAmountOf": "Amount of price {number}",
            "quotes.removePrice": "Remove price {number}",
            "quotes.needPriceNames": "Give each price a name. The customer picks between them.",
            "quotes.priceRange": "{low} to {high}",
            "quotes.leadSaidNoToPrices": "Said no to every price",
            "quotes.whichPrice": "Which price did they say yes to?",
            "quotes.sending":
                "Sending…",
            "quotes.saveDraft":
                "Save draft",
            "quotes.saving":
                "Saving…",
            "quotes.amountLabel":
                "Amount",
            "quotes.descriptionLabel":
                "The work",
            "quotes.expiresInDays":
                "The price holds for {days} days.",
            "quotes.pricesExpireInDays":
                "The prices hold for {days} days.",
            "quotes.needAmount":
                "Put a number in, and make it more than zero.",
            "quotes.needDescription":
                "Say what the work is. The customer sees this.",
            // --- The thread itself ---------------------------------------
            "thread.notFound": "This conversation doesn't exist or was removed.",
            "thread.backToInbox": "Back to inbox",
            "thread.noMessages": "No messages yet.",
            "thread.messageGone": "That message is no longer here.",
            "thread.jumpToLatest": "Jump to latest",
            "thread.newMessagePill": "New message",
            "thread.callContact": "Call {name}",
            "thread.optedOut": "Opted out",
            "thread.conversationFallback": "Conversation",
            "thread.photo": "Photo",
            "thread.openPhoto": "Open photo",
            "thread.videoAttachment": "Video",
            "thread.playNamed": "Play {name}",
            "thread.drawOnPhoto": "Draw on the photo",
            "thread.fileAttachment": "File",
            "thread.zoomIn": "Zoom in",
            "thread.zoomOut": "Zoom out",
            "thread.resetZoom": "Reset zoom",
            "thread.saveAttachment": "Save",
            "thread.savingAttachment": "Saving…",
            "thread.mediaSaveFailed": "Couldn't save. Retry",
            "thread.mediaRetry": "Didn't load. Retry",
            "thread.teammate": "Teammate",
            "thread.youSuffix": " (you)",
            // The iOS permission path, not Android's. One key, two true
            // sentences: a member sent to "Settings › Apps › Loonext" on an
            // iPhone is being sent somewhere that does not exist.
            "thread.micNeededForCalls":
                "Loonext needs the microphone to place calls. "
                + "Allow it in Settings › Loonext.",

            // --- Status ---------------------------------------------------
            "thread.statusNew": "New",
            "thread.statusOpen": "Open",
            "thread.statusWaiting": "Waiting on them",
            "thread.statusClosed": "Closed",

            // --- Day dividers ---------------------------------------------
            "thread.dayToday": "Today",
            "thread.dayYesterday": "Yesterday",

            // --- Queued sends (#234) --------------------------------------
            "thread.deleteQueuedTitle": "Delete this message?",
            "thread.deleteQueuedBody":
                "It hasn't been sent, and deleting it here is the only copy gone.",
            "thread.keepIt": "Keep it",
            "thread.queuedOffline": "Queued. Reopen Loonext when you're back online if you close the app.",
            "thread.outboxQueued": "Queued",
            "thread.outboxNotSent": "Not sent",
            "thread.outboxNoticeBody": "Open the conversation to review your message.",
            // D226: notes and ticks made with no signal.
            "thread.noteWaiting": "Waiting for a signal",
            // D351: a first text or a new task made with no signal.
            "thread.deleteTextTitle": "Delete this text?",
            "thread.keptText": "Saved on this phone. It sends when there’s a signal.",
            "thread.keptLaterText": "Saved on this phone. It’s scheduled when there’s a signal.",
            "thread.keptTask": "Saved on this phone. It’s added when there’s a signal.",
            "thread.deleteKeptTextBody": "It hasn’t been sent.",
            "thread.deleteKeptTaskTitle": "Delete this task?",
            "thread.deleteKeptTaskBody": "It hasn’t been added yet.",
            "thread.taskNotAdded": "Not added",
            "thread.outboxFirstTextNoticeBody": "Open your inbox to see why.",
            "thread.outboxTaskNotAdded": "Your new task wasn’t added",
            "thread.outboxTaskNoticeBody": "Open your tasks to see why.",
            "thread.noteCannotKeep": "Couldn’t keep this note on your phone. Try again.",
            "thread.deleteNoteTitle": "Delete this note?",
            "thread.deleteNoteBody": "What isn’t saved yet is only on this phone.",
            "thread.outboxNoteNotSaved": "Your note didn’t save",
            "thread.outboxNoteNoticeBody": "Open it to see why.",
            "thread.outboxTickNotSaved": "A task you changed didn’t save",
            "thread.outboxTickNoticeBody": "Open it to see where it stands.",
            "thread.oneAttachment": "1 attachment",
            "thread.manyAttachments": "{count} attachments",
            "thread.sending": "Sending…",
            "thread.sent": "Sent",
            "thread.delivered": "Delivered",
            "thread.sendNow": "Send now",
            "thread.sendAgain": "Send again",
            "thread.finishCurrentDraft": "Finish or clear your current draft first.",
            "thread.onePhoto": "1 photo",
            "thread.manyPhotos": "{count} photos",

            // --- Tags ------------------------------------------------------
            "thread.tags": "Tags",
            "thread.addTag": "Add tag",
            "thread.manageTags": "Manage tags",
            "thread.removeTag": "Remove tag {name}",
            "thread.addTagNamed": "Add tag {name}",
            "thread.addOrCreateTag": "Add or create a tag",
            "thread.findTag": "Find a tag",
            "thread.findInThread": "Find in conversation",
            "thread.findSearching": "Searching…",
            "thread.findError": "Search failed",
            "thread.findMatches": "{count} matches",
            "thread.findPosition": "{position} of {count}",
            "thread.findPrevious": "Previous match",
            "thread.findNext": "Next match",
            "thread.findClose": "Close search",
            "thread.create": "Create",
            "thread.add": "Add",
            "thread.didYouMean": "Did you mean “{name}”?",
            "thread.tagsLocked":
                "No tag by that name. Ask an admin to add it. This workspace keeps "
                + "a set list.",
            "thread.noTagsCreate": "No tags yet. Create the first one above.",
            "thread.noTagsAdmin": "No tags yet. An admin adds the first one.",

            // --- Opt-out (#407) ---------------------------------------------
            "thread.optOutTitle": "Stop texts to this number?",
            "thread.optOutBody":
                "This blocks future texts to this number and records the opt-out in the conversation.",
            "thread.optOut": "Stop texting",
            "thread.blockTitle": "Block this number?",
            "thread.blockBody":
                "Future texts and calls from this number go straight to spam. "
                + "You can still text them.",
            "thread.blockConfirm": "Block",
            "thread.numberBlocked": "Number blocked",
            "thread.numberUnblocked": "Number unblocked",
            "thread.blockedBadge": "Blocked",
            "thread.mute1h": "For 1 hour",
            "thread.mute8h": "For 8 hours",
            "thread.mute1w": "For 1 week",
            "thread.muteForever": "Until I unmute",
            "thread.mutedBadge": "Muted",
            "thread.following": "Following",
            "thread.notUrgentToast": "Not urgent any more",
            "thread.mutedToast": "Muted. @mentions and assignments still reach you.",
            "thread.unmutedToast": "Notifications back on for this conversation",
            "thread.follow": "Follow conversation",
            "thread.followedToast": "Following. You will hear about every new message.",
            "thread.unfollowedToast": "No longer following",
            "thread.revokeTitle": "Remove the opt-out?",
            "thread.revokeBody":
                "You'll be able to text this customer again. Only do this if they "
                + "asked to hear from you.",
            "thread.removeOptOut": "Remove opt-out",
            "thread.carrierStopNote":
                "This customer texted STOP. Only they can undo it, by texting START "
                + "to your number.",

            // --- Assignment --------------------------------------------------
            "thread.assignTo": "Assign to",
            "thread.assignedTo": "Assigned to {name}",
            "thread.unassigned": "Unassigned",

            // --- Spam (#250) --------------------------------------------------
            "thread.spam": "Spam",
            "thread.spamTitle": "This looks like spam",
            "thread.notSpam": "Not spam",
            "thread.spamBody":
                "We didn't send a notification for it. Nothing is hidden, and you "
                + "can reply as normal.",

            // --- Snooze (#293) -------------------------------------------------
            "thread.cancelReminder": "Cancel the reminder",
            "thread.pickADate": "Pick a date…",
            "thread.remindMe": "Remind me",
            "thread.whyOptional": "Why? (optional)",
            "thread.returnDateTime": "Return date and time",
            "thread.laterDescription": "It leaves your inbox until then, or until they write back.",

            // --- Pinned ----------------------------------------------------------
            "thread.pinnedCount": "Pinned ({count})",
            "thread.pinnedJump": "Jump to pinned message",
            "thread.collapsePinned": "Collapse pinned",

            // --- Timeline visibility ------------------------------------------

            // --- Message bubbles + long-press actions ---------------------------
            "thread.messageAuthorPrefix": "{name}:",
            // #725: what stands where a teammate's name would on an automated text.
            "thread.sentAutomatically": "Sent automatically",
            "thread.sentAutomaticallyBy": "Sent automatically: {automation}",
            "thread.automationAwayReply": "Away reply",
            "thread.automationHelpReply": "Help reply",
            "thread.automationOffRamp": "Moved-number reply",
            "thread.automationEmergencyAck": "Urgent reply",
            "thread.automationMissedCallText": "Missed-call text",
            "thread.automationJobRating": "Rating request",
            "thread.automationReminder": "Appointment",
            "thread.automationFrontDesk": "New customer questions",
            "thread.automationQuoteReminder": "Quote reminder",
            "thread.openTask": "Open task",
            "thread.photoUnavailable": "Photo unavailable. Tap to retry.",
            "thread.copyText": "Copy text",
            "thread.done": "Done",
            "thread.makeTask": "Make a task",

            // --- Make a task (#214) -----------------------------------------------
            "thread.newTask": "New task",
            "thread.taskTitleFallback": "Follow up",
            "thread.pickATime": "Pick a time…",
            "thread.sendLaterYours": "{time} for you",

            // --- Contact panel (#165 / #301) ---------------------------------------
            "thread.openContact": "Open contact",
            "thread.sectionPreferences": "Preferences",
            "thread.numberCopied": "Number copied",
            "thread.sectionConsent": "Consent",
            "thread.sectionLeadSource": "Where they came from",
            "thread.sectionOtherConversations": "Other conversations",
            "thread.fieldName": "Name",
            "thread.addName": "Add a name",
            "thread.fieldAddress": "Address",
            "thread.addAddress": "Add an address",
            "thread.fieldNotes": "Notes",
            "thread.notesPlaceholder":
                "Gate code, dog's name, preferred arrival window…",
            "thread.saveFailed": "Couldn't save. Check your connection.",
            "thread.leadFromLine": "{name}, the number they called",
            "thread.leadSaidSo": "{name}, somebody said so",
            "thread.leadAsk": "Not asked yet. Ask them how they heard about you.",
            "thread.addLeadSource": "Add a source",
            "thread.dontKnow": "Don't know",
            "thread.priorLoadFailed": "Couldn't load prior conversations.",

            // --- The catch-up card (#247) --------------------------------------------
            "thread.summaryReading": "Reading the conversation…",
            "thread.summaryReady": "Lou's catch-up",
            "thread.summaryOffer": "Catch me up",
            "thread.notNow": "Not now",
            "thread.summaryOfferAria": "Catch me up on this conversation",
            "thread.summaryOfferHint":
                "Lou reads the conversation and shows what they asked, what you said, and "
                + "what's still open.",
            "thread.summaryHide": "Hide",
            "thread.summaryLineHint": "Opens the message this came from.",

            // --- Scheduled strip (#233) ------------------------------------------
            "thread.scheduledWaiting": "Waiting",
            "thread.scheduledGoesOut": "Goes out {when}",
            "thread.scheduledGoingOut": "Going out now",
            "thread.scheduledMarkTold": "Mark as told",
            "thread.scheduledDontSend": "Don't send",

            // --- Photos & files (#165 / #317) --------------------------------------
            "thread.photosAndFiles": "Photos and files",
            "thread.galleryView": "View",
            "thread.galleryImages": "Photos",
            "thread.galleryFiles": "Files",
            "thread.noPhotosLoaded": "No photos loaded yet.",
            "thread.noPhotosYet": "No photos yet",
            "thread.noFilesLoaded": "No files loaded yet.",
            "thread.noFilesYet": "No files yet",
            "thread.loadMore": "Load more",
            "thread.loadAnyway": "Load",
            "thread.fileCantOpen": "This file can't be opened.",
            "thread.reportThisFile": "Report this file",
            "thread.fileActions": "Actions for {name}",
            "thread.addingFiles": "Adding files…",
            "thread.deleteFile": "Delete file",
            "thread.deleteFileTitle": "Delete this file?",
            "thread.deleteFileNamedBody": "\"{name}\" goes to the Trash. An owner or admin can restore it for 30 days.",
            "thread.deleteFileBody": "It goes to the Trash. An owner or admin can restore it for 30 days.",
            "thread.reportFileTitle": "Report this file?",
            "thread.reportFileBody":
                "Nobody on your team will be able to open {name} until an owner or "
                + "admin releases it. Nothing is deleted.",
            "thread.reportFile": "Report file",
            "thread.reportFileFailed": "Couldn't report that file. Try again.",
            "thread.fileOnHold": "On hold",
            "thread.fileOnHoldTitle": "This file is on hold",
            "thread.fileOnHoldReason": "Someone on your team reported it, so nobody can open it.",
            "thread.fileOnHoldWho": "An owner or admin can release it.",
            "thread.releaseFile": "Release file",
            "thread.playAudio": "Play audio message",
            "thread.pauseAudio": "Pause audio message",
            "thread.openAttachment": "Open {kind}",

            // --- The composer -------------------------------------------------------
            "thread.textPlaceholder": "Text message",
            "thread.notePlaceholder": "Note",
            "thread.addToMessage": "Add to message",
            "thread.attachPhoto": "Attach a photo",
            "thread.attachFile": "Attach a file",
            "thread.attachFilesToNote": "Attach files to this note",
            "thread.takePhoto": "Take photo",
            "thread.takePhotoOrVideo": "Take photo or video",
            "thread.videoPreparing": "Preparing video…",
            "thread.videoReadFailed": "Couldn't read that video. Try attaching it again.",
            "thread.videoTooLong": "That video is too long. Keep it to about a minute.",
            "thread.photoLibrary": "Photo library",
            "thread.photosAndVideos": "Photos and videos",
            "thread.shareToThread": "Share to a conversation",
            "thread.noShareThreads": "No conversations you can text match this search.",
            "thread.savedReply": "Saved reply",
            "thread.sendLater": "Send later",
            "thread.send": "Send",
            "thread.sendMessage": "Send message",
            "thread.saveNote": "Save note",
            "thread.removeAttachment": "Remove attachment",
            "thread.removeNamed": "Remove {name}",
            "thread.attachLimitPhotos":
                "You can attach up to {max} photos per text.",
            "thread.attachLimitText": "You can attach up to {max} files per text.",
            "thread.attachLimitNote": "Notes can carry up to 10 files.",
            "thread.photoReadFailed":
                "Couldn't read that photo. Try attaching it again.",
            "thread.sendsAs": "Sends as: ",
            "thread.callThemInstead": "Call them instead",
            "thread.updatePayment": "Update payment",
            "thread.openBilling": "Open billing",
            "thread.addUsTexting": "Add US texting",
            "thread.raiseCap": "Raise the cap",
            "thread.reportThis": "Report this",

            // --- The send boundary (#408) -------------------------------------------
            "thread.collisionTitle": "Somebody already answered",
            "thread.collisionAsk": " Send yours as well?",
            "thread.sendAnyway": "Send anyway",
            "thread.letMeLook": "Let me look",

            // --- Lou in the composer -------------------------------------------------
            "thread.draftWithLou": "Draft with Lou",
            "thread.finishWithLou": "Finish with Lou",
            "thread.drafting": "Drafting…",
            "thread.lousDrafts": "Lou's drafts",
            "thread.dismiss": "Dismiss",
            "thread.louNeedsBusiness":
                "Lou doesn't know what you do yet. Tell it, and drafts get specific.",

            // --- The dictated wrap-up (#507) -------------------------------------------
            //
            // iOS holds the mic down rather than latching it, so the running
            // commentary is this platform's own sentence rather than Android's.
            "thread.holdToDictateWrapUp": "Hold to dictate a wrap-up",
            "thread.wrapUpHint":
                "Say what was agreed after the call. Lou writes your words down for "
                + "you to check before you post the note.",
            "thread.wrapUpTranscribing": "Writing down what you said…",
            "thread.wrapUpGoAhead": "Go ahead. Let go when you're done",
            "thread.wrapUpGoAheadLeft": "Go ahead, {seconds}s left",
            "thread.wrapUpTooShort":
                "Hold the mic while you talk. That was too short to write down.",

            // --- Mentions ---------------------------------------------------------------
            "thread.mentionTeammate": "Mention a teammate",
            "thread.noMentionable": "No teammates can see this conversation.",

            // --- Presence -------------------------------------------------------------------
            "thread.presenceUnnamed": "A teammate",
            "thread.presenceViewingOne": "{name} is also here",
            "thread.presenceViewingTwo": "{first} and {second} are also here",
            "thread.presenceViewingMany": "{count} teammates are also here",
            "thread.presenceReplyingOne": "{name} is replying…",
            "thread.presenceReplyingTwo": "{first} and {second} are replying…",
            "thread.presenceReplyingMany": "{count} people are replying…",

            // --- Saved replies (#274 / #475) ---------------------------------------------
            "thread.savedReplies": "Saved replies",
            "thread.noTemplates": "No saved replies yet. Add them in Settings.",
            "thread.nothingMatches": "Nothing matches.",
            "thread.searchTemplates": "Search saved replies…",

            // --- Send later (#233 / #539) --------------------------------------------------
            "thread.sendAt": "Send at",
            "thread.schedule": "Schedule",
            "thread.whichClock": "Which clock",
            "thread.workspaceTime": "Your workspace's time",
            "thread.quietHoursTitle": "That lands late where they are",
            "thread.scheduleAnyway": "Schedule it anyway",
            "thread.pickAnotherTime": "Pick another time",

            // --- Marking up a photo (#294) -------------------------------------------------
            "thread.markupTitle": "Point at something",
            "thread.workPhaseAria": "What these photos show",

            // --- Starting a conversation (#183) ---------------------------------------------
            "thread.newTextTitle": "New text",
            "thread.numberNotReady": "Your number isn't ready yet.",
            "thread.numberNotReadyBody": "You can start a conversation once it's active.",
            "thread.toLabel": "To",
            "thread.messageLabel": "Message",
            "thread.recipientPlaceholder": "Name or phone number",
            "thread.clearRecipient": "Clear recipient",
            "thread.noContactMatch":
                "No match in contacts. This starts a new conversation.",
            "thread.willText": "Will text {number}",
            "thread.fromNumber": "From: {number}",
            "thread.fromNumberLabel": "Send from",
            "thread.sendText": "Send text",
            "thread.lateThereTitle": "It's late where they are",
            "thread.lateThereBody": "It's {time} at this number. Send anyway?",
            "thread.lateThereUnknown": "between 8pm and 8am",
            "thread.wait": "Wait",
            "thread.theirTimeAskFirst":
                "It's {time} for this customer. We'll ask before sending.",
            "thread.theirTime": "It's {time} for them.",

            // ── #228 pass 2: the composer, the timeline's system lines,
            //    the catch-up and the wrap-up ─────────────────────────────
            "thread.copied": "Copied.",
            "thread.more": "More",
            "thread.mutedUntil": "Muted until {when}",
            "thread.markDone": "Mark done",
            "thread.markNotDone": "Mark not done",
            "thread.makeAnotherTask": "Make another task",
            "thread.noteFrom": "Note from {name}",
            "thread.noteOwn": "Note",
            "thread.task": "Task",
            "thread.openTaskAria": "Open the task: {title}",
            "thread.leadPaid": "{amount} paid",
            "thread.leadDisputed": "Disputed {amount}",
            "thread.leadSaidYes": "Said yes to {amount}",
            "thread.leadToBill": "Done, {amount} to bill",
            "thread.leadSaidNo": "Said no to {amount}",
            "thread.leadWithdrawn": "Quote for {amount}, withdrawn",
            "thread.leadExpired": "Quote for {amount}, expired",
            "thread.leadNotSent": "Quote for {amount}, not\u{00A0}sent",
            "thread.leadQuoteFailed": "Quote for {amount}, not\u{00A0}delivered",
            "thread.leadRequestFailed": "Request for {amount}, not\u{00A0}delivered",
            "thread.leadNoAnswer": "Quote for {amount}, no answer yet",
            "thread.leadQuoteReminderFailed": "Quote for {amount}, reminder not\u{00A0}delivered",
            "thread.leadOwedReminderFailed": "{amount} owed, reminder not\u{00A0}delivered",
            "thread.leadOwedDay": "{amount} owed for 1 day",
            "thread.leadOwedDays": "{amount} owed for {days} days",
            "thread.leadAndMore": "{what}, and {count} more",
            "thread.leadOnTheWay": "{name} arrives about\u{00A0}{time}",
            "thread.leadYouOnTheWay": "You arrive about\u{00A0}{time}",
            "thread.leadWasBooked": "Was booked {when}",
            "thread.leadWasDue": "Was due {when}",
            "thread.openWorkAria": "{line}. Open money, tasks and notes",
            "thread.workMoney": "Money",
            "thread.workTasks": "Tasks",
            "thread.workNotes": "Notes",
            "thread.showDone": "Show {count} done",
            "thread.hideDone": "Hide done",
            "thread.addMoneyAria": "Send a quote or ask for a payment",
            "thread.whatHappened": "What happened",
            "thread.nothingHappened": "Nothing yet.",
            "thread.customerDetails": "Customer details",
            "thread.inTheirDetails": "In their details",
            "thread.openCustomer": "Open their money, tasks and notes",
            "thread.assignedToYou": "Assigned to you",
            "thread.you": "you",
            "thread.doneExcerptAttachment": "an attachment",
            "thread.doneExcerptMessage": "a message",
            "thread.doneMarkedDone": "{by} marked {excerpt} done",
            "thread.doneMarkedNotDone": "{by} marked {excerpt} not done",
            "thread.pinnedOnTop": "Pinned to the top",
            "thread.pinnedInInbox": "Pinned in the inbox",
            "thread.noteHeading": "Note, only your crew sees it",
            "thread.noteForTheCrew": "Note for the crew",
            "thread.noteHeadingAlone": "Note, the customer doesn't see it",
            "thread.noteToYourself": "Note to yourself",
            "thread.sentTheirTime": "{time} their time",
            "thread.alsoSentTo": "Also sent to {names}",
            "thread.onlyCustomerGetsReply": "Only {name} gets your reply.",
            "thread.othersFolded": "{count} others",
            "thread.backToTexting": "Back to texting",
            "thread.bannerOptedOut": "This customer is marked opted out.",
            "thread.callWithLoonext": "Call with Loonext",
            "thread.textPhoneNumber": "Text",
            "thread.selectMessageText": "Select text",
            "thread.undo": "Undo",
            "trash.viewTrash": "View Trash",
            // #691 — deleting records. Everything here goes to the Trash and
            // can be restored, so the toast carries an Undo; the confirmations
            // are for the two cases a toast is not enough.
            "thread.deleteMessage": "Delete message",
            "thread.deleteNote": "Delete note",
            "thread.deleteConversation": "Delete conversation",
            "thread.deleteCall": "Delete call",
            "thread.deleteVoicemail": "Delete voicemail",
            "thread.deleteSentTitle": "Delete this text?",
            "thread.deleteSentBody":
                "This removes it from Loonext only. The customer still has the text, "
                + "and it can't be unsent. You can restore it from the Trash for 30 days.",
            "thread.deleteConversationTitle": "Delete the conversation with {name}?",
            "thread.deleteConversationBody":
                "Its messages, notes, calls and tasks leave your inbox. Scheduled texts and reminders stop. "
                + "You can restore it from the Trash for 30 days. Opt-outs are kept, and texts the customer "
                + "already received stay with them.",
            "thread.messageDeleted": "Message deleted",
            "thread.noteDeleted": "Note deleted",
            "thread.sentMessageDeleted": "Removed from Loonext. The customer still has it.",
            "thread.callDeleted": "Call deleted",
            "thread.voicemailDeleted": "Voicemail deleted",
            "thread.conversationDeleted": "Conversation deleted",
            "thread.conversationDeletedBody": "It stays in the Trash for 30 days.",
            "thread.messageRestored": "Message restored",
            "thread.callRestored": "Call restored",
            "thread.voicemailRestored": "Voicemail restored",
            "thread.conversationRestored": "Conversation restored",
            "thread.restoreBlocked":
                "Restore the conversation first. It's still in the Trash.",
            "thread.thatFile": "That file",
            "thread.imageCantBeSent": "That image can't be sent. Try a different photo.",
            "thread.mmsUnsupportedFile":
                "{name} isn't something a text can carry. Try a photo, video, audio "
                + "clip, contact card, or PDF.",
            "thread.mmsFileEmpty": "{name} is empty.",
            "thread.mmsFileTooBig": "{name} is over 1 MB, the most a text can carry. Attach a smaller file.",
            "thread.fileReadFailedPick":
                "Couldn't read that file. Try picking it again.",
            "thread.fileSizeReadFailed":
                "Couldn't read that file's size. Try picking it again.",
            "thread.fileTypeBlocked":
                "That file type isn't allowed. Photos, videos, PDFs, and documents only.",
            "thread.fileSizeLimit": "Files can be up to 25 MB each.",
            "thread.mergeFirstName": "First name",
            "thread.mergeAddress": "Address",
            "thread.mergeJobDay": "Day",
            "thread.mergeJobTime": "Time",
            "thread.mergeMyName": "My name",
            "thread.mergeBusinessName": "Business",
            "thread.mergeOurNumber": "Our number",
            "thread.serverOnlyTokensNote": "The day and time fill in when you send.",
            "thread.countsAsOne": "Counts as 1 message",
            "thread.countsAsMany": "Counts as {count} messages",
            "thread.scheduledEditText": "Edit text",
            "thread.scheduledChangeTime": "Change time",
            "thread.scheduledUpdateFailed": "That scheduled text could not be updated. Try again.",
            "thread.scheduledRestoreFailed": "That scheduled text can no longer be restored.",
            "thread.optOutHintConfirm": "Mark opted out",
            "thread.optOutHintDismiss": "Dismiss request",
            "thread.optOutHintFailed": "Could not resolve the opt-out request. Try again.",
            "thread.quietHoursAround": "That is around {hour} for this customer.",
            "thread.pickerThats": "That's {time} {clock}",
            "thread.senderClockOwn": "This is your own time. {reassurance}",
            "thread.senderClockApart":
                "This is your own time, and they are {delta}. {reassurance}",
            "thread.clockSame": "on the same clock",
            "thread.clockAnHourAhead": "an hour ahead of you",
            "thread.clockAnHourBehind": "an hour behind you",
            "thread.clockHoursAhead": "{count} hours ahead of you",
            "thread.clockHoursBehind": "{count} hours behind you",
            "thread.theirTimeSet": "It's about {time} where they are.",
            "thread.theirTimeUnknown":
                "It's about {time} at your business. We don't know their time zone.",
            "thread.setTheirTimezone": "Set their time zone",
            "thread.sendAtTime": "Send at {time}",
            "thread.duplicateReplyNamed": "{name} replied {ago}.",
            "thread.duplicateReplyAuto": "An automatic reply went out {ago}.",
            "thread.agoJustNow": "just now",
            "thread.agoOneMinute": "1 minute ago",
            "thread.agoMinutes": "{count} minutes ago",
            "thread.agoOneHour": "1 hour ago",
            "thread.agoHours": "{count} hours ago",
            "thread.agoSinceWriting": "since you started writing",
            "thread.bannerOptedOutTitle": "This customer opted out",
            "thread.bannerOptedOutCarrierBody":
                "They texted STOP, so their carrier is blocking your texts. Only "
                + "they can undo it, by texting START to your number.",
            "thread.bannerSubscriptionTitle": "Texting is paused",
            "thread.bannerSubscriptionBody":
                "Your subscription isn't active, so outbound texts are blocked. An "
                + "owner can fix this in billing. Internal notes still work.",
            "thread.bannerPastDueFixBody":
                "Your last payment didn't go through. Update your payment to text "
                + "customers again. Internal notes still work.",
            "thread.bannerSubscriptionFixBody":
                "Your subscription isn't active. Restart it to text customers again. "
                + "Internal notes still work.",
            "thread.bannerRegistrationPendingTitle": "US texting isn't approved yet",
            "thread.bannerRegistrationPendingBody":
                "Carriers are still reviewing your registration. Texts to US "
                + "numbers will send once it's approved. Internal notes still work.",
            "thread.bannerUsTextingOffTitle": "US texting isn't on for this workspace",
            "thread.bannerUsTextingOffBody":
                "This is a US number, and texting US numbers is an add-on your "
                + "workspace hasn't turned on. An owner can add it in settings. Calls "
                + "to this customer still work, and internal notes still work.",
            "thread.bannerUsTextingOffFixBody":
                "This is a US number. Add US texting to text this customer. Calls and "
                + "internal notes still work.",
            "thread.bannerRegistrationSuspendedTitle": "US texting is paused",
            "thread.bannerRegistrationSuspendedBody":
                "The carrier paused your US registration, so texts to US numbers "
                + "won't send. We've been told and we're on it, and you'll get an "
                + "email when it's back. Canadian texts, calls and internal notes all "
                + "still work.",
            "thread.bannerUsageCapTitle": "You've hit this month's cap",
            "thread.bannerUsageCapBody":
                "Outbound texts pause until the cap is raised or the month rolls "
                + "over. Internal notes still work.",
            "thread.bannerUsageCapFixBody":
                "Texts stopped at the cap you set, so nothing bills past it. Raise the "
                + "cap to keep texting this month. Internal notes still work.",
            "thread.bannerReadOnlyTitle": "You have view-only access",
            "thread.bannerReadOnlyBody":
                "You can read this conversation but not reply or leave notes. An "
                + "owner or admin can change your access.",
            "thread.bannerNumberAccessTitle": "You can't text from this number",
            "thread.bannerNumberAccessBody":
                "You can read this conversation and add internal notes, but texting "
                + "this customer needs access an owner or admin grants. Calls to this "
                + "number won't ring you either. Ask them if you need it.",
            "thread.bannerOptOutHintTitle": "They asked not to be contacted",
            "thread.bannerOptOutHintBody":
                "Someone on this conversation asked to be left alone. That request is "
                + "binding however it's worded, so don't reply unless you're sure it "
                + "wasn't one. To stop texts for good, they need to text STOP.",
            "thread.outboxStale":
                "Queued for over a day. The conversation may have moved on. Send "
                + "it now, or delete it.",
            "thread.outboxCannotSave": "Could not save this message to send. Try again.",
            "thread.outboxMediaLost":
                "The photo for this message is no longer on this device. Send the "
                + "text on its own, or delete it.",
            // D64: an answered call can become a task.
            "thread.tasksFromSource": "Tasks from this source",
            "thread.callTaskSourceUnavailable": "Only an answered call or a saved voicemail can become a task.",
            "thread.makeTaskFromCall": "Make a task from this call",
            "thread.callTaskTitle": "Follow up with {name}",
            "thread.markedAsSpam": "Marked as spam.",
            "thread.markedAsNotSpam": "Marked as not spam.",
            "thread.spamCleared": "Thanks. We won't flag this one.",
            "thread.snoozeWhenAt": "at {time}",
            "thread.snoozeWhenTomorrow": "tomorrow, {time}",
            "thread.snoozeWhenWeekday": "{weekday}, {time}",
            "thread.snoozeWhenDate": "{date}",
            "thread.snoozeLeadBack": "Reminder {when}",
            "thread.snoozeLeadToast": "I'll remind you {when}",
            "thread.reminderCancelled": "Reminder cancelled.",
            "thread.audioMessage": "Audio message",
            "thread.audioUnavailable": "Audio unavailable. Tap to retry.",
            "thread.louPausedForBilling":
                "Lou is paused while the subscription is sorted out. An owner can "
                + "fix that in Billing.",
            "thread.sysSomeone": "Someone",
            "thread.sysATeammate": "a teammate",
            "thread.sysMovedTo": "{by} moved this to {status}",
            "thread.sysStatusChanged": "{by} changed the status",
            "thread.sysUnassigned": "{by} unassigned this conversation",
            "thread.sysAssignedTo": "{by} assigned this to {name}",
            "thread.sysTagAdded": "{by} added the tag \"{name}\"",
            "thread.sysTagAddedGeneric": "{by} added a tag",
            "thread.sysTagRemoved": "{by} removed a tag",
            "thread.sysOptedOutSystem": "{name} opted out of texts",
            "thread.sysOptedOutBy": "{by} opted {name} out",
            "thread.sysOptedInSystem": "{name} opted back in",
            "thread.sysOptOutRevoked": "{by} removed the opt-out",
            "thread.sysConsentAttested": "{by} attested consent to text {name}",
            "thread.sysQuietHours": "{by} sent during this customer's quiet hours",
            "thread.sysAppointmentConfirmed": "They confirmed the appointment",
            "thread.sysJobRated": "They rated the work {score} out of 5",
            "thread.sysSpamMarked": "{by} marked this as spam",
            "thread.sysSpamUnmarked": "{by} marked this as not spam",
            "thread.sysTaskCreated": "{by} created a task",
            "thread.sysTaskAssigned": "{by} assigned a task",
            "thread.sysTaskDueSet": "{by} set a task due date",
            "thread.sysTaskDeleted": "{by} deleted a task",
            "thread.sysNoteAttachmentAdded": "{by} attached a file to a note",
            "thread.sysNoteAttachmentRemoved": "{by} removed a file from a note",
            "thread.sysTaskAttachmentAdded": "{by} attached a file to a task",
            "thread.sysTaskAttachmentRemoved": "{by} removed a file from a task",
            "thread.sysMissedCallFrom": "Missed call from {name}",
            "thread.sysAutoReplySent": "Away auto-reply sent",
            "thread.sysPaymentRequested": "{by} asked for {amount}",
            "thread.sysPaymentRequestedGeneric": "{by} asked for a payment",
            "thread.sysPaymentCancelled": "{by} called off the {amount} request",
            "thread.sysPaymentCancelledGeneric": "{by} called off the request",
            "thread.sysPaymentPaid": "They paid {amount}",
            "thread.sysPaymentPaidGeneric": "They paid",
            "thread.sysPaymentByHand": "{by} recorded a {amount} payment, {how}",
            "thread.sysPaymentOwed": "{by} noted that {amount} is owed",
            "thread.sysPaymentReopened": "{by} marked {amount} as still owed",
            "thread.sysPaymentRefunded": "{amount} went back to them",
            "thread.sysPaymentRefundedGeneric": "The money went back to them",
            "thread.sysPaymentDisputed": "Their bank pulled back {amount}",
            "thread.sysPaymentDisputedGeneric": "Their bank pulled this payment back",
            "thread.sysPaymentDisputeWon": "Their bank decided you keep {amount}",
            "thread.sysPaymentDisputeLost": "Their bank decided they keep {amount}",
            "thread.sysPaymentDisputeWonGeneric": "Their bank decided you keep the payment",
            "thread.sysPaymentDisputeLostGeneric": "Their bank decided they keep the payment",
            "thread.sysPaymentWithDescription": "{line}, {description}",
            "thread.sysQuoteSent": "{by} sent a quote",
            "thread.sysQuoteAccepted": "They said yes to the quote",
            "thread.sysQuoteDeclined": "They said no to the quote",
            "thread.sysQuoteAcceptedBy": "{by} noted that they said yes",
            "thread.sysQuoteDeclinedBy": "{by} noted that they said no",
            "thread.sysQuoteWithdrawn": "{by} withdrew the quote",
            "thread.sysQuoteReopened": "{by} reopened the quote",
            "thread.sysQuoteDetail": "{line}: {amount}, {description}",
            "thread.sysMediaDownloadFailed": "An attachment could not be downloaded. Ask the sender to resend it.",
            "thread.sysMediaTooLarge":
                "A file this customer sent was too big to save. Ask them to send a "
                + "smaller one",
            "thread.sysMediaEmpty":
                "A file this customer sent arrived empty. Ask them to send it "
                + "again",
            "thread.sysMediaTypeMismatch":
                "A file this customer sent wasn't the kind of file it claimed to "
                + "be, so it wasn't saved",
            "thread.sysMediaUnsafe":
                "A file this customer sent had something unsafe inside it, so it "
                + "wasn't saved. Ask them for a photo or a plain PDF",
            "thread.sysMediaUnreadable":
                "A file this customer sent couldn't be checked, so it wasn't saved. "
                + "Ask them to send it again",
            "thread.sysMediaTooManyKept":
                "This message came with more files than we can save. The first "
                + "{kept} were kept",
            "thread.sysMediaTooMany":
                "This message came with more files than we can save",
            "thread.sysMediaUnsupported":
                "A file this customer sent can't be shown here. Ask them to send a "
                + "photo or a PDF",
            "thread.sysCalledNoAnswer": "Called, no answer",
            "thread.sysYouCalled": "You called",
            "thread.sysTransferredBy": "{from} transferred the call to {to}",
            "thread.sysTransferredTo": "Call transferred to {to}",
            "thread.sysTransferred": "Call transferred",
            "thread.sysLeftVoicemail": "Left a voicemail",
            "thread.sysWentToVoicemail": "Call went to voicemail",
            "thread.sysMissedCall": "Missed call",
            "thread.sysAnsweredBy": "Call answered by {name}",
            "thread.sysAnswered": "Call answered",
            "thread.sysWithDuration": "{line}, {duration}",
            "domain.catchUpSectionAsked": "What they asked",
            "domain.catchUpSectionWeSaid": "What we said",
            "domain.catchUpSectionOpen": "Still open",
            "domain.catchUpAttribution":
                "Lou read this conversation. Tap any line to see the message it came "
                + "from.",
            "domain.catchUpDisabled":
                "Catch-ups are turned off for this workspace. Settings, AI turns "
                + "them back on.",
            "domain.catchUpRateLimited":
                "That was a lot of catch-ups at once. Try again in a moment.",
            "thread.summaryOfferMessages": "{count} messages",
            "thread.summaryOfferQuietDay": "quiet for a day",
            "thread.summaryOfferQuietDays": "quiet for {count} days",
            "thread.summarySpam":
                "This conversation is marked as spam, so Lou skips it. Unmark it to ask "
                + "for a catch-up.",
            "thread.summaryTooShort":
                "There isn't much here yet. Reading the conversation is quicker than a "
                + "catch-up.",
            "thread.summaryOverCap":
                "This month's catch-ups are used up. They start again next month. "
                + "Read the conversation.",
            "thread.summaryUnreachable":
                "Couldn't reach Lou just now. Try again, or read the conversation.",
            "thread.summaryUnusable":
                "Nothing Lou wrote checked out against the conversation, so it said "
                + "nothing. Read the conversation.",
            "thread.summaryForbidden":
                "Your role can't ask for catch-ups. They spend the workspace's "
                + "shared AI budget. An owner or admin can change that, and the "
                + "conversation is all here.",
            "thread.summaryNotFound":
                "This conversation isn't there any more. Close it and open it again.",
            "thread.summaryNetwork":
                "Can't reach Loonext. Check your connection, then try again.",
            "thread.summaryPaused":
                "Catch-ups are paused right now. Try again shortly, or read the "
                + "conversation.",
            "thread.summaryNone":
                "No catch-up this time. Try again, or read the conversation.",
            "thread.summaryStopNotice":
                "This contact texted STOP. Nothing can be sent to them, whatever "
                + "this says.",
            "thread.summaryOptedOutNotice":
                "This contact is opted out. Nothing can be sent to them, whatever "
                + "this says.",
            "thread.summaryLeftAloneNotice":
                "Somebody here asked to be left alone. Check the conversation before "
                + "replying.",
            "thread.summaryRecentStretch":
                "This is the recent stretch of the conversation, not all of it.",
            "thread.wrapUpFailTooLong":
                "That was longer than two minutes. Say the short version and Lou "
                + "will write it down.",
            "thread.wrapUpFailDisabled":
                "Wrap-up dictation is turned off for this workspace. Settings, AI "
                + "turns it back on.",
            "thread.wrapUpFailOverCap":
                "This month's dictation is used up. It starts again next month. "
                + "Type the note in the meantime.",
            "thread.wrapUpFailUnreachable":
                "Couldn't reach Lou just now. Try again, or type the note.",
            "thread.wrapUpFailUnusable":
                "Nothing came back that reads like words. Try again closer to the "
                + "mic, or type the note.",
            "thread.wrapUpFailDefault":
                "That didn't come back as words. Type the note instead.",
            "thread.wrapUpRefusalCallInProgress":
                "Finish the call first. Lou writes down what you say afterwards, "
                + "never the call.",
            "thread.wrapUpRefusalMicDenied":
                "Loonext needs the microphone to take a wrap-up. Allow it in "
                + "Settings › Loonext, or type the note.",
            "thread.wrapUpRefusalMicJustGranted":
                "Microphone is on now. Hold the mic and say it again.",
            "thread.wrapUpRefusalCouldNotStart":
                "Couldn't start recording. Type the note instead.",
        ],
        frCA: [
            // #287 — the quote strip. Lifted verbatim from web's catalogue
            // so the three clients say one thing; pinned by
            // quote-copy-parity.test.ts.
            "quotes.statusDraft":
                "Pas envoyée",
            "quotes.statusSent":
                "Pas encore ouverte",
            "quotes.statusViewed":
                "Ouverte, sans réponse",
            "quotes.statusAccepted":
                "A dit oui",
            "quotes.statusDeclined":
                "A dit non",
            "quotes.statusWithdrawn": "Retirée",
            "quotes.withdraw": "Retirer",
            "quotes.withdrawTitle": "Retirer cette soumission ?",
            "quotes.withdrawDetail": "Le client ne pourra plus l’accepter.",
            "quotes.undoAcceptance": "Annuler son oui",
            "quotes.undoAcceptanceDetail": "La soumission redevient comme avant.",
            "quotes.markAccepted": "Le client a dit oui",
            "quotes.nameSaidYes": "{name} a dit oui",
            "quotes.markDeclined": "Le client a dit non",
            "quotes.declineReason": "Raison du non",
            "quotes.declineCrewDetail": "Le client ne pourra plus accepter cette soumission.",
            "quotes.deleteDraft": "Supprimer la soumission",
            "quotes.deleteDraftDetail": "La soumission non envoyée sera retirée de la conversation.",
            "quotes.statusExpired":
                "Expirée",
            "quotes.outstandingTitle":
                "Soumissions à relancer",
            "quotes.showAll": "Tout afficher ({count})",
            "quotes.remind": "Envoyer un rappel",
            "quotes.reminded": "Rappel envoyé",
            "quotes.reminderLost": "Rappel non livré",
            "quotes.remindChoice": "Envoyer un rappel après {first} et {last} jours",
            "quotes.reminderOn": "rappel {day}",
            "quotes.stopReminders": "Arrêter les rappels",
            "quotes.remindersStopped": "Rappels arrêtés",
            "quotes.opened": "Ouverte",
            "quotes.change": "Modifier",
            "quotes.quoteAgain": "Refaire la soumission",
            "quotes.replaces": "L'envoi de cette soumission retire celle que le client a déjà.",
            "quotes.bookWork": "Planifier le travail",
            "quotes.lineFor": "Soumission de {amount}",
            "quotes.booked": "Planifié",
            "quotes.settledAt": "{amount}, plus rien à facturer",
            "quotes.sendQuote": "Envoyer la soumission",
            "quotes.askForPayment": "Demander le paiement",
            "quotes.toBill": "{amount} à facturer",
            "quotes.unbilled": "À facturer",
            "quotes.waiting": "En attente",
            "quotes.settle": "Plus rien à facturer",
            "quotes.unsettle": "Encore à facturer",
            "quotes.newQuote":
                "Faire une soumission",
            "quotes.quoteFor": "Soumission pour {name}",
            "quotes.sendFor":
                "Envoyer pour {amount}",
            "quotes.addPrice": "Ajouter un autre prix",
            "quotes.priceName": "Option",
            "quotes.priceNameOf": "Nom du prix {number}",
            "quotes.priceAmountOf": "Montant du prix {number}",
            "quotes.removePrice": "Retirer le prix {number}",
            "quotes.needPriceNames": "Donnez un nom à chaque prix. Le client choisit entre eux.",
            "quotes.priceRange": "{low} à {high}",
            "quotes.leadSaidNoToPrices": "A dit non à tous les prix",
            "quotes.whichPrice": "À quel prix le client a-t-il dit oui ?",
            "quotes.sending":
                "Envoi…",
            "quotes.saveDraft":
                "Enregistrer le brouillon",
            "quotes.saving":
                "Enregistrement…",
            "quotes.amountLabel":
                "Montant",
            "quotes.descriptionLabel":
                "Les travaux",
            "quotes.expiresInDays":
                "Le prix tient pendant {days} jours.",
            "quotes.pricesExpireInDays":
                "Les prix tiennent pendant {days} jours.",
            "quotes.needAmount":
                "Inscrivez un montant supérieur à zéro.",
            "quotes.needDescription":
                "Précisez les travaux. Le client voit cette ligne.",
            // --- The thread itself ---------------------------------------
            "thread.notFound": "Cette conversation n'existe pas ou a été supprimée.",
            "thread.backToInbox": "Retour à la boîte de réception",
            "thread.noMessages": "Aucun message pour l'instant.",
            "thread.messageGone": "Ce message n'existe plus.",
            "thread.jumpToLatest": "Aller au plus récent",
            "thread.newMessagePill": "Nouveau message",
            "thread.callContact": "Appeler {name}",
            "thread.optedOut": "Désabonné",
            "thread.conversationFallback": "Conversation",
            "thread.photo": "Photo",
            "thread.openPhoto": "Ouvrir la photo",
            "thread.videoAttachment": "Vidéo",
            "thread.playNamed": "Lire {name}",
            "thread.drawOnPhoto": "Dessiner sur la photo",
            "thread.fileAttachment": "Fichier",
            "thread.zoomIn": "Agrandir",
            "thread.zoomOut": "Réduire",
            "thread.resetZoom": "Réinitialiser le zoom",
            "thread.saveAttachment": "Enregistrer",
            "thread.savingAttachment": "Enregistrement…",
            "thread.mediaSaveFailed": "Échec de l'enregistrement. Réessayer",
            "thread.mediaRetry": "Échec du chargement. Réessayer",
            "thread.teammate": "Collègue",
            "thread.youSuffix": " (vous)",
            "thread.micNeededForCalls":
                "Loonext a besoin du micro pour passer des appels. "
                + "Autorisez-le dans Réglages › Loonext.",

            // --- Status ---------------------------------------------------
            "thread.statusNew": "Nouveau",
            "thread.statusOpen": "Ouvert",
            "thread.statusWaiting": "En attente du client",
            "thread.statusClosed": "Fermé",

            // --- Day dividers ---------------------------------------------
            "thread.dayToday": "Aujourd'hui",
            "thread.dayYesterday": "Hier",

            // --- Queued sends (#234) --------------------------------------
            "thread.deleteQueuedTitle": "Supprimer ce message ?",
            "thread.deleteQueuedBody":
                "Il n'a pas été envoyé, et le supprimer ici efface la seule copie.",
            "thread.keepIt": "Le garder",
            "thread.queuedOffline":
                "En attente. Si vous fermez Loonext, rouvrez l'appli une fois de retour en ligne.",
            "thread.outboxQueued": "En attente",
            "thread.outboxNotSent": "Non envoyé",
            "thread.outboxNoticeBody": "Ouvrez la conversation pour vérifier votre message.",
            "thread.noteWaiting": "En attente de réseau",
            "thread.deleteTextTitle": "Supprimer ce texto ?",
            "thread.keptText": "Enregistré sur ce téléphone. Il partira dès qu’il y aura du réseau.",
            "thread.keptLaterText": "Enregistré sur ce téléphone. Il sera programmé dès qu’il y aura du réseau.",
            "thread.keptTask": "Enregistrée sur ce téléphone. Elle sera ajoutée dès qu’il y aura du réseau.",
            "thread.deleteKeptTextBody": "Il n’a pas été envoyé.",
            "thread.deleteKeptTaskTitle": "Supprimer cette tâche ?",
            "thread.deleteKeptTaskBody": "Elle n’a pas encore été ajoutée.",
            "thread.taskNotAdded": "Non ajoutée",
            "thread.outboxFirstTextNoticeBody": "Ouvrez votre boîte de réception pour voir pourquoi.",
            "thread.outboxTaskNotAdded": "Votre nouvelle tâche n’a pas été ajoutée",
            "thread.outboxTaskNoticeBody": "Ouvrez vos tâches pour voir pourquoi.",
            "thread.noteCannotKeep": "Impossible de garder cette note sur votre téléphone. Réessayez.",
            "thread.deleteNoteTitle": "Supprimer cette note ?",
            "thread.deleteNoteBody": "Ce qui n’est pas encore enregistré se trouve seulement sur ce téléphone.",
            "thread.outboxNoteNotSaved": "Votre note n’est pas enregistrée",
            "thread.outboxNoteNoticeBody": "Ouvrez-la pour voir pourquoi.",
            "thread.outboxTickNotSaved": "Une tâche modifiée n’est pas enregistrée",
            "thread.outboxTickNoticeBody": "Ouvrez-la pour voir où elle en est.",
            "thread.oneAttachment": "1 pièce jointe",
            "thread.manyAttachments": "{count} pièces jointes",
            "thread.sending": "Envoi…",
            "thread.sent": "Envoyé",
            "thread.delivered": "Livré",
            "thread.sendNow": "Envoyer maintenant",
            "thread.sendAgain": "Renvoyer",
            "thread.finishCurrentDraft": "Terminez ou effacez d’abord votre brouillon.",
            "thread.onePhoto": "1 photo",
            "thread.manyPhotos": "{count} photos",

            // --- Tags ------------------------------------------------------
            "thread.tags": "Étiquettes",
            "thread.addTag": "Ajouter une étiquette",
            "thread.manageTags": "Gérer les étiquettes",
            "thread.removeTag": "Retirer l'étiquette {name}",
            "thread.addTagNamed": "Ajouter l'étiquette {name}",
            "thread.addOrCreateTag": "Ajouter ou créer une étiquette",
            "thread.findTag": "Trouver une étiquette",
            "thread.findInThread": "Rechercher dans la conversation",
            "thread.findSearching": "Recherche…",
            "thread.findError": "Échec de la recherche",
            "thread.findMatches": "{count} résultats",
            "thread.findPosition": "{position} sur {count}",
            "thread.findPrevious": "Résultat précédent",
            "thread.findNext": "Résultat suivant",
            "thread.findClose": "Fermer la recherche",
            "thread.create": "Créer",
            "thread.add": "Ajouter",
            "thread.didYouMean": "Vouliez-vous dire « {name} » ?",
            "thread.tagsLocked":
                "Aucune étiquette de ce nom. Demandez à un administrateur de "
                + "l'ajouter. Cet espace de travail garde une liste fixe.",
            "thread.noTagsCreate":
                "Aucune étiquette pour l'instant. Créez la première ci-dessus.",
            "thread.noTagsAdmin":
                "Aucune étiquette pour l'instant. Un administrateur ajoute la première.",

            // --- Opt-out (#407) ---------------------------------------------
            "thread.optOutTitle": "Arrêter les textos à ce numéro ?",
            "thread.optOutBody":
                "Les prochains textos à ce numéro seront bloqués. Le désabonnement sera inscrit dans la conversation.",
            "thread.optOut": "Arrêter les textos",
            "thread.blockTitle": "Bloquer ce numéro ?",
            "thread.blockBody":
                "Les prochains textos et appels de ce numéro iront directement aux "
                + "pourriels. Vous pouvez quand même lui écrire.",
            "thread.blockConfirm": "Bloquer",
            "thread.numberBlocked": "Numéro bloqué",
            "thread.numberUnblocked": "Numéro débloqué",
            "thread.blockedBadge": "Bloqué",
            "thread.mute1h": "Pendant 1 heure",
            "thread.mute8h": "Pendant 8 heures",
            "thread.mute1w": "Pendant 1 semaine",
            "thread.muteForever": "Jusqu'à ce que je les réactive",
            "thread.mutedBadge": "En sourdine",
            "thread.following": "Conversation suivie",
            "thread.notUrgentToast": "Ce n'est plus urgent",
            "thread.mutedToast": "En sourdine. Les @mentions et les assignations vous parviennent toujours.",
            "thread.unmutedToast": "Notifications réactivées pour cette conversation",
            "thread.follow": "Suivre la conversation",
            "thread.followedToast": "Vous suivez cette conversation. Vous serez averti de chaque nouveau message.",
            "thread.unfollowedToast": "Vous ne suivez plus cette conversation",
            "thread.revokeTitle": "Retirer le désabonnement ?",
            "thread.revokeBody":
                "Vous pourrez de nouveau texter ce client. Ne faites ceci que s'il "
                + "a demandé à recevoir vos messages.",
            "thread.removeOptOut": "Retirer le désabonnement",
            "thread.carrierStopNote":
                "Ce client a texté STOP. Lui seul peut annuler cela, en textant "
                + "START à votre numéro.",

            // --- Assignment --------------------------------------------------
            "thread.assignTo": "Assigner à",
            "thread.assignedTo": "Assignée à {name}",
            "thread.unassigned": "Non assignée",

            // --- Spam (#250) --------------------------------------------------
            "thread.spam": "Pourriel",
            "thread.spamTitle": "Ceci ressemble à un pourriel",
            "thread.notSpam": "Pas un pourriel",
            "thread.spamBody":
                "Nous n'avons pas envoyé de notification. Rien n'est caché, et vous "
                + "pouvez répondre normalement.",

            // --- Snooze (#293) -------------------------------------------------
            "thread.cancelReminder": "Annuler le rappel",
            "thread.pickADate": "Choisir une date…",
            "thread.remindMe": "Me rappeler",
            "thread.whyOptional": "Pourquoi ? (facultatif)",
            "thread.returnDateTime": "Date et heure du retour",
            "thread.laterDescription": "Elle quitte votre boîte jusque-là, ou jusqu'à la réponse du client.",

            // --- Pinned ----------------------------------------------------------
            "thread.pinnedCount": "Épinglés ({count})",
            "thread.pinnedJump": "Aller au message épinglé",
            "thread.collapsePinned": "Réduire les épinglés",

            // --- Timeline visibility ------------------------------------------

            // --- Message bubbles + long-press actions ---------------------------
            "thread.messageAuthorPrefix": "{name} :",
            "thread.sentAutomatically": "Envoyé automatiquement",
            "thread.sentAutomaticallyBy": "Envoyé automatiquement : {automation}",
            "thread.automationAwayReply": "Réponse d’absence",
            "thread.automationHelpReply": "Réponse d’aide",
            "thread.automationOffRamp": "Réponse de numéro changé",
            "thread.automationEmergencyAck": "Réponse urgente",
            "thread.automationMissedCallText": "Texto d’appel manqué",
            "thread.automationJobRating": "Demande d’évaluation",
            "thread.automationReminder": "Rendez-vous",
            "thread.automationFrontDesk": "Questions aux nouveaux clients",
            "thread.automationQuoteReminder": "Rappel de soumission",
            "thread.openTask": "Ouvrir la tâche",
            "thread.photoUnavailable": "Photo indisponible. Touchez pour réessayer.",
            "thread.copyText": "Copier le texte",
            "thread.done": "Fait",
            "thread.makeTask": "Créer une tâche",

            // --- Make a task (#214) -----------------------------------------------
            "thread.newTask": "Nouvelle tâche",
            "thread.taskTitleFallback": "Faire un suivi",
            "thread.pickATime": "Choisir une heure…",
            "thread.sendLaterYours": "{time} pour vous",

            // --- Contact panel (#165 / #301) ---------------------------------------
            "thread.openContact": "Ouvrir la fiche",
            "thread.sectionPreferences": "Préférences",
            "thread.numberCopied": "Numéro copié",
            "thread.sectionConsent": "Consentement",
            "thread.sectionLeadSource": "D'où il vient",
            "thread.sectionOtherConversations": "Autres conversations",
            "thread.fieldName": "Nom",
            "thread.addName": "Ajouter un nom",
            "thread.fieldAddress": "Adresse",
            "thread.addAddress": "Ajouter une adresse",
            "thread.fieldNotes": "Notes",
            "thread.notesPlaceholder":
                "Code de barrière, nom du chien, heure d'arrivée préférée…",
            "thread.saveFailed":
                "Impossible d'enregistrer. Vérifiez votre connexion.",
            "thread.leadFromLine": "{name}, le numéro qu'il a appelé",
            "thread.leadSaidSo": "{name}, quelqu'un l'a indiqué",
            "thread.leadAsk": "Pas encore demandé. Demandez-lui comment il vous a connu.",
            "thread.addLeadSource": "Ajouter une source",
            "thread.dontKnow": "Je ne sais pas",
            "thread.priorLoadFailed":
                "Impossible de charger les conversations précédentes.",

            // --- The catch-up card (#247) --------------------------------------------
            "thread.summaryReading": "Lecture de la conversation…",
            "thread.summaryReady": "Le résumé de Lou",
            "thread.summaryOffer": "Faites-moi un résumé",
            "thread.notNow": "Pas maintenant",
            "thread.summaryOfferAria": "Faites-moi un résumé de cette conversation",
            "thread.summaryOfferHint":
                "Lou lit la conversation et montre ce que le client a demandé, ce "
                + "que vous avez répondu, et ce qui reste en suspens.",
            "thread.summaryHide": "Masquer",
            "thread.summaryLineHint": "Ouvre le message d'où ceci provient.",

            // --- Scheduled strip (#233) ------------------------------------------
            "thread.scheduledWaiting": "En attente",
            "thread.scheduledGoesOut": "Part {when}",
            "thread.scheduledGoingOut": "Part maintenant",
            "thread.scheduledMarkTold": "Marquer comme prévenu",
            "thread.scheduledDontSend": "Ne pas envoyer",

            // --- Photos & files (#165 / #317) --------------------------------------
            "thread.photosAndFiles": "Photos et fichiers",
            "thread.galleryView": "Affichage",
            "thread.galleryImages": "Photos",
            "thread.galleryFiles": "Fichiers",
            "thread.noPhotosLoaded": "Aucune photo chargée pour l'instant.",
            "thread.noPhotosYet": "Aucune photo pour l'instant",
            "thread.noFilesLoaded": "Aucun fichier chargé pour l'instant.",
            "thread.noFilesYet": "Aucun fichier pour l'instant",
            "thread.loadMore": "Charger plus",
            "thread.loadAnyway": "Charger",
            "thread.fileCantOpen": "Impossible d'ouvrir ce fichier.",
            "thread.reportThisFile": "Signaler ce fichier",
            "thread.fileActions": "Actions pour {name}",
            "thread.addingFiles": "Ajout des fichiers…",
            "thread.deleteFile": "Supprimer le fichier",
            "thread.deleteFileTitle": "Supprimer ce fichier ?",
            "thread.deleteFileNamedBody": "« {name} » va à la corbeille. Un propriétaire ou un administrateur peut le restaurer pendant 30 jours.",
            "thread.deleteFileBody": "Il va à la corbeille. Un propriétaire ou un administrateur peut le restaurer pendant 30 jours.",
            "thread.reportFileTitle": "Signaler ce fichier ?",
            "thread.reportFileBody":
                "Personne dans votre équipe ne pourra ouvrir {name} tant qu'un "
                + "propriétaire ou un administrateur ne l'aura pas débloqué. Rien "
                + "n'est supprimé.",
            "thread.reportFile": "Signaler le fichier",
            "thread.reportFileFailed":
                "Impossible de signaler ce fichier. Réessayez.",
            "thread.fileOnHold": "Fichier bloqué",
            "thread.fileOnHoldTitle": "Ce fichier est bloqué",
            "thread.fileOnHoldReason": "Quelqu'un de votre équipe l'a signalé, donc personne ne peut l'ouvrir.",
            "thread.fileOnHoldWho": "Un propriétaire ou un administrateur peut le débloquer.",
            "thread.releaseFile": "Débloquer le fichier",
            "thread.playAudio": "Écouter le message vocal",
            "thread.pauseAudio": "Mettre le message vocal en pause",
            "thread.openAttachment": "Ouvrir {kind}",

            // --- The composer -------------------------------------------------------
            "thread.textPlaceholder": "Texto",
            "thread.notePlaceholder": "Note",
            "thread.addToMessage": "Ajouter au message",
            "thread.attachPhoto": "Joindre une photo",
            "thread.attachFile": "Joindre un fichier",
            "thread.attachFilesToNote": "Joindre des fichiers à cette note",
            "thread.takePhoto": "Prendre une photo",
            "thread.takePhotoOrVideo": "Prendre une photo ou une vidéo",
            "thread.videoPreparing": "Préparation de la vidéo…",
            "thread.videoReadFailed": "Impossible de lire cette vidéo. Joignez-la de nouveau.",
            "thread.videoTooLong": "Cette vidéo est trop longue. Tenez-vous à environ une minute.",
            "thread.photoLibrary": "Photothèque",
            "thread.photosAndVideos": "Photos et vidéos",
            "thread.shareToThread": "Partager dans une conversation",
            "thread.noShareThreads": "Aucune conversation où vous pouvez envoyer des textos ne correspond à cette recherche.",
            "thread.savedReply": "Réponse enregistrée",
            "thread.sendLater": "Envoyer plus tard",
            "thread.send": "Envoyer",
            "thread.sendMessage": "Envoyer le message",
            "thread.saveNote": "Enregistrer la note",
            "thread.removeAttachment": "Retirer la pièce jointe",
            "thread.removeNamed": "Retirer {name}",
            "thread.attachLimitPhotos":
                "Vous pouvez joindre jusqu'à {max} photos par texto.",
            "thread.attachLimitText":
                "Vous pouvez joindre jusqu'à {max} fichiers par texto.",
            "thread.attachLimitNote": "Une note peut porter jusqu'à 10 fichiers.",
            "thread.photoReadFailed":
                "Impossible de lire cette photo. Joignez-la de nouveau.",
            "thread.sendsAs": "S'envoie ainsi : ",
            "thread.callThemInstead": "Appelez-le plutôt",
            "thread.updatePayment": "Mettre à jour le paiement",
            "thread.openBilling": "Ouvrir la facturation",
            "thread.addUsTexting": "Ajouter les textos vers les États-Unis",
            "thread.raiseCap": "Relever le plafond",
            "thread.reportThis": "Signaler ceci",

            // --- The send boundary (#408) -------------------------------------------
            "thread.collisionTitle": "Quelqu'un a déjà répondu",
            "thread.collisionAsk": " Envoyer le vôtre quand même ?",
            "thread.sendAnyway": "Envoyer quand même",
            "thread.letMeLook": "Laissez-moi voir",

            // --- Lou in the composer -------------------------------------------------
            "thread.draftWithLou": "Rédiger avec Lou",
            "thread.finishWithLou": "Terminer avec Lou",
            "thread.drafting": "Rédaction…",
            "thread.lousDrafts": "Les brouillons de Lou",
            "thread.dismiss": "Fermer",
            "thread.louNeedsBusiness":
                "Lou ne sait pas encore ce que vous faites. Dites-le-lui, et les "
                + "brouillons deviendront précis.",

            // --- The dictated wrap-up (#507) -------------------------------------------
            "thread.holdToDictateWrapUp":
                "Maintenez pour dicter un compte rendu",
            "thread.wrapUpHint":
                "Dites ce qui a été convenu après l'appel. Lou transcrit vos mots "
                + "pour que vous les vérifiiez avant de publier la note.",
            "thread.wrapUpTranscribing": "Transcription de ce que vous avez dit…",
            "thread.wrapUpGoAhead": "Allez-y. Relâchez quand vous avez terminé",
            "thread.wrapUpGoAheadLeft": "Allez-y, {seconds} s restantes",
            "thread.wrapUpTooShort":
                "Maintenez le micro pendant que vous parlez. C'était trop court "
                + "pour être transcrit.",

            // --- Mentions ---------------------------------------------------------------
            "thread.mentionTeammate": "Mentionner un collègue",
            "thread.noMentionable":
                "Personne de l'équipe ne voit cette conversation.",

            // --- Presence -------------------------------------------------------------------
            "thread.presenceUnnamed": "Un membre de l’équipe",
            "thread.presenceViewingOne": "{name} est aussi là",
            "thread.presenceViewingTwo": "{first} et {second} sont aussi là",
            "thread.presenceViewingMany": "{count} membres de l’équipe sont aussi là",
            "thread.presenceReplyingOne": "{name} rédige une réponse…",
            "thread.presenceReplyingTwo": "{first} et {second} rédigent une réponse…",
            "thread.presenceReplyingMany": "{count} personnes rédigent une réponse…",

            // --- Saved replies (#274 / #475) ---------------------------------------------
            "thread.savedReplies": "Réponses enregistrées",
            "thread.noTemplates": "Aucune réponse enregistrée. Ajoutez-en dans les paramètres.",
            "thread.nothingMatches": "Aucun résultat.",
            "thread.searchTemplates": "Rechercher dans les réponses enregistrées…",

            // --- Send later (#233 / #539) --------------------------------------------------
            "thread.sendAt": "Envoyer à",
            "thread.schedule": "Programmer",
            "thread.whichClock": "Quelle heure",
            "thread.workspaceTime": "L'heure de votre espace de travail",
            "thread.quietHoursTitle": "Ça arrive tard là-bas",
            "thread.scheduleAnyway": "Programmer quand même",
            "thread.pickAnotherTime": "Choisir une autre heure",

            // --- Marking up a photo (#294) -------------------------------------------------
            "thread.markupTitle": "Pointer quelque chose",
            "thread.workPhaseAria": "Ce que montrent ces photos",

            // --- Starting a conversation (#183) ---------------------------------------------
            "thread.newTextTitle": "Nouveau texto",
            "thread.numberNotReady": "Votre numéro n'est pas encore prêt.",
            "thread.numberNotReadyBody": "Vous pourrez démarrer une conversation dès qu'il sera actif.",
            "thread.toLabel": "À",
            "thread.messageLabel": "Message",
            "thread.recipientPlaceholder": "Nom ou numéro de téléphone",
            "thread.clearRecipient": "Effacer le destinataire",
            "thread.noContactMatch":
                "Aucun client ne correspond. Ceci démarre une nouvelle "
                + "conversation.",
            "thread.willText": "Textera {number}",
            "thread.fromNumber": "De : {number}",
            "thread.fromNumberLabel": "Envoyer depuis",
            "thread.sendText": "Envoyer le texto",
            "thread.lateThereTitle": "Il est tard là-bas",
            "thread.lateThereBody": "Il est {time} à ce numéro. Envoyer quand même ?",
            "thread.lateThereUnknown": "entre 20 h et 8 h",
            "thread.wait": "Attendre",
            "thread.theirTimeAskFirst":
                "Il est {time} chez ce client. Nous demanderons avant d'envoyer.",
            "thread.theirTime": "Il est {time} là-bas.",

            // ── #228 pass 2: the composer, the timeline's system lines,
            //    the catch-up and the wrap-up ─────────────────────────────
            "thread.copied": "Copié.",
            "thread.more": "Plus",
            "thread.mutedUntil": "En sourdine jusqu'à {when}",
            "thread.markDone": "Marquer comme fait",
            "thread.markNotDone": "Marquer comme non fait",
            "thread.makeAnotherTask": "Créer une autre tâche",
            "thread.noteFrom": "Note de {name}",
            "thread.noteOwn": "Note",
            "thread.task": "Tâche",
            "thread.openTaskAria": "Ouvrir la tâche : {title}",
            "thread.leadPaid": "{amount} payés",
            "thread.leadDisputed": "{amount} contestés",
            "thread.leadSaidYes": "A dit oui à {amount}",
            "thread.leadToBill": "Terminé, {amount} à facturer",
            "thread.leadSaidNo": "A dit non à {amount}",
            "thread.leadWithdrawn": "Soumission de {amount}, retirée",
            "thread.leadExpired": "Soumission de {amount}, expirée",
            "thread.leadNotSent": "Soumission de {amount}, pas\u{00A0}envoyée",
            "thread.leadQuoteFailed": "Soumission de {amount}, non\u{00A0}livrée",
            "thread.leadRequestFailed": "Demande de {amount}, non\u{00A0}livrée",
            "thread.leadNoAnswer": "Soumission de {amount}, sans réponse",
            "thread.leadQuoteReminderFailed": "Soumission de {amount}, rappel non\u{00A0}livré",
            "thread.leadOwedReminderFailed": "{amount} dus, rappel non\u{00A0}livré",
            "thread.leadOwedDay": "{amount} dus depuis 1 jour",
            "thread.leadOwedDays": "{amount} dus depuis {days} jours",
            "thread.leadAndMore": "{what}, et {count} de plus",
            "thread.leadOnTheWay": "{name} arrive vers\u{00A0}{time}",
            "thread.leadYouOnTheWay": "Vous arrivez vers\u{00A0}{time}",
            "thread.leadWasBooked": "Était prévu {when}",
            "thread.leadWasDue": "Était à faire {when}",
            "thread.openWorkAria": "{line}. Ouvrir l'argent, les tâches et les notes",
            "thread.workMoney": "Argent",
            "thread.workTasks": "Tâches",
            "thread.workNotes": "Notes",
            "thread.showDone": "Afficher les terminées ({count})",
            "thread.hideDone": "Masquer les terminées",
            "thread.addMoneyAria": "Envoyer une soumission ou demander un paiement",
            "thread.whatHappened": "Ce qui s'est passé",
            "thread.nothingHappened": "Rien pour l'instant.",
            "thread.customerDetails": "Détails du client",
            "thread.inTheirDetails": "Dans les détails du client",
            "thread.openCustomer": "Ouvrir l'argent, les tâches et les notes",
            "thread.assignedToYou": "Assignée à vous",
            "thread.you": "vous",
            "thread.doneExcerptAttachment": "une pièce jointe",
            "thread.doneExcerptMessage": "un message",
            "thread.doneMarkedDone": "{by} a marqué {excerpt} comme fait",
            "thread.doneMarkedNotDone": "{by} a marqué {excerpt} comme non fait",
            "thread.pinnedOnTop": "Épinglé en haut",
            "thread.pinnedInInbox": "Épinglée dans la boîte de réception",
            "thread.noteHeading": "Note, visible par votre équipe seulement",
            "thread.noteForTheCrew": "Note pour l'équipe",
            "thread.noteHeadingAlone": "Note, le client ne la voit pas",
            "thread.noteToYourself": "Note pour vous",
            "thread.sentTheirTime": "{time} chez le client",
            "thread.alsoSentTo": "Aussi envoyé à {names}",
            "thread.onlyCustomerGetsReply": "Votre réponse va seulement à {name}.",
            "thread.othersFolded": "{count} autres",
            "thread.backToTexting": "Revenir au texto",
            "thread.bannerOptedOut": "Ce client est marqué comme désabonné.",
            "thread.callWithLoonext": "Appeler avec Loonext",
            "thread.textPhoneNumber": "Texter",
            "thread.selectMessageText": "Sélectionner le texte",
            "thread.undo": "Annuler",
            "trash.viewTrash": "Voir la corbeille",
            // #691 — la suppression. Tout passe par la corbeille et se
            // restaure, d'où l'Annuler dans le message; les confirmations
            // couvrent les deux cas où ce n'est pas assez.
            "thread.deleteMessage": "Supprimer le message",
            "thread.deleteNote": "Supprimer la note",
            "thread.deleteConversation": "Supprimer la conversation",
            "thread.deleteCall": "Supprimer l'appel",
            "thread.deleteVoicemail": "Supprimer le message vocal",
            "thread.deleteSentTitle": "Supprimer ce texto?",
            "thread.deleteSentBody":
                "Il est retiré de Loonext seulement. Le client a toujours le texto, "
                + "et il ne peut pas être rappelé. Vous pouvez le restaurer depuis la "
                + "corbeille pendant 30 jours.",
            "thread.deleteConversationTitle": "Supprimer la conversation avec {name}?",
            "thread.deleteConversationBody":
                "Ses messages, ses notes, ses appels et ses tâches quittent votre boîte de réception. "
                + "Les textos programmés et les rappels sont interrompus. "
                + "Vous pouvez la restaurer depuis la corbeille pendant 30 jours. Les "
                + "désabonnements sont conservés, et les textos déjà reçus par le client "
                + "restent chez lui.",
            "thread.messageDeleted": "Message supprimé",
            "thread.noteDeleted": "Note supprimée",
            "thread.sentMessageDeleted": "Retiré de Loonext. Le client l'a toujours.",
            "thread.callDeleted": "Appel supprimé",
            "thread.voicemailDeleted": "Message vocal supprimé",
            "thread.conversationDeleted": "Conversation supprimée",
            "thread.conversationDeletedBody": "Elle reste 30 jours dans la corbeille.",
            "thread.messageRestored": "Message restauré",
            "thread.callRestored": "Appel restauré",
            "thread.voicemailRestored": "Message vocal restauré",
            "thread.conversationRestored": "Conversation restaurée",
            "thread.restoreBlocked":
                "Restaurez d'abord la conversation. Elle est encore dans la corbeille.",
            "thread.thatFile": "Ce fichier",
            "thread.imageCantBeSent":
                "Cette image ne peut pas être envoyée. Essayez une autre photo.",
            "thread.mmsUnsupportedFile":
                "{name} n'est pas quelque chose qu'un texto peut transporter. "
                + "Essayez une photo, une vidéo, un clip audio, une fiche de contact "
                + "ou un PDF.",
            "thread.mmsFileEmpty": "{name} est vide.",
            "thread.mmsFileTooBig":
                "{name} dépasse 1 Mo, le maximum qu'un texto peut transporter. Joignez un fichier plus petit.",
            "thread.fileReadFailedPick":
                "Impossible de lire ce fichier. Choisissez-le de nouveau.",
            "thread.fileSizeReadFailed":
                "Impossible de lire la taille de ce fichier. Choisissez-le de "
                + "nouveau.",
            "thread.fileTypeBlocked":
                "Ce type de fichier n'est pas autorisé. Photos, vidéos, PDF et documents "
                + "seulement.",
            "thread.fileSizeLimit": "Les fichiers peuvent atteindre 25 Mo chacun.",
            "thread.mergeFirstName": "Prénom",
            "thread.mergeAddress": "Adresse",
            "thread.mergeJobDay": "Jour",
            "thread.mergeJobTime": "Heure",
            "thread.mergeMyName": "Mon prénom",
            "thread.mergeBusinessName": "Entreprise",
            "thread.mergeOurNumber": "Notre numéro",
            "thread.serverOnlyTokensNote":
                "Le jour et l'heure se remplissent à l'envoi.",
            "thread.countsAsOne": "Compte pour 1 message",
            "thread.countsAsMany": "Compte pour {count} messages",
            "thread.scheduledEditText": "Modifier le texte",
            "thread.scheduledChangeTime": "Changer l’heure",
            "thread.scheduledUpdateFailed": "Impossible de modifier ce texto programmé. Réessayez.",
            "thread.scheduledRestoreFailed": "Ce texto programmé ne peut plus être rétabli.",
            "thread.optOutHintConfirm": "Marquer comme désabonné",
            "thread.optOutHintDismiss": "Écarter la demande",
            "thread.optOutHintFailed": "Impossible de traiter la demande de désabonnement. Réessayez.",
            "thread.quietHoursAround": "Il sera environ {hour} chez ce client.",
            "thread.pickerThats": "C'est {time} {clock}",
            "thread.senderClockOwn": "Ceci est votre propre heure. {reassurance}",
            "thread.senderClockApart":
                "Ceci est votre propre heure, et le client est {delta}. "
                + "{reassurance}",
            "thread.clockSame": "à la même heure que vous",
            "thread.clockAnHourAhead": "une heure en avance sur vous",
            "thread.clockAnHourBehind": "une heure en retard sur vous",
            "thread.clockHoursAhead": "{count} heures en avance sur vous",
            "thread.clockHoursBehind": "{count} heures en retard sur vous",
            "thread.theirTimeSet": "Il est environ {time} là-bas.",
            "thread.theirTimeUnknown":
                "Il est environ {time} à votre entreprise. Nous ne connaissons pas son fuseau horaire.",
            "thread.setTheirTimezone": "Régler son fuseau horaire",
            "thread.sendAtTime": "Envoyer à {time}",
            "thread.duplicateReplyNamed": "{name} a répondu {ago}.",
            "thread.duplicateReplyAuto": "Une réponse automatique est partie {ago}.",
            "thread.agoJustNow": "à l'instant",
            "thread.agoOneMinute": "il y a 1 minute",
            "thread.agoMinutes": "il y a {count} minutes",
            "thread.agoOneHour": "il y a 1 heure",
            "thread.agoHours": "il y a {count} heures",
            "thread.agoSinceWriting": "depuis que vous avez commencé à écrire",
            "thread.bannerOptedOutTitle": "Ce client s'est désabonné",
            "thread.bannerOptedOutCarrierBody":
                "Il a texté STOP : son fournisseur bloque vos textos. Lui seul peut "
                + "annuler ce blocage, en textant START à votre numéro.",
            "thread.bannerSubscriptionTitle": "Les textos sont en pause",
            "thread.bannerSubscriptionBody":
                "Votre abonnement n'est pas actif : les textos sortants sont "
                + "bloqués. Un propriétaire peut corriger cela dans la facturation. "
                + "Les notes internes fonctionnent toujours.",
            "thread.bannerPastDueFixBody":
                "Votre dernier paiement n'a pas été accepté. Mettez à jour votre "
                + "paiement pour texter vos clients de nouveau. Les notes internes "
                + "fonctionnent toujours.",
            "thread.bannerSubscriptionFixBody":
                "Votre abonnement n'est pas actif. Relancez-le pour texter vos clients "
                + "de nouveau. Les notes internes fonctionnent toujours.",
            "thread.bannerRegistrationPendingTitle":
                "Les textos vers les États-Unis ne sont pas encore approuvés",
            "thread.bannerRegistrationPendingBody":
                "Les fournisseurs examinent encore votre inscription. Les textos "
                + "vers les numéros américains partiront dès son approbation. Les "
                + "notes internes fonctionnent toujours.",
            "thread.bannerUsTextingOffTitle":
                "Les textos vers les États-Unis ne sont pas activés pour cet espace "
                + "de travail",
            "thread.bannerUsTextingOffBody":
                "Ceci est un numéro américain, et texter les numéros américains est "
                + "une option que votre espace de travail n'a pas activée. Un "
                + "propriétaire peut l'ajouter dans les paramètres. Les appels vers "
                + "ce client fonctionnent toujours, et les notes internes aussi.",
            "thread.bannerUsTextingOffFixBody":
                "Ceci est un numéro américain. Ajoutez les textos vers les États-Unis "
                + "pour texter ce client. Les appels et les notes internes fonctionnent "
                + "toujours.",
            "thread.bannerRegistrationSuspendedTitle":
                "Les textos vers les États-Unis sont en pause",
            "thread.bannerRegistrationSuspendedBody":
                "Le fournisseur a suspendu votre inscription américaine : les "
                + "textos vers les numéros américains ne partiront pas. Nous avons "
                + "été avisés et nous nous en occupons, et vous recevrez un courriel "
                + "dès le rétablissement. Les textos canadiens, les appels et les "
                + "notes internes fonctionnent toujours.",
            "thread.bannerUsageCapTitle": "Vous avez atteint le plafond du mois",
            "thread.bannerUsageCapBody":
                "Les textos sortants sont en pause jusqu'à ce que le plafond soit "
                + "relevé ou que le mois change. Les notes internes fonctionnent "
                + "toujours.",
            "thread.bannerUsageCapFixBody":
                "Les textos se sont arrêtés au plafond que vous avez fixé : rien n'est "
                + "facturé au-delà. Relevez-le pour continuer ce mois-ci. Les notes "
                + "internes fonctionnent toujours.",
            "thread.bannerReadOnlyTitle": "Vous avez un accès en lecture seule",
            "thread.bannerReadOnlyBody":
                "Vous pouvez lire cette conversation, mais pas répondre ni laisser "
                + "de notes. Un propriétaire ou un administrateur peut modifier votre "
                + "accès.",
            "thread.bannerNumberAccessTitle":
                "Vous ne pouvez pas texter depuis ce numéro",
            "thread.bannerNumberAccessBody":
                "Vous pouvez lire cette conversation et ajouter des notes internes, "
                + "mais texter ce client exige un accès qu'un propriétaire ou un "
                + "administrateur accorde. Les appels vers ce numéro ne vous "
                + "joindront pas non plus. Demandez-le-leur si vous en avez besoin.",
            "thread.bannerOptOutHintTitle": "Il a demandé à ne plus être contacté",
            "thread.bannerOptOutHintBody":
                "Quelqu'un dans cette conversation a demandé à ne plus être "
                + "contacté. Cette demande est contraignante, peu importe la "
                + "formulation : ne répondez pas à moins d'être certain qu'il ne "
                + "s'agissait pas de cela. Pour arrêter les textos définitivement, le "
                + "client doit texter STOP.",
            "thread.outboxStale":
                "En file d'attente depuis plus d'une journée. La conversation a "
                + "peut-être évolué. Envoyez-le maintenant, ou supprimez-le.",
            "thread.outboxCannotSave": "Impossible d’enregistrer ce message pour l’envoyer. Réessayez.",
            "thread.outboxMediaLost":
                "La photo de ce message n'est plus sur cet appareil. Envoyez le "
                + "texte seul, ou supprimez-le.",
            "thread.tasksFromSource": "Tâches liées à cette source",
            "thread.callTaskSourceUnavailable": "Seuls un appel auquel on a répondu ou un message vocal enregistré peuvent devenir une tâche.",
            "thread.makeTaskFromCall": "Créer une tâche à partir de cet appel",
            "thread.callTaskTitle": "Faire un suivi avec {name}",
            "thread.markedAsSpam": "Marquée comme pourriel.",
            "thread.markedAsNotSpam": "N'est plus marquée comme pourriel.",
            "thread.spamCleared": "Merci. Nous ne signalerons plus celui-ci.",
            "thread.snoozeWhenAt": "à {time}",
            "thread.snoozeWhenTomorrow": "demain, {time}",
            "thread.snoozeWhenWeekday": "{weekday}, {time}",
            "thread.snoozeWhenDate": "le {date}",
            "thread.snoozeLeadBack": "Rappel {when}",
            "thread.snoozeLeadToast": "Je vous le rappellerai {when}",
            "thread.reminderCancelled": "Rappel annulé.",
            "thread.audioMessage": "Message audio",
            "thread.audioUnavailable": "Audio indisponible. Touchez pour réessayer.",
            "thread.louPausedForBilling":
                "Lou est en pause le temps de régler l'abonnement. Un propriétaire "
                + "peut corriger cela dans Facturation.",
            "thread.sysSomeone": "Quelqu'un",
            "thread.sysATeammate": "un membre de l'équipe",
            "thread.sysMovedTo": "{by} a fait passer ceci à {status}",
            "thread.sysStatusChanged": "{by} a changé le statut",
            "thread.sysUnassigned": "{by} a retiré l'assignation de cette conversation",
            "thread.sysAssignedTo": "{by} a assigné celle-ci à {name}",
            "thread.sysTagAdded": "{by} a ajouté l'étiquette « {name} »",
            "thread.sysTagAddedGeneric": "{by} a ajouté une étiquette",
            "thread.sysTagRemoved": "{by} a retiré une étiquette",
            "thread.sysOptedOutSystem": "{name} s'est désabonné des textos",
            "thread.sysOptedOutBy": "{by} a désabonné {name}",
            "thread.sysOptedInSystem": "{name} s'est réabonné",
            "thread.sysOptOutRevoked": "{by} a retiré le désabonnement",
            "thread.sysConsentAttested":
                "{by} a attesté du consentement à texter {name}",
            "thread.sysQuietHours":
                "{by} a envoyé pendant les heures de silence de ce client",
            "thread.sysAppointmentConfirmed": "Le client a confirmé le rendez-vous",
            "thread.sysJobRated": "Le client a noté le travail {score} sur 5",
            "thread.sysSpamMarked": "{by} a marqué cette conversation comme pourriel",
            "thread.sysSpamUnmarked": "{by} a retiré la marque de pourriel",
            "thread.sysTaskCreated": "{by} a créé une tâche",
            "thread.sysTaskAssigned": "{by} a assigné une tâche",
            "thread.sysTaskDueSet": "{by} a fixé l'échéance d'une tâche",
            "thread.sysTaskDeleted": "{by} a supprimé une tâche",
            "thread.sysNoteAttachmentAdded": "{by} a joint un fichier à une note",
            "thread.sysNoteAttachmentRemoved": "{by} a retiré un fichier d'une note",
            "thread.sysTaskAttachmentAdded": "{by} a joint un fichier à une tâche",
            "thread.sysTaskAttachmentRemoved": "{by} a retiré un fichier d'une tâche",
            "thread.sysMissedCallFrom": "Appel manqué de {name}",
            "thread.sysAutoReplySent": "Réponse automatique d'absence envoyée",
            "thread.sysPaymentRequested": "{by} a demandé {amount}",
            "thread.sysPaymentRequestedGeneric": "{by} a demandé un paiement",
            "thread.sysPaymentCancelled": "{by} a annulé la demande de {amount}",
            "thread.sysPaymentCancelledGeneric": "{by} a annulé la demande",
            "thread.sysPaymentPaid": "Le client a payé {amount}",
            "thread.sysPaymentPaidGeneric": "Le client a payé",
            "thread.sysPaymentByHand": "{by} a noté un paiement de {amount}, {how}",
            "thread.sysPaymentOwed": "{by} a noté que {amount} reste à payer",
            "thread.sysPaymentReopened": "{by} a indiqué que {amount} sont toujours dus",
            "thread.sysPaymentRefunded": "{amount} lui a été remboursé",
            "thread.sysPaymentRefundedGeneric": "L'argent lui a été remboursé",
            "thread.sysPaymentDisputed": "Sa banque a repris {amount}",
            "thread.sysPaymentDisputedGeneric": "Sa banque a repris ce paiement",
            "thread.sysPaymentDisputeWon": "Sa banque a décidé que vous gardez {amount}",
            "thread.sysPaymentDisputeLost": "Sa banque a décidé de lui rendre {amount}",
            "thread.sysPaymentDisputeWonGeneric": "Sa banque a décidé que vous gardez le paiement",
            "thread.sysPaymentDisputeLostGeneric": "Sa banque a décidé de lui rendre le paiement",
            "thread.sysPaymentWithDescription": "{line}, {description}",
            "thread.sysQuoteSent": "{by} a envoyé une soumission",
            "thread.sysQuoteAccepted": "Le client a dit oui à la soumission",
            "thread.sysQuoteDeclined": "Le client a dit non à la soumission",
            "thread.sysQuoteAcceptedBy": "{by} a noté que le client a dit oui",
            "thread.sysQuoteDeclinedBy": "{by} a noté que le client a dit non",
            "thread.sysQuoteWithdrawn": "{by} a retiré la soumission",
            "thread.sysQuoteReopened": "{by} a rouvert la soumission",
            "thread.sysQuoteDetail": "{line} : {amount}, {description}",
            "thread.sysMediaDownloadFailed": "Impossible de télécharger une pièce jointe. Demandez à la personne de la renvoyer.",
            "thread.sysMediaTooLarge":
                "Un fichier envoyé par ce client était trop gros pour être conservé. "
                + "Demandez-lui d'en envoyer un plus petit",
            "thread.sysMediaEmpty":
                "Un fichier envoyé par ce client est arrivé vide. Demandez-lui de "
                + "l'envoyer de nouveau",
            "thread.sysMediaTypeMismatch":
                "Un fichier envoyé par ce client n'était pas du type qu'il "
                + "annonçait, alors il n'a pas été conservé",
            "thread.sysMediaUnsafe":
                "Un fichier envoyé par ce client contenait quelque chose de "
                + "dangereux, alors il n'a pas été conservé. Demandez-lui une photo "
                + "ou un PDF ordinaire",
            "thread.sysMediaUnreadable":
                "Un fichier envoyé par ce client n'a pas pu être vérifié, alors il "
                + "n'a pas été conservé. Demandez-lui de l'envoyer de nouveau",
            "thread.sysMediaTooManyKept":
                "Ce message contenait plus de fichiers que nous pouvons conserver. "
                + "Les {kept} premiers ont été gardés",
            "thread.sysMediaTooMany":
                "Ce message contenait plus de fichiers que nous pouvons conserver",
            "thread.sysMediaUnsupported":
                "Un fichier envoyé par ce client ne peut pas être affiché ici. "
                + "Demandez-lui d'envoyer une photo ou un PDF",
            "thread.sysCalledNoAnswer": "Appel effectué, sans réponse",
            "thread.sysYouCalled": "Vous avez appelé",
            "thread.sysTransferredBy": "{from} a transféré l'appel à {to}",
            "thread.sysTransferredTo": "Appel transféré à {to}",
            "thread.sysTransferred": "Appel transféré",
            "thread.sysLeftVoicemail": "Message vocal laissé",
            "thread.sysWentToVoicemail": "L'appel s'est rendu à la messagerie vocale",
            "thread.sysMissedCall": "Appel manqué",
            "thread.sysAnsweredBy": "Appel répondu par {name}",
            "thread.sysAnswered": "Appel répondu",
            "thread.sysWithDuration": "{line}, {duration}",
            "domain.catchUpSectionAsked": "Ce que le client a demandé",
            "domain.catchUpSectionWeSaid": "Ce que votre équipe a répondu",
            "domain.catchUpSectionOpen": "Ce qui reste en suspens",
            "domain.catchUpAttribution":
                "Lou a lu cette conversation. Touchez une ligne pour voir le "
                + "message d'où elle vient.",
            "domain.catchUpDisabled":
                "Les résumés sont désactivés pour cet espace de travail. "
                + "Paramètres, Lou permet de les réactiver.",
            "domain.catchUpRateLimited":
                "Cela fait beaucoup de résumés d'un coup. Réessayez dans un "
                + "moment.",
            "thread.summaryOfferMessages": "{count} messages",
            "thread.summaryOfferQuietDay": "silencieuse depuis un jour",
            "thread.summaryOfferQuietDays": "silencieuse depuis {count} jours",
            "thread.summarySpam":
                "Cette conversation est marquée comme pourriel, alors Lou la saute. "
                + "Retirez la marque pour demander un résumé.",
            "thread.summaryTooShort":
                "Il n'y a pas grand-chose ici encore. Lire la conversation est "
                + "plus rapide qu'un résumé.",
            "thread.summaryOverCap":
                "Les résumés de ce mois-ci sont épuisés. Ils reprennent le mois "
                + "prochain. Lisez la conversation.",
            "thread.summaryUnreachable":
                "Impossible de joindre Lou pour l'instant. Réessayez, ou lisez la "
                + "conversation.",
            "thread.summaryUnusable":
                "Rien de ce que Lou a écrit ne concordait avec la conversation, "
                + "alors il n'a rien dit. Lisez la conversation.",
            "thread.summaryForbidden":
                "Votre rôle ne permet pas de demander un résumé. Ils puisent "
                + "dans le budget d'IA partagé de l'espace de travail. Un "
                + "propriétaire ou un administrateur peut modifier cela, et la "
                + "conversation est entièrement ici.",
            "thread.summaryNotFound":
                "Cette conversation n'est plus là. Fermez-la et rouvrez-la.",
            "thread.summaryNetwork":
                "Impossible de joindre Loonext. Vérifiez votre connexion, puis "
                + "réessayez.",
            "thread.summaryPaused":
                "Les résumés sont en pause pour le moment. Réessayez sous peu, "
                + "ou lisez la conversation.",
            "thread.summaryNone":
                "Aucun résumé cette fois-ci. Réessayez, ou lisez la "
                + "conversation.",
            "thread.summaryStopNotice":
                "Ce client a texté STOP. Rien ne peut lui être envoyé, peu importe "
                + "ce qui est écrit ici.",
            "thread.summaryOptedOutNotice":
                "Ce client est désabonné. Rien ne peut lui être envoyé, peu "
                + "importe ce qui est écrit ici.",
            "thread.summaryLeftAloneNotice":
                "Quelqu'un ici a demandé à ne plus être contacté. Vérifiez la "
                + "conversation avant de répondre.",
            "thread.summaryRecentStretch":
                "Ceci est la partie récente de la conversation, pas la totalité.",
            "thread.wrapUpFailTooLong":
                "C'était plus long que deux minutes. Dites la version courte et Lou "
                + "la transcrira.",
            "thread.wrapUpFailDisabled":
                "La dictée des comptes rendus est désactivée pour cet espace de "
                + "travail. Paramètres, IA permet de la réactiver.",
            "thread.wrapUpFailOverCap":
                "La dictée de ce mois-ci est épuisée. Elle reprend le mois prochain. "
                + "Tapez la note entre-temps.",
            "thread.wrapUpFailUnreachable":
                "Impossible de joindre Lou pour l'instant. Réessayez, ou tapez la "
                + "note.",
            "thread.wrapUpFailUnusable":
                "Rien de ce qui est revenu ne ressemble à des mots. Réessayez plus "
                + "près du micro, ou tapez la note.",
            "thread.wrapUpFailDefault":
                "Cela n'est pas revenu sous forme de mots. Tapez la note à la "
                + "place.",
            "thread.wrapUpRefusalCallInProgress":
                "Terminez d'abord l'appel. Lou transcrit ce que vous dites ensuite, "
                + "jamais l'appel.",
            "thread.wrapUpRefusalMicDenied":
                "Loonext a besoin du micro pour prendre un compte rendu. "
                + "Autorisez-le dans Réglages › Loonext, ou tapez la note.",
            "thread.wrapUpRefusalMicJustGranted":
                "Le micro est activé. Maintenez-le et redites-le.",
            "thread.wrapUpRefusalCouldNotStart":
                "Impossible de démarrer l'enregistrement. Tapez la note à la place.",
        ]
    )
}

package com.loonext.android.core.i18n

/**
 * #228 — the conversation: its timeline, its composer, and the files that ride
 * on both (`features/thread`, `features/compose`, `features/attachments`).
 *
 * The busiest surface in the product, so it is also the one where a half-English
 * screen is most obvious: a crew member reads this all day and reads the
 * settings index twice a year.
 *
 * The register is `CommonStrings`': Quebec French, VOUVOIEMENT, accents spelled
 * normally, a space before `:`. Product names (Loonext, Lou, Stripe, Telnyx) and
 * the carrier keywords (STOP / START / HELP / URGENT) are never translated — a
 * carrier matches on the keyword, and a customer who is told to text "ARRÊT"
 * will not be unsubscribed by anybody.
 *
 * The shared vocabulary, so the phone and the laptop agree word for word:
 * texto · conversation · client · équipe · espace de travail · numéro · tâche ·
 * rappel · soumission · acompte · forfait · facturation · paramètres ·
 * boîte de réception.
 */
object ThreadStrings : AppStrings.Section {
    override val en = mapOf(
        // #287 — the quote strip. Lifted verbatim from web's catalogue so
        // the clients say one thing; pinned by QuoteCopyParityTest.
        "quotes.statusDraft" to
            "Not sent",
        "quotes.statusSent" to
            "Not opened yet",
        "quotes.statusViewed" to
            "Opened, no answer",
        "quotes.statusAccepted" to
            "Said yes",
        "quotes.statusDeclined" to
            "Said no",
        "quotes.statusWithdrawn" to "Withdrawn",
        "quotes.withdraw" to "Withdraw",
        "quotes.withdrawTitle" to "Withdraw this quote?",
        "quotes.withdrawDetail" to "The customer will no longer be able to accept it.",
        "quotes.undoAcceptance" to "Undo their yes",
        "quotes.undoAcceptanceDetail" to "The quote goes back to how it was.",
        "quotes.markAccepted" to "They said yes",
        "quotes.nameSaidYes" to "{name} said yes",
        "quotes.markDeclined" to "They said no",
        "quotes.declineReason" to "Why they said no",
        "quotes.declineCrewDetail" to "The customer will no longer be able to accept this quote.",
        "quotes.deleteDraft" to "Delete quote",
        "quotes.deleteDraftDetail" to "This removes the unsent quote from the conversation.",
        "quotes.statusExpired" to
            "Expired",
        "quotes.outstandingTitle" to
            "Quotes to follow up",
        "quotes.showAll" to "Show all {count}",
        "quotes.remind" to "Send a reminder",
        "quotes.reminded" to "Reminded",
        "quotes.reminderLost" to "Reminder not delivered",
        "quotes.remindChoice" to "Remind them after {first} and {last} days",
        "quotes.reminderOn" to "reminder {day}",
        "quotes.stopReminders" to "Stop reminders",
        "quotes.remindersStopped" to "Reminders stopped",
        "quotes.opened" to "Opened",
        "quotes.change" to "Change",
        "quotes.quoteAgain" to "Quote again",
        "quotes.replaces" to "Sending this withdraws the quote they have now.",
        "quotes.bookWork" to "Book the work",
        "quotes.lineFor" to "Quote for {amount}",
        "quotes.booked" to "Booked",
        "quotes.settledAt" to "{amount}, nothing left to bill",
        "quotes.sendQuote" to "Send quote",
        "quotes.askForPayment" to "Ask for payment",
        "quotes.toBill" to "{amount} to bill",
        "quotes.unbilled" to "To bill",
        "quotes.waiting" to "Waiting",
        "quotes.settle" to "Nothing left to bill",
        "quotes.unsettle" to "Still to bill",
        "quotes.newQuote" to
            "New quote",
        "quotes.quoteFor" to "Quote for {name}",
        "quotes.sendFor" to
            "Send for {amount}",
        "quotes.sending" to
            "Sending…",
        "quotes.saveDraft" to
            "Save draft",
        "quotes.saving" to
            "Saving…",
        "quotes.amountLabel" to
            "Amount",
        "quotes.descriptionLabel" to
            "The work",
        "quotes.expiresInDays" to
            "The price holds for {days} days.",
        "quotes.pricesExpireInDays" to "The prices hold for {days} days.",
        "quotes.needAmount" to
            "Put a number in, and make it more than zero.",
        "quotes.needDescription" to
            "Say what the work is. The customer sees this.",
        "quotes.addPrice" to "Add another price",
        "quotes.priceName" to "Option",
        "quotes.priceNameOf" to "Name of price {number}",
        "quotes.priceAmountOf" to "Amount of price {number}",
        "quotes.removePrice" to "Remove price {number}",
        "quotes.needPriceNames" to "Give each price a name. The customer picks between them.",
        "quotes.priceRange" to "{low} to {high}",
        "quotes.leadSaidNoToPrices" to "Said no to every price",
        "quotes.whichPrice" to "Which price did they say yes to?",
        // --- The thread itself -------------------------------------------
        "thread.notFound" to "This conversation doesn't exist or was removed.",
        "thread.backToInbox" to "Back to inbox",
        "thread.noMessages" to "No messages yet.",
        "thread.messageGone" to "That message is no longer here.",
        "thread.jumpToLatest" to "Jump to latest",
        "thread.newMessagePill" to "New message",
        "thread.copied" to "Copied.",
        "thread.callWithLoonext" to "Call with Loonext",
        "thread.textPhoneNumber" to "Text",
        "thread.more" to "More",
        "thread.callContact" to "Call {name}",
        "thread.optedOut" to "Opted out",
        "thread.conversationFallback" to "Conversation",
        "thread.photo" to "Photo",
        "thread.openPhoto" to "Open photo",
        "thread.zoomIn" to "Zoom in",
        "thread.zoomOut" to "Zoom out",
        "thread.resetZoom" to "Reset zoom",
        "thread.saveAttachment" to "Save",
        "thread.savingAttachment" to "Saving…",
        "thread.mediaSaveFailed" to "Couldn't save. Retry",
        "thread.mediaRetry" to "Didn't load. Retry",
        "thread.teammate" to "Teammate",
        "thread.youSuffix" to " (you)",
        "thread.selected" to "Selected",
        "thread.micNeededForCalls" to
            "Loonext needs the microphone to place calls. " +
            "Allow it in Settings › Apps › Loonext › Permissions.",

        // --- Status ------------------------------------------------------
        "thread.statusNew" to "New",
        "thread.statusOpen" to "Open",
        "thread.statusWaiting" to "Waiting on them",
        "thread.statusClosed" to "Closed",

        // --- Day dividers -------------------------------------------------
        "thread.dayToday" to "Today",
        "thread.dayYesterday" to "Yesterday",

        // --- Queued sends (#234) -------------------------------------------
        "thread.deleteQueuedTitle" to "Delete this message?",
        "thread.deleteQueuedBody" to
            "It hasn't been sent, and deleting it here is the only copy gone.",
        "thread.keepIt" to "Keep it",
        "thread.queuedOffline" to "Queued. Will send when you're back online",
        "thread.outboxQueued" to "Queued",
        "thread.outboxNotSent" to "Not sent",
        "thread.outboxNoticeBody" to "Open the conversation to review your message.",
        // D226: notes and ticks made with no signal.
        "thread.noteWaiting" to "Waiting for a signal",
        "thread.noteCannotKeep" to "Couldn’t keep this note on your phone. Try again.",
        "thread.deleteNoteTitle" to "Delete this note?",
        "thread.deleteNoteBody" to "What isn’t saved yet is only on this phone.",
        "thread.outboxNoteNotSaved" to "Your note didn’t save",
        "thread.outboxNoteNoticeBody" to "Open it to see why.",
        // D351: a first text or a new task made with no signal.
        "thread.keptText" to "Saved on this phone. It sends when there’s a signal.",
        "thread.keptLaterText" to "Saved on this phone. It’s scheduled when there’s a signal.",
        "thread.keptTask" to "Saved on this phone. It’s added when there’s a signal.",
        "thread.deleteKeptTextBody" to "It hasn’t been sent.",
        "thread.deleteKeptTaskTitle" to "Delete this task?",
        "thread.deleteKeptTaskBody" to "It hasn’t been added yet.",
        "thread.taskNotAdded" to "Not added",
        "thread.outboxFirstTextNoticeBody" to "Open your inbox to see why.",
        "thread.outboxTaskNotAdded" to "Your new task wasn’t added",
        "thread.outboxTaskNoticeBody" to "Open your tasks to see why.",
        "thread.outboxTickNotSaved" to "A task you changed didn’t save",
        "thread.outboxTickNoticeBody" to "Open it to see where it stands.",
        "thread.sending" to "Sending…",
        "thread.sent" to "Sent",
        "thread.delivered" to "Delivered",
        "thread.send" to "Send",
        "thread.sendNow" to "Send now",
        "thread.sendAgain" to "Send again",
        "thread.finishCurrentDraft" to "Finish or clear your current draft first.",
        "thread.oneAttachment" to "1 attachment",
        "thread.manyAttachments" to "{count} attachments",

        // --- Tags ----------------------------------------------------------
        "thread.tags" to "Tags",
        "thread.addTag" to "Add tag",
        "thread.removeTag" to "Remove tag {name}",
        "thread.addOrCreateTag" to "Add or create a tag",
        "thread.findTag" to "Find a tag",
        "thread.findInThread" to "Find in conversation",
        "thread.findSearching" to "Searching…",
        "thread.findError" to "Search failed",
        "thread.findMatches" to "{count} matches",
        "thread.findPosition" to "{position} of {count}",
        "thread.findPrevious" to "Previous match",
        "thread.findNext" to "Next match",
        "thread.findClose" to "Close search",
        "thread.create" to "Create",
        "thread.add" to "Add",
        "thread.didYouMean" to "Did you mean \"{name}\"?",
        "thread.tagsLocked" to
            "No tag by that name. Ask an admin to add it. This workspace keeps " +
            "a set list.",
        "thread.noTagsCreate" to "No tags yet. Create the first one above.",
        "thread.noTagsAdmin" to "No tags yet. An admin adds the first one.",
        "thread.attached" to "Attached",

        // --- Opt-out (#407) --------------------------------------------------
        "thread.optOutTitle" to "Stop texts to this number?",
        "thread.optOutBody" to
            "This blocks future texts to this number and records the opt-out in the conversation.",
        "thread.optOut" to "Stop texting",

        // --- Block a number (#696) -------------------------------------------
        "thread.blockTitle" to "Block this number?",
        "thread.blockBody" to
            "Future texts and calls from this number go straight to spam. " +
            "You can still text them.",
        "thread.blockConfirm" to "Block",
        "thread.numberBlocked" to "Number blocked",
        "thread.numberUnblocked" to "Number unblocked",
        "thread.blockedBadge" to "Blocked",

        // --- Delete to the Trash (#691) --------------------------------------
        "thread.deleteMessage" to "Delete message",
        "thread.deleteNote" to "Delete note",
        "thread.deleteTextTitle" to "Delete this text?",
        "thread.deleteTextBody" to
            "It is removed from Loonext only. {name} already has this text on their phone, " +
            "and deleting it here can't take it back.",
        "thread.deleteConfirm" to "Delete",
        "thread.messageDeleted" to "Message deleted",
        "thread.noteDeleted" to "Note deleted",
        "thread.deleteConversation" to "Delete conversation",
        "thread.deleteConversationTitle" to "Delete this conversation?",
        "thread.deleteConversationBody" to
            "Messages, calls, voicemails and tasks with {name} move to the Trash. " +
            "Scheduled texts and reminders stop while the conversation is there. " +
            "Their opt-out status is kept. Texts you already sent stay on their phone.",
        "thread.conversationDeleted" to "Conversation deleted",
        "thread.conversationDeletedHint" to "It stays in the Trash for 30 days.",
        "thread.restoreFailed" to "Couldn't restore it. Try again, or open Trash from your account.",
        // --- Mute and follow (#694) ------------------------------------------
        "thread.mute1h" to "For 1 hour",
        "thread.mute8h" to "For 8 hours",
        "thread.mute1w" to "For 1 week",
        "thread.muteForever" to "Until I unmute",
        "thread.mutedBadge" to "Muted",
        "thread.following" to "Following",
        "thread.notUrgentToast" to "Not urgent any more",
        "thread.mutedUntil" to "Muted until {when}",
        "thread.mutedToast" to "Muted. @mentions and assignments still reach you.",
        "thread.unmutedToast" to "Notifications back on for this conversation",
        "thread.follow" to "Follow conversation",
        "thread.followedToast" to "Following. You will hear about every new message.",
        "thread.unfollowedToast" to "No longer following",
        "thread.revokeTitle" to "Remove the opt-out?",
        "thread.revokeBody" to
            "You'll be able to text this customer again. Only do this if they " +
            "asked to hear from you.",
        "thread.removeOptOut" to "Remove opt-out",
        "thread.carrierStopNote" to
            "This customer texted STOP. Only they can undo it, by texting START " +
            "to your number.",

        // --- Assignment ------------------------------------------------------
        "thread.assignTo" to "Assign to",
        "thread.assignedTo" to "Assigned to {name}",
        "thread.unassigned" to "Unassigned",

        // --- Spam (#250) -----------------------------------------------------
        "thread.spam" to "Spam",
        "thread.spamTitle" to "This looks like spam",
        "thread.notSpam" to "Not spam",
        "thread.spamBody" to
            "We didn't send a notification for it. Nothing is hidden, and you " +
            "can reply as normal.",

        // --- Snooze (#293) ----------------------------------------------------
        "thread.cancelReminder" to "Cancel the reminder",
        "thread.pickADate" to "Pick a date…",
        "thread.remindMe" to "Remind me",
        "thread.whyOptional" to "Why? (optional)",

        // --- Pinned ------------------------------------------------------------
        "thread.pinnedCount" to "Pinned ({count})",
        "thread.pinnedJump" to "Jump to pinned message",
        "thread.collapse" to "Collapse",

        // --- Timeline visibility -------------------------------------------------

        // --- Message bubbles + long-press actions ---------------------------------
        "thread.messageAuthorPrefix" to "{name}:",
        // #725: what stands where a teammate's name would on an automated text.
        "thread.sentAutomatically" to "Sent automatically",
        "thread.sentAutomaticallyBy" to "Sent automatically: {automation}",
        "thread.automationAwayReply" to "Away reply",
        "thread.automationHelpReply" to "Help reply",
        "thread.automationOffRamp" to "Moved-number reply",
        "thread.automationEmergencyAck" to "Urgent reply",
        "thread.automationMissedCallText" to "Missed-call text",
        "thread.automationJobRating" to "Rating request",
        "thread.automationReminder" to "Appointment",
        "thread.automationFrontDesk" to "New customer questions",
        "thread.automationQuoteReminder" to "Quote reminder",
        "thread.openTask" to "Open task",
        "thread.markDone" to "Mark done",
        "thread.markNotDone" to "Mark not done",
        "thread.makeAnotherTask" to "Make another task",
        // Spoken, never drawn: a screen reader hears a customer's text arrive and a send fail.
        "thread.announceIncoming" to "New message: {body}",
        "thread.announceFailed" to "Message not delivered. Retry is on the message.",
        "thread.photoUnavailable" to "Photo unavailable. Tap to retry.",
        "thread.copyText" to "Copy text",
        "thread.selectMessageText" to "Select text",
        "thread.done" to "Done",

        // --- Make a task (#214) ------------------------------------------------
        "thread.newTask" to "New task",
        "thread.taskTitleFallback" to "Follow up",
        "thread.pickATime" to "Pick a time…",

        // --- Contact panel (#165 / #301) -----------------------------------------
        "thread.openContact" to "Open contact",
        "thread.sectionPreferences" to "Preferences",
        "thread.numberCopied" to "Number copied",
        "thread.sectionConsent" to "Consent",
        "thread.sectionLeadSource" to "Where they came from",
        "thread.sectionOtherConversations" to "Other conversations",
        "thread.fieldName" to "Name",
        "thread.addName" to "Add a name",
        "thread.fieldAddress" to "Address",
        "thread.addAddress" to "Add an address",
        "thread.fieldNotes" to "Notes",
        "thread.notesPlaceholder" to
            "Gate code, dog's name, preferred arrival window…",
        "thread.leadFromLine" to "{name}, the number they called",
        "thread.leadSaidSo" to "{name}, somebody said so",
        "thread.leadAsk" to "Not asked yet. Ask them how they heard about you.",
        "thread.addLeadSource" to "Add a source",
        "thread.dontKnow" to "Don't know",
        "thread.priorLoadFailed" to "Couldn't load prior conversations.",

        // --- The catch-up card (#247) ----------------------------------------------
        "thread.summaryReading" to "Reading the conversation…",
        "thread.summaryReady" to "Lou's catch-up",
        "thread.summaryHide" to "Hide",
        "thread.summaryRetry" to "Try the catch-up again",
        "thread.summaryOffer" to "Catch me up",
        // #716: the one-line offer above the composer, and the pins' count label.
        "thread.notNow" to "Not now",
        "thread.summaryTruncated" to
            "The conversation is longer than this. Lou read the most recent part.",
        "thread.summaryLineAria" to "{text}. Open the message this came from.",

        // --- Scheduled strip (#233) ---------------------------------------------
        "thread.scheduledWaiting" to "Waiting",
        "thread.scheduledGoesOut" to "Goes out {when}",
        "thread.scheduledGoingOut" to "Going out now",
        "thread.scheduledMarkTold" to "Mark as told",
        "thread.scheduledDontSend" to "Don't send",

        // --- Asking for payment (#224), the parts payments.* does not carry --------
        "thread.askAmountLabel" to "Amount in {currency}",
        "thread.askDefaultDescription" to "Deposit",
        "thread.yourBusiness" to "Your business",

        // --- Photos & files (#165 / #317) ------------------------------------------
        "thread.photosAndFiles" to "Photos and files",
        "thread.galleryImages" to "Photos",
        "thread.galleryFiles" to "Files",
        "thread.noPhotosLoaded" to "No photos loaded yet.",
        "thread.noPhotosYet" to "No photos yet",
        "thread.noFilesLoaded" to "No files loaded yet.",
        "thread.noFilesYet" to "No files yet",
        "thread.loadMore" to "Load more",
        "thread.noAppForFile" to "No app on this device can open that file.",
        "thread.fileActions" to "Actions for {name}",
        "thread.addingFiles" to "Adding files…",
        "thread.deleteFile" to "Delete file",
        "thread.deleteFileTitle" to "Delete this file?",
        "thread.deleteFileNamedBody" to "\"{name}\" goes to the Trash. An owner or admin can restore it for 30 days.",
        "thread.deleteFileBody" to "It goes to the Trash. An owner or admin can restore it for 30 days.",
        "thread.reportThisFile" to "Report this file",
        "thread.reportPhotoAction" to "Report this photo",
        "thread.reportFileTitle" to "Report this file?",
        "thread.reportFileBody" to
            "Nobody on your team will be able to open {name} until an owner or " +
            "admin releases it. Nothing is deleted.",
        "thread.reporting" to "Reporting…",
        "thread.reportFile" to "Report file",
        "thread.reportFileFailed" to "Couldn't report that file. Try again.",
        "thread.fileOnHold" to "On hold",
        "thread.fileOnHoldTitle" to "This file is on hold",
        "thread.fileOnHoldReason" to "Someone on your team reported it, so nobody can open it.",
        "thread.fileOnHoldWho" to "An owner or admin can release it.",
        "thread.releaseFile" to "Release file",
        "thread.playAudio" to "Play audio message",
        "thread.pauseAudio" to "Pause audio message",

        // --- The composer ------------------------------------------------------------
        "thread.noteFrom" to "Note from {name}",
        "thread.noteOwn" to "Note",
        "thread.task" to "Task",
        "thread.openTaskAria" to "Open the task: {title}",
        "thread.leadPaid" to "{amount} paid",
        "thread.leadDisputed" to "Disputed {amount}",
        "thread.leadSaidYes" to "Said yes to {amount}",
        "thread.leadToBill" to "Done, {amount} to bill",
        "thread.leadSaidNo" to "Said no to {amount}",
        "thread.leadWithdrawn" to "Quote for {amount}, withdrawn",
        "thread.leadExpired" to "Quote for {amount}, expired",
        "thread.leadNotSent" to "Quote for {amount}, not\u00A0sent",
        "thread.leadQuoteFailed" to "Quote for {amount}, not\u00A0delivered",
        "thread.leadRequestFailed" to "Request for {amount}, not\u00A0delivered",
        "thread.leadNoAnswer" to "Quote for {amount}, no answer yet",
        "thread.leadQuoteReminderFailed" to "Quote for {amount}, reminder not\u00A0delivered",
        "thread.leadOwedReminderFailed" to "{amount} owed, reminder not\u00A0delivered",
        "thread.leadOwedDay" to "{amount} owed for 1 day",
        "thread.leadOwedDays" to "{amount} owed for {days} days",
        "thread.leadAndMore" to "{what}, and {count} more",
        "thread.leadOnTheWay" to "{name} arrives about\u00A0{time}",
        "thread.leadYouOnTheWay" to "You arrive about\u00A0{time}",
        "thread.leadWasBooked" to "Was booked {when}",
        "thread.leadWasDue" to "Was due {when}",
        "thread.openWorkAria" to "{line}. Open money, tasks and notes",
        "thread.workMoney" to "Money",
        "thread.workTasks" to "Tasks",
        "thread.workNotes" to "Notes",
        "thread.showDone" to "Show {count} done",
        "thread.hideDone" to "Hide done",
        "thread.addMoneyAria" to "Send a quote or ask for a payment",
        "thread.whatHappened" to "What happened",
        "thread.nothingHappened" to "Nothing yet.",
        "thread.customerDetails" to "Customer details",
        "thread.inTheirDetails" to "In their details",
        "thread.openCustomer" to "Open their money, tasks and notes",
        "thread.assignedToYou" to "Assigned to you",
        "thread.you" to "you",
        "thread.doneExcerptAttachment" to "an attachment",
        "thread.doneExcerptMessage" to "a message",
        "thread.doneMarkedDone" to "{by} marked {excerpt} done",
        "thread.doneMarkedNotDone" to "{by} marked {excerpt} not done",
        "thread.pinnedOnTop" to "Pinned to the top",
        "thread.pinnedInInbox" to "Pinned in the inbox",
        "thread.textPlaceholder" to "Text message",
        "thread.notePlaceholder" to "Note",
        "thread.noteHeading" to "Note, only your crew sees it",
        "thread.noteForTheCrew" to "Note for the crew",
        "thread.noteHeadingAlone" to "Note, the customer doesn't see it",
        "thread.noteToYourself" to "Note to yourself",
        "thread.sentTheirTime" to "{time} their time",
        "thread.alsoSentTo" to "Also sent to {names}",
        "thread.onlyCustomerGetsReply" to "Only {name} gets your reply.",
        "thread.othersFolded" to "{count} others",
        "thread.backToTexting" to "Back to texting",
        "thread.addToMessage" to "Add to message",
        "thread.attachFiles" to "Attach files",
        "thread.takePhoto" to "Take photo",
        "thread.recordVideo" to "Record video",
        "thread.playVideo" to "Play video",
        "thread.drawOnPhoto" to "Draw on the photo",
        "thread.videoPreparing" to "Preparing video…",
        "thread.videoReadFailed" to "Couldn't read that video. Try attaching it again.",
        "thread.videoTooLong" to "That video is too long. Keep it to about a minute.",
        "thread.photoLibrary" to "Photo library",
        "thread.photosAndVideos" to "Photos and videos",
        "thread.shareToThread" to "Share to a conversation",
        "thread.noShareThreads" to "No conversations you can text match this search.",
        "thread.attachFilesToNote" to "Attach files to this note",
        "thread.savedReply" to "Saved reply",
        "thread.sendLater" to "Send later",
        "thread.sendMessage" to "Send message",
        "thread.saveNote" to "Save note",
        "thread.attachedPhoto" to "Attached photo",
        "thread.removePhoto" to "Remove photo",
        "thread.removeNamed" to "Remove {name}",
        "thread.attachLimitText" to "You can attach up to {max} files per text.",
        "thread.attachLimitNote" to "Notes can carry up to 10 files.",
        "thread.sendsAs" to "Sends as: ",
        "thread.countsAsOne" to "Counts as 1 message",
        "thread.countsAsMany" to "Counts as {count} messages",
        "thread.callThemInstead" to "Call them instead",
        "thread.updatePayment" to "Update payment",
        "thread.openBilling" to "Open billing",
        "thread.addUsTexting" to "Add US texting",
        "thread.raiseCap" to "Raise the cap",
        "thread.reportThis" to "Report this",

        // --- The send boundary (#408) ---------------------------------------------
        "thread.collisionTitle" to "Somebody already answered",
        "thread.collisionAsk" to " Send yours as well?",
        "thread.sendAnyway" to "Send anyway",
        "thread.letMeLook" to "Let me look",

        // --- Lou in the composer ----------------------------------------------------
        "thread.draftWithLou" to "Draft with Lou",
        "thread.finishWithLou" to "Finish with Lou",
        "thread.drafting" to "Drafting…",
        "thread.lousDrafts" to "Lou's drafts",
        "thread.dismiss" to "Dismiss",
        "thread.louNeedsBusiness" to
            "Lou doesn't know what you do yet. Tell it, and drafts get specific.",

        // --- The dictated wrap-up (#507) ----------------------------------------------
        "thread.holdToDictate" to "Hold to say what the call was about",
        "thread.wrapUpRecording" to
            "Say what the call was about: {elapsed}. Let go when you're done.",
        "thread.wrapUpWriting" to "Writing your words down…",
        "thread.wrapUpLost" to
            "That recording was lost. Something else may have taken the " +
            "microphone. Try again, or type the note.",
        "thread.micAllowed" to
            "Microphone allowed. Hold it and say what the call was about.",
        "thread.micDeniedWrapUp" to
            "Loonext needs the microphone to write down a spoken wrap-up. Type " +
            "the note instead, or allow it in Settings › Apps › Loonext › " +
            "Permissions.",
        "thread.micStartFailed" to
            "Couldn't start the microphone. Something else may be using it. " +
            "Type the note instead.",

        // --- Mentions -------------------------------------------------------------------
        "thread.mentionTeammate" to "Mention a teammate",
        "thread.noMentionable" to "No teammates can see this conversation.",

        // --- Presence -------------------------------------------------------------------
        "thread.presenceUnnamed" to "A teammate",
        "thread.presenceViewingOne" to "{name} is also here",
        "thread.presenceViewingTwo" to "{first} and {second} are also here",
        "thread.presenceViewingMany" to "{count} teammates are also here",
        "thread.presenceReplyingOne" to "{name} is replying…",
        "thread.presenceReplyingTwo" to "{first} and {second} are replying…",
        "thread.presenceReplyingMany" to "{count} people are replying…",

        // --- Saved replies (#274 / #475) ----------------------------------------------
        "thread.savedReplies" to "Saved replies",
        "thread.noTemplates" to "No saved replies yet. Add them in Settings.",
        "thread.nothingMatches" to "Nothing matches.",
        "thread.searchTemplates" to "Search saved replies…",

        // --- Send later (#233 / #539) ---------------------------------------------------
        "thread.scheduledEditText" to "Edit text",
        "thread.scheduledChangeTime" to "Change time",
        "thread.scheduledUpdateFailed" to "That scheduled text could not be updated. Try again.",
        "thread.scheduledRestoreFailed" to "That scheduled text can no longer be restored.",
        "thread.optOutHintConfirm" to "Mark opted out",
        "thread.optOutHintDismiss" to "Dismiss request",
        "thread.optOutHintFailed" to "Could not resolve the opt-out request. Try again.",
        "thread.next" to "Next",
        "thread.sendAt" to "Send at",
        "thread.schedule" to "Schedule",
        "thread.quietHoursTitle" to "That lands late where they are",
        "thread.scheduleAnyway" to "Schedule it anyway",
        "thread.pickAnotherTime" to "Pick another time",

        // --- Marking up a photo (#294) ---------------------------------------------------
        "thread.markupTitle" to "Point at something",
        "thread.workPhaseAria" to "What these photos show",

        // --- What a file is, in a chip or a bubble (#189) ---------------------------------
        "thread.mmsKindImage" to "Image",
        "thread.mmsKindAudio" to "Audio",
        "thread.mmsKindVideo" to "Video",
        "thread.mmsKindContact" to "Contact card",
        "thread.mmsKindCalendar" to "Calendar invite",
        "thread.mmsKindDocument" to "PDF",
        "thread.mmsKindText" to "Text file",
        "thread.mmsKindFile" to "File",

        // --- Starting a conversation (#183) ------------------------------------------------
        "thread.newTextTitle" to "New text",
        "thread.numberNotReady" to "Your number isn't ready yet.",
        "thread.numberNotReadyBody" to "You can start a conversation once it's active.",
        "thread.toLabel" to "To",
        "thread.messageLabel" to "Message",
        "thread.recipientPlaceholder" to "Name or phone number",
        "thread.clearRecipient" to "Clear recipient",
        "thread.noContactMatch" to
            "No match in contacts. This starts a new conversation.",
        "thread.willText" to "Will text {number}",
        "thread.fromNumber" to "From: {number}",
        "thread.fromLabel" to "From",
        "thread.sendText" to "Send text",
        "thread.lateThereTitle" to "It's late where they are",
        "thread.lateThereBody" to "It's {time} at this number. Send anyway?",
        "thread.lateThereUnknown" to "between 8pm and 8am",
        "thread.wait" to "Wait",
        "thread.theirTimeAskFirst" to
            "It's {time} for this customer. We'll ask before sending.",
        "thread.theirTime" to "It's {time} for them.",

        // --- The banner that stands in for the composer (#315/#363/#396/#423) ---
        //
        // Nine states, each a TITLE and a BODY. Web says each of these in one
        // line; a phone has room for both, and the title is what gets read at a
        // glance while the body is what somebody acts on. The tails these carry
        // and web's do not — "Internal notes still work" — are true only here,
        // where the note composer stays on screen underneath the banner.
        "thread.bannerOptedOutTitle" to "This customer opted out",
        "thread.bannerOptedOutCarrierBody" to
            "They texted STOP, so their carrier is blocking your texts. Only " +
            "they can undo it, by texting START to your number.",
        "thread.bannerOptedOut" to "This customer is marked opted out.",
        "thread.bannerReadOnlyTitle" to "You have view-only access",
        "thread.bannerReadOnlyBody" to
            "You can read this conversation but not reply or leave notes. An " +
            "owner or admin can change your access.",
        "thread.bannerNumberAccessTitle" to "You can't text from this number",
        "thread.bannerNumberAccessBody" to
            "You can read this conversation and add internal notes, but texting " +
            "this customer needs access an owner or admin grants. Calls to this " +
            "number won't ring you either. Ask them if you need it.",
        "thread.bannerSubscriptionTitle" to "Texting is paused",
        "thread.bannerSubscriptionBody" to
            "Your subscription isn't active, so outbound texts are blocked. An " +
            "owner can fix this in billing. Internal notes still work.",
        "thread.bannerPastDueFixBody" to
            "Your last payment didn't go through. Update your payment to text " +
            "customers again. Internal notes still work.",
        "thread.bannerSubscriptionFixBody" to
            "Your subscription isn't active. Restart it to text customers again. " +
            "Internal notes still work.",
        "thread.bannerRegistrationPendingTitle" to "US texting isn't approved yet",
        "thread.bannerRegistrationPendingBody" to
            "Carriers are still reviewing your registration. Texts to US numbers " +
            "will send once it's approved. Internal notes still work.",
        "thread.bannerUsTextingOffTitle" to "US texting isn't on for this workspace",
        "thread.bannerUsTextingOffBody" to
            "This is a US number, and texting US numbers is an add-on your " +
            "workspace hasn't turned on. An owner can add it in settings. Calls " +
            "to this customer still work, and internal notes still work.",
        "thread.bannerUsTextingOffFixBody" to
            "This is a US number. Add US texting to text this customer. Calls and " +
            "internal notes still work.",
        "thread.bannerRegistrationSuspendedTitle" to "US texting is paused",
        "thread.bannerRegistrationSuspendedBody" to
            "The carrier paused your US registration, so texts to US numbers " +
            "won't send. We've been told and we're on it, and you'll get an " +
            "email when it's back. Canadian texts, calls and internal notes all " +
            "still work.",
        "thread.bannerUsageCapTitle" to "You've hit this month's cap",
        "thread.bannerUsageCapBody" to
            "Outbound texts pause until the cap is raised or the month rolls " +
            "over. Internal notes still work.",
        "thread.bannerUsageCapFixBody" to
            "Texts stopped at the cap you set, so nothing bills past it. Raise the " +
            "cap to keep texting this month. Internal notes still work.",
        "thread.bannerOptOutHintTitle" to "They asked not to be contacted",
        "thread.bannerOptOutHintBody" to
            "Someone on this conversation asked to be left alone. That request is " +
            "binding however it's worded, so don't reply unless you're sure it " +
            "wasn't one. To stop texts for good, they need to text STOP.",

        // --- Staging a photo or a file (#189 / #262 / D19) ---------------------
        // The file's name is INTERPOLATED rather than glued on the front: the
        // subject is not where every language starts its sentence.
        "thread.thatFile" to "That file",
        "thread.mmsUnsupportedFile" to
            "{name} isn't something a text can carry. Try a photo, video, " +
            "audio clip, contact card, or PDF.",
        "thread.mmsFileEmpty" to "{name} is empty.",
        "thread.mmsFileTooBig" to "{name} is over 1 MB, the most a text can carry. Attach a smaller file.",
        "thread.photoReadFailed" to "Couldn't read that photo. Try attaching it again.",
        "thread.imageCantBeSent" to "That image can't be sent. Try a different photo.",
        "thread.fileReadFailedPick" to "Couldn't read that file. Try picking it again.",
        "thread.fileSizeReadFailed" to
            "Couldn't read that file's size. Try picking it again.",
        "thread.fileTypeBlocked" to
            "That file type isn't allowed. Photos, videos, PDFs, and documents only.",
        "thread.fileSizeLimit" to "Files can be up to 25 MB each.",

        // --- Merge fields (#274) ------------------------------------------------
        // What each blank in a template is called.
        "thread.mergeFirstName" to "First name",
        "thread.mergeAddress" to "Address",
        "thread.mergeJobDay" to "Day",
        "thread.mergeJobTime" to "Time",
        "thread.mergeMyName" to "My name",
        "thread.mergeBusinessName" to "Business",
        "thread.mergeOurNumber" to "Our number",
        "thread.serverOnlyTokensNote" to "The day and time fill in when you send.",

        // --- What the two multipart doors throw (D19 / #507) --------------------
        "thread.signedOut" to "You're signed out.",
        "thread.cantReachLoonext" to "Can't reach Loonext. Check your connection.",

        // --- Send later: whose clock (#233 / #539) ------------------------------
        // `{reassurance}`, `{clock}` and `{source}` are held by core/scheduled
        // and core/time, which are not this section's to translate — the
        // sentence around them is.
        "thread.sendLaterClock" to "Send later, {clock}",
        "thread.sendLaterYours" to "{time} for you",
        "thread.sendLaterWorkspaceClock" to "Send later, your workspace's time",
        "thread.quietHoursAround" to "That is around {hour} for this customer.",
        "thread.senderClockOwn" to "This is your own time. {reassurance}",
        "thread.senderClockApart" to
            "This is your own time, and they are {delta}. {reassurance}",
        "thread.clockSame" to "on the same clock",
        "thread.clockAnHourAhead" to "an hour ahead of you",
        "thread.clockAnHourBehind" to "an hour behind you",
        "thread.clockHoursAhead" to "{count} hours ahead of you",
        "thread.clockHoursBehind" to "{count} hours behind you",
        "thread.pickerThats" to "That's {time} {clock}",

        // --- The dictated wrap-up's refusals (#507 / #581) ----------------------
        "thread.wrapUpTooLong" to
            "That was longer than two minutes. Say the short version, or type the note.",
        "thread.wrapUpDisabled" to
            "Dictated wrap-ups are turned off for this workspace. Settings, AI " +
            "turns them back on.",
        "thread.louPausedForBilling" to
            "Lou is paused while the subscription is sorted out. An owner can " +
            "fix that in Billing.",
        "thread.wrapUpOverCap" to
            "This month's dictation is used up. It starts again next month. " +
            "Type the note for now.",
        "thread.wrapUpUnreachable" to
            "Couldn't write that down just now. Try again, or type the note.",
        "thread.wrapUpUnusable" to
            "Couldn't make out any words. Try again somewhere quieter, or type the note.",
        "thread.wrapUpNoWords" to "Couldn't write that down. Type the note instead.",

        // --- The audio row (#272) -----------------------------------------------
        "thread.audioMessage" to "Audio message",
        "thread.audioUnavailable" to "Audio unavailable. Tap to retry.",

        // --- Somebody already answered (#408) -----------------------------------
        "thread.duplicateReplyNamed" to "{name} replied {ago}.",
        "thread.duplicateReplyAuto" to "An automatic reply went out {ago}.",
        "thread.agoJustNow" to "just now",
        "thread.agoOneMinute" to "1 minute ago",
        "thread.agoMinutes" to "{count} minutes ago",
        "thread.agoOneHour" to "1 hour ago",
        "thread.agoHours" to "{count} hours ago",
        "thread.agoSinceWriting" to "since you started writing",

        // --- The destination clock (#225 / D49 / #539) --------------------------
        "thread.theirTimeSet" to "It's about {time} where they are.",
        "thread.theirTimeUnknown" to
            "It's about {time} at your business. We don't know their time zone.",
        "thread.setTheirTimezone" to "Set their time zone",
        "thread.sendAtTime" to "Send at {time}",

        // --- The durable outbox (#234) ------------------------------------------
        "thread.outboxStale" to
            "Queued for over a day. The conversation may have moved on. Send " +
            "it now, or delete it.",
        "thread.outboxCannotSave" to "Could not save this message to send. Try again.",
        "thread.outboxMediaLost" to
            "The photo for this message is no longer on this device. Send the " +
            "text on its own, or delete it.",

        // --- What the thread says back ------------------------------------------
        // D64: an answered call can become a task.
        "thread.tasksFromSource" to "Tasks from this source",
        "thread.makeTaskFromCall" to "Make a task from this call",
        "thread.callTaskTitle" to "Follow up with {name}",
        "thread.markedAsSpam" to "Marked as spam.",
        "thread.markedAsNotSpam" to "Marked as not spam.",
        "thread.spamCleared" to "Thanks. We won't flag this one.",
        "thread.snoozeWhenAt" to "at {time}",
        "thread.snoozeWhenTomorrow" to "tomorrow, {time}",
        "thread.snoozeWhenWeekday" to "{weekday}, {time}",
        "thread.snoozeWhenDate" to "{date}",
        "thread.snoozeLeadBack" to "Reminder {when}",
        "thread.snoozeLeadToast" to "I'll remind you {when}",
        "thread.reminderCancelled" to "Reminder cancelled.",
        "thread.undo" to "Undo",
        "trash.viewTrash" to "View Trash",

        // --- Asking for money, said back (#224 / #607) --------------------------
        "thread.askedFor" to "Asked for {amount}.",

        // --- The catch-up card's carrier note (#247 / #407) ---------------------
        "thread.summaryOptOutCarrier" to
            "They texted STOP, so their carrier is blocking your texts. Only " +
            "they can undo it.",
        "thread.summaryOptOutManual" to
            "Someone marked this customer opted out, so texts are blocked. " +
            "Internal notes still work.",
        "thread.summaryOptOutHint" to
            "Someone on this conversation asked to be left alone. That request is " +
            "binding however it's worded.",

        // --- The timeline's audit lines (Timeline.kt `eventLine`) ---------------
        //
        // Every actor is INTERPOLATED rather than concatenated, for the reason
        // web's catalogue states next to the same lines: `{by}` at the front of
        // an English sentence is not where every language puts its subject, and
        // a catalogue that hands the translator "closed this conversation" with
        // the name glued on outside cannot be translated at all.
        "thread.sysSomeone" to "Someone",
        "thread.sysATeammate" to "a teammate",
        "thread.sysMovedTo" to "{by} moved this to {status}",
        "thread.sysStatusChanged" to "{by} changed the status",
        "thread.sysUnassigned" to "{by} unassigned this conversation",
        "thread.sysAssignedTo" to "{by} assigned this to {name}",
        "thread.sysTagAdded" to "{by} added the tag \"{name}\"",
        "thread.sysTagAddedGeneric" to "{by} added a tag",
        "thread.sysTagRemoved" to "{by} removed a tag",
        "thread.sysOptedOutSystem" to "{name} opted out of texts",
        "thread.sysOptedOutBy" to "{by} opted {name} out",
        "thread.sysOptedInSystem" to "{name} opted back in",
        "thread.sysOptOutRevoked" to "{by} removed the opt-out",
        "thread.sysConsentAttested" to "{by} attested consent to text {name}",
        "thread.sysQuietHours" to "{by} sent during this customer's quiet hours",
        // #237/#313: the actor is the CUSTOMER, who has no user row, so these
        // two carry no name — crediting the crew with the customer's answer is
        // the defect they were written to avoid.
        "thread.sysAppointmentConfirmed" to "They confirmed the appointment",
        "thread.sysJobRated" to "They rated the work {score} out of 5",
        "thread.sysSpamMarked" to "{by} marked this as spam",
        "thread.sysSpamUnmarked" to "{by} marked this as not spam",
        "thread.sysTaskCreated" to "{by} created a task",
        "thread.sysTaskAssigned" to "{by} assigned a task",
        "thread.sysTaskDueSet" to "{by} set a task due date",
        "thread.sysTaskDeleted" to "{by} deleted a task",
        "thread.sysNoteAttachmentAdded" to "{by} attached a file to a note",
        "thread.sysNoteAttachmentRemoved" to "{by} removed a file from a note",
        "thread.sysTaskAttachmentAdded" to "{by} attached a file to a task",
        "thread.sysTaskAttachmentRemoved" to "{by} removed a file from a task",
        "thread.sysMissedCallFrom" to "Missed call from {name}",
        "thread.sysAutoReplySent" to "Away auto-reply sent",

        // #607 A3 — the five money lines, in the strip's vocabulary rather than
        // a second glossary for it. Asked and cancelled are things a crew member
        // does, so those carry `{by}`; paid, refunded and disputed are the
        // customer and their bank, whom the server writes with a null actor.
        "thread.sysPaymentRequested" to "{by} asked for {amount}",
        "thread.sysPaymentRequestedGeneric" to "{by} asked for a payment",
        "thread.sysPaymentCancelled" to "{by} called off the {amount} request",
        "thread.sysPaymentCancelledGeneric" to "{by} called off the request",
        "thread.sysPaymentPaid" to "They paid {amount}",
        "thread.sysPaymentPaidGeneric" to "They paid",
        "thread.sysPaymentByHand" to "{by} recorded a {amount} payment, {how}",
        "thread.sysPaymentOwed" to "{by} noted that {amount} is owed",
        "thread.sysPaymentReopened" to "{by} marked {amount} as still owed",
        "thread.sysPaymentRefunded" to "{amount} went back to them",
        "thread.sysPaymentRefundedGeneric" to "The money went back to them",
        "thread.sysPaymentDisputed" to "Their bank pulled back {amount}",
        "thread.sysPaymentDisputedGeneric" to "Their bank pulled this payment back",
        "thread.sysPaymentDisputeWon" to "Their bank decided you keep {amount}",
        "thread.sysPaymentDisputeLost" to "Their bank decided they keep {amount}",
        "thread.sysPaymentDisputeWonGeneric" to "Their bank decided you keep the payment",
        "thread.sysPaymentDisputeLostGeneric" to "Their bank decided they keep the payment",
        "thread.sysPaymentWithDescription" to "{line}, {description}",
        "thread.sysQuoteSent" to "{by} sent a quote",
        "thread.sysQuoteAccepted" to "They said yes to the quote",
        "thread.sysQuoteDeclined" to "They said no to the quote",
        "thread.sysQuoteAcceptedBy" to "{by} noted that they said yes",
        "thread.sysQuoteDeclinedBy" to "{by} noted that they said no",
        "thread.sysQuoteWithdrawn" to "{by} withdrew the quote",
        "thread.sysQuoteReopened" to "{by} reopened the quote",
        "thread.sysQuoteDetail" to "{line}: {amount}, {description}",

        /*
         * #317 — THE SEVEN REFUSAL SENTENCES. LOAD-BEARING FOR THREE CLIENTS.
         *
         * `apps/web/src/components/thread/media-refused-parity.test.ts` compares
         * these to web's and iOS's with a verbatim `includes`, and it reads THIS
         * file for Android since the copy moved out of `Timeline.kt` — the same
         * redirection web's own entry needed when its sentences left
         * `system-line.tsx`. A `"…" + "…"` wrap, which reads better and which
         * this file uses everywhere else, would split the sentence in the source
         * and the guard would report Android as the client that reworded it. So
         * these seven stay long, deliberately.
         */
        "thread.sysMediaDownloadFailed" to "An attachment could not be downloaded. Ask the sender to resend it.",
        "thread.sysMediaTooLarge" to
            "A file this customer sent was too big to save. Ask them to send a smaller one",
        "thread.sysMediaEmpty" to
            "A file this customer sent arrived empty. Ask them to send it again",
        "thread.sysMediaTypeMismatch" to
            "A file this customer sent wasn't the kind of file it claimed to be, so it wasn't saved",
        "thread.sysMediaUnsafe" to
            "A file this customer sent had something unsafe inside it, so it wasn't saved. Ask them for a photo or a plain PDF",
        "thread.sysMediaUnreadable" to
            "A file this customer sent couldn't be checked, so it wasn't saved. Ask them to send it again",
        "thread.sysMediaTooManyKept" to
            "This message came with more files than we can save. The first {kept} were kept",
        "thread.sysMediaTooMany" to
            "This message came with more files than we can save",
        "thread.sysMediaUnsupported" to
            "A file this customer sent can't be shown here. Ask them to send a photo or a PDF",

        // #273/#517 — one call event, six honest readings.
        "thread.sysCalledNoAnswer" to "Called, no answer",
        "thread.sysYouCalled" to "You called",
        "thread.sysTransferredBy" to "{from} transferred the call to {to}",
        "thread.sysTransferredTo" to "Call transferred to {to}",
        "thread.sysTransferred" to "Call transferred",
        "thread.sysLeftVoicemail" to "Left a voicemail",
        "thread.sysWentToVoicemail" to "Call went to voicemail",
        "thread.sysMissedCall" to "Missed call",
        "thread.sysAnsweredBy" to "Call answered by {name}",
        "thread.sysAnswered" to "Call answered",
        "thread.sysWithDuration" to "{line}, {duration}",
    )

    override val frCA = mapOf(
        // #287 — the quote strip. Lifted verbatim from web's catalogue so
        // the clients say one thing; pinned by QuoteCopyParityTest.
        "quotes.statusDraft" to
            "Pas envoyée",
        "quotes.statusSent" to
            "Pas encore ouverte",
        "quotes.statusViewed" to
            "Ouverte, sans réponse",
        "quotes.statusAccepted" to
            "A dit oui",
        "quotes.statusDeclined" to
            "A dit non",
        "quotes.statusWithdrawn" to "Retirée",
        "quotes.withdraw" to "Retirer",
        "quotes.withdrawTitle" to "Retirer cette soumission ?",
        "quotes.withdrawDetail" to "Le client ne pourra plus l’accepter.",
        "quotes.undoAcceptance" to "Annuler son oui",
        "quotes.undoAcceptanceDetail" to "La soumission redevient comme avant.",
        "quotes.markAccepted" to "Le client a dit oui",
        "quotes.nameSaidYes" to "{name} a dit oui",
        "quotes.markDeclined" to "Le client a dit non",
        "quotes.declineReason" to "Raison du non",
        "quotes.declineCrewDetail" to "Le client ne pourra plus accepter cette soumission.",
        "quotes.deleteDraft" to "Supprimer la soumission",
        "quotes.deleteDraftDetail" to "La soumission non envoyée sera retirée de la conversation.",
        "quotes.statusExpired" to
            "Expirée",
        "quotes.outstandingTitle" to
            "Soumissions à relancer",
        "quotes.showAll" to "Tout afficher ({count})",
        "quotes.remind" to "Envoyer un rappel",
        "quotes.reminded" to "Rappel envoyé",
        "quotes.reminderLost" to "Rappel non livré",
        "quotes.remindChoice" to "Envoyer un rappel après {first} et {last} jours",
        "quotes.reminderOn" to "rappel {day}",
        "quotes.stopReminders" to "Arrêter les rappels",
        "quotes.remindersStopped" to "Rappels arrêtés",
        "quotes.opened" to "Ouverte",
        "quotes.change" to "Modifier",
        "quotes.quoteAgain" to "Refaire la soumission",
        "quotes.replaces" to "L'envoi de cette soumission retire celle que le client a déjà.",
        "quotes.bookWork" to "Planifier le travail",
        "quotes.lineFor" to "Soumission de {amount}",
        "quotes.booked" to "Planifié",
        "quotes.settledAt" to "{amount}, plus rien à facturer",
        "quotes.sendQuote" to "Envoyer la soumission",
        "quotes.askForPayment" to "Demander le paiement",
        "quotes.toBill" to "{amount} à facturer",
        "quotes.unbilled" to "À facturer",
        "quotes.waiting" to "En attente",
        "quotes.settle" to "Plus rien à facturer",
        "quotes.unsettle" to "Encore à facturer",
        "quotes.newQuote" to
            "Faire une soumission",
        "quotes.quoteFor" to "Soumission pour {name}",
        "quotes.sendFor" to
            "Envoyer pour {amount}",
        "quotes.sending" to
            "Envoi…",
        "quotes.saveDraft" to
            "Enregistrer le brouillon",
        "quotes.saving" to
            "Enregistrement…",
        "quotes.amountLabel" to
            "Montant",
        "quotes.descriptionLabel" to
            "Les travaux",
        "quotes.expiresInDays" to
            "Le prix tient pendant {days} jours.",
        "quotes.pricesExpireInDays" to "Les prix tiennent pendant {days} jours.",
        "quotes.needAmount" to
            "Inscrivez un montant supérieur à zéro.",
        "quotes.needDescription" to
            "Précisez les travaux. Le client voit cette ligne.",
        "quotes.addPrice" to "Ajouter un autre prix",
        "quotes.priceName" to "Option",
        "quotes.priceNameOf" to "Nom du prix {number}",
        "quotes.priceAmountOf" to "Montant du prix {number}",
        "quotes.removePrice" to "Retirer le prix {number}",
        "quotes.needPriceNames" to "Donnez un nom à chaque prix. Le client choisit entre eux.",
        "quotes.priceRange" to "{low} à {high}",
        "quotes.leadSaidNoToPrices" to "A dit non à tous les prix",
        "quotes.whichPrice" to "À quel prix le client a-t-il dit oui ?",
        // --- The thread itself -------------------------------------------
        "thread.notFound" to "Cette conversation n'existe pas ou a été supprimée.",
        "thread.backToInbox" to "Retour à la boîte de réception",
        "thread.noMessages" to "Aucun message pour l'instant.",
        "thread.messageGone" to "Ce message n'existe plus.",
        "thread.jumpToLatest" to "Aller au plus récent",
        "thread.newMessagePill" to "Nouveau message",
        "thread.copied" to "Copié.",
        "thread.callWithLoonext" to "Appeler avec Loonext",
        "thread.textPhoneNumber" to "Texter",
        "thread.more" to "Plus",
        "thread.callContact" to "Appeler {name}",
        "thread.optedOut" to "Désabonné",
        "thread.conversationFallback" to "Conversation",
        "thread.photo" to "Photo",
        "thread.openPhoto" to "Ouvrir la photo",
        "thread.zoomIn" to "Agrandir",
        "thread.zoomOut" to "Réduire",
        "thread.resetZoom" to "Réinitialiser le zoom",
        "thread.saveAttachment" to "Enregistrer",
        "thread.savingAttachment" to "Enregistrement…",
        "thread.mediaSaveFailed" to "Échec de l'enregistrement. Réessayer",
        "thread.mediaRetry" to "Échec du chargement. Réessayer",
        "thread.teammate" to "Collègue",
        "thread.youSuffix" to " (vous)",
        "thread.selected" to "Sélectionné",
        "thread.micNeededForCalls" to
            "Loonext a besoin du micro pour passer des appels. " +
            "Autorisez-le dans Paramètres › Applis › Loonext › Autorisations.",

        // --- Status ------------------------------------------------------
        "thread.statusNew" to "Nouveau",
        "thread.statusOpen" to "Ouvert",
        "thread.statusWaiting" to "En attente du client",
        "thread.statusClosed" to "Fermé",

        // --- Day dividers -------------------------------------------------
        "thread.dayToday" to "Aujourd'hui",
        "thread.dayYesterday" to "Hier",

        // --- Queued sends (#234) -------------------------------------------
        "thread.deleteQueuedTitle" to "Supprimer ce message ?",
        "thread.deleteQueuedBody" to
            "Il n'a pas été envoyé, et le supprimer ici efface la seule copie.",
        "thread.keepIt" to "Le garder",
        "thread.outboxQueued" to "En attente",
        "thread.outboxNotSent" to "Non envoyé",
        "thread.outboxNoticeBody" to "Ouvrez la conversation pour vérifier votre message.",
        "thread.noteWaiting" to "En attente de réseau",
        "thread.noteCannotKeep" to "Impossible de garder cette note sur votre téléphone. Réessayez.",
        "thread.deleteNoteTitle" to "Supprimer cette note ?",
        "thread.deleteNoteBody" to "Ce qui n’est pas encore enregistré se trouve seulement sur ce téléphone.",
        "thread.outboxNoteNotSaved" to "Votre note n’est pas enregistrée",
        "thread.outboxNoteNoticeBody" to "Ouvrez-la pour voir pourquoi.",
        "thread.keptText" to "Enregistré sur ce téléphone. Il partira dès qu’il y aura du réseau.",
        "thread.keptLaterText" to "Enregistré sur ce téléphone. Il sera programmé dès qu’il y aura du réseau.",
        "thread.keptTask" to "Enregistrée sur ce téléphone. Elle sera ajoutée dès qu’il y aura du réseau.",
        "thread.deleteKeptTextBody" to "Il n’a pas été envoyé.",
        "thread.deleteKeptTaskTitle" to "Supprimer cette tâche ?",
        "thread.deleteKeptTaskBody" to "Elle n’a pas encore été ajoutée.",
        "thread.taskNotAdded" to "Non ajoutée",
        "thread.outboxFirstTextNoticeBody" to "Ouvrez votre boîte de réception pour voir pourquoi.",
        "thread.outboxTaskNotAdded" to "Votre nouvelle tâche n’a pas été ajoutée",
        "thread.outboxTaskNoticeBody" to "Ouvrez vos tâches pour voir pourquoi.",
        "thread.outboxTickNotSaved" to "Une tâche modifiée n’est pas enregistrée",
        "thread.outboxTickNoticeBody" to "Ouvrez-la pour voir où elle en est.",
        "thread.queuedOffline" to
            "En file d'attente. S'enverra dès votre retour en ligne",
        "thread.sending" to "Envoi…",
        "thread.sent" to "Envoyé",
        "thread.delivered" to "Livré",
        "thread.send" to "Envoyer",
        "thread.sendNow" to "Envoyer maintenant",
        "thread.sendAgain" to "Renvoyer",
        "thread.finishCurrentDraft" to "Terminez ou effacez d’abord votre brouillon.",
        "thread.oneAttachment" to "1 pièce jointe",
        "thread.manyAttachments" to "{count} pièces jointes",

        // --- Tags ----------------------------------------------------------
        "thread.tags" to "Étiquettes",
        "thread.addTag" to "Ajouter une étiquette",
        "thread.removeTag" to "Retirer l'étiquette {name}",
        "thread.addOrCreateTag" to "Ajouter ou créer une étiquette",
        "thread.findTag" to "Trouver une étiquette",
        "thread.findInThread" to "Rechercher dans la conversation",
        "thread.findSearching" to "Recherche…",
        "thread.findError" to "Échec de la recherche",
        "thread.findMatches" to "{count} résultats",
        "thread.findPosition" to "{position} sur {count}",
        "thread.findPrevious" to "Résultat précédent",
        "thread.findNext" to "Résultat suivant",
        "thread.findClose" to "Fermer la recherche",
        "thread.create" to "Créer",
        "thread.add" to "Ajouter",
        "thread.didYouMean" to "Vouliez-vous dire « {name} » ?",
        "thread.tagsLocked" to
            "Aucune étiquette de ce nom. Demandez à un administrateur de " +
            "l'ajouter. Cet espace de travail garde une liste fixe.",
        "thread.noTagsCreate" to
            "Aucune étiquette pour l'instant. Créez la première ci-dessus.",
        "thread.noTagsAdmin" to
            "Aucune étiquette pour l'instant. Un administrateur ajoute la première.",
        "thread.attached" to "Attachée",

        // --- Opt-out (#407) --------------------------------------------------
        "thread.optOutTitle" to "Arrêter les textos à ce numéro ?",
        "thread.optOutBody" to
            "Les prochains textos à ce numéro seront bloqués. Le désabonnement sera inscrit dans la conversation.",
        "thread.optOut" to "Arrêter les textos",

        // --- Bloquer un numéro (#696) ----------------------------------------
        "thread.blockTitle" to "Bloquer ce numéro ?",
        "thread.blockBody" to
            "Les prochains textos et appels de ce numéro iront directement aux " +
            "pourriels. Vous pouvez quand même lui écrire.",
        "thread.blockConfirm" to "Bloquer",
        "thread.numberBlocked" to "Numéro bloqué",
        "thread.numberUnblocked" to "Numéro débloqué",
        "thread.blockedBadge" to "Bloqué",

        // --- Suppression vers la corbeille (#691) -----------------------------
        "thread.deleteMessage" to "Supprimer le message",
        "thread.deleteNote" to "Supprimer la note",
        "thread.deleteTextTitle" to "Supprimer ce texto ?",
        "thread.deleteTextBody" to
            "Il est retiré de Loonext seulement. {name} a déjà ce texto sur son téléphone, " +
            "et le supprimer ici ne peut pas le lui retirer.",
        "thread.deleteConfirm" to "Supprimer",
        "thread.messageDeleted" to "Message supprimé",
        "thread.noteDeleted" to "Note supprimée",
        "thread.deleteConversation" to "Supprimer la conversation",
        "thread.deleteConversationTitle" to "Supprimer cette conversation ?",
        "thread.deleteConversationBody" to
            "Les messages, les appels, les messages vocaux et les tâches avec {name} vont à la corbeille. " +
            "Les textos programmés et les rappels sont interrompus tant que la conversation s’y trouve. " +
            "Son statut de désabonnement est conservé. Les textos déjà envoyés restent sur son téléphone.",
        "thread.conversationDeleted" to "Conversation supprimée",
        "thread.conversationDeletedHint" to "Elle reste 30 jours dans la corbeille.",
        "thread.restoreFailed" to "Impossible de la restaurer. Réessayez, ou ouvrez la corbeille depuis votre compte.",
        "thread.mute1h" to "Pendant 1 heure",
        "thread.mute8h" to "Pendant 8 heures",
        "thread.mute1w" to "Pendant 1 semaine",
        "thread.muteForever" to "Jusqu'à ce que je les réactive",
        "thread.mutedBadge" to "En sourdine",
        "thread.following" to "Conversation suivie",
        "thread.notUrgentToast" to "Ce n'est plus urgent",
        "thread.mutedUntil" to "En sourdine jusqu'à {when}",
        "thread.mutedToast" to "En sourdine. Les @mentions et les assignations vous parviennent toujours.",
        "thread.unmutedToast" to "Notifications réactivées pour cette conversation",
        "thread.follow" to "Suivre la conversation",
        "thread.followedToast" to "Vous suivez cette conversation. Vous serez averti de chaque nouveau message.",
        "thread.unfollowedToast" to "Vous ne suivez plus cette conversation",
        "thread.revokeTitle" to "Retirer le désabonnement ?",
        "thread.revokeBody" to
            "Vous pourrez de nouveau texter ce client. Ne faites ceci que s'il " +
            "a demandé à recevoir vos messages.",
        "thread.removeOptOut" to "Retirer le désabonnement",
        "thread.carrierStopNote" to
            "Ce client a texté STOP. Lui seul peut annuler cela, en textant " +
            "START à votre numéro.",

        // --- Assignment ------------------------------------------------------
        "thread.assignTo" to "Assigner à",
        "thread.assignedTo" to "Assignée à {name}",
        "thread.unassigned" to "Non assignée",

        // --- Spam (#250) -----------------------------------------------------
        "thread.spam" to "Pourriel",
        "thread.spamTitle" to "Ceci ressemble à un pourriel",
        "thread.notSpam" to "Pas un pourriel",
        "thread.spamBody" to
            "Nous n'avons pas envoyé de notification. Rien n'est caché, et vous " +
            "pouvez répondre normalement.",

        // --- Snooze (#293) ----------------------------------------------------
        "thread.cancelReminder" to "Annuler le rappel",
        "thread.pickADate" to "Choisir une date…",
        "thread.remindMe" to "Me rappeler",
        "thread.whyOptional" to "Pourquoi ? (facultatif)",

        // --- Pinned ------------------------------------------------------------
        "thread.pinnedCount" to "Épinglés ({count})",
        "thread.pinnedJump" to "Aller au message épinglé",
        "thread.collapse" to "Réduire",

        // --- Timeline visibility -------------------------------------------------

        // --- Message bubbles + long-press actions ---------------------------------
        "thread.messageAuthorPrefix" to "{name} :",
        "thread.sentAutomatically" to "Envoyé automatiquement",
        "thread.sentAutomaticallyBy" to "Envoyé automatiquement : {automation}",
        "thread.automationAwayReply" to "Réponse d’absence",
        "thread.automationHelpReply" to "Réponse d’aide",
        "thread.automationOffRamp" to "Réponse de numéro changé",
        "thread.automationEmergencyAck" to "Réponse urgente",
        "thread.automationMissedCallText" to "Texto d’appel manqué",
        "thread.automationJobRating" to "Demande d’évaluation",
        "thread.automationReminder" to "Rendez-vous",
        "thread.automationFrontDesk" to "Questions aux nouveaux clients",
        "thread.automationQuoteReminder" to "Rappel de soumission",
        "thread.openTask" to "Ouvrir la tâche",
        "thread.markDone" to "Marquer comme fait",
        "thread.markNotDone" to "Marquer comme non fait",
        "thread.makeAnotherTask" to "Créer une autre tâche",
        "thread.announceIncoming" to "Nouveau message : {body}",
        "thread.announceFailed" to "Message non livré. Le bouton Réessayer est sur le message.",
        "thread.photoUnavailable" to "Photo indisponible. Touchez pour réessayer.",
        "thread.copyText" to "Copier le texte",
        "thread.selectMessageText" to "Sélectionner le texte",
        "thread.done" to "Fait",

        // --- Make a task (#214) ------------------------------------------------
        "thread.newTask" to "Nouvelle tâche",
        "thread.taskTitleFallback" to "Faire un suivi",
        "thread.pickATime" to "Choisir une heure…",

        // --- Contact panel (#165 / #301) -----------------------------------------
        "thread.openContact" to "Ouvrir la fiche",
        "thread.sectionPreferences" to "Préférences",
        "thread.numberCopied" to "Numéro copié",
        "thread.sectionConsent" to "Consentement",
        "thread.sectionLeadSource" to "D'où il vient",
        "thread.sectionOtherConversations" to "Autres conversations",
        "thread.fieldName" to "Nom",
        "thread.addName" to "Ajouter un nom",
        "thread.fieldAddress" to "Adresse",
        "thread.addAddress" to "Ajouter une adresse",
        "thread.fieldNotes" to "Notes",
        "thread.notesPlaceholder" to
            "Code de barrière, nom du chien, heure d'arrivée préférée…",
        "thread.leadFromLine" to "{name}, le numéro qu'il a appelé",
        "thread.leadSaidSo" to "{name}, quelqu'un l'a indiqué",
        "thread.leadAsk" to "Pas encore demandé. Demandez-lui comment il vous a connu.",
        "thread.addLeadSource" to "Ajouter une source",
        "thread.dontKnow" to "Je ne sais pas",
        "thread.priorLoadFailed" to
            "Impossible de charger les conversations précédentes.",

        // --- The catch-up card (#247) ----------------------------------------------
        "thread.summaryReading" to "Lecture de la conversation…",
        "thread.summaryReady" to "Le résumé de Lou",
        "thread.summaryHide" to "Masquer",
        "thread.summaryRetry" to "Réessayer le résumé",
        "thread.summaryOffer" to "Faites-moi un résumé",
        "thread.notNow" to "Pas maintenant",
        "thread.summaryTruncated" to
            "La conversation est plus longue que ceci. Lou a lu la partie la " +
            "plus récente.",
        "thread.summaryLineAria" to "{text}. Ouvrir le message d'où ceci provient.",

        // --- Scheduled strip (#233) ---------------------------------------------
        "thread.scheduledWaiting" to "En attente",
        "thread.scheduledGoesOut" to "Part {when}",
        "thread.scheduledGoingOut" to "Part maintenant",
        "thread.scheduledMarkTold" to "Marquer comme prévenu",
        "thread.scheduledDontSend" to "Ne pas envoyer",

        // --- Asking for payment (#224), the parts payments.* does not carry --------
        "thread.askAmountLabel" to "Montant en {currency}",
        "thread.askDefaultDescription" to "Acompte",
        "thread.yourBusiness" to "Votre entreprise",

        // --- Photos & files (#165 / #317) ------------------------------------------
        "thread.photosAndFiles" to "Photos et fichiers",
        "thread.galleryImages" to "Photos",
        "thread.galleryFiles" to "Fichiers",
        "thread.noPhotosLoaded" to "Aucune photo chargée pour l'instant.",
        "thread.noPhotosYet" to "Aucune photo pour l'instant",
        "thread.noFilesLoaded" to "Aucun fichier chargé pour l'instant.",
        "thread.noFilesYet" to "Aucun fichier pour l'instant",
        "thread.loadMore" to "Charger plus",
        "thread.noAppForFile" to
            "Aucune application sur cet appareil ne peut ouvrir ce fichier.",
        "thread.fileActions" to "Actions pour {name}",
        "thread.addingFiles" to "Ajout des fichiers…",
        "thread.deleteFile" to "Supprimer le fichier",
        "thread.deleteFileTitle" to "Supprimer ce fichier ?",
        "thread.deleteFileNamedBody" to "« {name} » va à la corbeille. Un propriétaire ou un administrateur peut le restaurer pendant 30 jours.",
        "thread.deleteFileBody" to "Il va à la corbeille. Un propriétaire ou un administrateur peut le restaurer pendant 30 jours.",
        "thread.reportThisFile" to "Signaler ce fichier",
        "thread.reportPhotoAction" to "Signaler cette photo",
        "thread.reportFileTitle" to "Signaler ce fichier ?",
        "thread.reportFileBody" to
            "Personne dans votre équipe ne pourra ouvrir {name} tant qu'un " +
            "propriétaire ou un administrateur ne l'aura pas débloqué. Rien " +
            "n'est supprimé.",
        "thread.reporting" to "Signalement…",
        "thread.reportFile" to "Signaler le fichier",
        "thread.reportFileFailed" to
            "Impossible de signaler ce fichier. Réessayez.",
        "thread.fileOnHold" to "Fichier bloqué",
        "thread.fileOnHoldTitle" to "Ce fichier est bloqué",
        "thread.fileOnHoldReason" to "Quelqu'un de votre équipe l'a signalé, donc personne ne peut l'ouvrir.",
        "thread.fileOnHoldWho" to "Un propriétaire ou un administrateur peut le débloquer.",
        "thread.releaseFile" to "Débloquer le fichier",
        "thread.playAudio" to "Écouter le message vocal",
        "thread.pauseAudio" to "Mettre le message vocal en pause",

        // --- The composer ------------------------------------------------------------
        "thread.noteFrom" to "Note de {name}",
        "thread.noteOwn" to "Note",
        "thread.task" to "Tâche",
        "thread.openTaskAria" to "Ouvrir la tâche : {title}",
        "thread.leadPaid" to "{amount} payés",
        "thread.leadDisputed" to "{amount} contestés",
        "thread.leadSaidYes" to "A dit oui à {amount}",
        "thread.leadToBill" to "Terminé, {amount} à facturer",
        "thread.leadSaidNo" to "A dit non à {amount}",
        "thread.leadWithdrawn" to "Soumission de {amount}, retirée",
        "thread.leadExpired" to "Soumission de {amount}, expirée",
        "thread.leadNotSent" to "Soumission de {amount}, pas\u00A0envoyée",
        "thread.leadQuoteFailed" to "Soumission de {amount}, non\u00A0livrée",
        "thread.leadRequestFailed" to "Demande de {amount}, non\u00A0livrée",
        "thread.leadNoAnswer" to "Soumission de {amount}, sans réponse",
        "thread.leadQuoteReminderFailed" to "Soumission de {amount}, rappel non\u00A0livré",
        "thread.leadOwedReminderFailed" to "{amount} dus, rappel non\u00A0livré",
        "thread.leadOwedDay" to "{amount} dus depuis 1 jour",
        "thread.leadOwedDays" to "{amount} dus depuis {days} jours",
        "thread.leadAndMore" to "{what}, et {count} de plus",
        "thread.leadOnTheWay" to "{name} arrive vers\u00A0{time}",
        "thread.leadYouOnTheWay" to "Vous arrivez vers\u00A0{time}",
        "thread.leadWasBooked" to "Était prévu {when}",
        "thread.leadWasDue" to "Était à faire {when}",
        "thread.openWorkAria" to "{line}. Ouvrir l'argent, les tâches et les notes",
        "thread.workMoney" to "Argent",
        "thread.workTasks" to "Tâches",
        "thread.workNotes" to "Notes",
        "thread.showDone" to "Afficher les terminées ({count})",
        "thread.hideDone" to "Masquer les terminées",
        "thread.addMoneyAria" to "Envoyer une soumission ou demander un paiement",
        "thread.whatHappened" to "Ce qui s'est passé",
        "thread.nothingHappened" to "Rien pour l'instant.",
        "thread.customerDetails" to "Détails du client",
        "thread.inTheirDetails" to "Dans les détails du client",
        "thread.openCustomer" to "Ouvrir l'argent, les tâches et les notes",
        "thread.assignedToYou" to "Assignée à vous",
        "thread.you" to "vous",
        "thread.doneExcerptAttachment" to "une pièce jointe",
        "thread.doneExcerptMessage" to "un message",
        "thread.doneMarkedDone" to "{by} a marqué {excerpt} comme fait",
        "thread.doneMarkedNotDone" to "{by} a marqué {excerpt} comme non fait",
        "thread.pinnedOnTop" to "Épinglé en haut",
        "thread.pinnedInInbox" to "Épinglée dans la boîte de réception",
        "thread.textPlaceholder" to "Texto",
        "thread.notePlaceholder" to "Note",
        "thread.noteHeading" to "Note, visible par votre équipe seulement",
        "thread.noteForTheCrew" to "Note pour l'équipe",
        "thread.noteHeadingAlone" to "Note, le client ne la voit pas",
        "thread.noteToYourself" to "Note pour vous",
        "thread.sentTheirTime" to "{time} chez le client",
        "thread.alsoSentTo" to "Aussi envoyé à {names}",
        "thread.onlyCustomerGetsReply" to "Votre réponse va seulement à {name}.",
        "thread.othersFolded" to "{count} autres",
        "thread.backToTexting" to "Revenir au texto",
        "thread.addToMessage" to "Ajouter au message",
        "thread.attachFiles" to "Joindre des fichiers",
        "thread.takePhoto" to "Prendre une photo",
        "thread.recordVideo" to "Filmer une vidéo",
        "thread.playVideo" to "Lire la vidéo",
        "thread.drawOnPhoto" to "Dessiner sur la photo",
        "thread.videoPreparing" to "Préparation de la vidéo…",
        "thread.videoReadFailed" to "Impossible de lire cette vidéo. Joignez-la de nouveau.",
        "thread.videoTooLong" to "Cette vidéo est trop longue. Tenez-vous à environ une minute.",
        "thread.photoLibrary" to "Photothèque",
        "thread.photosAndVideos" to "Photos et vidéos",
        "thread.shareToThread" to "Partager dans une conversation",
        "thread.noShareThreads" to "Aucune conversation où vous pouvez envoyer des textos ne correspond à cette recherche.",
        "thread.attachFilesToNote" to "Joindre des fichiers à cette note",
        "thread.savedReply" to "Réponse enregistrée",
        "thread.sendLater" to "Envoyer plus tard",
        "thread.sendMessage" to "Envoyer le message",
        "thread.saveNote" to "Enregistrer la note",
        "thread.attachedPhoto" to "Photo jointe",
        "thread.removePhoto" to "Retirer la photo",
        "thread.removeNamed" to "Retirer {name}",
        "thread.attachLimitText" to
            "Vous pouvez joindre jusqu'à {max} fichiers par texto.",
        "thread.attachLimitNote" to
            "Une note peut porter jusqu'à 10 fichiers.",
        "thread.sendsAs" to "S'envoie ainsi : ",
        "thread.countsAsOne" to "Compte pour 1 message",
        "thread.countsAsMany" to "Compte pour {count} messages",
        "thread.callThemInstead" to "Appelez-le plutôt",
        "thread.updatePayment" to "Mettre à jour le paiement",
        "thread.openBilling" to "Ouvrir la facturation",
        "thread.addUsTexting" to "Ajouter les textos vers les États-Unis",
        "thread.raiseCap" to "Relever le plafond",
        "thread.reportThis" to "Signaler ceci",

        // --- The send boundary (#408) ---------------------------------------------
        "thread.collisionTitle" to "Quelqu'un a déjà répondu",
        "thread.collisionAsk" to " Envoyer le vôtre quand même ?",
        "thread.sendAnyway" to "Envoyer quand même",
        "thread.letMeLook" to "Laissez-moi voir",

        // --- Lou in the composer ----------------------------------------------------
        "thread.draftWithLou" to "Rédiger avec Lou",
        "thread.finishWithLou" to "Terminer avec Lou",
        "thread.drafting" to "Rédaction…",
        "thread.lousDrafts" to "Les brouillons de Lou",
        "thread.dismiss" to "Fermer",
        "thread.louNeedsBusiness" to
            "Lou ne sait pas encore ce que vous faites. Dites-le-lui, et les " +
            "brouillons deviendront précis.",

        // --- The dictated wrap-up (#507) ----------------------------------------------
        "thread.holdToDictate" to "Maintenez pour dire de quoi parlait l'appel",
        "thread.wrapUpRecording" to
            "Dites de quoi parlait l'appel : {elapsed}. Relâchez quand vous " +
            "avez terminé.",
        "thread.wrapUpWriting" to "Transcription de vos mots…",
        "thread.wrapUpLost" to
            "Cet enregistrement a été perdu. Autre chose a peut-être pris le " +
            "micro. Réessayez, ou tapez la note.",
        "thread.micAllowed" to
            "Micro autorisé. Maintenez-le et dites de quoi parlait l'appel.",
        "thread.micDeniedWrapUp" to
            "Loonext a besoin du micro pour transcrire un compte rendu parlé. " +
            "Tapez la note, ou autorisez-le dans Paramètres › Applis › Loonext " +
            "› Autorisations.",
        "thread.micStartFailed" to
            "Impossible de démarrer le micro. Autre chose l'utilise peut-être. " +
            "Tapez la note.",

        // --- Mentions -------------------------------------------------------------------
        "thread.mentionTeammate" to "Mentionner un collègue",
        "thread.noMentionable" to "Personne de l'équipe ne voit cette conversation.",

        // --- Presence -------------------------------------------------------------------
        "thread.presenceUnnamed" to "Un membre de l’équipe",
        "thread.presenceViewingOne" to "{name} est aussi là",
        "thread.presenceViewingTwo" to "{first} et {second} sont aussi là",
        "thread.presenceViewingMany" to "{count} membres de l’équipe sont aussi là",
        "thread.presenceReplyingOne" to "{name} rédige une réponse…",
        "thread.presenceReplyingTwo" to "{first} et {second} rédigent une réponse…",
        "thread.presenceReplyingMany" to "{count} personnes rédigent une réponse…",

        // --- Saved replies (#274 / #475) ----------------------------------------------
        "thread.savedReplies" to "Réponses enregistrées",
        "thread.noTemplates" to "Aucune réponse enregistrée. Ajoutez-en dans les paramètres.",
        "thread.nothingMatches" to "Aucun résultat.",
        "thread.searchTemplates" to "Rechercher dans les réponses enregistrées…",

        // --- Send later (#233 / #539) ---------------------------------------------------
        "thread.scheduledEditText" to "Modifier le texte",
        "thread.scheduledChangeTime" to "Changer l’heure",
        "thread.scheduledUpdateFailed" to "Impossible de modifier ce texto programmé. Réessayez.",
        "thread.scheduledRestoreFailed" to "Ce texto programmé ne peut plus être rétabli.",
        "thread.optOutHintConfirm" to "Marquer comme désabonné",
        "thread.optOutHintDismiss" to "Écarter la demande",
        "thread.optOutHintFailed" to "Impossible de traiter la demande de désabonnement. Réessayez.",
        "thread.next" to "Suivant",
        "thread.sendAt" to "Envoyer à",
        "thread.schedule" to "Programmer",
        "thread.quietHoursTitle" to "Ça arrive tard là-bas",
        "thread.scheduleAnyway" to "Programmer quand même",
        "thread.pickAnotherTime" to "Choisir une autre heure",

        // --- Marking up a photo (#294) ---------------------------------------------------
        "thread.markupTitle" to "Pointer quelque chose",
        "thread.workPhaseAria" to "Ce que montrent ces photos",

        // --- What a file is, in a chip or a bubble (#189) ---------------------------------
        "thread.mmsKindImage" to "Image",
        "thread.mmsKindAudio" to "Audio",
        "thread.mmsKindVideo" to "Vidéo",
        "thread.mmsKindContact" to "Fiche de contact",
        "thread.mmsKindCalendar" to "Invitation d'agenda",
        "thread.mmsKindDocument" to "PDF",
        "thread.mmsKindText" to "Fichier texte",
        "thread.mmsKindFile" to "Fichier",

        // --- Starting a conversation (#183) ------------------------------------------------
        "thread.newTextTitle" to "Nouveau texto",
        "thread.numberNotReady" to "Votre numéro n'est pas encore prêt.",
        "thread.numberNotReadyBody" to "Vous pourrez démarrer une conversation dès qu'il sera actif.",
        "thread.toLabel" to "À",
        "thread.messageLabel" to "Message",
        "thread.recipientPlaceholder" to "Nom ou numéro de téléphone",
        "thread.clearRecipient" to "Effacer le destinataire",
        "thread.noContactMatch" to
            "Aucun client ne correspond. Ceci démarre une nouvelle " +
            "conversation.",
        "thread.willText" to "Textera {number}",
        "thread.fromNumber" to "De : {number}",
        "thread.fromLabel" to "De",
        "thread.sendText" to "Envoyer le texto",
        "thread.lateThereTitle" to "Il est tard là-bas",
        "thread.lateThereBody" to "Il est {time} à ce numéro. Envoyer quand même ?",
        "thread.lateThereUnknown" to "entre 20 h et 8 h",
        "thread.wait" to "Attendre",
        "thread.theirTimeAskFirst" to
            "Il est {time} chez ce client. Nous demanderons avant d'envoyer.",
        "thread.theirTime" to "Il est {time} là-bas.",

        // --- The banner that stands in for the composer -------------------------
        // Copied from web's `sections/thread.ts` sentence by sentence wherever
        // the two clients say the same thing — « désabonné », « espace de
        // travail », « fournisseur », « les textos vers les États-Unis ». The
        // opt-out hint below is web's `bannerOptOutHint`, word for word.
        "thread.bannerOptedOutTitle" to "Ce client s'est désabonné",
        "thread.bannerOptedOutCarrierBody" to
            "Il a texté STOP : son fournisseur bloque vos textos. Lui seul peut " +
            "annuler ce blocage, en textant START à votre numéro.",
        "thread.bannerOptedOut" to "Ce client est marqué comme désabonné.",
        "thread.bannerReadOnlyTitle" to "Vous avez un accès en lecture seule",
        "thread.bannerReadOnlyBody" to
            "Vous pouvez lire cette conversation, mais pas répondre ni laisser " +
            "de notes. Un propriétaire ou un administrateur peut modifier votre " +
            "accès.",
        "thread.bannerNumberAccessTitle" to "Vous ne pouvez pas texter depuis ce numéro",
        "thread.bannerNumberAccessBody" to
            "Vous pouvez lire cette conversation et ajouter des notes internes, " +
            "mais texter ce client exige un accès qu'un propriétaire ou un " +
            "administrateur accorde. Les appels vers ce numéro ne vous joindront " +
            "pas non plus. Demandez-le-leur si vous en avez besoin.",
        "thread.bannerSubscriptionTitle" to "Les textos sont en pause",
        "thread.bannerSubscriptionBody" to
            "Votre abonnement n'est pas actif : les textos sortants sont bloqués. " +
            "Un propriétaire peut corriger cela dans la facturation. Les notes " +
            "internes fonctionnent toujours.",
        "thread.bannerPastDueFixBody" to
            "Votre dernier paiement n'a pas été accepté. Mettez à jour votre " +
            "paiement pour texter vos clients de nouveau. Les notes internes " +
            "fonctionnent toujours.",
        "thread.bannerSubscriptionFixBody" to
            "Votre abonnement n'est pas actif. Relancez-le pour texter vos clients " +
            "de nouveau. Les notes internes fonctionnent toujours.",
        "thread.bannerRegistrationPendingTitle" to
            "Les textos vers les États-Unis ne sont pas encore approuvés",
        "thread.bannerRegistrationPendingBody" to
            "Les fournisseurs examinent encore votre inscription. Les textos vers " +
            "les numéros américains partiront dès son approbation. Les notes " +
            "internes fonctionnent toujours.",
        "thread.bannerUsTextingOffTitle" to
            "Les textos vers les États-Unis ne sont pas activés pour cet espace de travail",
        "thread.bannerUsTextingOffBody" to
            "Ceci est un numéro américain, et texter les numéros américains est " +
            "une option que votre espace de travail n'a pas activée. Un " +
            "propriétaire peut l'ajouter dans les paramètres. Les appels vers ce " +
            "client fonctionnent toujours, et les notes internes aussi.",
        "thread.bannerUsTextingOffFixBody" to
            "Ceci est un numéro américain. Ajoutez les textos vers les États-Unis " +
            "pour texter ce client. Les appels et les notes internes fonctionnent " +
            "toujours.",
        "thread.bannerRegistrationSuspendedTitle" to
            "Les textos vers les États-Unis sont en pause",
        "thread.bannerRegistrationSuspendedBody" to
            "Le fournisseur a suspendu votre inscription américaine : les textos " +
            "vers les numéros américains ne partiront pas. Nous avons été avisés " +
            "et nous nous en occupons, et vous recevrez un courriel dès le " +
            "rétablissement. Les textos canadiens, les appels et les notes " +
            "internes fonctionnent toujours.",
        "thread.bannerUsageCapTitle" to "Vous avez atteint le plafond du mois",
        "thread.bannerUsageCapBody" to
            "Les textos sortants sont en pause jusqu'à ce que le plafond soit " +
            "relevé ou que le mois change. Les notes internes fonctionnent " +
            "toujours.",
        "thread.bannerUsageCapFixBody" to
            "Les textos se sont arrêtés au plafond que vous avez fixé : rien n'est " +
            "facturé au-delà. Relevez-le pour continuer ce mois-ci. Les notes " +
            "internes fonctionnent toujours.",
        "thread.bannerOptOutHintTitle" to "Il a demandé à ne plus être contacté",
        "thread.bannerOptOutHintBody" to
            "Quelqu'un dans cette conversation a demandé à ne plus être contacté. " +
            "Cette demande est contraignante, peu importe la formulation : ne " +
            "répondez pas à moins d'être certain qu'il ne s'agissait pas de cela. " +
            "Pour arrêter les textos définitivement, le client doit texter STOP.",

        // --- Staging a photo or a file -------------------------------------------
        "thread.thatFile" to "Ce fichier",
        "thread.mmsUnsupportedFile" to
            "{name} n'est pas quelque chose qu'un texto peut transporter. Essayez " +
            "une photo, une vidéo, un clip audio, une fiche de contact ou un PDF.",
        "thread.mmsFileEmpty" to "{name} est vide.",
        "thread.mmsFileTooBig" to
            "{name} dépasse 1 Mo, le maximum qu'un texto peut transporter. Joignez un fichier plus petit.",
        "thread.photoReadFailed" to
            "Impossible de lire cette photo. Joignez-la de nouveau.",
        "thread.imageCantBeSent" to
            "Cette image ne peut pas être envoyée. Essayez une autre photo.",
        "thread.fileReadFailedPick" to
            "Impossible de lire ce fichier. Choisissez-le de nouveau.",
        "thread.fileSizeReadFailed" to
            "Impossible de lire la taille de ce fichier. Choisissez-le de nouveau.",
        // Web's `attachmentTypeBlocked`, character for character.
        "thread.fileTypeBlocked" to
            "Ce type de fichier n'est pas autorisé. Photos, vidéos, PDF et documents seulement.",
        "thread.fileSizeLimit" to "Les fichiers peuvent atteindre 25 Mo chacun.",

        // --- Merge fields ---------------------------------------------------------
        "thread.mergeFirstName" to "Prénom",
        "thread.mergeAddress" to "Adresse",
        "thread.mergeJobDay" to "Jour",
        "thread.mergeJobTime" to "Heure",
        "thread.mergeMyName" to "Mon prénom",
        "thread.mergeBusinessName" to "Entreprise",
        "thread.mergeOurNumber" to "Notre numéro",
        "thread.serverOnlyTokensNote" to
            "Le jour et l'heure se remplissent à l'envoi.",

        // --- What the two multipart doors throw ------------------------------------
        "thread.signedOut" to "Vous êtes déconnecté.",
        "thread.cantReachLoonext" to
            "Impossible de joindre Loonext. Vérifiez votre connexion.",

        // --- Send later: whose clock ------------------------------------------------
        "thread.sendLaterYours" to "{time} pour vous",
        "thread.sendLaterClock" to "Envoyer plus tard, {clock}",
        "thread.sendLaterWorkspaceClock" to
            "Envoyer plus tard, l'heure de votre espace de travail",
        // Web's `quietHoursAround`, character for character.
        "thread.quietHoursAround" to "Il sera environ {hour} chez ce client.",
        "thread.senderClockOwn" to "Ceci est votre propre heure. {reassurance}",
        "thread.senderClockApart" to
            "Ceci est votre propre heure, et le client est {delta}. {reassurance}",
        "thread.clockSame" to "à la même heure que vous",
        "thread.clockAnHourAhead" to "une heure en avance sur vous",
        "thread.clockAnHourBehind" to "une heure en retard sur vous",
        "thread.clockHoursAhead" to "{count} heures en avance sur vous",
        "thread.clockHoursBehind" to "{count} heures en retard sur vous",
        "thread.pickerThats" to "C'est {time} {clock}",

        // --- The dictated wrap-up's refusals ----------------------------------------
        "thread.wrapUpTooLong" to
            "C'était plus long que deux minutes. Dites la version courte, ou " +
            "tapez la note.",
        "thread.wrapUpDisabled" to
            "La dictée des comptes rendus est désactivée pour cet espace de " +
            "travail. Paramètres, IA permet de la réactiver.",
        // Web's `louPausedForBilling`, character for character — the same
        // sentence everywhere Lou refuses for this reason (#581).
        "thread.louPausedForBilling" to
            "Lou est en pause le temps de régler l'abonnement. Un propriétaire " +
            "peut corriger cela dans Facturation.",
        // Web's `wrapUpOverCap`, character for character.
        "thread.wrapUpOverCap" to
            "La dictée de ce mois-ci est épuisée. Elle reprend le mois prochain. " +
            "Tapez la note pour l'instant.",
        "thread.wrapUpUnreachable" to
            "Impossible de transcrire cela pour l'instant. Réessayez, ou tapez " +
            "la note.",
        "thread.wrapUpUnusable" to
            "Impossible de distinguer des mots. Réessayez dans un endroit plus " +
            "calme, ou tapez la note.",
        "thread.wrapUpNoWords" to
            "Impossible de transcrire cela. Tapez la note à la place.",

        // --- The audio row -----------------------------------------------------------
        "thread.audioMessage" to "Message audio",
        "thread.audioUnavailable" to "Audio indisponible. Touchez pour réessayer.",

        // --- Somebody already answered ---------------------------------------------------
        "thread.duplicateReplyNamed" to "{name} a répondu {ago}.",
        "thread.duplicateReplyAuto" to "Une réponse automatique est partie {ago}.",
        "thread.agoJustNow" to "à l'instant",
        "thread.agoOneMinute" to "il y a 1 minute",
        "thread.agoMinutes" to "il y a {count} minutes",
        "thread.agoOneHour" to "il y a 1 heure",
        "thread.agoHours" to "il y a {count} heures",
        "thread.agoSinceWriting" to "depuis que vous avez commencé à écrire",

        // --- The destination clock ---------------------------------------------------------
        "thread.theirTimeSet" to "Il est environ {time} là-bas.",
        "thread.theirTimeUnknown" to
            "Il est environ {time} à votre entreprise. Nous ne connaissons pas son fuseau horaire.",
        "thread.setTheirTimezone" to "Régler son fuseau horaire",
        "thread.sendAtTime" to "Envoyer à {time}",

        // --- The durable outbox -----------------------------------------------------------
        "thread.outboxStale" to
            "En file d'attente depuis plus d'une journée. La conversation a " +
            "peut-être évolué. Envoyez-le maintenant, ou supprimez-le.",
        "thread.outboxCannotSave" to "Impossible d’enregistrer ce message pour l’envoyer. Réessayez.",
        "thread.outboxMediaLost" to
            "La photo de ce message n'est plus sur cet appareil. Envoyez le texte " +
            "seul, ou supprimez-le.",

        // --- What the thread says back -------------------------------------------------------
        "thread.tasksFromSource" to "Tâches liées à cette source",
        "thread.makeTaskFromCall" to "Créer une tâche à partir de cet appel",
        "thread.callTaskTitle" to "Faire un suivi avec {name}",
        "thread.markedAsSpam" to "Marquée comme pourriel.",
        "thread.markedAsNotSpam" to "N'est plus marquée comme pourriel.",
        // Web's `spamCleared`, character for character.
        "thread.spamCleared" to "Merci. Nous ne signalerons plus celui-ci.",
        "thread.snoozeWhenAt" to "à {time}",
        "thread.snoozeWhenTomorrow" to "demain, {time}",
        "thread.snoozeWhenWeekday" to "{weekday}, {time}",
        "thread.snoozeWhenDate" to "le {date}",
        "thread.snoozeLeadBack" to "Rappel {when}",
        "thread.snoozeLeadToast" to "Je vous le rappellerai {when}",
        "thread.reminderCancelled" to "Rappel annulé.",
        "thread.undo" to "Annuler",
        "trash.viewTrash" to "Voir la corbeille",

        // --- Asking for money, said back ---------------------------------------------------
        "thread.askedFor" to "Demande de {amount} envoyée.",

        // --- The catch-up card's carrier note -----------------------------------------------
        "thread.summaryOptOutCarrier" to
            "Il a texté STOP : son fournisseur bloque vos textos. Lui seul peut " +
            "annuler ce blocage.",
        "thread.summaryOptOutManual" to
            "Quelqu'un a marqué ce client comme désabonné : les textos sont " +
            "bloqués. Les notes internes fonctionnent toujours.",
        // Web's `optOutHintShort`, character for character.
        "thread.summaryOptOutHint" to
            "Quelqu'un dans cette conversation a demandé à ne plus être contacté. " +
            "Cette demande est contraignante, peu importe la formulation.",

        // --- The timeline's audit lines -------------------------------------------------------
        // Copied from web's `sys*` keys wherever the two clients narrate the
        // same event in the same words. « pourriel » for spam, « étiquette »
        // for a tag, « désabonné » for an opt-out — the phone speaks the
        // laptop's French, not a second translation of the same English.
        "thread.sysSomeone" to "Quelqu'un",
        "thread.sysATeammate" to "un membre de l'équipe",
        "thread.sysMovedTo" to "{by} a fait passer ceci à {status}",
        "thread.sysStatusChanged" to "{by} a changé le statut",
        "thread.sysUnassigned" to "{by} a retiré l'assignation de cette conversation",
        "thread.sysAssignedTo" to "{by} a assigné celle-ci à {name}",
        "thread.sysTagAdded" to "{by} a ajouté l'étiquette « {name} »",
        "thread.sysTagAddedGeneric" to "{by} a ajouté une étiquette",
        "thread.sysTagRemoved" to "{by} a retiré une étiquette",
        "thread.sysOptedOutSystem" to "{name} s'est désabonné des textos",
        "thread.sysOptedOutBy" to "{by} a désabonné {name}",
        "thread.sysOptedInSystem" to "{name} s'est réabonné",
        "thread.sysOptOutRevoked" to "{by} a retiré le désabonnement",
        "thread.sysConsentAttested" to
            "{by} a attesté du consentement à texter {name}",
        "thread.sysQuietHours" to
            "{by} a envoyé pendant les heures de silence de ce client",
        "thread.sysAppointmentConfirmed" to "Le client a confirmé le rendez-vous",
        "thread.sysJobRated" to "Le client a noté le travail {score} sur 5",
        "thread.sysSpamMarked" to "{by} a marqué cette conversation comme pourriel",
        "thread.sysSpamUnmarked" to "{by} a retiré la marque de pourriel",
        "thread.sysTaskCreated" to "{by} a créé une tâche",
        "thread.sysTaskAssigned" to "{by} a assigné une tâche",
        "thread.sysTaskDueSet" to "{by} a fixé l'échéance d'une tâche",
        "thread.sysTaskDeleted" to "{by} a supprimé une tâche",
        "thread.sysNoteAttachmentAdded" to "{by} a joint un fichier à une note",
        "thread.sysNoteAttachmentRemoved" to "{by} a retiré un fichier d'une note",
        "thread.sysTaskAttachmentAdded" to "{by} a joint un fichier à une tâche",
        "thread.sysTaskAttachmentRemoved" to "{by} a retiré un fichier d'une tâche",
        "thread.sysMissedCallFrom" to "Appel manqué de {name}",
        "thread.sysAutoReplySent" to "Réponse automatique d'absence envoyée",

        // #607 A3 — « repris » is the verb the payment strip already uses for a
        // chargeback and « remboursé » the one it uses for a refund, exactly as
        // web's note beside these keys says.
        "thread.sysPaymentRequested" to "{by} a demandé {amount}",
        "thread.sysPaymentRequestedGeneric" to "{by} a demandé un paiement",
        "thread.sysPaymentCancelled" to "{by} a annulé la demande de {amount}",
        "thread.sysPaymentCancelledGeneric" to "{by} a annulé la demande",
        "thread.sysPaymentPaid" to "Le client a payé {amount}",
        "thread.sysPaymentPaidGeneric" to "Le client a payé",
        "thread.sysPaymentByHand" to "{by} a noté un paiement de {amount}, {how}",
        "thread.sysPaymentOwed" to "{by} a noté que {amount} reste à payer",
        "thread.sysPaymentReopened" to "{by} a indiqué que {amount} sont toujours dus",
        "thread.sysPaymentRefunded" to "{amount} lui a été remboursé",
        "thread.sysPaymentRefundedGeneric" to "L'argent lui a été remboursé",
        "thread.sysPaymentDisputed" to "Sa banque a repris {amount}",
        "thread.sysPaymentDisputedGeneric" to "Sa banque a repris ce paiement",
        "thread.sysPaymentDisputeWon" to "Sa banque a décidé que vous gardez {amount}",
        "thread.sysPaymentDisputeLost" to "Sa banque a décidé de lui rendre {amount}",
        "thread.sysPaymentDisputeWonGeneric" to "Sa banque a décidé que vous gardez le paiement",
        "thread.sysPaymentDisputeLostGeneric" to "Sa banque a décidé de lui rendre le paiement",
        "thread.sysPaymentWithDescription" to "{line}, {description}",
        "thread.sysQuoteSent" to "{by} a envoyé une soumission",
        "thread.sysQuoteAccepted" to "Le client a dit oui à la soumission",
        "thread.sysQuoteDeclined" to "Le client a dit non à la soumission",
        "thread.sysQuoteAcceptedBy" to "{by} a noté que le client a dit oui",
        "thread.sysQuoteDeclinedBy" to "{by} a noté que le client a dit non",
        "thread.sysQuoteWithdrawn" to "{by} a retiré la soumission",
        "thread.sysQuoteReopened" to "{by} a rouvert la soumission",
        "thread.sysQuoteDetail" to "{line} : {amount}, {description}",

        // #317 — copied from web's `sysMedia*`, character for character. The
        // parity guard compares the ENGLISH above; these are held to the same
        // standard by hand, because a French crew reading a different reason
        // than an English one is the same defect in a second language.
        "thread.sysMediaDownloadFailed" to "Impossible de télécharger une pièce jointe. Demandez à la personne de la renvoyer.",
        "thread.sysMediaTooLarge" to
            "Un fichier envoyé par ce client était trop gros pour être conservé. " +
            "Demandez-lui d'en envoyer un plus petit",
        "thread.sysMediaEmpty" to
            "Un fichier envoyé par ce client est arrivé vide. Demandez-lui de " +
            "l'envoyer de nouveau",
        "thread.sysMediaTypeMismatch" to
            "Un fichier envoyé par ce client n'était pas du type qu'il annonçait, " +
            "alors il n'a pas été conservé",
        "thread.sysMediaUnsafe" to
            "Un fichier envoyé par ce client contenait quelque chose de dangereux, " +
            "alors il n'a pas été conservé. Demandez-lui une photo ou un PDF ordinaire",
        "thread.sysMediaUnreadable" to
            "Un fichier envoyé par ce client n'a pas pu être vérifié, alors il n'a " +
            "pas été conservé. Demandez-lui de l'envoyer de nouveau",
        "thread.sysMediaTooManyKept" to
            "Ce message contenait plus de fichiers que nous pouvons conserver. Les " +
            "{kept} premiers ont été gardés",
        "thread.sysMediaTooMany" to
            "Ce message contenait plus de fichiers que nous pouvons conserver",
        "thread.sysMediaUnsupported" to
            "Un fichier envoyé par ce client ne peut pas être affiché ici. " +
            "Demandez-lui d'envoyer une photo ou un PDF",

        // #273/#517 — the call lines, copied from web's `sys*Call*` keys.
        "thread.sysCalledNoAnswer" to "Appel effectué, sans réponse",
        "thread.sysYouCalled" to "Vous avez appelé",
        "thread.sysTransferredBy" to "{from} a transféré l'appel à {to}",
        "thread.sysTransferredTo" to "Appel transféré à {to}",
        "thread.sysTransferred" to "Appel transféré",
        "thread.sysLeftVoicemail" to "Message vocal laissé",
        "thread.sysWentToVoicemail" to "L'appel s'est rendu à la messagerie vocale",
        "thread.sysMissedCall" to "Appel manqué",
        "thread.sysAnsweredBy" to "Appel répondu par {name}",
        "thread.sysAnswered" to "Appel répondu",
        "thread.sysWithDuration" to "{line}, {duration}",
    )
}

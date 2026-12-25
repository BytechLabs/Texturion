/**
 * #228 — the words the inbox and the crew queue says, in both languages.
 *
 * One file per surface so the extraction can run in parallel without every
 * change colliding in one catalogue, and so a translator working through a
 * screen sees its strings adjacent rather than sorted by concept.
 *
 * `fr` is typed as `en`'s exact shape: a key added to one and forgotten in the
 * other fails `tsc`. That is the whole reason this is TypeScript rather than
 * the JSON a library would want — a missing key in a JSON message file is a
 * runtime fallback nobody sees until a French reader does.
 *
 * ---------------------------------------------------------------------------
 * THIS SECTION IS READ AS SOURCE TEXT BY THREE PARITY GUARDS.
 *
 * `components/for-you/response-time-parity.test.ts`,
 * `components/for-you/satisfaction-parity.test.ts` and
 * `packages/shared/src/first-run-copy.test.ts` compare web's ENGLISH against
 * the Kotlin and Swift hand-ports, and web's English now lives here rather than
 * in the component. Changing an English value below is therefore a change to
 * three clients, and the guard says so with the file to open.
 */
import type { Translated } from "../translated";

export const inboxEn = {
  // --- The list pane's own chrome (inbox-pane.tsx) --------------------------
  title: "Inbox",
  displayOptions: "Display options",
  displayPreview: "Preview",
  displayCompact: "Compact",
  displayListOnly: "List only",
  searchShortPlaceholder: "Search conversations",
  newConversationAria: "New conversation",
  newAction: "New",
  /** #732: the inbox's main action, named like New task and New contact. */
  newTextAction: "New text",

  // --- Empty states (empty-states.tsx) --------------------------------------
  emptyEveryoneAnswered: "Everyone has been answered.",
  emptyNothingSnoozed: "Nothing snoozed.",
  emptyNothingWaiting: "Nothing waiting on you.",
  activationCheckoutOwner:
    "One step left: finish checkout to get your business number and start texting.",
  activationCheckoutMember:
    "Checkout isn't finished yet. Ask your account owner to complete it, then " +
    "your business number appears here.",
  activationFinishSetup: "Finish setting up",
  activationCanceledOwner:
    "Your subscription is canceled, so there's no active number. Restart it " +
    "from billing to keep texting.",
  activationCanceledMember:
    "Your subscription is canceled, so there's no active number. Ask your " +
    "account owner to restart it.",
  activationGoToBilling: "Go to billing",
  activationSeeProgress: "See progress in Settings",
  activationCopyNumber: "Copy your business number",
  activationCaption:
    "This is your business number. Text it from your phone right now, and " +
    "your message will appear here.",

  // --- One row of the list (conversation-row.tsx) ---------------------------
  // The row's aria-label is assembled from these fragments, each carrying its
  // own leading punctuation so the joining stays in the component and the
  // WORDS stay here.
  rowAriaConversationWith: "Conversation with {name}",
  rowAriaUrgent: ", urgent",
  rowAriaUnread: ", unread",
  rowAriaPinned: ", pinned",
  rowAriaBlocked: ", blocked",
  rowAriaInternalNote: ", internal note",
  rowAriaAssignedTo: ", assigned to {name}",
  rowAriaSpam: ", spam",
  rowAriaSnoozed: ", snoozed, {until}",
  rowAriaMuted: ", muted",
  rowAriaTags: ", tagged {tags}",
  rowMutedAria: "Muted",
  shortcutsTitle: "Keyboard shortcuts",
  shortcutsDescription:
    "Single keys on the inbox list. They do nothing while you are typing in a field.",
  shortcutsOpen: "Keyboard shortcuts",
  shortcutMoveDown: "Next conversation",
  shortcutMoveUp: "Previous conversation",
  shortcutOpen: "Open the conversation",
  shortcutClose: "Close the conversation",
  shortcutSnooze: "Snooze",
  shortcutAssign: "Assign",
  shortcutTag: "Add a tag",
  shortcutReply: "Reply",
  shortcutToggleUnread: "Mark read or unread",
  shortcutSearch: "Search",
  shortcutFocusNotifications: "Focus the notifications and Undo actions",
  shortcutHelp: "Show this list",
  shortcutEnter: "Enter",
  shortcutPickSnooze: "Snooze until",
  shortcutPickAssign: "Assign to",
  shortcutPickTag: "Add a tag",
  shortcutUnassigned: "Unassigned",
  shortcutNoTags: "No tags yet.",
  shortcutFailed: "Couldn't do that.",
  rowAriaWithAttachment: ", with {label}",
  rowPreviewYou: "You: ",
  rowScheduledFor: "Scheduled: {when}",
  rowNotDelivered: "Not delivered",
  rowPinnedAria: "Pinned",
  rowNoteAria: "Note",
  rowAssignedToTitle: "Assigned to {name}",
  spamLabel: "Spam",

  // --- The status pill (status-pill.tsx) ------------------------------------
  /*
   * Shorter than the filter chips above on purpose: a pill sits inside a row
   * that already says who and when, so `statusWaitingOnThem`'s extra words
   * would push the name out (phone-header-is-full).
   */
  pillNew: "New",
  pillOpen: "Open",
  pillWaiting: "Waiting",
  pillClosed: "Closed",
  /*
   * The same four INSIDE a sentence — "Sam marked this waiting" (the thread's
   * system lines). A lowercased pill label is the version that breaks: French
   * capitalises differently and a `.toLowerCase()` over translated copy is a
   * rule about English hiding in a helper.
   */
  pillNewInSentence: "new",
  pillOpenInSentence: "open",
  pillWaitingInSentence: "waiting",
  pillClosedInSentence: "closed",

  // --- The virtualized list (conversation-list.tsx) -------------------------
  listLoadFailed:
    "We couldn't load your conversations. Check your connection and try again.",
  listAria: "Conversations",
  listSelectRowAria: "Select conversation with {name}",
  listLoadingMore: "Loading more…",
  bulkActionFailed: "That bulk action didn't go through. Nothing changed.",

  // --- The selection bar (bulk-bar.tsx) -------------------------------------
  bulkClearSelectionAria: "Clear selection",
  bulkSelectAllLoaded: "Select all {count} loaded",
  bulkSelectAllMatching: "Select all matching this filter",
  bulkMarkRead: "Mark read",
  bulkClose: "Close",
  bulkSpam: "Spam",
  bulkMore: "More",
  bulkAssignTo: "Assign to",
  bulkNobody: "Nobody",
  bulkTags: "Tags",

  // --- The filter bar (filter-bar.tsx + filter-url.ts) ----------------------
  segmentOpen: "Open",
  segmentMine: "Mine",
  segmentAll: "All",
  segmentClosed: "Closed",
  statusTablistAria: "Conversation status",
  openCountAria: "{count} open",
  openCountOverAria: "over {cap} open",
  searchPausesFilters:
    "Search looks through every conversation, so these filters are paused.",
  searchPlaceholder: "Search name, number or address",
  searchAria: "Search conversations and contacts",
  clearSearchAria: "Clear search",
  // #548: only ever a status the segments cannot show, so the word alone would
  // sit beside four tabs meaning the same kind of thing.
  statusChipLabel: "Status: {label}",
  statusChipUnset: "set",
  statusNew: "New",
  statusOpen: "Open",
  statusWaitingOnThem: "Waiting on them",
  statusClosed: "Closed",
  chipAssignee: "Assignee",
  chipTag: "Tag",
  chipUnread: "Unread",
  chipSpam: "Spam",
  chipSnoozed: "Snoozed",
  chipUnanswered: "Unanswered",
  clearAll: "Clear all",
  removeFilterAria: "Remove {label} filter",
  addFilterAria: "Add filter",
  filterAction: "Filter",
  /** #711: the Filter icon button's name while filters are on. */
  filterActionCount: "Filters: {count} on",
  filterByPlaceholder: "Filter by…",
  filterNone: "No filters.",
  filterGroupAssignee: "Assignee",
  filterGroupLine: "Line",
  filterGroupTag: "Tag",
  filterGroupMore: "More",
  teammateFallback: "Teammate",
  youSuffix: " (you)",

  // --- The getting-started checklist (getting-started-card.tsx) -------------
  // Read verbatim by packages/shared/src/first-run-copy.test.ts, which holds
  // Android and iOS to the same words.
  startedMemberTitle: "Getting the hang of it",
  startedMemberReplyLabel: "Answer a customer",
  // THE THREE HINTS BELOW ARE ONE LITERAL EACH, DELIBERATELY OVER-LONG.
  // `first-run-copy.test.ts` compares them to the Kotlin and Swift ports with a
  // verbatim `includes`, so a `"…" + "…"` wrap — which reads better and which
  // this file uses everywhere else — splits the sentence in the source and the
  // guard reports web as the client that lost the line. Prettier does not break
  // string literals, so leaving them long is stable.
  startedMemberReplyHint:
    "Open a conversation and reply. It goes out from the business number, and the whole crew can see it.",
  startedMemberNoteLabel: "Leave a note for the crew",
  startedMemberNoteHint:
    "Switch the composer to Note. Notes stay inside the app. The customer never sees them.",
  startedMemberDoneLabel: "Mark something done",
  startedMemberDoneHint:
    "Tick a message off when it is handled, so the rest of the crew knows nobody needs to chase it.",
  startedMemberNotifications: "Your notification settings are yours alone.",
  startedMemberNotificationsLink: "Change when we buzz you",
  startedOwnerTitle: "Getting started",
  startedOwnerSignupLabel: "Set your workspace up",
  startedOwnerNumberLabel: "Get your business number",
  startedOwnerNumberHint: "It's on its way, usually under a minute.",
  startedOwnerNumberStalledHint:
    "Taking a little longer than usual. You don't need to do anything.",
  startedOwnerInboundLabel: "Receive your first text",
  startedOwnerInboundHint:
    "Text your number from your phone, and it lands right here.",
  startedOwnerReplyLabel: "Send your first reply",
  startedOwnerReplyHint:
    "Open a conversation and answer like you would from your cell.",
  startedOwnerTeammateLabel: "Invite a teammate",
  startedOwnerTeammateLink: "Invite",
  startedProgress: "{done} of {total} done",
  startedProgressAria: "{done} of {total} steps done",
  startedDismissAria: "Dismiss {title}",
  startedShowAll: "Show all steps",
  startedShowLess: "Show only the next step",
  startedStepDone: ", done",
  startedStepNotDone: ", not done yet",

  // --- Compose (new-conversation.tsx) ---------------------------------------
  composeBackAria: "Back to inbox",
  composeTitle: "New conversation",
  composeToLabel: "To",
  composeChangeRecipientAria: "Change recipient",
  composeToPlaceholder: "Search contacts or type a number",
  composeToAria: "Recipient: search contacts or type a phone number",
  composeMatchesAria: "Recipient matches",
  composeTextNumber: "Text {number}",
  composeKeepTyping: "Keep typing. A US or Canada number has 10 digits.",
  composeSearching: "Searching…",
  composeNoContacts: "No matching contacts.",
  composeFromLabel: "From",
  composeChooseNumber: "Choose a number",
  composeNumberProvisioning:
    "Your business number is still being set up. Sending unlocks the moment " +
    "it's ready.",
  composeMessageLabel: "Message",
  composeAttachAria: "Attach files",
  composeAttach: "Attach",
  composeSavedReply: "Saved reply",
  composeBodyPlaceholder: "Write your text…  (/ for a saved reply)",
  composeNeedsWords:
    "Add a short message. The first text in a new conversation can't be just " +
    "an attachment.",
  composeLocalTimeQuiet:
    "It's {time} for this customer. We'll ask before sending this late.",
  composeLocalTime: "It's {time} for them.",
  composeQuietTitle: "It's {time} for this customer.",
  composeQuietTitleUnknown: "It's late where this customer is.",
  composeQuietBody: "Send anyway?",
  composeQuietWait: "Wait",
  composeSend: "Send",
  composeSendLater: "Send later",
  composeSending: "Sending…",
  composeFileReadFailed: "Couldn't read that file. Try attaching it again.",
  composeSendFailed: "That didn't send. Check your connection and try again.",

  // --- Saved views (saved-views-bar.tsx) ------------------------------------
  viewsAria: "Saved views",
  /** #711: the Views menu, its icon button's name, and its two actions. */
  viewsMenu: "Views",
  viewsMenuAria: "Views: {current}",
  viewsSaveCurrent: "Save these filters as a view…",
  viewsManage: "Manage views",
  viewRenameAria: "Rename {name}",
  viewDeleteAria: "Delete {name}",
  viewSharedAria: "Shared",
  viewsSave: "Save this view",
  viewOptionsAria: "Options for {name}",
  viewStopOpeningHere: "Stop opening here",
  viewOpenHereByDefault: "Open here by default",
  viewRename: "Rename",
  viewMakeMine: "Make it just mine",
  viewShareWithCrew: "Share with the crew",
  viewSaveDescription:
    "The filters you have on now, under a name, one tap away tomorrow.",
  viewNameLabel: "Name",
  viewNamePlaceholder: "Monday morning",
  viewShareToggle: "Share it with the crew",
  viewShareNote:
    "Everyone gets the same view, and each person sees only the numbers they " +
    "already have access to.",
  viewSaveFailed: "Could not save that. Try again in a moment.",
  viewRenameTitle: "Rename view",
  viewRenameFailed: "Could not rename that. Try again in a moment.",
  viewDeleteTitle: "Delete “{name}”?",
  viewDeleteBody:
    "The whole crew uses this one. Anyone who opens the app here will land on " +
    "the ordinary inbox instead.",
  viewDeleteKeep: "Keep it",
  viewDeleteConfirm: "Delete for everyone",

  // --- Search results (search-results.tsx) ----------------------------------
  searchFailed: "Search isn't responding. Try again in a moment.",
  searchNoMatches: "No matches for “{query}”.",
  searchScope: "Search results",
  searchScopeAll: "All",
  searchScopeTexts: "Texts",
  searchMore: "More results",
  searchConversationsAria: "Matching conversations",
  searchConversationsHeading: "Conversations",
  searchContactsAria: "Matching contacts",
  searchContactsHeading: "Contacts",

  // --- The crew queue (for-you-view.tsx) ------------------------------------
  forYouTitle: "For you",
  forYouQueuePhoneLine: "Focus queue phone number",
  forYouAllNumbers: "All phone numbers",
  forYouLineEmpty: "No work on this phone number.",
  forYouLineWorkOne: "1 thing needs you on this number.",
  forYouLineWorkMany: "{count} things need you on this number.",
  forYouWorkOne: "{count} thing needs you",
  forYouWorkMany: "{count} things need you",
  forYouAllCaughtUp: "You're all caught up.",
  forYouSearchAria: "Search",
  forYouWhyOverdueTask: "Overdue task",
  forYouWhyOverdueSince: "Overdue since {when}",
  forYouWhyFollowUpNote: "{note}, asked {when}",
  forYouWhyNoReply: "No reply since {when}",
  forYouTeammateVisit: "{name} is booked {when}",
  forYouCompleteTaskAria: "Complete task: {title}",
  forYouOpenConversationAria: "Open conversation",
  forYouTaskCompleteFailed: "Couldn't complete the task.",
  forYouTaskCompleted: "Task completed",
  forYouUndoFailed: "Couldn't undo.",
  forYouNewLead: "New lead",
  forYouRecentCalls: "Recent calls",
  forYouViewAllCalls: "View all calls",
  forYouOverflowShowing: "Showing {shown} of ",
  forYouOverflowLabel: ", {label}",
  forYouOverflowUnassignedConversations:
    "unassigned conversations in the inbox",
  forYouOverflowAllTasks: "all tasks",
  forYouOverflowRestInInbox: "see the rest in your inbox",
  forYouOverflowOpenTasks: "see all your open tasks",
  forYouSectionUnassigned: "Unassigned",
  forYouSectionWaiting: "Waiting on you",
  forYouSectionTasks: "My tasks",
  forYouSectionUnread: "Unread",
  forYouSectionChaseThese: "Chase these",
  forYouTextAlerts: "Text alerts",
  forYouOptOutHint: "Review opt-out request",
  forYouTextFailed: "Didn't go through",
  forYouSectionSpamReview: "Marked spam, still texting",
  /** #736: arranging the page. */
  forYouEditLayout: "Edit layout",
  forYouDoneEditing: "Done",
  forYouEditingHint: "Drag a panel, change its width, or take it off. Changes save as you go.",
  forYouAddPanel: "Add a panel",
  forYouAddPanelNone: "Every panel is on your page.",
  forYouResetLayout: "Reset to default",
  forYouDragPanel: "Drag {panel}",
  forYouMoveEarlier: "Move {panel} earlier",
  forYouMoveLater: "Move {panel} later",
  forYouResizePanel: "Change the width of {panel}, now {size}",
  forYouRemovePanel: "Take {panel} off your page",
  forYouSizeThird: "a third",
  forYouSizeTwoThirds: "two thirds",
  forYouSizeFull: "full width",
  forYouPanelMoved: "{panel} moved to position {position} of {count}",
  forYouPanelResized: "{panel} is now {size}",
  forYouPanelRemoved: "{panel} taken off your page",
  forYouPanelAdded: "{panel} added to your page",
  forYouPanelEmpty: "Nothing here right now",
  forYouHiddenQueue: "{panel}: {count} waiting, not on your page",
  forYouShowPanel: "Put it back",
  forYouPanelNoteFollowUps: "Quotes and conversations you asked to be reminded about.",
  forYouPanelNoteUnassigned: "New conversations and tasks nobody has claimed.",
  forYouPanelNoteWaiting: "Your conversations where the customer spoke last.",
  forYouPanelNoteTasks: "Open tasks assigned to you.",
  forYouPanelNoteQuotes: "Quotes sent and not yet answered.",
  forYouPanelNoteOwed: "What customers haven't paid yet.",
  forYouSpamWhyTexted: "You texted them before this was marked",
  forYouSpamWhySustained: "Still texting {when}, over several days",
  forYouSpamWhyCount: "{count} messages since it was marked",
  forYouNotSpam: "Not spam",
  forYouStillSpam: "Still spam",
  forYouBackInInbox: "Back in the inbox.",
  forYouUndoMarkFailed: "Couldn't undo the mark.",
  forYouLeftAsSpam: "Left as spam.",
  forYouSaveFailed: "Couldn't save that.",
  forYouNewLeadsHere: "New leads will show up here.",
  forYouOpenInbox: "Open the inbox",
  forYouLoadFailed:
    "We couldn't load your queue. Check your connection and try again.",

  // --- Where the customers came from (lead-sources-card.tsx) ----------------
  leadSourcesTitle: "Where your customers come from",
  leadSourcesBreakdown: "New customers: {new}. Returning customers: {returning}. Your outreach: {outreach}.",
  leadSourcesLeading:
    "Most of the work you can account for came from {name}, {count} of {total}.",
  leadSourcesMore: "{count} more",
  leadSourcesNoneSetUp:
    "Add the places you advertise to see how many customers each one brings.",
  leadSourcesSetOneUp: "Set one up",
  /** #232: the widget on the workspace's own site, ranked with the rest. */
  leadSourcesWebsite: "Your website",
  /** The same channel INSIDE the headline sentence, where a capital reads wrong. */
  leadSourcesWebsiteInline: "your website",
  leadSourcesUnknown: "Don't know",
  leadSourcesFooterOne: "Last 30 days, {count} conversation",
  leadSourcesFooterMany: "Last 30 days, {count} conversations",

  // --- The quote pipeline (pipeline-card.tsx) -------------------------------
  pipelineTitle: "Quotes",
  pipelineWindow: "last 30 days",
  pipelineTooEarlyOne: "{count} quote sent. Too early to call a win rate.",
  pipelineTooEarlyMany: "{count} quotes sent. Too early to call a win rate.",
  /* #228 — the insight the report card leads with. ONE open quote and MANY
     are separate keys: French agrees the noun, the article and the verb
     with the count, so "quote is"/"quotes are" cannot be substituted. */
  pipelineWinRate: "You win {rate}% of the quotes that get an answer.",
  pipelineWinRateOneOpen: "You win {rate}% of the quotes that get an answer. 1 quote is still waiting on one.",
  pipelineWinRateManyOpen: "You win {rate}% of the quotes that get an answer. {open} quotes are still waiting on one.",

  pipelineDeltaPoints: "{delta} pts",
  pipelineQuoted: "Quoted",
  pipelineWon: "Won",
  pipelineStillOut: "Still out",
  pipelineShareAria: "Of {quoted} quoted, {won} won and {open} still out",
  pipelineChase: "Waiting for follow-up ({count})",
  pipelineOpenConversation: "Open conversation",

  // --- Response time (response-time-card.tsx) -------------------------------
  // Read verbatim by components/for-you/response-time-parity.test.ts, which
  // holds Android and iOS to the same sentences.
  responseTimeTitle: "Response time",
  responseWindowAria: "Window",
  analyticsWindowDays: "{days}d",
  responseLoadFailed: "Could not load your response time.",
  responseNoLeads:
    "No new customers texted you in the last {days} days, so there is nothing " +
    "to measure yet.",
  responseRingAria: "{answered} of {leads} new customers answered",
  responseToAnswer: "to answer a new customer",
  responseArcDown: "Down from {previous} when you started",
  responseArcUp: "Up from {previous} when you started",
  responseBaselineCollecting: "Gathering a baseline. {answered} of {required} leads answered.",
  responseMissedCallers: "Missed callers: {total}. Reached: {reached}. Waiting for a reply: {unreached}.",
  responseNoArcTooNew:
    "Your starting point lands once you have been here a fortnight",
  responseNoArcNoLeads:
    "No answered leads in your first two weeks, so there is nothing to compare",
  responseNoArcSame: "About the same as when you started",
  responseUnansweredOne: "1 lead nobody answered",
  responseUnansweredMany: "{count} leads nobody answered",
  responseDetails: "Details",
  responseHideDetails: "Hide details",
  responseSlowest: "Slowest 10% of answers",
  responseDuringHours: "During hours ({count})",
  responseAfterHours: "After hours ({count})",
  responseByNumber: "{number}, {count} unanswered",
  responseByMember: "{name}, {count} answered",
  responseMemberFallback: "Member",
  responseSplitTruncated:
    "The hours split covers your most recent {limit} leads; the numbers above " +
    "it cover all {total}.",

  // --- Satisfaction (satisfaction-card.tsx) ---------------------------------
  // Read verbatim by components/for-you/satisfaction-parity.test.ts.
  satisfactionTitle: "Satisfaction",
  /* #228 — five sentences that lived in packages/shared as English only,
     feeding this card while both phones already said them in French, plus
     the poor-rating line, which no client had converted. */
  satisfactionGapNoneAnswered: "Nobody has answered yet. Most people do not, which is why one answer is worth reading rather than counting.",
  satisfactionMemberTooFew: "Too few answers to average yet",
  satisfactionGapNoneAsked: "No finished tasks have been asked about in this window. The question goes out a few hours after a task is marked done.",
  satisfactionByMemberOff: "Per-person scores are off. In a small crew a bad week is noise, so this stays a coaching signal rather than a scoreboard. Turn it on in Settings.",
  satisfactionPoorOne: "1 task needed a call back",
  satisfactionPoorMany: "{count} tasks needed a call back",
  satisfactionOpenJob: "Open task",
  satisfactionLoadFailed: "Could not load your ratings.",
  satisfactionArcUp: "Up from {previous} in the prior {days} days",
  satisfactionArcDown: "Down from {previous} in the prior {days} days",
  satisfactionGapTooFew: "{copy}, {answered} of {minimum}",
  satisfactionNoBaseline: "No comparison data for the prior {days} days",
  satisfactionSame: "About the same as the prior {days} days",
  satisfactionRingAria: "{score} out of 5, from {count} answers",
  satisfactionOutOfFive: "out of 5, from {count} answers",
  satisfactionStarsOne: "1 star",
  satisfactionStarsMany: "{count} stars",
  satisfactionAsked: "Asked",
  satisfactionAskedValue: "{count} in {days} days",
  satisfactionMemberFallback: "Member",
  satisfactionByMember: "{name}, {count} answered",
  satisfactionTruncated: "Showing the most recent {count} ratings.",

  // --- The waiting room (while-you-wait.tsx) --------------------------------
  whileWaitProgressAria: "Texting registration progress",
  whileWaitCallsWork: "Calls already work",
  whileWaitCallsBody:
    "Your number rings, takes voicemail, and texts back anyone you miss. None " +
    "of that waits on the carriers.",
  whileWaitContacts: "Bring your customers in",
  whileWaitInvite: "Invite your crew",
  whileWaitHours: "Set your business hours",

  /* ── What "selected" says, and what a bulk action reports back ────────────
     `lib/inbox/bulk-selection.ts`, read by the inbox bar and the task bar.

     `bulkSelectedAllMatching` deliberately carries no number. The server has
     not counted the set yet, and a confident "340 selected" that turns out to
     be the 25 loaded rows is the trap #275 is about.

     One and many are whole sentences, because French changes more than a word. */
  bulkSelectedCount: "{count} selected",
  bulkSelectedAllMatching: "All matching this filter",
  bulkMarkedReadOne: "Marked {count} conversation as read",
  bulkMarkedReadMany: "Marked {count} conversations as read",
  bulkClosedOne: "Closed {count} conversation",
  bulkClosedMany: "Closed {count} conversations",
  bulkMarkedSpamOne: "Marked {count} conversation as spam",
  bulkMarkedSpamMany: "Marked {count} conversations as spam",
  bulkAssignedOne: "Assigned {count} conversation",
  bulkAssignedMany: "Assigned {count} conversations",
  bulkUnassignedOne: "Unassigned {count} conversation",
  bulkUnassignedMany: "Unassigned {count} conversations",
  bulkTaggedOne: "Tagged {count} conversation",
  bulkTaggedMany: "Tagged {count} conversations",
  bulkUntaggedOne: "Removed the tag from {count} conversation",
  bulkUntaggedMany: "Removed the tag from {count} conversations",
  /** Appended when the server capped one pass, so the remainder is named. */
  bulkResultCapped:
    ". {count} more matched than one go can handle, so run it again",
  /** …and when some rows could not be touched. Never swallowed. */
  bulkResultFailedOne: ". {count} couldn't be reached and was left alone",
  bulkResultFailedMany: ". {count} couldn't be reached and were left alone",
} as const;

/**
 * Quebec French, vouvoiement throughout, accents spelled normally — the GSM-7
 * restriction in packages/shared/src/locale.ts governs SMS bodies, and nothing
 * on a web page is billed by the segment.
 *
 * Two vocabulary decisions worth writing down, because they recur:
 *
 * - **Indésirable**, not "spam", for a thread the crew has marked. It is the
 *   word every French mailbox on this continent uses for the same action, and
 *   it is a word rather than a borrowing the reader has to recognise.
 * - **Mise en veille** for a snoozed conversation: it is deferred, not
 *   archived, and "reportée" would read as a rescheduled appointment.
 *
 * STOP / HELP / START / URGENT are never translated — a carrier matches on
 * them — and neither are Loonext, Stripe or Telnyx.
 */
export const inboxFr: Translated<typeof inboxEn> = {
  // --- The list pane's own chrome -------------------------------------------
  title: "Boîte de réception",
  displayOptions: "Options d’affichage",
  displayPreview: "Aperçu",
  displayCompact: "Compact",
  displayListOnly: "Liste seule",
  searchShortPlaceholder: "Rechercher",
  newConversationAria: "Nouvelle conversation",
  newAction: "Nouveau",
  newTextAction: "Nouveau texto",

  // --- Empty states ----------------------------------------------------------
  emptyEveryoneAnswered: "Tout le monde a reçu une réponse.",
  emptyNothingSnoozed: "Rien en veille.",
  emptyNothingWaiting: "Rien n'attend après vous.",
  activationCheckoutOwner:
    "Une étape reste : terminez le paiement pour obtenir votre numéro " +
    "d'entreprise et commencer à texter.",
  activationCheckoutMember:
    "Le paiement n'est pas terminé. Demandez au propriétaire du compte de le " +
    "finaliser, et votre numéro d'entreprise apparaîtra ici.",
  activationFinishSetup: "Terminer la configuration",
  activationCanceledOwner:
    "Votre abonnement est annulé, donc aucun numéro n'est actif. Reprenez-le " +
    "depuis la facturation pour continuer à texter.",
  activationCanceledMember:
    "Votre abonnement est annulé, donc aucun numéro n'est actif. Demandez au " +
    "propriétaire du compte de le reprendre.",
  activationGoToBilling: "Aller à la facturation",
  activationSeeProgress: "Voir la progression dans les paramètres",
  activationCopyNumber: "Copier votre numéro d'entreprise",
  activationCaption:
    "Voici votre numéro d'entreprise. Textez-le depuis votre téléphone dès " +
    "maintenant, et votre message apparaîtra ici.",

  // --- One row of the list ---------------------------------------------------
  rowAriaConversationWith: "Conversation avec {name}",
  rowAriaUrgent: ", urgente",
  rowAriaUnread: ", non lue",
  rowAriaPinned: ", épinglée",
  rowAriaBlocked: ", bloquée",
  rowAriaInternalNote: ", note interne",
  rowAriaAssignedTo: ", assignée à {name}",
  rowAriaSpam: ", indésirable",
  rowAriaSnoozed: ", en veille, {until}",
  rowAriaMuted: ", en sourdine",
  rowAriaTags: ", étiquetée {tags}",
  rowMutedAria: "En sourdine",
  shortcutsTitle: "Raccourcis clavier",
  shortcutsDescription:
    "Touches simples dans la liste de la boîte de réception. Elles ne font rien pendant que vous tapez dans un champ.",
  shortcutsOpen: "Raccourcis clavier",
  shortcutMoveDown: "Conversation suivante",
  shortcutMoveUp: "Conversation précédente",
  shortcutOpen: "Ouvrir la conversation",
  shortcutClose: "Fermer la conversation",
  shortcutSnooze: "Reporter",
  shortcutAssign: "Affecter",
  shortcutTag: "Ajouter une étiquette",
  shortcutReply: "Répondre",
  shortcutToggleUnread: "Marquer comme lue ou non lue",
  shortcutSearch: "Rechercher",
  shortcutFocusNotifications: "Placer le focus sur les notifications et les actions Annuler",
  shortcutHelp: "Afficher cette liste",
  shortcutEnter: "Entrée",
  shortcutPickSnooze: "Reporter jusqu'à",
  shortcutPickAssign: "Affecter à",
  shortcutPickTag: "Ajouter une étiquette",
  shortcutUnassigned: "Non affectée",
  shortcutNoTags: "Aucune étiquette pour le moment.",
  shortcutFailed: "Impossible de le faire.",
  rowAriaWithAttachment: ", avec {label}",
  rowPreviewYou: "Vous : ",
  rowScheduledFor: "Programmé : {when}",
  rowNotDelivered: "Non livré",
  rowPinnedAria: "Épinglée",
  rowNoteAria: "Note",
  rowAssignedToTitle: "Assignée à {name}",
  spamLabel: "Indésirable",

  // --- The status pill -------------------------------------------------------
  pillNew: "Nouvelle",
  pillOpen: "Ouverte",
  pillWaiting: "En attente",
  pillClosed: "Fermée",
  pillNewInSentence: "nouvelle",
  pillOpenInSentence: "ouverte",
  pillWaitingInSentence: "en attente",
  pillClosedInSentence: "fermée",

  // --- The virtualized list --------------------------------------------------
  listLoadFailed:
    "Impossible de charger vos conversations. Vérifiez votre connexion et " +
    "réessayez.",
  listAria: "Conversations",
  listSelectRowAria: "Sélectionner la conversation avec {name}",
  listLoadingMore: "Chargement…",
  bulkActionFailed: "L'action groupée n'a pas abouti. Rien n'a changé.",

  // --- The selection bar -----------------------------------------------------
  bulkClearSelectionAria: "Effacer la sélection",
  bulkSelectAllLoaded: "Sélectionner les {count} chargées",
  bulkSelectAllMatching: "Sélectionner tout ce qui correspond à ce filtre",
  bulkMarkRead: "Marquer comme lues",
  bulkClose: "Fermer",
  bulkSpam: "Indésirable",
  bulkMore: "Plus",
  bulkAssignTo: "Assigner à",
  bulkNobody: "Personne",
  bulkTags: "Étiquettes",

  // --- The filter bar --------------------------------------------------------
  segmentOpen: "Ouvertes",
  segmentMine: "Les miennes",
  segmentAll: "Toutes",
  segmentClosed: "Fermées",
  statusTablistAria: "Statut des conversations",
  openCountAria: "{count} ouvertes",
  openCountOverAria: "plus de {cap} ouvertes",
  searchPausesFilters:
    "La recherche parcourt toutes les conversations, alors ces filtres sont " +
    "en pause.",
  searchPlaceholder: "Chercher un nom, un numéro ou une adresse",
  searchAria: "Rechercher des conversations et des contacts",
  clearSearchAria: "Effacer la recherche",
  statusChipLabel: "Statut : {label}",
  statusChipUnset: "défini",
  statusNew: "Nouvelle",
  statusOpen: "Ouverte",
  statusWaitingOnThem: "En attente du client",
  statusClosed: "Fermée",
  chipAssignee: "Responsable",
  chipTag: "Étiquette",
  chipUnread: "Non lues",
  chipSpam: "Indésirables",
  chipSnoozed: "En veille",
  chipUnanswered: "Sans réponse",
  clearAll: "Tout effacer",
  removeFilterAria: "Retirer le filtre {label}",
  addFilterAria: "Ajouter un filtre",
  filterAction: "Filtrer",
  filterActionCount: "Filtres : {count} actifs",
  filterByPlaceholder: "Filtrer par…",
  filterNone: "Aucun filtre.",
  filterGroupAssignee: "Responsable",
  filterGroupLine: "Ligne",
  filterGroupTag: "Étiquette",
  filterGroupMore: "Plus",
  teammateFallback: "Coéquipier",
  youSuffix: " (vous)",

  // --- The getting-started checklist -----------------------------------------
  startedMemberTitle: "Prendre le rythme",
  startedMemberReplyLabel: "Répondre à un client",
  startedMemberReplyHint:
    "Ouvrez une conversation et répondez. Le texto part du numéro " +
    "d'entreprise, et toute l'équipe le voit.",
  startedMemberNoteLabel: "Laisser une note à l'équipe",
  startedMemberNoteHint:
    "Basculez le champ de rédaction en mode Note. Les notes restent dans " +
    "l'application. Le client ne les voit jamais.",
  startedMemberDoneLabel: "Marquer quelque chose comme fait",
  startedMemberDoneHint:
    "Cochez un message une fois qu'il est réglé, pour que le reste de " +
    "l'équipe sache que personne n'a à le relancer.",
  startedMemberNotifications:
    "Vos paramètres de notification n'appartiennent qu'à vous.",
  startedMemberNotificationsLink: "Choisir quand nous vous avertissons",
  startedOwnerTitle: "Premiers pas",
  startedOwnerSignupLabel: "Configurer votre espace de travail",
  startedOwnerNumberLabel: "Obtenir votre numéro d'entreprise",
  startedOwnerNumberHint: "Il arrive, habituellement en moins d'une minute.",
  startedOwnerNumberStalledHint:
    "Cela prend un peu plus de temps que d'habitude. Vous n'avez rien à faire.",
  startedOwnerInboundLabel: "Recevoir votre premier texto",
  startedOwnerInboundHint:
    "Textez votre numéro depuis votre téléphone, et le message arrive ici.",
  startedOwnerReplyLabel: "Envoyer votre première réponse",
  startedOwnerReplyHint:
    "Ouvrez une conversation et répondez comme vous le feriez de votre " +
    "cellulaire.",
  startedOwnerTeammateLabel: "Inviter un coéquipier",
  startedOwnerTeammateLink: "Inviter",
  startedProgress: "{done} sur {total} de fait",
  startedProgressAria: "{done} étapes sur {total} de faites",
  startedDismissAria: "Masquer {title}",
  startedShowAll: "Afficher toutes les étapes",
  startedShowLess: "Afficher seulement la prochaine étape",
  startedStepDone: ", fait",
  startedStepNotDone: ", pas encore fait",

  // --- Compose ---------------------------------------------------------------
  composeBackAria: "Retour à la boîte de réception",
  composeTitle: "Nouvelle conversation",
  composeToLabel: "À",
  composeChangeRecipientAria: "Changer de destinataire",
  composeToPlaceholder: "Cherchez un contact ou tapez un numéro",
  composeToAria: "Destinataire : cherchez un contact ou tapez un numéro",
  composeMatchesAria: "Destinataires correspondants",
  composeTextNumber: "Texter {number}",
  composeKeepTyping:
    "Continuez. Un numéro canadien ou américain compte 10 chiffres.",
  composeSearching: "Recherche…",
  composeNoContacts: "Aucun contact correspondant.",
  composeFromLabel: "De",
  composeChooseNumber: "Choisissez un numéro",
  composeNumberProvisioning:
    "Votre numéro d'entreprise est encore en préparation. L'envoi se " +
    "débloquera dès qu'il sera prêt.",
  composeMessageLabel: "Message",
  composeAttachAria: "Joindre des fichiers",
  composeAttach: "Joindre",
  composeSavedReply: "Réponse enregistrée",
  composeBodyPlaceholder:
    "Écrivez votre texto…  (/ pour une réponse enregistrée)",
  composeNeedsWords:
    "Ajoutez un court message. Le premier texto d'une nouvelle conversation " +
    "ne peut pas être seulement une pièce jointe.",
  composeLocalTimeQuiet:
    "Il est {time} chez ce client. Nous demanderons confirmation avant " +
    "d'envoyer aussi tard.",
  composeLocalTime: "Il est {time} chez lui.",
  composeQuietTitle: "Il est {time} chez ce client.",
  composeQuietTitleUnknown: "Il est tard là où se trouve ce client.",
  composeQuietBody: "Envoyer quand même ?",
  composeQuietWait: "Attendre",
  composeSend: "Envoyer",
  composeSendLater: "Envoyer plus tard",
  composeSending: "Envoi…",
  composeFileReadFailed:
    "Impossible de lire ce fichier. Essayez de le joindre à nouveau.",
  composeSendFailed:
    "L'envoi a échoué. Vérifiez votre connexion et réessayez.",

  // --- Saved views -----------------------------------------------------------
  viewsAria: "Vues enregistrées",
  viewsMenu: "Vues",
  viewsMenuAria: "Vues : {current}",
  viewsSaveCurrent: "Enregistrer ces filtres comme vue…",
  viewsManage: "Gérer les vues",
  viewRenameAria: "Renommer {name}",
  viewDeleteAria: "Supprimer {name}",
  viewSharedAria: "Partagée",
  viewsSave: "Enregistrer cette vue",
  viewOptionsAria: "Options pour {name}",
  viewStopOpeningHere: "Ne plus ouvrir ici",
  viewOpenHereByDefault: "Ouvrir ici par défaut",
  viewRename: "Renommer",
  viewMakeMine: "La garder pour moi",
  viewShareWithCrew: "Partager avec l'équipe",
  viewSaveDescription:
    "Les filtres que vous avez en ce moment, sous un nom, à une touche demain.",
  viewNameLabel: "Nom",
  viewNamePlaceholder: "Lundi matin",
  viewShareToggle: "La partager avec l'équipe",
  viewShareNote:
    "Tout le monde obtient la même vue, et chaque personne ne voit que les " +
    "numéros auxquels elle a déjà accès.",
  viewSaveFailed: "Impossible d'enregistrer. Réessayez dans un moment.",
  viewRenameTitle: "Renommer la vue",
  viewRenameFailed: "Impossible de renommer. Réessayez dans un moment.",
  viewDeleteTitle: "Supprimer « {name} » ?",
  viewDeleteBody:
    "Toute l'équipe utilise celle-ci. Quiconque ouvre l'application ici " +
    "arrivera plutôt sur la boîte de réception ordinaire.",
  viewDeleteKeep: "La garder",
  viewDeleteConfirm: "Supprimer pour tout le monde",

  // --- Search results --------------------------------------------------------
  searchFailed: "La recherche ne répond pas. Réessayez dans un moment.",
  searchNoMatches: "Aucun résultat pour « {query} ».",
  searchScope: "Résultats de recherche",
  searchScopeAll: "Tous",
  searchScopeTexts: "Textos",
  searchMore: "Plus de résultats",
  searchConversationsAria: "Conversations correspondantes",
  searchConversationsHeading: "Conversations",
  searchContactsAria: "Contacts correspondants",
  searchContactsHeading: "Contacts",

  // --- The crew queue --------------------------------------------------------
  forYouTitle: "Pour vous",
  forYouQueuePhoneLine: "Numéro des tâches à traiter",
  forYouAllNumbers: "Tous les numéros",
  forYouLineEmpty: "Rien à traiter sur ce numéro.",
  forYouLineWorkOne: "1 chose demande votre attention sur ce numéro.",
  forYouLineWorkMany: "{count} choses demandent votre attention sur ce numéro.",
  forYouWorkOne: "{count} chose demande votre attention",
  forYouWorkMany: "{count} choses demandent votre attention",
  forYouAllCaughtUp: "Vous êtes à jour.",
  forYouSearchAria: "Rechercher",
  forYouWhyOverdueTask: "Tâche en retard",
  forYouWhyOverdueSince: "En retard, échéance {when}",
  forYouWhyFollowUpNote: "{note}, demandé {when}",
  forYouWhyNoReply: "Aucune réponse depuis {when}",
  forYouTeammateVisit: "{name} y va {when}",
  forYouCompleteTaskAria: "Terminer la tâche : {title}",
  forYouOpenConversationAria: "Ouvrir la conversation",
  forYouTaskCompleteFailed: "Impossible de terminer la tâche.",
  forYouTaskCompleted: "Tâche terminée",
  forYouUndoFailed: "Impossible d'annuler.",
  forYouNewLead: "Nouveau",
  forYouRecentCalls: "Appels récents",
  forYouViewAllCalls: "Voir tous les appels",
  forYouOverflowShowing: "Affichage de {shown} sur ",
  forYouOverflowLabel: ", {label}",
  forYouOverflowUnassignedConversations:
    "conversations non assignées dans la boîte de réception",
  forYouOverflowAllTasks: "toutes les tâches",
  forYouOverflowRestInInbox: "voir le reste dans votre boîte de réception",
  forYouOverflowOpenTasks: "voir toutes vos tâches ouvertes",
  forYouSectionUnassigned: "Non assignées",
  forYouSectionWaiting: "En attente de vous",
  forYouSectionTasks: "Mes tâches",
  forYouSectionUnread: "Non lues",
  forYouSectionChaseThese: "À relancer",
  forYouTextAlerts: "Alertes de textos",
  forYouOptOutHint: "Vérifier la demande d'arrêt",
  forYouTextFailed: "Échec d'envoi",
  forYouSectionSpamReview: "Marquées indésirables, textent encore",
  forYouEditLayout: "Modifier la disposition",
  forYouDoneEditing: "Terminé",
  forYouEditingHint: "Glissez un panneau, changez sa largeur ou retirez-le. Tout est enregistré au fur et à mesure.",
  forYouAddPanel: "Ajouter un panneau",
  forYouAddPanelNone: "Tous les panneaux sont sur votre page.",
  forYouResetLayout: "Rétablir la disposition par défaut",
  forYouDragPanel: "Glisser {panel}",
  forYouMoveEarlier: "Avancer {panel}",
  forYouMoveLater: "Reculer {panel}",
  forYouResizePanel: "Changer la largeur de {panel}, actuellement {size}",
  forYouRemovePanel: "Retirer {panel} de votre page",
  forYouSizeThird: "un tiers",
  forYouSizeTwoThirds: "deux tiers",
  forYouSizeFull: "pleine largeur",
  forYouPanelMoved: "{panel} déplacé en position {position} sur {count}",
  forYouPanelResized: "{panel} fait maintenant {size}",
  forYouPanelRemoved: "{panel} retiré de votre page",
  forYouPanelAdded: "{panel} ajouté à votre page",
  forYouPanelEmpty: "Rien pour l’instant",
  forYouHiddenQueue: "{panel} : {count} en attente, absent de votre page",
  forYouShowPanel: "Le remettre",
  forYouPanelNoteFollowUps: "Les soumissions et conversations à relancer que vous avez demandées.",
  forYouPanelNoteUnassigned: "Les nouvelles conversations et tâches que personne n’a prises.",
  forYouPanelNoteWaiting: "Vos conversations où le client a parlé en dernier.",
  forYouPanelNoteTasks: "Les tâches ouvertes qui vous sont assignées.",
  forYouPanelNoteQuotes: "Les soumissions envoyées sans réponse.",
  forYouPanelNoteOwed: "Ce que les clients n'ont pas encore payé.",
  forYouSpamWhyTexted: "Vous leur avez texté avant ce marquage",
  forYouSpamWhySustained: "Textent encore {when}, sur plusieurs jours",
  forYouSpamWhyCount: "{count} messages depuis le marquage",
  forYouNotSpam: "Pas indésirable",
  forYouStillSpam: "Toujours indésirable",
  forYouBackInInbox: "De retour dans la boîte de réception.",
  forYouUndoMarkFailed: "Impossible d'annuler le marquage.",
  forYouLeftAsSpam: "Laissée comme indésirable.",
  forYouSaveFailed: "Impossible d'enregistrer.",
  forYouNewLeadsHere: "Les nouveaux clients potentiels apparaîtront ici.",
  forYouOpenInbox: "Ouvrir la boîte de réception",
  forYouLoadFailed:
    "Impossible de charger votre file. Vérifiez votre connexion et réessayez.",

  // --- Customise the dashboard -----------------------------------------------

  // --- Where the customers came from -----------------------------------------
  leadSourcesTitle: "D'où viennent vos clients",
  leadSourcesBreakdown: "Nouveaux clients : {new}. Clients de retour : {returning}. Vos prises de contact : {outreach}.",
  leadSourcesLeading:
    "La majorité du travail que vous pouvez attribuer vient de {name}, " +
    "{count} sur {total}.",
  leadSourcesMore: "{count} de plus",
  leadSourcesNoneSetUp:
    "Ajoutez les endroits où vous vous annoncez pour voir combien de clients chacun amène.",
  leadSourcesSetOneUp: "En configurer une",
  leadSourcesWebsite: "Votre site web",
  leadSourcesWebsiteInline: "votre site web",
  leadSourcesUnknown: "Inconnue",
  leadSourcesFooterOne: "30 derniers jours, {count} conversation",
  leadSourcesFooterMany: "30 derniers jours, {count} conversations",

  // --- The quote pipeline ----------------------------------------------------
  pipelineTitle: "Devis",
  pipelineWindow: "30 derniers jours",
  pipelineTooEarlyOne:
    "{count} devis envoyé. Trop tôt pour parler d'un taux de réussite.",
  pipelineTooEarlyMany:
    "{count} devis envoyés. Trop tôt pour parler d'un taux de réussite.",
  pipelineWinRate: "Vous gagnez {rate} % des devis qui obtiennent une réponse.",
  pipelineWinRateOneOpen: "Vous gagnez {rate} % des devis qui obtiennent une réponse. 1 devis attend encore la sienne.",
  pipelineWinRateManyOpen: "Vous gagnez {rate} % des devis qui obtiennent une réponse. {open} devis attendent encore la leur.",

  pipelineDeltaPoints: "{delta} pts",
  pipelineQuoted: "Envoyés",
  pipelineWon: "Gagnés",
  pipelineStillOut: "En attente",
  pipelineShareAria:
    "Sur {quoted} devis envoyés, {won} gagnés et {open} en attente",
  pipelineChase: "En attente de suivi ({count})",
  pipelineOpenConversation: "Ouvrir la conversation",

  // --- Response time ---------------------------------------------------------
  responseTimeTitle: "Temps de réponse",
  responseWindowAria: "Période",
  analyticsWindowDays: "{days}j",
  responseLoadFailed: "Impossible de charger votre temps de réponse.",
  responseNoLeads:
    "Aucun nouveau client ne vous a texté dans les {days} derniers jours, " +
    "alors il n'y a encore rien à mesurer.",
  responseRingAria: "{answered} nouveaux clients sur {leads} ont eu une réponse",
  responseToAnswer: "pour répondre à un nouveau client",
  responseArcDown: "En baisse depuis {previous} à vos débuts",
  responseArcUp: "En hausse depuis {previous} à vos débuts",
  responseBaselineCollecting: "Collecte des données de référence. {answered} demandes sur {required} ont reçu une réponse.",
  responseMissedCallers: "Appels manqués de {total} personnes, {reached} jointes, {unreached} sans réponse",
  responseNoArcTooNew:
    "Votre point de départ sera établi après deux semaines ici",
  responseNoArcNoLeads:
    "Aucun client n'a reçu de réponse durant vos deux premières semaines, " +
    "alors il n'y a rien à comparer",
  responseNoArcSame: "À peu près comme à vos débuts",
  responseUnansweredOne: "1 client potentiel sans réponse",
  responseUnansweredMany: "{count} clients potentiels sans réponse",
  responseDetails: "Détails",
  responseHideDetails: "Masquer les détails",
  responseSlowest: "Les 10 % de réponses les plus lentes",
  responseDuringHours: "Pendant les heures ({count})",
  responseAfterHours: "Hors des heures ({count})",
  responseByNumber: "{number}, {count} sans réponse",
  responseByMember: "{name}, {count} avec réponse",
  responseMemberFallback: "Membre",
  responseSplitTruncated:
    "La répartition par heures couvre vos {limit} clients potentiels les plus " +
    "récents ; les chiffres au-dessus couvrent l'ensemble des {total}.",

  // --- Satisfaction ----------------------------------------------------------
  satisfactionTitle: "Satisfaction",
  satisfactionGapNoneAnswered: "Personne n'a répondu encore. La plupart des gens ne répondent pas, c'est pourquoi une seule réponse vaut la peine d'être lue plutôt que comptée.",
  satisfactionMemberTooFew: "Trop peu de réponses pour faire une moyenne",
  satisfactionGapNoneAsked: "Aucune tâche terminée n'a fait l'objet d'une question durant cette période. La question part quelques heures après qu'une tâche est marquée comme faite.",
  satisfactionByMemberOff: "Les scores par personne sont désactivés. Dans une petite équipe, une mauvaise semaine n'est que du bruit ; cela reste donc un signal d'accompagnement plutôt qu'un tableau de classement. Activez-les dans les paramètres.",
  satisfactionPoorOne: "1 tâche a nécessité un rappel",
  satisfactionPoorMany: "{count} tâches ont nécessité un rappel",
  satisfactionOpenJob: "Ouvrir la tâche",
  satisfactionLoadFailed: "Impossible de charger vos évaluations.",
  satisfactionArcUp: "En hausse par rapport à {previous} au cours des {days} jours précédents",
  satisfactionArcDown: "En baisse par rapport à {previous} au cours des {days} jours précédents",
  satisfactionGapTooFew: "{copy}, {answered} sur {minimum}",
  satisfactionNoBaseline: "Aucune donnée de comparaison pour les {days} jours précédents",
  satisfactionSame: "À peu près comme les {days} jours précédents",
  satisfactionRingAria: "{score} sur 5, à partir de {count} réponses",
  satisfactionOutOfFive: "sur 5, à partir de {count} réponses",
  satisfactionStarsOne: "1 étoile",
  satisfactionStarsMany: "{count} étoiles",
  satisfactionAsked: "Demandées",
  satisfactionAskedValue: "{count} en {days} jours",
  satisfactionMemberFallback: "Membre",
  satisfactionByMember: "{name}, {count} avec réponse",
  satisfactionTruncated: "Affichage des {count} évaluations les plus récentes.",

  // --- The waiting room ------------------------------------------------------
  whileWaitProgressAria: "Progression de l'inscription pour les textos",
  whileWaitCallsWork: "Les appels fonctionnent déjà",
  whileWaitCallsBody:
    "Votre numéro sonne, prend les messages vocaux et renvoie un texto à " +
    "toute personne que vous manquez. Rien de tout cela n'attend les " +
    "opérateurs.",
  whileWaitContacts: "Importer vos clients",
  whileWaitInvite: "Inviter votre équipe",
  whileWaitHours: "Définir vos heures d'ouverture",

  // --- La sélection multiple et ce qu'une action en lot rapporte -------------
  bulkSelectedCount: "{count} sélectionnées",
  bulkSelectedAllMatching: "Toutes celles qui correspondent à ce filtre",
  bulkMarkedReadOne: "{count} conversation marquée comme lue",
  bulkMarkedReadMany: "{count} conversations marquées comme lues",
  bulkClosedOne: "{count} conversation fermée",
  bulkClosedMany: "{count} conversations fermées",
  bulkMarkedSpamOne: "{count} conversation marquée comme indésirable",
  bulkMarkedSpamMany: "{count} conversations marquées comme indésirables",
  bulkAssignedOne: "{count} conversation assignée",
  bulkAssignedMany: "{count} conversations assignées",
  bulkUnassignedOne: "{count} conversation désassignée",
  bulkUnassignedMany: "{count} conversations désassignées",
  bulkTaggedOne: "{count} conversation étiquetée",
  bulkTaggedMany: "{count} conversations étiquetées",
  bulkUntaggedOne: "Étiquette retirée de {count} conversation",
  bulkUntaggedMany: "Étiquette retirée de {count} conversations",
  bulkResultCapped:
    ". {count} de plus correspondent que ce qu'une seule passe peut traiter ; " +
    "relancez l'action",
  bulkResultFailedOne: ". {count} n'a pas pu être atteinte et a été laissée telle quelle",
  bulkResultFailedMany:
    ". {count} n'ont pas pu être atteintes et ont été laissées telles quelles",
};

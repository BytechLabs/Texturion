/**
 * #228 — the words a conversation says, in both languages.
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
 * Grouped by the file that says them, in the order somebody reads the screen:
 * the transcript, then the strips above the composer, then the composer, then
 * the header and its menus. A translator working through the thread meets the
 * strings in the order they meet the reader.
 */
import type { Translated } from "../translated";

export const threadEn = {
  dayToday: "Today",
  dayYesterday: "Yesterday",
  /* #228 — how many parts a text will send in. ONE and MANY are separate
     keys, never one sentence with an "s" appended: French agrees the
     noun with the count (1 partie, 2 parties). The tooltip pair is
     web-only — the phones have no hover. */
  mmsSegments: "MMS, sent in {count} parts",
  sentInOnePart: "Sent in 1 part",
  sentInParts: "Sent in {count} parts",
  segmentTipOnePart: "Longer texts are sent in parts. This one's 1 part.",
  segmentTipParts: "Longer texts are sent in parts. This one's {count} parts.",
  /* #228 — why a file was refused. The name is INTERPOLATED rather than
     glued to the front: the subject is not where every language starts
     its sentence, and both phone catalogues carry the same note against
     the same keys. */
  thatFile: "That file",
  attachLimitText: "You can attach up to {max} files per text.",
  mmsUnsupportedFile: "{name} isn't something a text can carry. Try a photo, video, audio clip, contact card, or PDF.",
  mmsFileEmpty: "{name} is empty.",
  mmsFileTooBig: "{name} is over 1 MB, the most a text can carry. Attach a smaller file.",
  mmsHeicUnreadable: "This browser couldn’t open {name}. Save it as a JPEG or PNG and attach it again.",
  mmsResizing: "Resizing photo…",
  mmsPrepFailed: "Couldn’t prepare the attachments. Choose the files again.",
  /* #228 — somebody already answered (#408). Both phones have had these
     eight; the web read the sentence off packages/shared in English. */
  duplicateReplyNamed: "{name} replied {ago}.",
  duplicateReplyAuto: "An automatic reply went out {ago}.",
  agoJustNow: "just now",
  agoOneMinute: "1 minute ago",
  agoMinutes: "{count} minutes ago",
  agoOneHour: "1 hour ago",
  agoHours: "{count} hours ago",
  agoSinceWriting: "since you started writing",
  sysAppointmentConfirmed: "They confirmed the appointment",
  /*
   * #274 — what each merge token fills in. Both phones have said these since #228 reached them; the web imported the shared table and rendered whatever English came back. The token itself stays English on every client: it is what a person types between braces and what the server matches on.
   */
  mergeAddress: "The address on their contact",
  mergeBusinessName: "Your business name",
  mergeFirstName: "The customer's first name",
  mergeJobDay: "The day of their next booked visit",
  mergeJobTime: "The time of it",
  mergeMyName: "Your first name",
  mergeOurNumber: "The number they reply to",
  serverOnlyTokensNote: "The day and time fill in when you send.",


  // --- Attachments in a bubble (attachment-audio / -file / -image) ----------
  audioMessage: "Audio message",
  /** `from` is already a phrase — see `audioFromLabel` / `audioSentToLabel`. */
  audioMessageAria: "Audio message {from}",
  downloadAudioAria: "Download audio message {from}",
  audioFromLabel: "from {name}",
  audioSentToLabel: "sent to {name}",
  didntLoadRetry: "Didn't load. Retry",
  photoDidntLoadRetry: "Photo didn't load. Retry",
  photo: "Photo",
  loadingAttachment: "Loading attachment…",
  downloadAttachment: "Download",
  zoomIn: "Zoom in",
  zoomOut: "Zoom out",
  resetZoom: "Reset zoom",
  openPhotoAria: "Open photo: {alt}",
  photoFrom: "Photo from {name}",
  photoSentTo: "Photo sent to {name}",

  // The coarse media kinds a non-image MMS chip is labelled with (#189).
  mediaImage: "Image",
  mediaAudio: "Audio",
  mediaVideo: "Video",
  mediaContactCard: "Contact card",
  mediaCalendarInvite: "Calendar invite",
  mediaPdf: "PDF",
  mediaTextFile: "Text file",
  mediaFile: "File",
  openAttachmentAria: "Open {kind}",

  // --- The attachments gallery (attachments-gallery.tsx) --------------------
  attachments: "Attachments",
  galleryDescription: "Photos and files shared in the conversation with {name}.",
  tabImages: "Images",
  tabFiles: "Files",
  galleryLoadFailed: "We couldn't load the attachments.",
  loadMore: "Load more",
  loadingMore: "Loading…",
  noPhotosYet: "No photos shared in this conversation yet.",
  noFilesYet: "No files shared in this conversation yet.",
  openGalleryPhotoAria: "Open {source} photo from {when}",
  viewAllAttachmentsAria: "View all attachments ({count})",

  // --- One message bubble (message-bubble.tsx) ------------------------------
  deliverySending: "Sending…",
  deliverySent: "Sent",
  deliveryDelivered: "Delivered",
  /** Screen-reader words for the same three states, read after the time. */
  srSending: "sending",
  srSent: "sent",
  srDelivered: "delivered",
  retry: "Retry",
  retrying: "Retrying…",
  sendAgain: "Send again",
  finishCurrentDraft: "Finish or clear your current draft first.",
  editFailedDraft: "Edit",
  pinned: "Pinned",
  pinnedSrSuffix: ", pinned message",
  done: "Done",
  task: "Task",
  openTaskAria: "Open the task: {title}",
  noteOnTask: "on: {title}",
  internalNote: "Internal note",
  /** #725: who wrote an automated text, in place of the owner's name. */
  sentAutomatically: "Sent automatically",
  sentAutomaticallyBy: "Sent automatically: {automation}",
  automationAwayReply: "Away reply",
  automationHelpReply: "Help reply",
  automationOffRamp: "Moved-number reply",
  automationEmergencyAck: "Urgent reply",
  automationMissedCallText: "Missed-call text",
  automationJobRating: "Rating request",
  automationReminder: "Task reminder",

  // --- The timeline (message-list.tsx) --------------------------------------
  conversationLoadFailed: "We couldn't load this conversation.",
  loadingEarlier: "Loading earlier messages…",
  /** #718: a link opened the thread at a message that is deleted or past retention. */
  messageGone: "That message is no longer here.",
  loadingNewer: "Loading newer messages…",
  jumpToLatest: "Jump to latest",
  dismissNotice: "Dismiss",
  newMessage: "New message",
  showingFilter: "Showing {kinds}",
  showingFilterAria: "Showing {kinds} only. Show everything.",
  messagesWithAria: "Messages with {name}",
  messageAuthorPrefix: "{name}: ",
  conversationPaneAria: "Conversation",
  newMessageAnnouncement: "New message from {name}: {body}",
  attachmentWord: "attachment",
  aTeammate: "A teammate",

  // --- The pinned strip (pinned-banner.tsx) ---------------------------------
  pinnedMessagesAria: "Pinned messages",
  jumpToPinnedAria: "Jump to pinned message: {snippet}",
  /** #716: the count on a collapsed stack of pins. */
  pinnedCount: "Pinned ({count})",
  pinnedJump: "Jump to pinned message",
  jump: "Jump",

  // --- The catch-up card (thread-summary-card.tsx) --------------------------
  catchUp: "Catch-up",
  catchMeUp: "Catch me up",
  catchMeUpAgain: "Catch me up again",
  louReadsRecent: "Lou reads the recent messages",
  readingThread: "Reading the conversation…",
  readingThreadAria: "Reading the conversation",
  dismiss: "Dismiss",
  newMessagesSinceCatchUp:
    "New messages have come in since this catch-up. Read the newest ones " +
    "below, or ask again.",
  openMessageBehindAria: "Open the message behind: {text}",
  threadLongerThanRead:
    "This conversation is longer than the stretch Lou read, so anything older " +
    "isn’t in here.",
  optOutStripCarrier:
    "This customer texted STOP. Their carrier is blocking your texts and " +
    "only they can undo it.",
  optOutHintShort:
    "Someone on this conversation asked not to be contacted. That request is " +
    "binding however it is worded.",

  // --- The catch-up offer beside the Lou orb (catch-up-hint.tsx) ------------
  catchUpHint: "Catch up on this conversation?",
  catchUpRecap: "Recap",
  notNow: "Not now",

  // --- "This looks like spam" (spam-suspected-banner.tsx) -------------------
  spamTitle: "This looks like spam",
  spamBody:
    "We didn't send a notification for it. Nothing is hidden, and you can " +
    "reply as normal.",
  notSpam: "Not spam",
  spamCleared: "Thanks. We won't flag this one.",
  spamClearFailed: "Couldn't clear that just now. Try again.",

  // --- The unclaimed-alert strip (alert-banner.tsx) -------------------------
  /**
   * The TAIL of the banner's one line, after a "·". Its LEAD is
   * `ALERT_BANNER_COPY.waiting` in @loonext/shared, which the phones hand-port
   * and which no catalogue owns yet — so until that copy moves, this number
   * reads half-translated for a French crew. Recorded rather than hidden: the
   * sentence still belongs here, and the day the shared strings land it needs
   * no second pass.
   */
  alertPagedFirst: "{name} was told first",
  alertClaimFailed: "Could not claim that",

  // --- The banner that replaces the composer (composer-banners.tsx) ---------
  bannerReadOnly:
    "You have view-only access to this workspace, so you can read the " +
    "conversation but not reply or leave notes. An owner or admin can change " +
    "your access.",
  bannerNumberAccess:
    "You can add internal notes here, but not text this customer from this " +
    "number. Calls to it won't ring you either. Ask an owner or admin for " +
    "access.",
  bannerOptedOutCarrier:
    "This customer texted STOP, so their carrier is blocking your texts. " +
    "Only they can undo it, by texting START to your number.",
  bannerOptedOut:
    "This customer is marked opted out. You can undo that on their contact.",
  bannerPastDue: "Update your payment method to send messages.",
  updatePayment: "Update payment",
  opening: "Opening…",
  bannerSubscriptionInactive: "Your subscription isn't active, so sending is off.",
  goToBilling: "Go to billing",
  bannerUsTextingOffAdmin:
    "This is a US number, and US texting isn't on for this workspace.",
  bannerUsTextingOffMember:
    "This is a US number, and US texting isn't on for this workspace. An " +
    "owner can add it.",
  addUsTexting: "Add US texting",
  callThemInstead: "Call them instead",
  bannerRegistrationSuspended:
    "The carrier paused your US registration, so US texts won't send. We've " +
    "been told and we're on it — you'll get an email when it's back. " +
    "Canadian texts and calls still work.",
  bannerRegistrationPending:
    "US texting activates once your registration is approved. Usually 3 to 7 " +
    "business days.",
  bannerUsageCapOwner:
    "Sending is paused at the spending cap you set. Nothing bills past it.",
  bannerUsageCapMember:
    "Sending is paused at this workspace's spending cap. Ask your account " +
    "owner to raise it.",
  raiseCap: "Raise cap",
  raising: "Raising…",
  bannerOptOutHint:
    "Someone on this conversation asked not to be contacted. That request is " +
    "binding however it is worded, so don't reply unless you are sure it " +
    "wasn't one. To stop texts for good, they need to text STOP.",
  reportThis: "Report this",
  billingOpenFailed: "Couldn't open billing.",
  capRaised: "Cap raised to {count}× your included messages.",
  capRaiseFailed: "Couldn't raise the cap.",

  // --- The composer (composer.tsx) ------------------------------------------
  composerModeAria: "Composer mode",
  modeText: "Text",
  modeNote: "Note",
  fileFallbackName: "File",
  removeAria: "Remove {name}",
  unsentNotice:
    "We couldn’t confirm this send. Press send to try again. It won’t send twice.",
  sendsAs: "Sends as:",
  attachFilesAria: "Attach files",
  attachTooltip: "Attach up to {count} files, 1 MB each",
  savedReplyAria: "Insert a saved reply",
  savedReplyTooltip: "Saved replies, or type “/”",
  draftWithLou: "Draft with Lou",
  finishWithLou: "Finish with Lou",
  addToMessageAria: "Add to message",
  attachAFile: "Attach a file",
  savedReply: "Saved reply",
  attachNoteFilesAria: "Attach files to this note",
  attachNoteTooltip: "Attach up to {count} files, 25 MB each",
  notePlaceholder: "Write an internal note…",
  textPlaceholder: "Text message",
  noteAria: "Internal note",
  messageAria: "Message",
  saveNoteAria: "Save note",
  sendMessageAria: "Send message",
  send: "Send",
  sendLaterAria: "Send later",
  alreadyAnsweredTitle: "Somebody already answered",
  sendYoursAsWell: "Send yours as well?",
  letMeLook: "Let me look",
  sendAnyway: "Send anyway",
  teammate: "Teammate",
  mentionNoAccess:
    "One of the teammates you named can't see this conversation. Remove them " +
    "and save again.",
  mentionCap:
    "A note can name up to {count} teammates. Assign the conversation if the whole " +
    "crew needs it.",
  draftReplyFailed: "Couldn't draft a reply. Try again.",
  wrapUpSendFailed:
    "Couldn't send that recording. Check your connection, or type the note.",
  noteSaveFailed: "That note didn't save. Try again.",
  noteFilesAllFailed:
    "Your note was saved, but its files didn't upload. Add them again from " +
    "the note's menu.",
  noteFilesSomeFailed:
    "Your note was saved, but {failed} of {total} files didn't upload. Add " +
    "them again from the note's menu.",
  editNote: "Edit note",
  changeNoteFiles: "Add or remove files",
  noteFilesTitle: "Files on this note",
  fileReadFailed: "Couldn't read that file. Try attaching it again.",
  sendFailedConnection: "That didn't send. Check your connection and try again.",
  scheduledFor: "Scheduled for {when}. You can cancel it any time before it goes.",
  scheduleFailed: "That could not be scheduled. Try again.",
  scheduledNoPhotos: "A scheduled text can't carry photos yet.",
  scheduledActions: "Scheduled text actions",
  scheduledEditText: "Edit text",
  scheduledChangeTime: "Change time",
  scheduledUpdateFailed: "That scheduled text could not be updated. Try again.",
  scheduledRestoreFailed: "That scheduled text can no longer be restored.",
  optOutHintConfirm: "Mark opted out",
  optOutHintDismiss: "Dismiss request",
  optOutHintFailed: "Could not resolve the opt-out request. Try again.",
  sendFailed: "That didn't send.",

  // --- Lou's reply drafts (reply-suggestion-chips.tsx) ----------------------
  drafting: "Drafting…",
  lousDrafts: "Lou's drafts",
  suggestedRepliesAria: "Suggested replies",
  louDoesntKnowYou: "Lou doesn’t know what you do yet.",
  tellLouLink: "Tell it, and drafts get specific",

  // --- Dictating a wrap-up (wrap-up-dictation.tsx) --------------------------
  stopAndWriteDown: "Stop and write it down",
  writingWrapUpDown: "Writing your wrap-up down",
  writingWrapUpDownEllipsis: "Writing your wrap-up down…",
  dictateWrapUp: "Dictate a wrap-up",
  dictateWrapUpTooltip:
    "Say what happened after a call. Your voice, not the call — Lou writes " +
    "your words down for you to check.",
  recordingWrapUp: "Recording your wrap-up",
  writingItDown: "Writing it down…",
  yourVoiceAfterCall:
    "Your voice, after the call has ended — never the call itself.",

  // --- Before / after on a photo note (work-phase-picker.tsx) ---------------
  whatPhotosShowAria: "What these photos show",

  // --- Saved replies (template-picker.tsx) ----------------------------------
  searchSavedReplies: "Search saved replies…",
  loadingSavedReplies: "Loading saved replies…",
  savedRepliesLoadFailed: "Couldn't load saved replies.",
  noSavedRepliesYet: "No saved replies yet.",
  ownerCanAddTemplates: "An owner or admin can add them in Settings.",
  createOneInSettings: "Create one in Settings › Templates",
  noSavedRepliesMatch: "No saved replies match.",
  savedReplies: "Saved replies",
  pickASavedReply: "Pick a saved reply to insert into your message.",

  // --- Naming a teammate on a note (mention-picker.tsx) ---------------------
  searchTeammates: "Search teammates…",
  loadingTeammates: "Loading teammates…",
  teammatesLoadFailed: "Couldn't load teammates.",
  noTeammatesCanSee: "No teammates can see this conversation.",
  noTeammatesMatch: "No teammates match.",
  mention: "Mention",
  mentionATeammate: "Mention a teammate",
  mentionSheetDescription:
    "Pick a teammate to name on this note. They will be notified.",

  // --- Per-message actions (message-actions.tsx) ----------------------------
  moreActions: "More actions",
  findInThread: "Find in conversation",
  findSearching: "Searching…",
  findError: "Search failed",
  findMatches: "{count} matches",
  findPosition: "{position} of {count}",
  findPrevious: "Previous match",
  findNext: "Next match",
  findClose: "Close search",
  makeATask: "Make a task",
  copyText: "Copy text",
  retrySend: "Retry send",
  copied: "Copied to clipboard.",
  callWithLoonext: "Call with Loonext",
  copyPhoneNumber: "Copy number",
  copyFailed: "Couldn't copy. Your browser blocked clipboard access.",

  undo: "Undo",
  // --- Making a task from a message or a call (D64) ------------------------
  tasksFromSource: "Tasks from this source",
  callTaskSourceUnavailable: "Only an answered call or a saved voicemail can become a task.",
  makeTaskFromCallAria: "Make a task from this call",
  callTaskTitle: "Follow up with {name}",
  taskCreateFailed: "Couldn't make a task. Try again.",
  taskTitleLabel: "Task",
  taskTitlePlaceholder: "What needs doing?",
  assigneeLabel: "Assignee",
  unassigned: "Unassigned",
  youSuffix: " (you)",
  dueLabel: "Due (optional)",
  suggested: "Suggested",
  addressLabel: "Address",
  addrStreet: "Street",
  addrUnitAria: "Unit or suite",
  addrUnit: "Unit / suite",
  addrCity: "City",
  addrStateAria: "State or province",
  addrState: "State / province",
  addrPostalCode: "Postal code",
  addrCountry: "Country",
  clearAddress: "Clear address",
  creating: "Creating…",
  create: "Create",

  // --- Send later (send-later-menu.tsx) -------------------------------------
  theirClock: "Their clock — {source}",
  yourWorkspaceTime: "Your workspace's time",
  pickATime: "Pick a time…",
  sendLater: "Send later",
  pickWhichClock: "Pick which clock you mean. They are {delta}.",
  clocksSame: "on the same clock",
  clocksAheadOne: "an hour ahead of you",
  clocksAheadMany: "{count} hours ahead of you",
  clocksBehindOne: "an hour behind you",
  clocksBehindMany: "{count} hours behind you",
  yourOwnTime:
    "This is your own time. You can change or cancel it any time before it " +
    "goes.",
  whichClockAria: "Which clock",
  sendDateTimeAria: "Send date and time",
  sendDateTimeClockAria: "Send date and time, {clock}",
  thatsYourTime: "That's {when} your time",
  thatsTheirTime: "That's {when} their time",
  schedule: "Schedule",
  landsLateTitle: "That lands late where they are",
  quietHoursNoHour: "That time is inside this customer's quiet hours.",
  quietHoursAround: "That is around {hour} for this customer.",
  theirTimeSet: "It's about {time} where they are.",
  theirTimeAreaCode: "It's about {time} where they are, going by their area code.",
  theirTimeUnknown: "It's about {time} at your business. We don't know their timezone.",
  setTheirTimezone: "Set their timezone",
  quietHoursTail: "You can send it anyway, or pick a time in their morning.",
  pickAnotherTime: "Pick another time",
  scheduleItAnyway: "Schedule it anyway",

  // --- Snooze and follow-up (snooze-menu.tsx) -------------------------------
  cancelTheReminder: "Cancel the reminder",
  bringBackNow: "Bring back now",
  snoozeUntilMenu: "Snooze until…",
  /** #710: what Snooze does, beside Mute, which sounds like the same thing. */
  snoozeHint: "Hides it from your inbox until then",
  remindMeToChaseMenu: "Remind me to chase…",
  pickADate: "Pick a date…",
  remindMeToChaseTitle: "Remind me to chase",
  snoozeUntilTitle: "Snooze until",
  followUpDescription:
    "It comes back then as something to chase — unless they reply first, in " +
    "which case there is nothing to chase and the reminder disappears.",
  snoozeDescription:
    "It comes back to your inbox then — and immediately if the customer " +
    "replies before that.",
  returnDateAria: "Return date and time",
  whyPlaceholder: "Why? (optional)",
  whySnoozingAria: "Why you are snoozing this",
  remindMe: "Remind me",
  snooze: "Snooze",
  /*
   * The return time, in two halves.
   *
   * The WHEN-clause is built first and a whole LEAD sentence wraps it, rather
   * than one label having its first word swapped out
   * (`label.replace(/^Back/, "Chase")`). That splice is a rule about English
   * grammar written in a regex: it does nothing at all once the label is
   * French, and it fails silently — the chip keeps saying "back" where it means
   * "chase" and nothing in the type system notices.
   */
  snoozeWhenAt: "at {time}",
  snoozeWhenTomorrow: "tomorrow, {time}",
  snoozeWhenWeekday: "{weekday}, {time}",
  snoozeWhenDate: "{date}",
  snoozeLeadBack: "Back {when}",
  snoozeLeadChase: "Chase {when}",
  snoozeLeadSnoozedToast: "Snoozed — back {when}",
  snoozeLeadRemindToast: "I'll remind you — back {when}",
  /** A stored return time this build cannot read. Never a blank chip. */
  snoozedFallback: "Snoozed",

  // --- The thread header and its menus (thread-header.tsx) ------------------
  backToInbox: "Back to inbox",
  viewContactAria: "View contact details for {name}, {phone}",
  addAName: "Add a name",
  copyPhoneAria: "Copy phone number",
  numberCopied: "Number copied.",
  bringBackTitle: "Bring this back to your inbox now",
  statusAria: "Status: {status}. Change status",
  assignAria: "Assign",
  assignedToAria: "Assigned to {name}. Reassign",
  assignTo: "Assign to",
  assignedTo: "Assigned to {name}",
  teammateLower: "teammate",
  assignFailed: "Couldn't assign.",
  hideInfoAria: "Hide conversation info",
  showInfoAria: "Show conversation info",
  conversationInfo: "Conversation info",
  showLabel: "Show",
  markUnread: "Mark unread",
  markedUnread: "Marked unread",
  markUnreadFailed: "Couldn't mark this unread.",
  spam: "Spam",
  viewAttachments: "View attachments",
  statusUpdateFailed: "Couldn't update the status.",
  conversationClosed: "Conversation closed",
  undoFailed: "Couldn't undo.",
  spamUpdateFailed: "Couldn't update spam.",
  markedAsSpam: "Marked as spam",
  markedAsNotSpam: "Marked as not spam",
  reminderSetFailed: "Couldn't set that reminder.",
  snoozeFailed: "Couldn't snooze this conversation.",
  muteMenu: "Mute notifications",
  muteHint: "Keeps it in your inbox, without alerts",
  mute1h: "For 1 hour",
  mute8h: "For 8 hours",
  mute1w: "For 1 week",
  muteForever: "Until I unmute",
  unmute: "Unmute notifications",
  mutedBadge: "Muted",
  mutedUntil: "Muted until {when}",
  mutedIndefinitely: "Muted until you unmute",
  mutedToast: "Muted. @mentions and assignments still reach you.",
  unmutedToast: "Notifications back on for this conversation",
  muteFailed: "Couldn't mute this conversation.",
  unmuteFailed: "Couldn't unmute this conversation.",
  follow: "Follow conversation",
  unfollow: "Stop following",
  followedToast: "Following. You will hear about every new message.",
  unfollowedToast: "No longer following",
  followFailed: "Couldn't update following.",
  bringBackFailed: "Couldn't bring this back.",
  reminderCancelled: "Reminder cancelled",
  backInYourInbox: "Back in your inbox",
  pinUpdateFailed: "Couldn't update pin.",
  conversationPinned: "Conversation pinned",
  conversationUnpinned: "Conversation unpinned",
  carrierStopNote:
    "This customer texted STOP. Only they can undo it, by texting START to " +
    "your number.",
  markOptedInAgain: "Mark opted in again",
  markedOptedInAgain: "Marked opted in again.",
  optOutUpdateFailed: "Couldn't update opt-out.",
  optOutContact: "Opt out of texts",
  optOutTitle: "Stop texts to {name} at this number?",
  optOutDescription:
    "This blocks future texts to this number and records the opt-out in the conversation.",
  optingOut: "Opting out…",
  optOut: "Opt out",
  contactOptedOut: "Number opted out.",
  optOutFailed: "Couldn't opt out this number.",

  // --- The thread screen (thread-view.tsx) ----------------------------------
  conversationNotFound: "This conversation doesn't exist or was removed.",
  conversationInfoForAria: "Conversation info for {name}",
  resizePanelAria: "Resize contact panel",
  panelWidthLabel: "Panel width",
  panelOptionsAria: "Panel options",
  panelWidthAria: "{pixels} pixels",
  /** #723: the preset widths, listed in the panel's ⋯ menu (#742). */
  panelWidthNarrow: "Narrow",
  panelWidthDefault: "Default",
  panelWidthWide: "Wide",

  // --- In-thread filter (thread-filter.ts) ----------------------------------
  categoryMessages: "Messages",
  categoryNotes: "Notes",
  categoryEvents: "Events",

  // --- The empty timeline, per filter (thread-filter.ts) --------------------
  emptyAll: "No messages yet. Say hello below.",
  emptyMessages: "No messages yet.",
  emptyNotes: "No internal notes on this conversation.",
  emptyEvents: "Nothing has happened on this conversation yet.",
  emptyFiltered: "Nothing to show with the current filters.",

  // --- Done, on one message (done.ts) ---------------------------------------
  markDone: "Mark done",
  markNotDone: "Mark not done",
  /** The §4.3 excerpt for a message whose body is only an attachment (#189). */
  doneExcerptAttachment: "an attachment",
  /** …and for one the timeline could not join a live body for. */
  doneExcerptMessage: "a message",
  doneMarkedDone: "{by} marked {excerpt} done",
  doneMarkedNotDone: "{by} marked {excerpt} not done",
  doneBadgeWithName: "Done by {name}, {time}",
  doneBadge: "Done, {time}",

  // --- Timeline system lines (system-line.tsx) ------------------------------
  /*
   * Every actor is INTERPOLATED rather than concatenated. `{by}` at the front of
   * an English sentence is not where every language puts its subject, and a
   * catalogue that hands the translator "closed this conversation" with the name
   * glued on outside is a catalogue that cannot be translated.
   */
  sysClosed: "{by} closed this conversation",
  sysReopened: "{by} reopened this conversation",
  sysMarkedStatus: "{by} marked this {status}",
  sysStatusChanged: "{by} changed the status",
  sysUnassigned: "{by} unassigned this conversation",
  sysAssignedTo: "{by} assigned this to {name}",
  sysAssigned: "{by} assigned this conversation",
  sysTagAdded: "{by} added the tag “{name}”",
  sysTagAddedGeneric: "{by} added a tag",
  sysTagRemoved: "{by} removed a tag",
  sysOptedOutBy: "{name} marked this customer as opted out",
  sysOptedOut: "Opted out of texting",
  sysOptedInBy: "{name} marked this customer as opted in",
  sysOptedIn: "Opted back in",
  sysConsentAttested: "{by} recorded that this customer asked to be texted",
  sysQuietHours: "{by} sent during this customer's quiet hours",
  sysSpamMarked: "{by} marked this conversation as spam",
  sysSpamUnmarked: "{by} unmarked spam",
  sysTaskUpdated: "{by} updated a task",
  sysNoteAttachmentAdded: "{by} attached a file to a note",
  sysNoteAttachmentRemoved: "{by} removed a file from a note",
  /*
   * #607 A3 — THE FIVE PAYMENT LINES. LOAD-BEARING FOR THREE CLIENTS.
   *
   * The same five sentences are hand-ported into `Timeline.kt` and
   * `Timeline.swift`. A crew comparing the phone and the laptop must not read
   * two different histories for one conversation (#273), so a reword here is a
   * reword in three places or it is a defect.
   *
   * WHO IS NAMED, AND WHY IT CHANGES HALFWAY DOWN. Asking and cancelling are
   * things a crew member does, so those two carry `{by}`. Paid, refunded and
   * disputed are the customer and their bank — the server writes them with a
   * null actor on purpose — so naming a member would credit the crew with
   * somebody else's action. Same rule as `appointment_confirmed` above.
   *
   * WHY EACH HAS AN AMOUNT-LESS TWIN. The payload is untyped jsonb and one
   * writer reads its figures out of an optional RPC result, so the figure can
   * genuinely be absent. The twin is said then — never a sentence with a hole
   * in it. `paymentEventAmount` decides which (components/thread/payment-line.ts).
   *
   * ONE VOCABULARY WITH THE STRIP. "asked for" matches `payments.askFor`,
   * "went back to" matches `payments.refundedBack`, and "pulled back" matches
   * `payments.disputedNote` — the timeline is the same product speaking about
   * the same money, not a second glossary for it.
   */
  sysPaymentRequested: "{by} asked for {amount}",
  sysPaymentRequestedGeneric: "{by} asked for a payment",
  sysPaymentPaid: "They paid {amount}",
  sysPaymentPaidGeneric: "They paid",
  sysPaymentByHand: "{by} recorded a {amount} payment, {how}",
  sysPaymentOwed: "{by} noted that {amount} is owed",
  sysPaymentReopened: "{by} marked {amount} as not paid",
  sysPaymentCancelled: "{by} called off the {amount} request",
  sysPaymentCancelledGeneric: "{by} called off the request",
  sysPaymentRefunded: "{amount} went back to them",
  sysPaymentRefundedGeneric: "The money went back to them",
  sysPaymentDisputed: "Their bank pulled back {amount}",
  sysPaymentDisputedGeneric: "Their bank pulled this payment back",
  /**
   * …and what it was for, appended to any of the ten above.
   *
   * The em-dash join is one rule for five lines, exactly as `sysWithDuration`
   * is one rule for the call lines. Kept as its own key so a language that
   * punctuates an apposition differently can say so.
   */
  sysPaymentWithDescription: "{line}, {description}",
  sysQuoteSent: "{by} sent a quote",
  sysQuoteAccepted: "They accepted the quote",
  sysQuoteDeclined: "They said no to the quote",
  sysQuoteDeclinedBy: "{by} marked the quote declined",
  sysQuoteWithdrawn: "{by} withdrew the quote",
  sysQuoteReopened: "{by} reopened the quote",
  sysQuoteDetail: "{line}: {amount}, {description}",
  // #317: a file we would not store. Every arm ends in what to DO about it,
  // because that is the only part the crew can act on between jobs.
  /*
   * THE SEVEN REFUSAL SENTENCES BELOW ARE ONE LITERAL EACH, DELIBERATELY
   * OVER-LONG.
   *
   * `components/thread/media-refused-parity.test.ts` compares them to the
   * Kotlin and Swift ports with a verbatim `includes`, so a `"…" + "…"` wrap —
   * which reads better, and which this file uses everywhere else — splits the
   * sentence in the source and the guard reports web as the client that
   * reworded it. Prettier does not break string literals, so leaving them long
   * is stable. (The same trap, and the same answer, as the first-run hints in
   * `sections/inbox.ts`.)
   */
  sysMediaDownloadFailed: "An attachment could not be downloaded. Ask the sender to resend it.",
  sysMediaTooLarge:
    "A file this customer sent was too big to save — ask them to send a smaller one",
  sysMediaEmpty:
    "A file this customer sent arrived empty — ask them to send it again",
  sysMediaTypeMismatch:
    "A file this customer sent wasn't the kind of file it claimed to be, so it wasn't saved",
  sysMediaUnsafe:
    "A file this customer sent had something unsafe inside it, so it wasn't saved — ask them for a photo or a plain PDF",
  sysMediaUnreadable:
    "A file this customer sent couldn't be checked, so it wasn't saved — ask them to send it again",
  sysMediaTooManyKept:
    "This message came with more files than we can save — the first {kept} were kept",
  sysMediaTooMany: "This message came with more files than we can save",
  sysMediaUnsupported:
    "A file this customer sent can't be shown here — ask them to send a photo or a PDF",
  sysMissedCallTextBack:
    "This customer called and no one picked up, so we texted them back",
  sysCalledNoAnswer: "Called, no answer",
  sysYouCalled: "You called",
  sysTransferredBy: "{from} transferred the call to {to}",
  sysTransferredTo: "Call transferred to {to}",
  sysTransferred: "Call transferred",
  sysLeftVoicemail: "Left a voicemail",
  sysWentToVoicemail: "Call went to voicemail",
  sysMissedCall: "Missed call",
  sysAnsweredBy: "Call answered by {name}",
  sysAnswered: "Call answered",
  /** A call line and how long it lasted, joined. */
  sysWithDuration: "{line}, {duration}",
  openTheTaskAria: "{sentence}. Open the task",
  goToThatMessageAria: "{sentence}. Go to that message",

  // --- Dictating a wrap-up: why the mic did not open (use-wrap-up-recorder) --
  micNotFound:
    "No microphone found. Connect or enable one, then try again — or type " +
    "the note.",
  micBlocked:
    "Microphone access is blocked. Allow it for this site from your browser's " +
    "address bar, then try again — or type the note.",
  micBusy:
    "Your microphone is busy in another app. Close it and try again, or type " +
    "the note.",
  micUnreachable:
    "Couldn't reach your microphone. Check your browser's mic permission, or " +
    "type the note.",
  micNoRecorder:
    "This browser can't record audio. Try a recent Chrome, Edge, Firefox, or " +
    "Safari — or type the note.",
  micStartFailed:
    "This browser couldn't start recording. Type the note instead — it saves " +
    "the same way.",
  micNothingRecorded:
    "Nothing was recorded. Check your microphone and try again, or type the " +
    "note.",
  micTooBig:
    "That recording was too big to send. Keep a wrap-up to a sentence or " +
    "three, or type it.",
  micStoppedUnexpectedly:
    "The recording stopped unexpectedly. Try again, or type the note.",

  /* ── Lou's refusals, written where they are built ─────────────────────────
     `lib/api/conversation-summary.ts`, `lib/api/reply-suggestions.ts` and
     `lib/api/wrap-up-transcript.ts` each turn a `reason` from the shared AI
     gate into ONE sentence. Every branch says what happened AND leaves the
     reader holding the thing that always works — the conversation itself, or a
     keyboard. Lou is a name and is never translated. */

  /** Said by all three features, deliberately in the same words (#581). */
  louPausedForBilling:
    "Lou is paused while the subscription is sorted out. An owner can fix " +
    "that in Billing.",
  /** Shared by the catch-up and the drafts; dictation has its own below. */
  louUnreachable: "Couldn't reach Lou just now. Try again.",

  // The catch-up's eight refusals (thread-summary.ts).
  catchUpDisabled:
    "Catch-ups are turned off for this workspace. Settings, Lou turns them " +
    "back on.",
  catchUpSpam:
    "This conversation is marked as spam, so Lou skips it. Unmark it to get a " +
    "catch-up.",
  catchUpTooShort:
    "There isn't enough here to catch up on yet — the conversation is quicker to " +
    "read.",
  catchUpRateLimited: "That was a lot of catch-ups at once. Try again in a moment.",
  catchUpOverCap:
    "This month's catch-ups are used up. They start again next month — the " +
    "conversation is all still here.",
  catchUpUnusable:
    "Lou couldn't point at the messages behind what it read, so there's " +
    "nothing to show. The conversation is still the record.",
  catchUpNone: "No catch-up this time. Try again.",
  // …and what to say when the REQUEST never landed, which is a different event.
  catchUpOffline:
    "That didn't get through. Check your connection and try again — the " +
    "conversation is all still here.",
  catchUpForbidden:
    "Catch-ups aren't part of what your role can do here. An owner can change " +
    "that, and the conversation is all still here to read.",
  catchUpGone:
    "Lou can't open this conversation any more. Reload the inbox to see what's " +
    "still there.",
  catchUpPaused: "Catch-ups are paused for a moment. Try again shortly.",
  catchUpFailed: "Lou couldn't do that just now. The conversation is all still here.",

  // Reply drafts (reply-suggestions.ts).
  draftsDisabled:
    "Drafting is turned off for this workspace. Settings, AI turns it back on.",
  draftsSpam:
    "This conversation is marked as spam, so Lou skips it. Unmark it to draft a " +
    "reply.",
  draftsNothingToReply: "Nothing to reply to yet. Type a few words and try again.",
  draftsOverCap: "This month's drafting is used up. It starts again next month.",
  draftsRateLimited: "That was a lot of drafts at once. Try again in a moment.",
  draftsUnusable:
    "Nothing came back worth sending. Try again, or add a few words first.",
  draftsNone: "No drafts this time. Try again.",

  // Dictating a wrap-up (wrap-up-transcript.ts). Typing is always the way out.
  wrapUpTooLong:
    "That recording was too long to write down. Keep a wrap-up under " +
    "{minutes} minutes, or type it.",
  wrapUpDisabled:
    "Dictation is turned off for this workspace. Type the note, or turn it " +
    "back on in Settings, Lou.",
  wrapUpOverCap:
    "This month's dictation is used up. It starts again next month — type the " +
    "note for now.",
  wrapUpUnreachable: "Couldn't reach Lou just now. Try again, or type the note.",
  wrapUpUnusable:
    "Nothing came back that could be read. Say it again, closer to the mic, " +
    "or type it.",
  wrapUpFailed: "That didn't come back as words. Type the note instead.",

  /* ── Sending, and what a file is allowed to be ────────────────────────────
     `lib/api/messages.ts`, `lib/api/scheduled-messages.ts`,
     `lib/attachments/validate.ts`, `lib/attachments/upload-chain.ts`. The
     numbers are interpolated rather than written into the sentence: the
     ceiling lives beside the API's copy of it, and a translated sentence
     carrying its own "25" would drift the day that changes. */
  retrySendFailed: "Couldn't retry that message. Try again.",
  scheduledCancelled: "Cancelled. That text will not go out.",
  scheduledCancelAria: "Cancel the message scheduled for {when}",
  scheduledFallback: "Scheduled",
  stagedFileFallbackName: "File",
  stagedFileMarkUpAria: "Draw on {name}",
  stagedFileRemoveAria: "Remove {name}",
  attachmentTooMany: "You can attach up to {count} files here.",
  attachmentEmpty: "That file is empty.",
  attachmentTooBig: "That file is over {megabytes} MB. Try a smaller one.",
  attachmentTypeBlocked:
    "That file type isn't allowed. Images, PDFs, and documents only.",
  attachmentUploadFailed: "That file didn't upload. Try again.",
} as const;

/**
 * Quebec French. Vouvoiement throughout — the product speaks to the crew the
 * way a business speaks to a professional — and accents spelled normally,
 * because the GSM-7 restriction in packages/shared/src/locale.ts governs SMS
 * bodies and nothing on a web page is billed by the segment.
 *
 * STOP / START / HELP are left in English: they are what a carrier matches on,
 * and a translated keyword is a keyword that does nothing.
 */
export const threadFr: Translated<typeof threadEn> = {
  dayToday: "Aujourd'hui",
  dayYesterday: "Hier",
  mmsSegments: "MMS, envoyé en {count} parties",
  sentInOnePart: "Envoyé en 1 partie",
  sentInParts: "Envoyé en {count} parties",
  segmentTipOnePart: "Les longs textos sont envoyés en plusieurs parties. Celui-ci en compte 1.",
  segmentTipParts: "Les longs textos sont envoyés en plusieurs parties. Celui-ci en compte {count}.",
  thatFile: "Ce fichier",
  attachLimitText: "Vous pouvez joindre jusqu'à {max} fichiers par texto.",
  mmsUnsupportedFile: "{name} n'est pas quelque chose qu'un texto peut transporter. Essayez une photo, une vidéo, un clip audio, une fiche de contact ou un PDF.",
  mmsFileEmpty: "{name} est vide.",
  mmsFileTooBig: "{name} dépasse 1 Mo, le maximum qu'un texto peut transporter. Joignez un fichier plus petit.",
  mmsHeicUnreadable: "Ce navigateur n’a pas pu ouvrir {name}. Enregistrez le fichier au format JPEG ou PNG et joignez-le à nouveau.",
  mmsResizing: "Redimensionnement de la photo…",
  mmsPrepFailed: "Impossible de préparer les pièces jointes. Sélectionnez les fichiers à nouveau.",
  duplicateReplyNamed: "{name} a répondu {ago}.",
  duplicateReplyAuto: "Une réponse automatique est partie {ago}.",
  agoJustNow: "à l'instant",
  agoOneMinute: "il y a 1 minute",
  agoMinutes: "il y a {count} minutes",
  agoOneHour: "il y a 1 heure",
  agoHours: "il y a {count} heures",
  agoSinceWriting: "depuis que vous avez commencé à écrire",
  sysAppointmentConfirmed: "Le client a confirmé le rendez-vous",
  mergeAddress: "L'adresse inscrite à sa fiche de contact",
  mergeBusinessName: "Le nom de votre entreprise",
  mergeFirstName: "Le prénom du client",
  mergeJobDay: "Le jour de sa prochaine visite prévue",
  mergeJobTime: "L'heure de celle-ci",
  mergeMyName: "Votre prénom",
  mergeOurNumber: "Le numéro auquel il répond",
  serverOnlyTokensNote: "Le jour et l'heure se remplissent à l'envoi.",


  // --- Attachments in a bubble ---------------------------------------------
  audioMessage: "Message audio",
  audioMessageAria: "Message audio {from}",
  downloadAudioAria: "Télécharger le message audio {from}",
  audioFromLabel: "de {name}",
  audioSentToLabel: "envoyé à {name}",
  didntLoadRetry: "Le chargement a échoué. Réessayer",
  photoDidntLoadRetry: "La photo ne s'est pas chargée. Réessayer",
  photo: "Photo",
  loadingAttachment: "Chargement de la pièce jointe…",
  downloadAttachment: "Télécharger",
  zoomIn: "Agrandir",
  zoomOut: "Réduire",
  resetZoom: "Réinitialiser le zoom",
  openPhotoAria: "Ouvrir la photo : {alt}",
  photoFrom: "Photo de {name}",
  photoSentTo: "Photo envoyée à {name}",

  mediaImage: "Image",
  mediaAudio: "Audio",
  mediaVideo: "Vidéo",
  mediaContactCard: "Fiche de contact",
  mediaCalendarInvite: "Invitation au calendrier",
  mediaPdf: "PDF",
  mediaTextFile: "Fichier texte",
  mediaFile: "Fichier",
  openAttachmentAria: "Ouvrir {kind}",

  // --- The attachments gallery ---------------------------------------------
  attachments: "Pièces jointes",
  galleryDescription:
    "Photos et fichiers partagés dans la conversation avec {name}.",
  tabImages: "Images",
  tabFiles: "Fichiers",
  galleryLoadFailed: "Impossible de charger les pièces jointes.",
  loadMore: "Afficher plus",
  loadingMore: "Chargement…",
  noPhotosYet: "Aucune photo partagée dans cette conversation pour l'instant.",
  noFilesYet: "Aucun fichier partagé dans cette conversation pour l'instant.",
  openGalleryPhotoAria: "Ouvrir la photo {source} du {when}",
  viewAllAttachmentsAria: "Voir toutes les pièces jointes ({count})",

  // --- One message bubble ---------------------------------------------------
  deliverySending: "Envoi…",
  deliverySent: "Envoyé",
  deliveryDelivered: "Livré",
  srSending: "envoi en cours",
  srSent: "envoyé",
  srDelivered: "livré",
  retry: "Réessayer",
  retrying: "Nouvel essai…",
  sendAgain: "Renvoyer",
  finishCurrentDraft: "Terminez ou effacez d’abord votre brouillon.",
  editFailedDraft: "Modifier",
  pinned: "Épinglé",
  pinnedSrSuffix: ", message épinglé",
  done: "Fait",
  task: "Tâche",
  openTaskAria: "Ouvrir la tâche : {title}",
  noteOnTask: "sur : {title}",
  internalNote: "Note interne",
  sentAutomatically: "Envoyé automatiquement",
  sentAutomaticallyBy: "Envoyé automatiquement : {automation}",
  automationAwayReply: "Réponse d’absence",
  automationHelpReply: "Réponse d’aide",
  automationOffRamp: "Réponse de numéro changé",
  automationEmergencyAck: "Réponse urgente",
  automationMissedCallText: "Texto d’appel manqué",
  automationJobRating: "Demande d’évaluation",
  automationReminder: "Rappel de tâche",

  // --- The timeline ---------------------------------------------------------
  conversationLoadFailed: "Impossible de charger cette conversation.",
  loadingEarlier: "Chargement des messages précédents…",
  messageGone: "Ce message n'existe plus.",
  loadingNewer: "Chargement des messages plus récents…",
  jumpToLatest: "Aller au plus récent",
  dismissNotice: "Fermer",
  newMessage: "Nouveau message",
  showingFilter: "Affichage : {kinds}",
  showingFilterAria: "Affichage de {kinds} seulement. Tout afficher.",
  messagesWithAria: "Messages avec {name}",
  messageAuthorPrefix: "{name} : ",
  conversationPaneAria: "Conversation",
  newMessageAnnouncement: "Nouveau message de {name} : {body}",
  attachmentWord: "pièce jointe",
  aTeammate: "Un membre de l'équipe",

  // --- The pinned strip -----------------------------------------------------
  pinnedMessagesAria: "Messages épinglés",
  jumpToPinnedAria: "Aller au message épinglé : {snippet}",
  pinnedCount: "Épinglés ({count})",
  pinnedJump: "Aller au message épinglé",
  jump: "Aller",

  // --- The catch-up card ----------------------------------------------------
  catchUp: "Rattrapage",
  catchMeUp: "Résumez-moi ça",
  catchMeUpAgain: "Résumez-moi ça de nouveau",
  louReadsRecent: "Lou lit les messages récents",
  readingThread: "Lecture de la conversation…",
  readingThreadAria: "Lecture de la conversation",
  dismiss: "Masquer",
  newMessagesSinceCatchUp:
    "De nouveaux messages sont arrivés depuis ce rattrapage. Lisez les plus " +
    "récents ci-dessous, ou demandez-en un autre.",
  openMessageBehindAria: "Ouvrir le message à l'origine de : {text}",
  threadLongerThanRead:
    "Cette conversation est plus longue que la portion lue par Lou : rien de " +
    "plus ancien ne s'y trouve.",
  optOutStripCarrier:
    "Ce client a texté STOP. Son fournisseur bloque vos textos et lui seul " +
    "peut annuler ce blocage.",
  optOutHintShort:
    "Quelqu'un dans cette conversation a demandé à ne plus être contacté. " +
    "Cette demande est contraignante, peu importe la formulation.",

  // --- The catch-up offer beside the Lou orb ---------------------------------
  catchUpHint: "Rattraper cette conversation ?",
  catchUpRecap: "Résumé",
  notNow: "Pas maintenant",

  // --- "This looks like spam" ------------------------------------------------
  spamTitle: "Ceci ressemble à du pourriel",
  spamBody:
    "Nous n'avons pas envoyé de notification pour ce message. Rien n'est " +
    "masqué et vous pouvez répondre normalement.",
  notSpam: "Pas du pourriel",
  spamCleared: "Merci. Nous ne signalerons plus celui-ci.",
  spamClearFailed: "Impossible de retirer le signalement. Réessayez.",

  // --- The unclaimed-alert strip --------------------------------------------
  alertPagedFirst: "{name} a été prévenu en premier",
  alertClaimFailed: "Impossible de prendre cette conversation en charge",

  // --- The banner that replaces the composer --------------------------------
  bannerReadOnly:
    "Vous avez un accès en lecture seule à cet espace de travail : vous " +
    "pouvez lire la conversation, mais pas répondre ni laisser de notes. Un " +
    "propriétaire ou un administrateur peut modifier votre accès.",
  bannerNumberAccess:
    "Vous pouvez ajouter des notes internes ici, mais pas texter ce client à " +
    "partir de ce numéro. Les appels vers ce numéro ne vous joindront pas non " +
    "plus. Demandez l'accès à un propriétaire ou à un administrateur.",
  bannerOptedOutCarrier:
    "Ce client a texté STOP : son fournisseur bloque vos textos. Lui seul " +
    "peut annuler ce blocage, en textant START à votre numéro.",
  bannerOptedOut:
    "Ce client est marqué comme désabonné. Vous pouvez annuler cela dans sa " +
    "fiche de contact.",
  bannerPastDue: "Mettez à jour votre moyen de paiement pour envoyer des messages.",
  updatePayment: "Mettre à jour le paiement",
  opening: "Ouverture…",
  bannerSubscriptionInactive:
    "Votre abonnement n'est pas actif : l'envoi est désactivé.",
  goToBilling: "Aller à la facturation",
  bannerUsTextingOffAdmin:
    "Ceci est un numéro américain, et les textos vers les États-Unis ne sont " +
    "pas activés pour cet espace de travail.",
  bannerUsTextingOffMember:
    "Ceci est un numéro américain, et les textos vers les États-Unis ne sont " +
    "pas activés pour cet espace de travail. Un propriétaire peut les ajouter.",
  addUsTexting: "Ajouter les textos vers les États-Unis",
  callThemInstead: "Appelez-les plutôt",
  bannerRegistrationSuspended:
    "Le fournisseur a suspendu votre inscription américaine : les textos vers " +
    "les États-Unis ne partiront pas. Nous avons été avisés et nous nous en " +
    "occupons — vous recevrez un courriel dès le rétablissement. Les textos " +
    "canadiens et les appels fonctionnent toujours.",
  bannerRegistrationPending:
    "Les textos vers les États-Unis s'activeront dès l'approbation de votre " +
    "inscription. Habituellement de 3 à 7 jours ouvrables.",
  bannerUsageCapOwner:
    "L'envoi est suspendu au plafond de dépenses que vous avez fixé. Rien " +
    "n'est facturé au-delà.",
  bannerUsageCapMember:
    "L'envoi est suspendu au plafond de dépenses de cet espace de travail. " +
    "Demandez au propriétaire du compte de le relever.",
  raiseCap: "Relever le plafond",
  raising: "Relèvement…",
  bannerOptOutHint:
    "Quelqu'un dans cette conversation a demandé à ne plus être contacté. " +
    "Cette demande est contraignante, peu importe la formulation : ne " +
    "répondez pas à moins d'être certain qu'il ne s'agissait pas de cela. " +
    "Pour arrêter les textos définitivement, le client doit texter STOP.",
  reportThis: "Signaler ceci",
  billingOpenFailed: "Impossible d'ouvrir la facturation.",
  capRaised: "Plafond relevé à {count}× vos messages inclus.",
  capRaiseFailed: "Impossible de relever le plafond.",

  // --- The composer ---------------------------------------------------------
  composerModeAria: "Mode de rédaction",
  modeText: "Texto",
  modeNote: "Note",
  fileFallbackName: "Fichier",
  removeAria: "Retirer {name}",
  unsentNotice:
    "L’envoi n’a pas été confirmé. Appuyez sur Envoyer pour réessayer. " +
    "Le message ne partira pas deux fois.",
  sendsAs: "Sera envoyé ainsi :",
  attachFilesAria: "Joindre des fichiers",
  attachTooltip: "Joignez jusqu'à {count} fichiers, 1 Mo chacun",
  savedReplyAria: "Insérer une réponse enregistrée",
  savedReplyTooltip: "Réponses enregistrées, ou tapez « / »",
  draftWithLou: "Rédiger avec Lou",
  finishWithLou: "Terminer avec Lou",
  addToMessageAria: "Ajouter au message",
  attachAFile: "Joindre un fichier",
  savedReply: "Réponse enregistrée",
  attachNoteFilesAria: "Joindre des fichiers à cette note",
  attachNoteTooltip: "Joignez jusqu'à {count} fichiers, 25 Mo chacun",
  notePlaceholder: "Rédiger une note interne…",
  textPlaceholder: "Texto",
  noteAria: "Note interne",
  messageAria: "Message",
  saveNoteAria: "Enregistrer la note",
  sendMessageAria: "Envoyer le message",
  send: "Envoyer",
  sendLaterAria: "Envoyer plus tard",
  alreadyAnsweredTitle: "Quelqu'un a déjà répondu",
  sendYoursAsWell: "Envoyer le vôtre quand même ?",
  letMeLook: "Laissez-moi voir",
  sendAnyway: "Envoyer quand même",
  teammate: "Membre de l'équipe",
  mentionNoAccess:
    "Un des membres de l'équipe que vous avez nommés ne peut pas voir cette " +
    "conversation. Retirez-le et enregistrez de nouveau.",
  mentionCap:
    "Une note peut nommer jusqu'à {count} membres de l'équipe. Assignez la " +
    "conversation si toute l'équipe en a besoin.",
  draftReplyFailed: "Impossible de rédiger une réponse. Réessayez.",
  wrapUpSendFailed:
    "Impossible d'envoyer cet enregistrement. Vérifiez votre connexion, ou " +
    "tapez la note.",
  noteSaveFailed: "Cette note n'a pas été enregistrée. Réessayez.",
  noteFilesAllFailed:
    "Votre note est enregistrée, mais ses fichiers n'ont pas été " +
    "téléversés. Ajoutez-les de nouveau depuis le menu de la note.",
  noteFilesSomeFailed:
    "Votre note est enregistrée, mais {failed} fichiers sur {total} n'ont " +
    "pas été téléversés. Ajoutez-les de nouveau depuis le menu de la note.",
  editNote: "Modifier la note",
  changeNoteFiles: "Ajouter ou retirer des fichiers",
  noteFilesTitle: "Fichiers de cette note",
  fileReadFailed: "Impossible de lire ce fichier. Joignez-le de nouveau.",
  sendFailedConnection:
    "L'envoi a échoué. Vérifiez votre connexion et réessayez.",
  scheduledFor:
    "Programmé pour {when}. Vous pouvez l'annuler à tout moment avant l'envoi.",
  scheduleFailed: "Impossible de programmer cet envoi. Réessayez.",
  scheduledNoPhotos: "Un texto programmé ne peut pas encore contenir de photos.",
  scheduledActions: "Actions du texto programmé",
  scheduledEditText: "Modifier le texte",
  scheduledChangeTime: "Changer l’heure",
  scheduledUpdateFailed: "Impossible de modifier ce texto programmé. Réessayez.",
  scheduledRestoreFailed: "Ce texto programmé ne peut plus être rétabli.",
  optOutHintConfirm: "Marquer comme désabonné",
  optOutHintDismiss: "Écarter la demande",
  optOutHintFailed: "Impossible de traiter la demande de désabonnement. Réessayez.",
  sendFailed: "L'envoi a échoué.",

  // --- Lou's reply drafts ---------------------------------------------------
  drafting: "Rédaction…",
  lousDrafts: "Les propositions de Lou",
  suggestedRepliesAria: "Réponses suggérées",
  louDoesntKnowYou: "Lou ne sait pas encore ce que vous faites.",
  tellLouLink: "Dites-le-lui, et les propositions deviendront précises",

  // --- Dictating a wrap-up --------------------------------------------------
  stopAndWriteDown: "Arrêter et transcrire",
  writingWrapUpDown: "Transcription de votre compte rendu",
  writingWrapUpDownEllipsis: "Transcription de votre compte rendu…",
  dictateWrapUp: "Dicter un compte rendu",
  dictateWrapUpTooltip:
    "Dites ce qui s'est passé après un appel. Votre voix, pas l'appel — Lou " +
    "transcrit vos mots pour que vous les vérifiiez.",
  recordingWrapUp: "Enregistrement de votre compte rendu",
  writingItDown: "Transcription…",
  yourVoiceAfterCall:
    "Votre voix, une fois l'appel terminé — jamais l'appel lui-même.",

  // --- Before / after on a photo note ---------------------------------------
  whatPhotosShowAria: "Ce que montrent ces photos",

  // --- Saved replies --------------------------------------------------------
  searchSavedReplies: "Rechercher dans les réponses enregistrées…",
  loadingSavedReplies: "Chargement des réponses enregistrées…",
  savedRepliesLoadFailed: "Impossible de charger les réponses enregistrées.",
  noSavedRepliesYet: "Aucune réponse enregistrée pour l'instant.",
  ownerCanAddTemplates:
    "Un propriétaire ou un administrateur peut en ajouter dans les paramètres.",
  createOneInSettings: "Créez-en une dans Paramètres › Modèles",
  noSavedRepliesMatch: "Aucune réponse enregistrée ne correspond.",
  savedReplies: "Réponses enregistrées",
  pickASavedReply:
    "Choisissez une réponse enregistrée à insérer dans votre message.",

  // --- Naming a teammate on a note ------------------------------------------
  searchTeammates: "Rechercher un membre de l'équipe…",
  loadingTeammates: "Chargement de l'équipe…",
  teammatesLoadFailed: "Impossible de charger l'équipe.",
  noTeammatesCanSee:
    "Personne dans l'équipe ne peut voir cette conversation.",
  noTeammatesMatch: "Aucun membre de l'équipe ne correspond.",
  mention: "Mentionner",
  mentionATeammate: "Mentionner un membre de l'équipe",
  mentionSheetDescription:
    "Choisissez un membre de l'équipe à nommer sur cette note. Il sera avisé.",

  // --- Per-message actions --------------------------------------------------
  moreActions: "Plus d'actions",
  findInThread: "Rechercher dans la conversation",
  findSearching: "Recherche…",
  findError: "Échec de la recherche",
  findMatches: "{count} résultats",
  findPosition: "{position} sur {count}",
  findPrevious: "Résultat précédent",
  findNext: "Résultat suivant",
  findClose: "Fermer la recherche",
  makeATask: "Créer une tâche",
  copyText: "Copier le texte",
  retrySend: "Renvoyer",
  copied: "Copié dans le presse-papiers.",
  callWithLoonext: "Appeler avec Loonext",
  copyPhoneNumber: "Copier le numéro",
  copyFailed:
    "Impossible de copier. Votre navigateur a bloqué l'accès au " +
    "presse-papiers.",

  undo: "Annuler",
  // --- Making a task from a message or a call (D64) ------------------------
  tasksFromSource: "Tâches liées à cette source",
  callTaskSourceUnavailable: "Seuls un appel auquel on a répondu ou un message vocal enregistré peuvent devenir une tâche.",
  makeTaskFromCallAria: "Créer une tâche à partir de cet appel",
  callTaskTitle: "Faire un suivi avec {name}",
  taskCreateFailed: "Impossible de créer la tâche. Réessayez.",
  taskTitleLabel: "Tâche",
  taskTitlePlaceholder: "Qu'y a-t-il à faire ?",
  assigneeLabel: "Responsable",
  unassigned: "Non assignée",
  youSuffix: " (vous)",
  dueLabel: "Échéance (facultative)",
  suggested: "Suggéré",
  addressLabel: "Adresse",
  addrStreet: "Rue",
  addrUnitAria: "Appartement ou bureau",
  addrUnit: "App. / bureau",
  addrCity: "Ville",
  addrStateAria: "État ou province",
  addrState: "État / province",
  addrPostalCode: "Code postal",
  addrCountry: "Pays",
  clearAddress: "Effacer l'adresse",
  creating: "Création…",
  create: "Créer",

  // --- Send later -----------------------------------------------------------
  theirClock: "Leur heure — {source}",
  yourWorkspaceTime: "L'heure de votre espace de travail",
  pickATime: "Choisir une heure…",
  sendLater: "Envoyer plus tard",
  pickWhichClock: "Choisissez de quelle heure vous parlez. Elles sont {delta}.",
  clocksSame: "à la même heure",
  clocksAheadOne: "en avance d'une heure sur vous",
  clocksAheadMany: "en avance de {count} heures sur vous",
  clocksBehindOne: "en retard d'une heure sur vous",
  clocksBehindMany: "en retard de {count} heures sur vous",
  yourOwnTime:
    "Ceci est votre propre heure. Vous pouvez la modifier ou annuler l'envoi " +
    "à tout moment avant qu'il ne parte.",
  whichClockAria: "Quelle heure",
  sendDateTimeAria: "Date et heure d'envoi",
  sendDateTimeClockAria: "Date et heure d'envoi, {clock}",
  thatsYourTime: "Cela fait {when} à votre heure",
  thatsTheirTime: "Cela fait {when} à leur heure",
  schedule: "Programmer",
  landsLateTitle: "Cela arrive tard chez eux",
  quietHoursNoHour:
    "Cette heure tombe dans les heures de silence de ce client.",
  quietHoursAround: "Il sera environ {hour} chez ce client.",
  theirTimeSet: "Il est environ {time} chez lui.",
  theirTimeAreaCode: "Il est environ {time} chez lui, d'après son indicatif régional.",
  theirTimeUnknown: "Il est environ {time} à votre entreprise. Nous ne connaissons pas son fuseau horaire.",
  setTheirTimezone: "Régler son fuseau horaire",
  quietHoursTail:
    "Vous pouvez l'envoyer quand même, ou choisir une heure le matin chez eux.",
  pickAnotherTime: "Choisir une autre heure",
  scheduleItAnyway: "Programmer quand même",

  // --- Snooze and follow-up -------------------------------------------------
  cancelTheReminder: "Annuler le rappel",
  bringBackNow: "Ramener maintenant",
  snoozeUntilMenu: "Reporter jusqu'à…",
  snoozeHint: "Le retire de votre boîte jusque-là",
  remindMeToChaseMenu: "Me rappeler de relancer…",
  pickADate: "Choisir une date…",
  remindMeToChaseTitle: "Me rappeler de relancer",
  snoozeUntilTitle: "Reporter jusqu'à",
  followUpDescription:
    "La conversation revient alors comme une relance à faire — sauf si le " +
    "client répond avant, auquel cas il n'y a plus rien à relancer et le " +
    "rappel disparaît.",
  snoozeDescription:
    "La conversation revient alors dans votre boîte de réception — et " +
    "immédiatement si le client répond avant.",
  returnDateAria: "Date et heure de retour",
  whyPlaceholder: "Pourquoi ? (facultatif)",
  whySnoozingAria: "Pourquoi vous reportez cette conversation",
  remindMe: "Me rappeler",
  snooze: "Reporter",
  snoozeWhenAt: "à {time}",
  snoozeWhenTomorrow: "demain, {time}",
  snoozeWhenWeekday: "{weekday}, {time}",
  snoozeWhenDate: "le {date}",
  snoozeLeadBack: "De retour {when}",
  snoozeLeadChase: "Relancer {when}",
  snoozeLeadSnoozedToast: "Reportée — de retour {when}",
  snoozeLeadRemindToast: "Je vous le rappellerai — de retour {when}",
  snoozedFallback: "Reportée",

  // --- The thread header and its menus --------------------------------------
  backToInbox: "Retour à la boîte de réception",
  viewContactAria: "Voir la fiche de contact de {name}, {phone}",
  addAName: "Ajouter un nom",
  copyPhoneAria: "Copier le numéro de téléphone",
  numberCopied: "Numéro copié.",
  bringBackTitle: "Ramener ceci dans votre boîte de réception maintenant",
  statusAria: "Statut : {status}. Changer le statut",
  assignAria: "Assigner",
  assignedToAria: "Assignée à {name}. Réassigner",
  assignTo: "Assigner à",
  assignedTo: "Assignée à {name}",
  teammateLower: "un membre de l'équipe",
  assignFailed: "Impossible d'assigner.",
  hideInfoAria: "Masquer les détails de la conversation",
  showInfoAria: "Afficher les détails de la conversation",
  conversationInfo: "Détails de la conversation",
  showLabel: "Afficher",
  markUnread: "Marquer comme non lue",
  markedUnread: "Marquée comme non lue",
  markUnreadFailed: "Impossible de marquer ceci comme non lu.",
  spam: "Pourriel",
  viewAttachments: "Voir les pièces jointes",
  statusUpdateFailed: "Impossible de mettre à jour le statut.",
  conversationClosed: "Conversation fermée",
  undoFailed: "Impossible d'annuler.",
  spamUpdateFailed: "Impossible de mettre à jour le pourriel.",
  markedAsSpam: "Marquée comme pourriel",
  markedAsNotSpam: "Marquée comme non pourriel",
  reminderSetFailed: "Impossible de créer ce rappel.",
  snoozeFailed: "Impossible de reporter cette conversation.",
  muteMenu: "Mettre les notifications en sourdine",
  muteHint: "Le garde dans votre boîte, sans alertes",
  mute1h: "Pendant 1 heure",
  mute8h: "Pendant 8 heures",
  mute1w: "Pendant 1 semaine",
  muteForever: "Jusqu'à ce que je les réactive",
  unmute: "Réactiver les notifications",
  mutedBadge: "En sourdine",
  mutedUntil: "En sourdine jusqu'à {when}",
  mutedIndefinitely: "En sourdine jusqu'à ce que vous les réactiviez",
  mutedToast: "En sourdine. Les @mentions et les affectations vous parviennent toujours.",
  unmutedToast: "Notifications réactivées pour cette conversation",
  muteFailed: "Impossible de mettre cette conversation en sourdine.",
  unmuteFailed: "Impossible de réactiver les notifications de cette conversation.",
  follow: "Suivre la conversation",
  unfollow: "Ne plus suivre",
  followedToast: "Vous suivez cette conversation. Vous serez averti de chaque nouveau message.",
  unfollowedToast: "Vous ne suivez plus cette conversation",
  followFailed: "Impossible de modifier le suivi.",
  bringBackFailed: "Impossible de ramener cette conversation.",
  reminderCancelled: "Rappel annulé",
  backInYourInbox: "De retour dans votre boîte de réception",
  pinUpdateFailed: "Impossible de mettre à jour l'épinglage.",
  conversationPinned: "Conversation épinglée",
  conversationUnpinned: "Conversation désépinglée",
  carrierStopNote:
    "Ce client a texté STOP. Lui seul peut annuler cela, en textant START à " +
    "votre numéro.",
  markOptedInAgain: "Marquer comme réabonné",
  markedOptedInAgain: "Marqué comme réabonné.",
  optOutUpdateFailed: "Impossible de mettre à jour le désabonnement.",
  optOutContact: "Désabonner des textos",
  optOutTitle: "Arrêter les textos à ce numéro pour {name} ?",
  optOutDescription:
    "Les prochains textos à ce numéro seront bloqués. Le désabonnement sera inscrit dans la conversation.",
  optingOut: "Désabonnement…",
  optOut: "Désabonner",
  contactOptedOut: "Numéro désabonné.",
  optOutFailed: "Impossible de désabonner ce numéro.",

  // --- The thread screen ----------------------------------------------------
  conversationNotFound: "Cette conversation n'existe pas ou a été supprimée.",
  conversationInfoForAria: "Détails de la conversation avec {name}",
  resizePanelAria: "Redimensionner le panneau du contact",
  panelWidthLabel: "Largeur du panneau",
  panelOptionsAria: "Options du panneau",
  panelWidthAria: "{pixels} pixels",
  panelWidthNarrow: "Étroit",
  panelWidthDefault: "Par défaut",
  panelWidthWide: "Large",

  // --- In-thread filter -----------------------------------------------------
  categoryMessages: "Messages",
  categoryNotes: "Notes",
  categoryEvents: "Événements",

  // --- The empty timeline, per filter ---------------------------------------
  emptyAll: "Aucun message pour l'instant. Dites bonjour ci-dessous.",
  emptyMessages: "Aucun message pour l'instant.",
  emptyNotes: "Aucune note interne sur cette conversation.",
  emptyEvents: "Rien ne s'est encore passé sur cette conversation.",
  emptyFiltered: "Rien à afficher avec les filtres actuels.",

  // --- Done, on one message -------------------------------------------------
  markDone: "Marquer comme fait",
  markNotDone: "Marquer comme non fait",
  doneExcerptAttachment: "une pièce jointe",
  doneExcerptMessage: "un message",
  doneMarkedDone: "{by} a marqué {excerpt} comme fait",
  doneMarkedNotDone: "{by} a marqué {excerpt} comme non fait",
  doneBadgeWithName: "Fait par {name}, {time}",
  doneBadge: "Fait, {time}",

  // --- Timeline system lines ------------------------------------------------
  sysClosed: "{by} a fermé cette conversation",
  sysReopened: "{by} a rouvert cette conversation",
  sysMarkedStatus: "{by} a marqué celle-ci comme {status}",
  sysStatusChanged: "{by} a changé le statut",
  sysUnassigned: "{by} a retiré l'assignation de cette conversation",
  sysAssignedTo: "{by} a assigné celle-ci à {name}",
  sysAssigned: "{by} a assigné cette conversation",
  sysTagAdded: "{by} a ajouté l'étiquette « {name} »",
  sysTagAddedGeneric: "{by} a ajouté une étiquette",
  sysTagRemoved: "{by} a retiré une étiquette",
  sysOptedOutBy: "{name} a marqué ce client comme désabonné",
  sysOptedOut: "Désabonné des textos",
  sysOptedInBy: "{name} a marqué ce client comme réabonné",
  sysOptedIn: "Réabonné",
  sysConsentAttested:
    "{by} a inscrit que ce client a demandé à recevoir des textos",
  sysQuietHours:
    "{by} a envoyé pendant les heures de silence de ce client",
  sysSpamMarked: "{by} a marqué cette conversation comme pourriel",
  sysSpamUnmarked: "{by} a retiré la marque de pourriel",
  sysTaskUpdated: "{by} a mis à jour une tâche",
  sysNoteAttachmentAdded: "{by} a joint un fichier à une note",
  sysNoteAttachmentRemoved: "{by} a retiré un fichier d'une note",
  // #607 A3. « repris » is the verb `payments.disputedNote` already uses for a
  // chargeback, and « remboursé » the one `payments.refundedBack` uses — the
  // French timeline speaks the French strip's vocabulary, not a translation of
  // the English one.
  sysPaymentRequested: "{by} a demandé {amount}",
  sysPaymentRequestedGeneric: "{by} a demandé un paiement",
  sysPaymentPaid: "Le client a payé {amount}",
  sysPaymentPaidGeneric: "Le client a payé",
  sysPaymentByHand: "{by} a noté un paiement de {amount}, {how}",
  sysPaymentOwed: "{by} a noté que {amount} reste à payer",
  sysPaymentReopened: "{by} a indiqué que {amount} n'est pas payé",
  sysPaymentCancelled: "{by} a annulé la demande de {amount}",
  sysPaymentCancelledGeneric: "{by} a annulé la demande",
  sysPaymentRefunded: "{amount} lui a été remboursé",
  sysPaymentRefundedGeneric: "L'argent lui a été remboursé",
  sysPaymentDisputed: "Sa banque a repris {amount}",
  sysPaymentDisputedGeneric: "Sa banque a repris ce paiement",
  sysPaymentWithDescription: "{line}, {description}",
  sysQuoteSent: "{by} a envoyé un devis",
  sysQuoteAccepted: "Le client a accepté le devis",
  sysQuoteDeclined: "Le client a refusé le devis",
  sysQuoteDeclinedBy: "{by} a marqué le devis comme refusé",
  sysQuoteWithdrawn: "{by} a retiré le devis",
  sysQuoteReopened: "{by} a rouvert le devis",
  sysQuoteDetail: "{line} : {amount}, {description}",
  sysMediaDownloadFailed: "Impossible de télécharger une pièce jointe. Demandez à la personne de la renvoyer.",
  sysMediaTooLarge:
    "Un fichier envoyé par ce client était trop gros pour être conservé — " +
    "demandez-lui d'en envoyer un plus petit",
  sysMediaEmpty:
    "Un fichier envoyé par ce client est arrivé vide — demandez-lui de " +
    "l'envoyer de nouveau",
  sysMediaTypeMismatch:
    "Un fichier envoyé par ce client n'était pas du type qu'il annonçait, " +
    "alors il n'a pas été conservé",
  sysMediaUnsafe:
    "Un fichier envoyé par ce client contenait quelque chose de dangereux, " +
    "alors il n'a pas été conservé — demandez-lui une photo ou un PDF ordinaire",
  sysMediaUnreadable:
    "Un fichier envoyé par ce client n'a pas pu être vérifié, alors il n'a " +
    "pas été conservé — demandez-lui de l'envoyer de nouveau",
  sysMediaTooManyKept:
    "Ce message contenait plus de fichiers que nous pouvons conserver — les " +
    "{kept} premiers ont été gardés",
  sysMediaTooMany:
    "Ce message contenait plus de fichiers que nous pouvons conserver",
  sysMediaUnsupported:
    "Un fichier envoyé par ce client ne peut pas être affiché ici — " +
    "demandez-lui d'envoyer une photo ou un PDF",
  sysMissedCallTextBack:
    "Ce client a appelé et personne n'a répondu, alors nous lui avons texté " +
    "en retour",
  sysCalledNoAnswer: "Appel effectué, sans réponse",
  sysYouCalled: "Vous avez appelé",
  sysTransferredBy: "{from} a transféré l'appel à {to}",
  sysTransferredTo: "Appel transféré à {to}",
  sysTransferred: "Appel transféré",
  sysLeftVoicemail: "Message vocal laissé",
  sysWentToVoicemail: "L'appel s'est rendu à la boîte vocale",
  sysMissedCall: "Appel manqué",
  sysAnsweredBy: "Appel répondu par {name}",
  sysAnswered: "Appel répondu",
  sysWithDuration: "{line}, {duration}",
  openTheTaskAria: "{sentence}. Ouvrir la tâche",
  goToThatMessageAria: "{sentence}. Aller à ce message",

  // --- Dictating a wrap-up: why the mic did not open -------------------------
  micNotFound:
    "Aucun microphone détecté. Branchez-en un ou activez-le, puis réessayez — " +
    "ou tapez la note.",
  micBlocked:
    "L'accès au microphone est bloqué. Autorisez-le pour ce site depuis la " +
    "barre d'adresse de votre navigateur, puis réessayez — ou tapez la note.",
  micBusy:
    "Votre microphone est occupé par une autre application. Fermez-la et " +
    "réessayez, ou tapez la note.",
  micUnreachable:
    "Impossible d'accéder à votre microphone. Vérifiez l'autorisation du " +
    "micro dans votre navigateur, ou tapez la note.",
  micNoRecorder:
    "Ce navigateur ne peut pas enregistrer d'audio. Essayez une version " +
    "récente de Chrome, Edge, Firefox ou Safari — ou tapez la note.",
  micStartFailed:
    "Ce navigateur n'a pas pu démarrer l'enregistrement. Tapez la note à la " +
    "place — elle s'enregistre de la même façon.",
  micNothingRecorded:
    "Rien n'a été enregistré. Vérifiez votre microphone et réessayez, ou " +
    "tapez la note.",
  micTooBig:
    "Cet enregistrement était trop gros pour être envoyé. Gardez un résumé à " +
    "une phrase ou trois, ou tapez-le.",
  micStoppedUnexpectedly:
    "L'enregistrement s'est arrêté de façon inattendue. Réessayez, ou tapez " +
    "la note.",

  // --- Lou's refusals -------------------------------------------------------
  louPausedForBilling:
    "Lou est en pause le temps de régler l'abonnement. Un propriétaire peut " +
    "corriger cela dans Facturation.",
  louUnreachable: "Impossible de joindre Lou pour l'instant. Réessayez.",

  catchUpDisabled:
    "Les rattrapages sont désactivés pour cet espace de travail. Paramètres, " +
    "Lou permet de les réactiver.",
  catchUpSpam:
    "Cette conversation est marquée comme indésirable, alors Lou la saute. " +
    "Retirez la marque pour obtenir un rattrapage.",
  catchUpTooShort:
    "Il n'y a pas encore assez de contenu à résumer — la conversation se lit " +
    "plus vite.",
  catchUpRateLimited:
    "Cela fait beaucoup de rattrapages d'un coup. Réessayez dans un moment.",
  catchUpOverCap:
    "Les rattrapages de ce mois-ci sont épuisés. Ils reprennent le mois " +
    "prochain — la conversation est toujours là.",
  catchUpUnusable:
    "Lou n'a pas pu montrer les messages derrière ce qu'il a lu, alors il n'y " +
    "a rien à afficher. La conversation demeure la référence.",
  catchUpNone: "Aucun rattrapage cette fois-ci. Réessayez.",
  catchUpOffline:
    "La demande n'a pas abouti. Vérifiez votre connexion et réessayez — la " +
    "conversation est toujours là.",
  catchUpForbidden:
    "Les rattrapages ne font pas partie de ce que votre rôle permet ici. Un " +
    "propriétaire peut changer cela, et la conversation est toujours là à lire.",
  catchUpGone:
    "Lou ne peut plus ouvrir cette conversation. Rechargez la boîte de " +
    "réception pour voir ce qui reste.",
  catchUpPaused:
    "Les rattrapages sont en pause pour un moment. Réessayez sous peu.",
  catchUpFailed:
    "Lou n'a pas pu faire cela pour l'instant. La conversation est toujours là.",

  draftsDisabled:
    "La rédaction est désactivée pour cet espace de travail. Paramètres, IA " +
    "permet de la réactiver.",
  draftsSpam:
    "Cette conversation est marquée comme indésirable, alors Lou la saute. " +
    "Retirez la marque pour rédiger une réponse.",
  draftsNothingToReply:
    "Rien à quoi répondre pour l'instant. Écrivez quelques mots et réessayez.",
  draftsOverCap:
    "La rédaction de ce mois-ci est épuisée. Elle reprend le mois prochain.",
  draftsRateLimited:
    "Cela fait beaucoup de propositions d'un coup. Réessayez dans un moment.",
  draftsUnusable:
    "Rien de valable à envoyer n'est revenu. Réessayez, ou ajoutez d'abord " +
    "quelques mots.",
  draftsNone: "Aucune proposition cette fois-ci. Réessayez.",

  wrapUpTooLong:
    "Cet enregistrement était trop long à transcrire. Gardez un compte rendu " +
    "de moins de {minutes} minutes, ou tapez-le.",
  wrapUpDisabled:
    "La dictée est désactivée pour cet espace de travail. Tapez la note, ou " +
    "réactivez-la dans Paramètres, Lou.",
  wrapUpOverCap:
    "La dictée de ce mois-ci est épuisée. Elle reprend le mois prochain — " +
    "tapez la note pour l'instant.",
  wrapUpUnreachable:
    "Impossible de joindre Lou pour l'instant. Réessayez, ou tapez la note.",
  wrapUpUnusable:
    "Rien de lisible n'est revenu. Répétez-le, plus près du micro, ou tapez-le.",
  wrapUpFailed:
    "Cela n'est pas revenu sous forme de mots. Tapez la note à la place.",

  // --- Sending, and what a file is allowed to be ----------------------------
  retrySendFailed: "Impossible de renvoyer ce message. Réessayez.",
  scheduledCancelled: "Annulé. Ce texto ne partira pas.",
  scheduledCancelAria: "Annuler le message programmé pour {when}",
  scheduledFallback: "Programmé",
  stagedFileFallbackName: "Fichier",
  stagedFileMarkUpAria: "Annoter {name}",
  stagedFileRemoveAria: "Retirer {name}",
  attachmentTooMany: "Vous pouvez joindre jusqu'à {count} fichiers ici.",
  attachmentEmpty: "Ce fichier est vide.",
  attachmentTooBig: "Ce fichier dépasse {megabytes} Mo. Essayez-en un plus petit.",
  attachmentTypeBlocked:
    "Ce type de fichier n'est pas autorisé. Images, PDF et documents seulement.",
  attachmentUploadFailed: "Ce fichier n'a pas été téléversé. Réessayez.",
};

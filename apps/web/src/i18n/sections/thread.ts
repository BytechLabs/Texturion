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
  /* #228 — how many of the plan's messages a text counts as. ONE and MANY
     are separate keys, never one sentence with an "s" appended. */
  countsAsOne: "Counts as 1 message",
  countsAsMany: "Counts as {count} messages",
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
  // What each blank in a template is called. The {token} itself stays English:
  // the server matches on it.
  mergeAddress: "Address",
  mergeBusinessName: "Business",
  mergeFirstName: "First name",
  mergeJobDay: "Day",
  mergeJobTime: "Time",
  mergeMyName: "My name",
  mergeOurNumber: "Our number",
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
  videoCantPlay: "This video doesn't play here. Download it to watch it.",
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
  mediaPhoto: "Photo",
  mediaVideo: "Video",
  mediaContactCard: "Contact card",
  mediaCalendarInvite: "Calendar invite",
  mediaPdf: "PDF",
  mediaTextFile: "Text file",
  mediaFile: "File",
  openAttachmentAria: "Open {kind}",

  // --- The attachments gallery (attachments-gallery.tsx) --------------------
  attachments: "Attachments",
  galleryDescription: "Photos and files from {name}.",
  tabImages: "Photos",
  tabFiles: "Files",
  galleryLoadFailed: "We couldn't load the attachments.",
  loadMore: "Load more",
  loadingMore: "Loading…",
  noPhotosYet: "No photos yet",
  noFilesYet: "No files yet",
  openGalleryPhotoAria: "Open photo from {when}",
  fileOfType: "{type} file",

  // --- One message bubble (message-bubble.tsx) ------------------------------
  deliverySending: "Sending…",
  deliverySent: "Sent",
  deliveryDelivered: "Delivered",
  /** Read after the last text of ours that arrived. */
  srDelivered: "delivered",
  sendAgain: "Send again",
  outboxNotSent: "Not sent",
  unsentDeleted: "Text deleted.",
  finishCurrentDraft: "Finish or clear your current draft first.",
  editFailedDraft: "Edit",
  pinnedOnTop: "Pinned to the top",
  pinnedInInbox: "Pinned in the inbox",
  done: "Done",
  task: "Task",
  openTaskAria: "Open the task: {title}",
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
  automationReminder: "Appointment",
  automationQuoteReminder: "Quote reminder",
  automationFrontDesk: "New customer questions",

  // --- The timeline (message-list.tsx) --------------------------------------
  conversationLoadFailed: "We couldn't load this conversation.",
  loadingEarlier: "Loading earlier messages…",
  /** #718: a link opened the thread at a message that is deleted or past retention. */
  messageGone: "That message is no longer here.",
  loadingNewer: "Loading newer messages…",
  jumpToLatest: "Jump to latest",
  dismissNotice: "Dismiss",
  newMessage: "New message",
  messagesWithAria: "Messages with {name}",
  messageAuthorPrefix: "{name}: ",
  conversationPaneAria: "Conversation",
  newMessageAnnouncement: "New message from {name}: {body}",
  attachmentWord: "attachment",
  oneAttachment: "1 attachment",
  manyAttachments: "{count} attachments",
  aTeammate: "A teammate",

  // --- The pinned strip (pinned-banner.tsx) ---------------------------------
  pinnedMessagesAria: "Pinned messages",
  jumpToPinnedAria: "Jump to pinned message: {snippet}",
  /** #716: the count on a collapsed stack of pins. */
  pinnedCount: "Pinned ({count})",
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
    "This customer is marked opted out.",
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
    "been told and we're on it. You'll get an email when it's back. " +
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
  fileFallbackName: "File",
  removeAria: "Remove {name}",
  sendsAs: "Sends as:",
  draftWithLou: "Draft with Lou",
  finishWithLou: "Finish with Lou",
  addToMessageAria: "Add to message",
  attachAFile: "Attach a file",
  savedReply: "Saved reply",
  attachNoteFilesAria: "Attach files to this note",
  attachNoteTooltip: "Attach up to {count} files, 25 MB each",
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
  noteNotSaved: "Not saved",
  noteSaveAgain: "Save again",
  noteFilesGone: "Add its photos and files again.",
  unsavedNoteDeleted: "Note deleted.",
  noteFilesGoneAfterSave:
    "Your note was saved, but its files didn't upload. Add them again from " +
    "the note's menu.",
  noteFilesFailed: "A file didn't upload. Open its note to try again.",
  uploading: "Uploading…",
  didntUpload: "Didn't upload",
  editNote: "Edit note",
  changeNoteFiles: "Add or remove files",
  noteFilesTitle: "Files on this note",
  fileReadFailed: "Couldn't read that file. Try attaching it again.",
  sendFailedConnection: "That didn't send. Check your connection and try again.",
  scheduleFailed: "That could not be scheduled. Try again.",
  scheduledGoesOut: "Goes out {when}",
  scheduledGoingOut: "Going out now",
  sendNow: "Send now",
  scheduledDontSend: "Don't send",
  scheduledMarkTold: "Mark as told",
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
    "Say what happened after a call. Your voice, not the call. Lou writes " +
    "your words down for you to check.",
  recordingWrapUp: "Recording your wrap-up",
  writingItDown: "Writing it down…",
  yourVoiceAfterCall:
    "Your voice, after the call has ended, never the call itself.",

  // --- Before / after on a photo note (work-phase-picker.tsx) ---------------
  whatPhotosShowAria: "What these photos show",

  // --- Saved replies (template-picker.tsx) ----------------------------------
  searchSavedReplies: "Search saved replies…",
  loadingSavedReplies: "Loading saved replies…",
  savedRepliesLoadFailed: "Couldn't load saved replies.",
  noSavedRepliesYet: "No saved replies yet.",
  ownerCanAddTemplates: "An owner or admin can add them in Settings.",
  createOneInSettings: "Create one in Settings › Saved replies and tags",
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
  makeAnotherTask: "Make another task",
  copyText: "Copy text",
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
  taskTitleFallback: "Follow up",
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
  theirClock: "Send later, {source}",
  yourWorkspaceTime: "Your workspace's time",
  pickATime: "Pick a time…",
  sendLaterYours: "{time} for you",
  sendLater: "Send later",
  hoursFromYou: "They are {delta}.",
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
  theirTimeUnknown: "It's about {time} at your business. We don't know their time zone.",
  setTheirTimezone: "Set their time zone",
  sendAtTime: "Send at {time}",
  quietHoursTail: "You can send it anyway, or pick a time in their morning.",
  pickAnotherTime: "Pick another time",
  scheduleItAnyway: "Schedule it anyway",

  // --- Snooze and follow-up (snooze-menu.tsx) -------------------------------
  cancelTheReminder: "Cancel the reminder",
  pickADate: "Pick a date…",
  laterDescription: "It leaves your inbox until then, or until they write back.",
  returnDateAria: "Return date and time",
  whyPlaceholder: "Why? (optional)",
  remindMe: "Remind me",
  snoozeWhenAt: "at {time}",
  snoozeWhenTomorrow: "tomorrow, {time}",
  snoozeWhenWeekday: "{weekday}, {time}",
  snoozeWhenDate: "{date}",
  snoozeLeadBack: "Reminder {when}",
  snoozeLeadToast: "I'll remind you {when}",
  /** A stored return time this build cannot read. Never a blank chip. */
  snoozedFallback: "Reminder set",

  // --- The thread header and its menus (thread-header.tsx) ------------------
  backToInbox: "Back to inbox",
  viewContactAria: "Open {name}, {phone}",
  addAName: "Add a name",
  numberCopied: "Number copied.",
  assignTo: "Assign to",
  assignedTo: "Assigned to {name}",
  assignedToYou: "Assigned to you",
  you: "you",
  teammateLower: "teammate",
  assignFailed: "Couldn't assign.",
  conversationInfo: "Conversation info",
  markUnread: "Mark unread",
  markedUnread: "Marked unread",
  markUnreadFailed: "Couldn't mark this unread.",
  spam: "Spam",
  statusUpdateFailed: "Couldn't update the status.",
  conversationClosed: "Conversation closed",
  undoFailed: "Couldn't undo.",
  spamUpdateFailed: "Couldn't update spam.",
  markedAsSpam: "Marked as spam",
  markedAsNotSpam: "Marked as not spam",
  reminderSetFailed: "Couldn't set that reminder.",
  muteMenu: "Mute notifications",
  mute1h: "For 1 hour",
  mute8h: "For 8 hours",
  mute1w: "For 1 week",
  muteForever: "Until I unmute",
  unmute: "Unmute notifications",
  mutedUntil: "Muted until {when}",
  mutedBadge: "Muted",
  following: "Following",
  notUrgentToast: "Not urgent any more",
  mutedToast: "Muted. @mentions and assignments still reach you.",
  unmutedToast: "Notifications back on for this conversation",
  muteFailed: "Couldn't mute this conversation.",
  unmuteFailed: "Couldn't unmute this conversation.",
  follow: "Follow conversation",
  unfollow: "Stop following",
  followedToast: "Following. You will hear about every new message.",
  unfollowedToast: "No longer following",
  followFailed: "Couldn't update following.",
  reminderCancelFailed: "Couldn't cancel that reminder.",
  reminderCancelled: "Reminder cancelled",
  pinUpdateFailed: "Couldn't update pin.",
  conversationPinned: "Conversation pinned",
  conversationUnpinned: "Conversation unpinned",
  carrierStopNote:
    "This customer texted STOP. Only they can undo it, by texting START to " +
    "your number.",
  markOptedInAgain: "Mark opted in again",
  markedOptedInAgain: "Marked opted in again.",
  optOutUpdateFailed: "Couldn't update opt-out.",
  optOutContact: "Stop texting them",
  optOutTitle: "Stop texts to {name} at this number?",
  optOutDescription:
    "This blocks future texts to this number and records the opt-out in the conversation.",
  optingOut: "Opting out…",
  optOut: "Stop texting",
  contactOptedOut: "Number opted out.",
  optOutFailed: "Couldn't opt out this number.",

  // --- The thread screen (thread-view.tsx) ----------------------------------
  conversationNotFound: "This conversation doesn't exist or was removed.",
  conversationInfoForAria: "Conversation info for {name}",
  resizePanelAria: "Resize contact panel",
  panelWidthAria: "{pixels} pixels",

  // --- What was said, and the work behind it (D245) -------------------------
  noteForTheCrew: "Note for the crew",
  noteToYourself: "Note to yourself",
  notePlaceholder: "Note",
  noteHeading: "Note, only your crew sees it",
  noteHeadingAlone: "Note, the customer doesn't see it",
  backToTexting: "Back to texting",
  noteFrom: "Note from {name}",
  noteOwn: "Note",
  /** The customer's own hour, in a message's details, when it isn't ours. */
  sentTheirTime: "{time} their time",
  alsoSentTo: "Also sent to {names}",
  onlyCustomerGetsReply: "Only {name} gets your reply.",
  othersFolded: "{count} others",
  openTask: "Open task",
  leadPaid: "{amount} paid",
  leadDisputed: "Disputed {amount}",
  leadSaidYes: "Said yes to {amount}",
  leadToBill: "Done, {amount} to bill",
  leadSaidNo: "Said no to {amount}",
  leadWithdrawn: "Quote for {amount}, withdrawn",
  leadExpired: "Quote for {amount}, expired",
  leadNotSent: "Quote for {amount}, not\u00A0sent",
  leadQuoteFailed: "Quote for {amount}, not\u00A0delivered",
  leadRequestFailed: "Request for {amount}, not\u00A0delivered",
  leadNoAnswer: "Quote for {amount}, no answer yet",
  leadQuoteReminderFailed: "Quote for {amount}, reminder not\u00A0delivered",
  leadOwedReminderFailed: "{amount} owed, reminder not\u00A0delivered",
  leadOwedDay: "{amount} owed for 1 day",
  leadOwedDays: "{amount} owed for {days} days",
  /** Under everything somebody owes, when that is more than one amount. */
  leadAndMore: "{what}, and {count} more",
  leadOnTheWay: "{name} arrives about\u00A0{time}",
  leadYouOnTheWay: "You arrive about\u00A0{time}",
  leadWasBooked: "Was booked {when}",
  leadWasDue: "Was due {when}",
  openWorkAria: "{line}. Open money, tasks and notes",
  workMoney: "Money",
  workTasks: "Tasks",
  workNotes: "Notes",
  showDone: "Show {count} done",
  hideDone: "Hide done",
  addMoneyAria: "Send a quote or ask for a payment",
  photosAndFiles: "Photos and files",
  whatHappened: "What happened",
  nothingHappened: "Nothing yet.",
  customerDetails: "Customer details",
  inTheirDetails: "In their details",
  hidePinned: "Show only the newest pinned message",

  // --- The empty conversation -----------------------------------------------
  emptyAll: "No messages yet. Say hello below.",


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
   * #607 A3 — THE PAYMENT LINES. LOAD-BEARING FOR THREE CLIENTS.
   *
   * The same sentences are hand-ported into `Timeline.kt` and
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
   * and "pulled back" the push about a dispute — the timeline is the same product speaking about
   * the same money, not a second glossary for it.
   */
  sysPaymentRequested: "{by} asked for {amount}",
  sysPaymentRequestedGeneric: "{by} asked for a payment",
  sysPaymentPaid: "They paid {amount}",
  sysPaymentPaidGeneric: "They paid",
  sysPaymentByHand: "{by} recorded a {amount} payment, {how}",
  sysPaymentOwed: "{by} noted that {amount} is owed",
  sysPaymentReopened: "{by} marked {amount} as still owed",
  sysPaymentCancelled: "{by} called off the {amount} request",
  sysPaymentCancelledGeneric: "{by} called off the request",
  sysPaymentRefunded: "{amount} went back to them",
  sysPaymentRefundedGeneric: "The money went back to them",
  sysPaymentDisputed: "Their bank pulled back {amount}",
  sysPaymentDisputedGeneric: "Their bank pulled this payment back",
  /** How a dispute ended (D365). */
  sysPaymentDisputeWon: "Their bank decided you keep {amount}",
  sysPaymentDisputeLost: "Their bank decided they keep {amount}",
  sysPaymentDisputeWonGeneric: "Their bank decided you keep the payment",
  sysPaymentDisputeLostGeneric: "Their bank decided they keep the payment",
  /**
   * …and what it was for, appended to any of the ten above.
   *
   * The em-dash join is one rule for five lines, exactly as `sysWithDuration`
   * is one rule for the call lines. Kept as its own key so a language that
   * punctuates an apposition differently can say so.
   */
  sysPaymentWithDescription: "{line}, {description}",
  sysQuoteSent: "{by} sent a quote",
  sysQuoteAccepted: "They said yes to the quote",
  sysQuoteAcceptedBy: "{by} noted that they said yes",
  sysQuoteDeclined: "They said no to the quote",
  sysQuoteDeclinedBy: "{by} noted that they said no",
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
    "A file this customer sent was too big to save. Ask them to send a smaller one",
  sysMediaEmpty:
    "A file this customer sent arrived empty. Ask them to send it again",
  sysMediaTypeMismatch:
    "A file this customer sent wasn't the kind of file it claimed to be, so it wasn't saved",
  sysMediaUnsafe:
    "A file this customer sent had something unsafe inside it, so it wasn't saved. Ask them for a photo or a plain PDF",
  sysMediaUnreadable:
    "A file this customer sent couldn't be checked, so it wasn't saved. Ask them to send it again",
  sysMediaTooManyKept:
    "This message came with more files than we can save. The first {kept} were kept",
  sysMediaTooMany: "This message came with more files than we can save",
  sysMediaUnsupported:
    "A file this customer sent can't be shown here. Ask them to send a photo or a PDF",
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

  // --- Dictating a wrap-up: why the mic did not open (use-wrap-up-recorder) --
  micNotFound:
    "No microphone found. Connect or enable one, then try again, or type " +
    "the note.",
  micBlocked:
    "Microphone access is blocked. Allow it for this site from your browser's " +
    "address bar, then try again, or type the note.",
  micBusy:
    "Your microphone is busy in another app. Close it and try again, or type " +
    "the note.",
  micUnreachable:
    "Couldn't reach your microphone. Check your browser's mic permission, or " +
    "type the note.",
  micNoRecorder:
    "This browser can't record audio. Try a recent Chrome, Edge, Firefox, or " +
    "Safari, or type the note.",
  micStartFailed:
    "This browser couldn't start recording. Type the note instead. It saves " +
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
    "There isn't enough here to catch up on yet. The conversation is quicker to " +
    "read.",
  catchUpRateLimited: "That was a lot of catch-ups at once. Try again in a moment.",
  catchUpOverCap:
    "This month's catch-ups are used up. They start again next month. The " +
    "conversation is all still here.",
  catchUpUnusable:
    "Lou couldn't point at the messages behind what it read, so there's " +
    "nothing to show. The conversation is still the record.",
  catchUpNone: "No catch-up this time. Try again.",
  // …and what to say when the REQUEST never landed, which is a different event.
  catchUpOffline:
    "That didn't get through. Check your connection and try again. The " +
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
    "This month's dictation is used up. It starts again next month. Type the " +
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
  retrySendFailed: "Couldn't send that again. Try again.",
  scheduledCancelled: "That text won’t go out.",
  scheduledFallback: "Scheduled",
  stagedFileFallbackName: "File",
  stagedFileMarkUpAria: "Draw on {name}",
  stagedFileRemoveAria: "Remove {name}",
  attachmentTooMany: "You can attach up to {count} files here.",
  attachmentEmpty: "That file is empty.",
  attachmentTooBig: "That file is over {megabytes} MB. Try a smaller one.",
  attachmentVideoTooBig: "That video is too long. Keep it to about 10 seconds.",
  attachmentTypeBlocked:
    "That file type isn't allowed. Photos, videos, PDFs, and documents only.",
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
  countsAsOne: "Compte pour 1 message",
  countsAsMany: "Compte pour {count} messages",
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
  mergeAddress: "Adresse",
  mergeBusinessName: "Entreprise",
  mergeFirstName: "Prénom",
  mergeJobDay: "Jour",
  mergeJobTime: "Heure",
  mergeMyName: "Mon prénom",
  mergeOurNumber: "Notre numéro",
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
  videoCantPlay: "Cette vidéo ne se lit pas ici. Téléchargez-la pour la regarder.",
  downloadAttachment: "Télécharger",
  zoomIn: "Agrandir",
  zoomOut: "Réduire",
  resetZoom: "Réinitialiser le zoom",
  openPhotoAria: "Ouvrir la photo : {alt}",
  photoFrom: "Photo de {name}",
  photoSentTo: "Photo envoyée à {name}",

  mediaImage: "Image",
  mediaAudio: "Audio",
  mediaPhoto: "Photo",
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
    "Photos et fichiers de {name}.",
  tabImages: "Photos",
  tabFiles: "Fichiers",
  galleryLoadFailed: "Impossible de charger les pièces jointes.",
  loadMore: "Afficher plus",
  loadingMore: "Chargement…",
  noPhotosYet: "Aucune photo pour l'instant",
  noFilesYet: "Aucun fichier pour l'instant",
  openGalleryPhotoAria: "Ouvrir la photo du {when}",
  fileOfType: "Fichier {type}",

  // --- One message bubble ---------------------------------------------------
  deliverySending: "Envoi…",
  deliverySent: "Envoyé",
  deliveryDelivered: "Livré",
  srDelivered: "livré",
  sendAgain: "Renvoyer",
  outboxNotSent: "Non envoyé",
  unsentDeleted: "Texto supprimé.",
  finishCurrentDraft: "Terminez ou effacez d’abord votre brouillon.",
  editFailedDraft: "Modifier",
  pinnedOnTop: "Épinglé en haut",
  pinnedInInbox: "Épinglée dans la boîte de réception",
  done: "Fait",
  task: "Tâche",
  openTaskAria: "Ouvrir la tâche : {title}",
  internalNote: "Note interne",
  sentAutomatically: "Envoyé automatiquement",
  sentAutomaticallyBy: "Envoyé automatiquement : {automation}",
  automationAwayReply: "Réponse d’absence",
  automationHelpReply: "Réponse d’aide",
  automationOffRamp: "Réponse de numéro changé",
  automationEmergencyAck: "Réponse urgente",
  automationMissedCallText: "Texto d’appel manqué",
  automationJobRating: "Demande d’évaluation",
  automationReminder: "Rendez-vous",
  automationQuoteReminder: "Rappel de soumission",
  automationFrontDesk: "Questions aux nouveaux clients",

  // --- The timeline ---------------------------------------------------------
  conversationLoadFailed: "Impossible de charger cette conversation.",
  loadingEarlier: "Chargement des messages précédents…",
  messageGone: "Ce message n'existe plus.",
  loadingNewer: "Chargement des messages plus récents…",
  jumpToLatest: "Aller au plus récent",
  dismissNotice: "Fermer",
  newMessage: "Nouveau message",
  messagesWithAria: "Messages avec {name}",
  messageAuthorPrefix: "{name} : ",
  conversationPaneAria: "Conversation",
  newMessageAnnouncement: "Nouveau message de {name} : {body}",
  attachmentWord: "pièce jointe",
  oneAttachment: "1 pièce jointe",
  manyAttachments: "{count} pièces jointes",
  aTeammate: "Un membre de l'équipe",

  // --- The pinned strip -----------------------------------------------------
  pinnedMessagesAria: "Messages épinglés",
  jumpToPinnedAria: "Aller au message épinglé : {snippet}",
  pinnedCount: "Épinglés ({count})",
  jump: "Aller",

  // --- The catch-up card ----------------------------------------------------
  catchUp: "Résumé",
  catchMeUp: "Faites-moi un résumé",
  catchMeUpAgain: "Faites-moi un nouveau résumé",
  louReadsRecent: "Lou lit les messages récents",
  readingThread: "Lecture de la conversation…",
  readingThreadAria: "Lecture de la conversation",
  dismiss: "Masquer",
  newMessagesSinceCatchUp:
    "De nouveaux messages sont arrivés depuis ce résumé. Lisez les plus " +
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
  notNow: "Pas maintenant",

  // --- "This looks like spam" ------------------------------------------------
  spamTitle: "Ceci ressemble à un pourriel",
  spamBody:
    "Nous n'avons pas envoyé de notification pour ce message. Rien n'est " +
    "masqué et vous pouvez répondre normalement.",
  notSpam: "Pas un pourriel",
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
    "Ce client est marqué comme désabonné.",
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
    "occupons. Vous recevrez un courriel dès le rétablissement. Les textos " +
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
  fileFallbackName: "Fichier",
  removeAria: "Retirer {name}",
  sendsAs: "Sera envoyé ainsi :",
  draftWithLou: "Rédiger avec Lou",
  finishWithLou: "Terminer avec Lou",
  addToMessageAria: "Ajouter au message",
  attachAFile: "Joindre un fichier",
  savedReply: "Réponse enregistrée",
  attachNoteFilesAria: "Joindre des fichiers à cette note",
  attachNoteTooltip: "Joignez jusqu'à {count} fichiers, 25 Mo chacun",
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
  noteNotSaved: "Non enregistrée",
  noteSaveAgain: "Enregistrer de nouveau",
  noteFilesGone: "Ajoutez de nouveau ses photos et fichiers.",
  unsavedNoteDeleted: "Note supprimée.",
  noteFilesGoneAfterSave:
    "Votre note est enregistrée, mais ses fichiers n'ont pas été " +
    "téléversés. Ajoutez-les de nouveau depuis le menu de la note.",
  noteFilesFailed: "Un fichier n'a pas été téléversé. Ouvrez sa note pour réessayer.",
  uploading: "Téléversement…",
  didntUpload: "Non téléversé",
  editNote: "Modifier la note",
  changeNoteFiles: "Ajouter ou retirer des fichiers",
  noteFilesTitle: "Fichiers de cette note",
  fileReadFailed: "Impossible de lire ce fichier. Joignez-le de nouveau.",
  sendFailedConnection:
    "L'envoi a échoué. Vérifiez votre connexion et réessayez.",
  scheduleFailed: "Impossible de programmer cet envoi. Réessayez.",
  scheduledGoesOut: "Part {when}",
  scheduledGoingOut: "Part maintenant",
  sendNow: "Envoyer maintenant",
  scheduledDontSend: "Ne pas envoyer",
  scheduledMarkTold: "Marquer comme prévenu",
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
  lousDrafts: "Les brouillons de Lou",
  suggestedRepliesAria: "Réponses suggérées",
  louDoesntKnowYou: "Lou ne sait pas encore ce que vous faites.",
  tellLouLink: "Dites-le-lui, et les brouillons deviendront précis",

  // --- Dictating a wrap-up --------------------------------------------------
  stopAndWriteDown: "Arrêter et transcrire",
  writingWrapUpDown: "Transcription de votre compte rendu",
  writingWrapUpDownEllipsis: "Transcription de votre compte rendu…",
  dictateWrapUp: "Dicter un compte rendu",
  dictateWrapUpTooltip:
    "Dites ce qui s'est passé après un appel. Votre voix, pas l'appel. Lou " +
    "transcrit vos mots pour que vous les vérifiiez.",
  recordingWrapUp: "Enregistrement de votre compte rendu",
  writingItDown: "Transcription…",
  yourVoiceAfterCall:
    "Votre voix, une fois l'appel terminé, jamais l'appel lui-même.",

  // --- Before / after on a photo note ---------------------------------------
  whatPhotosShowAria: "Ce que montrent ces photos",

  // --- Saved replies --------------------------------------------------------
  searchSavedReplies: "Rechercher dans les réponses enregistrées…",
  loadingSavedReplies: "Chargement des réponses enregistrées…",
  savedRepliesLoadFailed: "Impossible de charger les réponses enregistrées.",
  noSavedRepliesYet: "Aucune réponse enregistrée pour l'instant.",
  ownerCanAddTemplates:
    "Un propriétaire ou un administrateur peut en ajouter dans les paramètres.",
  createOneInSettings: "Créez-en une dans Paramètres › Réponses enregistrées et étiquettes",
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
  makeAnotherTask: "Créer une autre tâche",
  copyText: "Copier le texte",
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
  taskTitleFallback: "Faire un suivi",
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
  theirClock: "Envoyer plus tard, {source}",
  yourWorkspaceTime: "L'heure de votre espace de travail",
  pickATime: "Choisir une heure…",
  sendLaterYours: "{time} pour vous",
  sendLater: "Envoyer plus tard",
  hoursFromYou: "Leur heure est {delta}.",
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
  theirTimeSet: "Il est environ {time} là-bas.",
  theirTimeUnknown: "Il est environ {time} à votre entreprise. Nous ne connaissons pas son fuseau horaire.",
  setTheirTimezone: "Régler son fuseau horaire",
  sendAtTime: "Envoyer à {time}",
  quietHoursTail:
    "Vous pouvez l'envoyer quand même, ou choisir une heure le matin chez eux.",
  pickAnotherTime: "Choisir une autre heure",
  scheduleItAnyway: "Programmer quand même",

  // --- Snooze and follow-up -------------------------------------------------
  cancelTheReminder: "Annuler le rappel",
  pickADate: "Choisir une date…",
  laterDescription: "Elle quitte votre boîte jusque-là, ou jusqu'à la réponse du client.",
  returnDateAria: "Date et heure de retour",
  whyPlaceholder: "Pourquoi ? (facultatif)",
  remindMe: "Me rappeler",
  snoozeWhenAt: "à {time}",
  snoozeWhenTomorrow: "demain, {time}",
  snoozeWhenWeekday: "{weekday}, {time}",
  snoozeWhenDate: "le {date}",
  snoozeLeadBack: "Rappel {when}",
  snoozeLeadToast: "Je vous le rappellerai {when}",
  snoozedFallback: "Rappel prévu",

  // --- The thread header and its menus --------------------------------------
  backToInbox: "Retour à la boîte de réception",
  viewContactAria: "Ouvrir {name}, {phone}",
  addAName: "Ajouter un nom",
  numberCopied: "Numéro copié.",
  assignTo: "Assigner à",
  assignedTo: "Assignée à {name}",
  assignedToYou: "Assignée à vous",
  you: "vous",
  teammateLower: "un membre de l'équipe",
  assignFailed: "Impossible d'assigner.",
  conversationInfo: "Détails de la conversation",
  markUnread: "Marquer comme non lue",
  markedUnread: "Marquée comme non lue",
  markUnreadFailed: "Impossible de marquer ceci comme non lu.",
  spam: "Pourriel",
  statusUpdateFailed: "Impossible de mettre à jour le statut.",
  conversationClosed: "Conversation fermée",
  undoFailed: "Impossible d'annuler.",
  spamUpdateFailed: "Impossible de mettre à jour le pourriel.",
  markedAsSpam: "Marquée comme pourriel",
  markedAsNotSpam: "N'est plus marquée comme pourriel",
  reminderSetFailed: "Impossible de créer ce rappel.",
  muteMenu: "Mettre les notifications en sourdine",
  mute1h: "Pendant 1 heure",
  mute8h: "Pendant 8 heures",
  mute1w: "Pendant 1 semaine",
  muteForever: "Jusqu'à ce que je les réactive",
  unmute: "Réactiver les notifications",
  mutedUntil: "En sourdine jusqu'à {when}",
  mutedBadge: "En sourdine",
  following: "Conversation suivie",
  notUrgentToast: "Ce n'est plus urgent",
  mutedToast: "En sourdine. Les @mentions et les assignations vous parviennent toujours.",
  unmutedToast: "Notifications réactivées pour cette conversation",
  muteFailed: "Impossible de mettre cette conversation en sourdine.",
  unmuteFailed: "Impossible de réactiver les notifications de cette conversation.",
  follow: "Suivre la conversation",
  unfollow: "Ne plus suivre",
  followedToast: "Vous suivez cette conversation. Vous serez averti de chaque nouveau message.",
  unfollowedToast: "Vous ne suivez plus cette conversation",
  followFailed: "Impossible de modifier le suivi.",
  reminderCancelFailed: "Impossible d'annuler ce rappel.",
  reminderCancelled: "Rappel annulé",
  pinUpdateFailed: "Impossible de mettre à jour l'épinglage.",
  conversationPinned: "Conversation épinglée",
  conversationUnpinned: "Conversation désépinglée",
  carrierStopNote:
    "Ce client a texté STOP. Lui seul peut annuler cela, en textant START à " +
    "votre numéro.",
  markOptedInAgain: "Marquer comme réabonné",
  markedOptedInAgain: "Marqué comme réabonné.",
  optOutUpdateFailed: "Impossible de mettre à jour le désabonnement.",
  optOutContact: "Ne plus leur envoyer de textos",
  optOutTitle: "Arrêter les textos à ce numéro pour {name} ?",
  optOutDescription:
    "Les prochains textos à ce numéro seront bloqués. Le désabonnement sera inscrit dans la conversation.",
  optingOut: "Désabonnement…",
  optOut: "Arrêter les textos",
  contactOptedOut: "Numéro désabonné.",
  optOutFailed: "Impossible de désabonner ce numéro.",

  // --- The thread screen ----------------------------------------------------
  conversationNotFound: "Cette conversation n'existe pas ou a été supprimée.",
  conversationInfoForAria: "Détails de la conversation avec {name}",
  resizePanelAria: "Redimensionner le panneau du client",
  panelWidthAria: "{pixels} pixels",

  // --- What was said, and the work behind it (D245) -------------------------
  noteForTheCrew: "Note pour l'équipe",
  noteToYourself: "Note pour vous",
  notePlaceholder: "Note",
  noteHeading: "Note, visible par votre équipe seulement",
  noteHeadingAlone: "Note, le client ne la voit pas",
  backToTexting: "Revenir au texto",
  noteFrom: "Note de {name}",
  noteOwn: "Note",
  sentTheirTime: "{time} chez le client",
  alsoSentTo: "Aussi envoyé à {names}",
  onlyCustomerGetsReply: "Votre réponse va seulement à {name}.",
  othersFolded: "{count} autres",
  openTask: "Ouvrir la tâche",
  leadPaid: "{amount} payés",
  leadDisputed: "{amount} contestés",
  leadSaidYes: "A dit oui à {amount}",
  leadToBill: "Terminé, {amount} à facturer",
  leadSaidNo: "A dit non à {amount}",
  leadWithdrawn: "Soumission de {amount}, retirée",
  leadExpired: "Soumission de {amount}, expirée",
  leadNotSent: "Soumission de {amount}, pas\u00A0envoyée",
  leadQuoteFailed: "Soumission de {amount}, non\u00A0livrée",
  leadRequestFailed: "Demande de {amount}, non\u00A0livrée",
  leadNoAnswer: "Soumission de {amount}, sans réponse",
  leadQuoteReminderFailed: "Soumission de {amount}, rappel non\u00A0livré",
  leadOwedReminderFailed: "{amount} dus, rappel non\u00A0livré",
  leadOwedDay: "{amount} dus depuis 1 jour",
  leadOwedDays: "{amount} dus depuis {days} jours",
  leadAndMore: "{what}, et {count} de plus",
  leadOnTheWay: "{name} arrive vers\u00A0{time}",
  leadYouOnTheWay: "Vous arrivez vers\u00A0{time}",
  leadWasBooked: "Était prévu {when}",
  leadWasDue: "Était à faire {when}",
  openWorkAria: "{line}. Ouvrir l'argent, les tâches et les notes",
  workMoney: "Argent",
  workTasks: "Tâches",
  workNotes: "Notes",
  showDone: "Afficher les terminées ({count})",
  hideDone: "Masquer les terminées",
  addMoneyAria: "Envoyer une soumission ou demander un paiement",
  photosAndFiles: "Photos et fichiers",
  whatHappened: "Ce qui s'est passé",
  nothingHappened: "Rien pour l'instant.",
  customerDetails: "Détails du client",
  inTheirDetails: "Dans les détails du client",
  hidePinned: "Montrer seulement le dernier message épinglé",

  // --- The empty conversation -----------------------------------------------
  emptyAll: "Aucun message pour l'instant. Dites bonjour ci-dessous.",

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
  // #607 A3. « repris » is the verb the push already uses for a
  // chargeback, and « remboursé » the one `payments.refundedPart` uses — the
  // French timeline speaks the French strip's vocabulary, not a translation of
  // the English one.
  sysPaymentRequested: "{by} a demandé {amount}",
  sysPaymentRequestedGeneric: "{by} a demandé un paiement",
  sysPaymentPaid: "Le client a payé {amount}",
  sysPaymentPaidGeneric: "Le client a payé",
  sysPaymentByHand: "{by} a noté un paiement de {amount}, {how}",
  sysPaymentOwed: "{by} a noté que {amount} reste à payer",
  sysPaymentReopened: "{by} a indiqué que {amount} sont toujours dus",
  sysPaymentCancelled: "{by} a annulé la demande de {amount}",
  sysPaymentCancelledGeneric: "{by} a annulé la demande",
  sysPaymentRefunded: "{amount} lui a été remboursé",
  sysPaymentRefundedGeneric: "L'argent lui a été remboursé",
  sysPaymentDisputed: "Sa banque a repris {amount}",
  sysPaymentDisputedGeneric: "Sa banque a repris ce paiement",
  sysPaymentDisputeWon: "Sa banque a décidé que vous gardez {amount}",
  sysPaymentDisputeLost: "Sa banque a décidé de lui rendre {amount}",
  sysPaymentDisputeWonGeneric: "Sa banque a décidé que vous gardez le paiement",
  sysPaymentDisputeLostGeneric: "Sa banque a décidé de lui rendre le paiement",
  sysPaymentWithDescription: "{line}, {description}",
  sysQuoteSent: "{by} a envoyé une soumission",
  sysQuoteAccepted: "Le client a dit oui à la soumission",
  sysQuoteAcceptedBy: "{by} a noté que le client a dit oui",
  sysQuoteDeclined: "Le client a dit non à la soumission",
  sysQuoteDeclinedBy: "{by} a noté que le client a dit non",
  sysQuoteWithdrawn: "{by} a retiré la soumission",
  sysQuoteReopened: "{by} a rouvert la soumission",
  sysQuoteDetail: "{line} : {amount}, {description}",
  sysMediaDownloadFailed: "Impossible de télécharger une pièce jointe. Demandez à la personne de la renvoyer.",
  sysMediaTooLarge:
    "Un fichier envoyé par ce client était trop gros pour être conservé. " +
    "Demandez-lui d'en envoyer un plus petit",
  sysMediaEmpty:
    "Un fichier envoyé par ce client est arrivé vide. Demandez-lui de " +
    "l'envoyer de nouveau",
  sysMediaTypeMismatch:
    "Un fichier envoyé par ce client n'était pas du type qu'il annonçait, " +
    "alors il n'a pas été conservé",
  sysMediaUnsafe:
    "Un fichier envoyé par ce client contenait quelque chose de dangereux, " +
    "alors il n'a pas été conservé. Demandez-lui une photo ou un PDF ordinaire",
  sysMediaUnreadable:
    "Un fichier envoyé par ce client n'a pas pu être vérifié, alors il n'a " +
    "pas été conservé. Demandez-lui de l'envoyer de nouveau",
  sysMediaTooManyKept:
    "Ce message contenait plus de fichiers que nous pouvons conserver. Les " +
    "{kept} premiers ont été gardés",
  sysMediaTooMany:
    "Ce message contenait plus de fichiers que nous pouvons conserver",
  sysMediaUnsupported:
    "Un fichier envoyé par ce client ne peut pas être affiché ici. " +
    "Demandez-lui d'envoyer une photo ou un PDF",
  sysMissedCallTextBack:
    "Ce client a appelé et personne n'a répondu, alors nous lui avons texté " +
    "en retour",
  sysCalledNoAnswer: "Appel effectué, sans réponse",
  sysYouCalled: "Vous avez appelé",
  sysTransferredBy: "{from} a transféré l'appel à {to}",
  sysTransferredTo: "Appel transféré à {to}",
  sysTransferred: "Appel transféré",
  sysLeftVoicemail: "Message vocal laissé",
  sysWentToVoicemail: "L'appel s'est rendu à la messagerie vocale",
  sysMissedCall: "Appel manqué",
  sysAnsweredBy: "Appel répondu par {name}",
  sysAnswered: "Appel répondu",
  sysWithDuration: "{line}, {duration}",

  // --- Dictating a wrap-up: why the mic did not open -------------------------
  micNotFound:
    "Aucun microphone détecté. Branchez-en un ou activez-le, puis réessayez, " +
    "ou tapez la note.",
  micBlocked:
    "L'accès au microphone est bloqué. Autorisez-le pour ce site depuis la " +
    "barre d'adresse de votre navigateur, puis réessayez, ou tapez la note.",
  micBusy:
    "Votre microphone est occupé par une autre application. Fermez-la et " +
    "réessayez, ou tapez la note.",
  micUnreachable:
    "Impossible d'accéder à votre microphone. Vérifiez l'autorisation du " +
    "micro dans votre navigateur, ou tapez la note.",
  micNoRecorder:
    "Ce navigateur ne peut pas enregistrer d'audio. Essayez une version " +
    "récente de Chrome, Edge, Firefox ou Safari, ou tapez la note.",
  micStartFailed:
    "Ce navigateur n'a pas pu démarrer l'enregistrement. Tapez la note à la " +
    "place. Elle s'enregistre de la même façon.",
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
    "Les résumés sont désactivés pour cet espace de travail. Paramètres, " +
    "Lou permet de les réactiver.",
  catchUpSpam:
    "Cette conversation est marquée comme pourriel, alors Lou la saute. " +
    "Retirez la marque pour obtenir un résumé.",
  catchUpTooShort:
    "Il n'y a pas encore assez de contenu à résumer. La conversation se lit " +
    "plus vite.",
  catchUpRateLimited:
    "Cela fait beaucoup de résumés d'un coup. Réessayez dans un moment.",
  catchUpOverCap:
    "Les résumés de ce mois-ci sont épuisés. Ils reprennent le mois " +
    "prochain. La conversation est toujours là.",
  catchUpUnusable:
    "Lou n'a pas pu montrer les messages derrière ce qu'il a lu, alors il n'y " +
    "a rien à afficher. La conversation demeure la référence.",
  catchUpNone: "Aucun résumé cette fois-ci. Réessayez.",
  catchUpOffline:
    "La demande n'a pas abouti. Vérifiez votre connexion et réessayez. La " +
    "conversation est toujours là.",
  catchUpForbidden:
    "Les résumés ne font pas partie de ce que votre rôle permet ici. Un " +
    "propriétaire peut changer cela, et la conversation est toujours là à lire.",
  catchUpGone:
    "Lou ne peut plus ouvrir cette conversation. Rechargez la boîte de " +
    "réception pour voir ce qui reste.",
  catchUpPaused:
    "Les résumés sont en pause pour un moment. Réessayez sous peu.",
  catchUpFailed:
    "Lou n'a pas pu faire cela pour l'instant. La conversation est toujours là.",

  draftsDisabled:
    "La rédaction est désactivée pour cet espace de travail. Paramètres, IA " +
    "permet de la réactiver.",
  draftsSpam:
    "Cette conversation est marquée comme pourriel, alors Lou la saute. " +
    "Retirez la marque pour rédiger une réponse.",
  draftsNothingToReply:
    "Rien à quoi répondre pour l'instant. Écrivez quelques mots et réessayez.",
  draftsOverCap:
    "La rédaction de ce mois-ci est épuisée. Elle reprend le mois prochain.",
  draftsRateLimited:
    "Cela fait beaucoup de brouillons d'un coup. Réessayez dans un moment.",
  draftsUnusable:
    "Rien de valable à envoyer n'est revenu. Réessayez, ou ajoutez d'abord " +
    "quelques mots.",
  draftsNone: "Aucun brouillon cette fois-ci. Réessayez.",

  wrapUpTooLong:
    "Cet enregistrement était trop long à transcrire. Gardez un compte rendu " +
    "de moins de {minutes} minutes, ou tapez-le.",
  wrapUpDisabled:
    "La dictée est désactivée pour cet espace de travail. Tapez la note, ou " +
    "réactivez-la dans Paramètres, Lou.",
  wrapUpOverCap:
    "La dictée de ce mois-ci est épuisée. Elle reprend le mois prochain. " +
    "Tapez la note pour l'instant.",
  wrapUpUnreachable:
    "Impossible de joindre Lou pour l'instant. Réessayez, ou tapez la note.",
  wrapUpUnusable:
    "Rien de lisible n'est revenu. Répétez-le, plus près du micro, ou tapez-le.",
  wrapUpFailed:
    "Cela n'est pas revenu sous forme de mots. Tapez la note à la place.",

  // --- Sending, and what a file is allowed to be ----------------------------
  retrySendFailed: "Impossible de renvoyer ce message. Réessayez.",
  scheduledCancelled: "Ce texto ne partira pas.",
  scheduledFallback: "Programmé",
  stagedFileFallbackName: "Fichier",
  stagedFileMarkUpAria: "Annoter {name}",
  stagedFileRemoveAria: "Retirer {name}",
  attachmentTooMany: "Vous pouvez joindre jusqu'à {count} fichiers ici.",
  attachmentEmpty: "Ce fichier est vide.",
  attachmentTooBig: "Ce fichier dépasse {megabytes} Mo. Essayez-en un plus petit.",
  attachmentVideoTooBig: "Cette vidéo est trop longue. Tenez-vous à environ 10 secondes.",
  attachmentTypeBlocked:
    "Ce type de fichier n'est pas autorisé. Photos, vidéos, PDF et documents seulement.",
};

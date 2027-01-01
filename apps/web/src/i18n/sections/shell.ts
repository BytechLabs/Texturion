/**
 * #228 — the words the app shell and calling says, in both languages.
 *
 * One file per surface so the extraction can run in parallel without every
 * change colliding in one catalogue, and so a translator working through a
 * screen sees its strings adjacent rather than sorted by concept.
 *
 * `fr` is typed as `en`'s exact shape: a key added to one and forgotten in the
 * other fails `tsc`. That is the whole reason this is TypeScript rather than
 * the JSON a library would want — a missing key in a JSON message file is a
 * runtime fallback nobody sees until a French reader does.
 */
import type { Translated } from "../translated";

export const shellEn = {
  /* #228 — the Wi-Fi-only photo setting and the tap-to-load hint. */
  meteredHint: "You're on mobile data. Tap to load the full-size photo.",
  wifiOnlyLabel: "Full-size photos on Wi-Fi only",
  wifiOnlyDescription: "Everything else still loads. On mobile data, tap a photo to see it full size.",
  /*
   * #265 — handing the phone to somebody else. Both phones have said these since #228 reached them; the web imported the shared constants and rendered whatever English came back. The unsent-message warning's singular and plural are separate keys: French agrees the noun and its verb with the count.
   */
  handOverAction: "Hand this phone to someone else",
  handOverBody: "You'll be signed out and everything from this workspace comes off this phone: the conversations, your customers' details, and the unread counts. The next person signs in as themselves.",
  handOverCancel: "Stay signed in",
  handOverConfirm: "Sign out and clear",
  handOverTitle: "Hand this phone over?",
  handOverUnsentMany: "{count} messages haven't sent yet and will be discarded. If they matter, stay signed in until you have signal.",
  handOverUnsentOne: "One message hasn't sent yet and will be discarded. If it matters, stay signed in until you have signal.",


  // ── The frame ────────────────────────────────────────────────────────────
  skipToContent: "Skip to content",
  recentNotifications: "Recent notifications",
  resultShown: "1 result shown for “{query}”",
  resultsShown: "{count} results shown for “{query}”",
  offline:
    "You’re offline. What’s already open stays readable, and Loonext will " +
    "catch up on its own once you’re back.",
  sessionExpired: "Your session has expired. Sign in again to continue.",
  goToSignIn: "Go to sign in",
  newConversation: "New text",

  // ── The account, the workspace ───────────────────────────────────────────
  you: "You",
  signOut: "Sign out",
  signingOut: "Signing out…",
  signOutFailed: "Couldn't sign out. Check your connection and try again.",
  workspaces: "Workspaces",
  switchWorkspace: "Switch workspace",
  workspaceClosed: "Closed",
  workspaceNamed: "Workspace: {name}",
  accountAndSettings: "Account and settings",
  // The phone's account tab reads "You" on screen, so its name starts there.
  youAccount: "You, account and settings",
  youAccountUnread: "You, account and settings, {count} unread notifications",
  accountSheetDescription:
    "Workspace, business numbers, notifications, theme, and sign out.",
  businessNumbers: "Business numbers",
  notifications: "Notifications",
  unreadCount: "{count} unread",

  theme: "Theme",
  themeSystem: "System",
  themeLight: "Light",
  themeDark: "Dark",

  /** Role names as a person would read them (sidebar footer tile). */
  roleOwner: "Owner",
  roleAdmin: "Admin",
  roleMember: "Member",
  roleReadOnly: "View only",
  roleBookkeeper: "Bookkeeper",

  // ── Navigation ───────────────────────────────────────────────────────────
  navForYou: "For you",
  /**
   * The bottom tab bar's own spelling of the same destination. Kept as a second
   * key rather than normalised, because #228 is an extraction: changing the
   * capital Y would be a copy change wearing a translation's clothes.
   */
  navForYouTitleCase: "For You",
  navInbox: "Inbox",
  navInboxTab: "Inbox",
  navLou: "Lou",
  navMore: "More",
  navPlanner: "Planner",
  phoneLine: "Phone line",
  switchNumber: "Switch number",
  sourceLine: "Source line",
  phoneLineNamed: "Phone line, {name}",
  louDescription: "Lou writes drafts and notes for your crew. It never texts a customer by itself.",
  louLimitReached: "This month’s limit is used up. It starts again on the 1st.",
  louNearLimit: "{used} of {cap} used this month.",
  louSettings: "Lou settings",
  louAskField: "Ask about a customer or a task",
  louAskFieldActs: "Ask, or say what to change",
  louAskSend: "Ask Lou",
  louStartToday: "What is due today?",
  louStartWaiting: "Which customers are waiting for a reply from us?",
  louStartUnpaid: "Which payment requests are still unpaid?",
  louStartAssign: "Give me the tasks due today that nobody has.",
  louLooking: "Looking through your records",
  louClear: "Clear",
  louBusy: "Lou is busy right now. Try again in a moment.",
  louTooMuch: "That was too much for one question. Ask for less at once.",
  louUnclear: "Lou couldn’t find a clear answer. Try asking another way.",
  louNotAllowed: "You don’t have access to Lou here.",
  louNotSetUp: "Lou isn’t set up yet.",
  louDayLimit: "Today’s limit is used up. It starts again tomorrow.",
  louFailed: "Lou couldn’t answer that.",
  louDraftCopy: "Copy draft",
  louDraftCopied: "Draft copied.",
  louProposes: "What Lou proposes",
  louConfirm: "Confirm",
  louConfirmChanges: "Confirm {count} changes",
  louDismiss: "Dismiss",
  louWas: "Was",
  louDone: "Done",
  louDoneForGood: "Can’t be undone",
  louUndoChange: "Undo the change",
  louChanges: "{count} changes",
  louPressing: "Working on it",
  louUndoChanges: "Undo {count} changes",
  louUndone: "Undone",
  louSkipped: "Not tried, because the change before it stopped.",
  louDismissed: "Dismissed",
  louGone: "This was no longer waiting. It may already be done, so check before you ask again.",
  louCantTell: "We can’t tell whether this went through. Check before you ask again.",
  louNoAnswer: "No answer came back, so we can’t tell whether this went through. Press again to find out. It won’t be done twice.",
  louNeedsProof: "This one needs a code to make sure it’s you. Make the change in the app itself.",
  louRefused: "Loonext didn’t allow this one, so it stays as it was.",
  louTextNotSent: "The text didn’t go.",
  louChanged: "It changed after Lou proposed this. Ask Lou again.",
  louNotAllowedChange: "You’re not allowed to do this.",
  louLost: "Lou proposed a change that couldn’t be shown, so nothing is waiting. Ask again.",
  louPressUnreachable: "Couldn’t reach Loonext. Try again.",
  louNotAsShown: "Some of these are no longer waiting. Check what’s left.",
  louUndoRefused: "Loonext couldn’t put it back.",
  louUndoChanged: "It was changed again since, so it stays as it is.",
  louUndoCantTell: "We can’t tell whether it was put back. Check before you try again.",
  louBusinessLabel: "What your business does",
  louBusinessHow: "Lou uses this in replies.",
  louBusinessPlaceholder: "For example: We paint houses in Calgary.",
  louOwnersOnly: "Only owners and admins can change these.",
  louReplyName: "Draft a reply",
  louReplyHow: "Press “{button}” in a conversation.",
  louCatchUpName: "Catch up on a long conversation",
  louCatchUpHow: "Press “{button}” in the conversation.",
  louTaskName: "Fill in a task",
  louTaskHow: "Finds the address and due date in a text.",
  louTranscriptName: "Write out a voicemail",
  louTranscriptHow: "Read it beside the recording, in Calls.",
  louIntakeName: "Pick out what a caller needs",
  louIntakeHow: "The request and address, in Calls.",
  louWrapupName: "Write down your call notes",
  louWrapupHow: "Say them after a call. Only you are recorded.",
  plannerSchedule: "Schedule",
  plannerWorkload: "Workload",
  plannerRoutes: "Routes",
  documentTitle: "{name} · Loonext",
  navCalls: "Calls",
  navTasks: "Tasks",
  navContacts: "Contacts",
  navScheduled: "Scheduled",
  navSettings: "Settings",
  navBilling: "Billing",
  navCount: "{label}, {count}",
  primaryNav: "Primary",

  search: "Search",
  searchShortcut: "Search (⌘K)",
  collapseSidebar: "Collapse sidebar",
  expandSidebar: "Expand sidebar",

  // ── The business number strip ────────────────────────────────────────────
  numberCopied: "Number copied.",
  copyBlocked: "Couldn't copy. Your browser blocked clipboard access.",
  copyNumber: "Copy {number}",
  numberSetupFailed: "Couldn't set up. Choose a number",
  numberSettingUp: "Setting up your number…",

  // ── The workspace status strip (SPEC §4.4, DESIGN.md G7) ─────────────────
  //
  // `components/registration/copy.ts` holds these as data rather than as JSX,
  // because the ambient strip, the /onboarding/setting-up checklist, the plan
  // step and the empty inbox all say them — and a workspace that is not ready
  // yet must not be described three different ways depending on which screen
  // somebody happens to be looking at.
  //
  // The timing promises are the load-bearing part. "usually under a minute"
  // belongs to a provisioned number and NEVER to a carrier review, which takes
  // days; keep the two apart in French as well.
  regNumberProvisioning: "Setting up your business number, usually under a minute.",
  regNumberDelayed:
    "We're still setting up your number. This is taking a little longer than usual.",
  regNumberActionNeededAreaCode:
    "We couldn't get a number in area code {areaCode}. Choose another to finish setup.",
  regNumberActionNeeded:
    "We couldn't finish setting up your number. Choose a number to finish setup.",
  regHostedReview:
    "Adding texting to your existing number. Carrier review usually takes a few business days. Calls keep working the whole time.",
  regPending:
    "US texting activates once carriers approve you, usually in 3 to 7 business days. Calling, receiving texts, and texting Canadian numbers already work.",
  regBusinessDetailsNeeded: "Enter your business details for US texting",
  regTextingDetailsNeeded: "Finish your US texting setup",
  regFinishRegistration: "Continue setup",
  needsYouRegistrationRejected: "Your US texting needs a fix",
  needsYouRegistrationSuspended: "Your US texts are stopped",
  needsYouRegistrationCode: "Your US texting is waiting for a code",
  needsYouTransferRejected: "{number} can't move yet",
  needsYouTransferDocuments: "{number} needs two documents",
  needsYouTextingFailed: "{number} can't text yet",
  needsYouChooseNumber: "Your number isn't set up yet",
  needsYouFix: "Fix it",
  needsYouEnterCode: "Enter code",
  needsYouAddDocuments: "Add them",
  needsYouSeeMore: "See more",
  regOtpPending:
    "One step left: enter the verification code we sent to {phone} to finish US registration.",
  regApproved: "US texting is live.",
  regApprovedToast: "You're live. US texting is on.",
  regSetupUnfinishedMember:
    "Your workspace setup isn't finished yet. Ask your account owner to complete it.",
  regSubscriptionCanceled:
    "Your subscription is canceled. Outbound texting is off. Resubscribe to turn it back on.",
  needsYouPaymentFailed: "Payment failed, texts are paused",
  /* The two later tiers of `provisioningWaitCopy`: the under-a-minute promise
     de-escalating as the clock runs, so a slow setup is never a frozen lie. */
  regWaitLonger:
    "Your number is taking a little longer than usual. We're still on it. You don't have to wait here.",
  regWaitStill:
    "Still setting up your number. This is taking a little longer than usual. Hang tight.",
  /* The honest timeline shown before payment (SPEC §4.1 step 4). */
  /* The strip's own action links. */
  needsYouUpdateCard: "Update card",
  regBannerChooseNumber: "Choose a number",
  regBannerDetails: "Details",

  // ── The two-factor wall ──────────────────────────────────────────────────
  mfaRequiredTitle: "This workspace needs two-factor authentication",
  mfaSetupDeadline: "Set up two-factor authentication by {when} to keep access to this workspace.",
  mfaSetupAction: "Set up two-factor",
  mfaRequiredBody:
    "The owner turned it on, and the grace period has ended. Set it up once " +
    "and you're back in.",
  mfaDone: "I set it up on another device",

  // ── The update notice, and the floor ─────────────────────────────────────
  updateReadyTitle: "A newer version of Loonext is ready",
  updateReadyBody: "Reload to pick up the latest fixes.",
  updateReload: "Reload now",
  updateDismiss: "Dismiss update notice",
  updateBlockTitle: "Loonext needs an update",
  updateBlockBody:
    "This version can no longer connect safely. Reload to get the current one.",
  updateBlockAction: "Reload Loonext",
  updateVersion: "You are on {version}",
  updateUnknownVersion: "an unknown version",
  updateMinimum: ", {version} or newer is required",

  // ── The command palette ──────────────────────────────────────────────────
  paletteTitle: "Command palette",
  paletteDescription:
    "Jump to a conversation, contact, task, file, saved reply, or page, or act " +
    "on the open conversation",
  paletteSearchPlaceholder: "Search everything",
  noMatches: "No matches.",
  searching: "Searching…",
  searchFailed: "Couldn't search. Check your connection and try again.",
  thisConversation: "this conversation",
  conversationActionsContext: "{name}, actions apply to this conversation",
  actionsOnConversation: "Actions on this conversation",
  markDone: "Mark done",
  conversationClosed: "Conversation closed",
  updateFailed: "Couldn't update.",
  unassign: "Unassign",
  unassigned: "Unassigned",
  assignTo: "Assign to {name}",
  assignedTo: "Assigned to {name}",
  teammate: "Teammate",
  /** The same fallback mid-sentence, where the English does not capitalise. */
  teammateInline: "teammate",
  changeStatus: "Change status",
  statusNew: "New",
  statusOpen: "Open",
  statusWaiting: "Waiting on them",
  statusClosed: "Closed",
  markedStatus: "Marked {status}",
  groupConversations: "Texts",
  searchSeeAll: "See all in Inbox",
  groupAttachments: "Attachments",
  groupVoicemails: "Voicemails",
  groupTemplates: "Saved replies",
  groupActions: "Actions",
  groupGoTo: "Go to",
  chipNote: "Note",
  chipTask: "Task",
  chipDone: "Done",

  // ── Calling: shared words ────────────────────────────────────────────────
  loading: "Loading…",
  voicemail: "Voicemail",

  // ── Can this browser ring? ───────────────────────────────────────────────
  phoneReady: "Ready",
  phoneCantRing: "Can't ring",
  phoneConnecting: "Connecting…",
  phoneReadyTitle: "Your browser will ring for incoming calls",
  phoneFailedTitle:
    "This browser won't ring for incoming calls. It keeps trying, and " +
    "reloading the page retries now.",
  phoneConnectingTitle:
    "Connecting your phone. Incoming calls won't ring until this is ready",

  // ── The call bar ─────────────────────────────────────────────────────────
  transferTo: "Transfer to",
  noTransferTargets: "No teammates can take this call right now.",
  transferAlertsAvailable: "Push alerts set up",
  transferNoAlerts: "No push alerts",
  transfer: "Transfer",
  transferToTeammate: "Transfer to {name}",
  talkFirst: "Talk first",
  talkFirstWith: "Talk first with {name}",
  consultingWith: "Consult with {name}",
  backToCaller: "Back to caller",
  handOver: "Hand over",
  consultUnavailable: "Couldn't start the consult.",
  transferring: "Transferring to {name}…",
  transferFailed: "Couldn't transfer. Try again.",
  onACall: "On a call",
  onACallEllipsis: "On a call…",
  incomingCallFrom: "Incoming call from",
  callConnected: "Connected with {name}",
  leavingEndsCall: "You are on a call with {name}. Leaving ends it.",
  declineOrHangUp: "Decline or hang up",
  muteOrUnmute: "Mute or unmute",
  answer: "Answer",
  decline: "Decline",
  answerFailed: "Couldn't answer the call.",
  callOnHold: "{name}, on hold",
  onHold: "On hold",
  hold: "Hold",
  resume: "Resume",
  callFinished: "Call ended",
  resumeCall: "Resume call with {name}",
  hangUpHeldCall: "Hang up held call",
  callEnded: "{name}, ended",
  dismiss: "Dismiss",
  keypad: "Keypad",
  closeKeypad: "Close keypad",
  calling: "Calling…",
  openConversationForNotes: "Open the conversation to take notes",
  findingConversation: "Finding this call's conversation…",
  noConversationForCallAria:
    "This call has no conversation to take notes in",
  noConversationForCall: "No conversation for this call",
  transferThisCall: "Transfer this call",
  connectingCallToServer: "Connecting this call to the server…",
  putOnHold: "Put on hold",
  mute: "Mute",
  unmute: "Unmute",
  hangUp: "Hang up",

  // ── Starting a call ──────────────────────────────────────────────────────
  callingUnavailable:
    "Calling isn't available right now. Try reloading the app.",
  callStartFailedRetry: "Couldn't start the call. Try again.",
  callStartFailed: "Couldn't start the call.",
  callContact: "Call {name} from your business number",
  dial: "Dial",
  emergencyCallsUnavailable: "Loonext can't place emergency calls. Use your phone to dial {code}.",
  usePhoneForServiceCode: "Use your phone to dial {code}.",
  dialANumber: "Dial a number",
  enterANumber: "Enter a number",
  matchingContacts: "Matching contacts",
  callFrom: "Call from",
  fromNumber: "From {number}",
  call: "Call",
  textAction: "Text",
  deleteLastDigit: "Delete last digit",
  openContact: "Open contact",
  addContact: "Add contact",

  // ── The call log ─────────────────────────────────────────────────────────
  filterAll: "All",
  filterMissed: "Missed",
  filterVoicemail: "Voicemail",
  filterCalls: "Filter calls",
  textBackOfferBody: "When nobody answers, the caller gets this text.",
  textBackOn: "Missed calls get a text now",
  recentCalls: "Recent calls",
  callsLoadFailed: "Couldn't load your calls.",
  checkConnection: "Check your connection and try again.",
  emptyMissed: "No missed calls. Nice.",
  emptyVoicemail: "No voicemails.",
  emptyCalls: "Calls to your business number will show up here.",
  emptyCallsDescription:
    "Calls ring right here in the app; unanswered ones go to your voicemail " +
    "and land in this log. Your greeting, call screening, and the missed-call " +
    "text-back live in Settings › Calling.",
  setUpCalls: "Set up calls",
  loadMore: "Load more",

  // ── Who is holding the line ──────────────────────────────────────────────
  ringing: "Ringing…",
  goingToVoicemail: "Going to voicemail",
  outgoingCall: "Outgoing call",
  withMember: "With {name}",
  aTeammate: "a teammate",
  onLine: "on {number}",
  ongoing: "Ongoing",
  ongoingCalls: "Ongoing calls",

  // ── One call, in a row and on its own page ───────────────────────────────
  unknownCaller: "Unknown caller",
  notLinkedToConversation: "Not linked to a conversation",
  callFromAria: "Call from {name}, {outcome}",
  loadingCall: "Loading call",
  allCalls: "All calls",
  callerVerified: "Caller verified",
  callerVerifiedPartly: "Partly ({attestation})",
  /** #734: what a call row offers, each its own control. */
  /** #735: the Trash in the main navigation, and the words that find it. */
  navTrash: "Trash",
  navTrashKeywords: "bin deleted restore recycle",
  callActionCallBack: "Call back",
  callActionContact: "Contact",
  callActionAddContact: "Add contact",
  callActionTask: "Make a task",
  callActionDetails: "Details",
  /** #734: the row's one inline action, naming who it is for. */
  callActionCallBackFor: "Call back {name}",

  outcomeInProgress: "In progress",
  /** The four honest not-transcribed states. */
  transcriptRecordingLost:
    "They started leaving a voicemail, but the recording didn't save.",
  transcriptNoWords:
    "We couldn't make out any words in this one. The recording still plays.",
  transcriptNotYet:
    "This voicemail hasn't been written down yet. Playing it will do that.",

  // ── The recording, and its words ─────────────────────────────────────────
  voicemailRecording: "Voicemail recording",
  voicemailLoadFailed: "Couldn't load. Retry",
  playVoicemail: "Play voicemail",
  playVoicemailWithLength: "Play ({duration})",
  spamLikely: "Spam likely",
  copyTranscript: "Copy transcript",
  transcriptCopied: "Transcript copied.",

  // ── The softphone itself ─────────────────────────────────────────────────
  micNoBrowserSupport:
    "This browser can't access a microphone. Try a recent Chrome, Edge, or " +
    "Safari.",
  micNotFound:
    "No microphone found. Connect or enable a mic, then try the call again.",
  micBlocked:
    "Microphone access is blocked. Click the 🎤 or 🔒 icon in your browser's " +
    "address bar, choose Allow, then try the call again.",
  micFailed:
    "Couldn't access your microphone. Check your browser's mic permission and " +
    "try again.",
  incomingCall: "Incoming call",
  registrationFailed: "Your browser can't receive calls right now.",
  callingTemporarilyUnavailable: "Calling is temporarily unavailable.",
  tooManyCalls: "You're already on two calls. Hang up one first.",
  callStartFailedPleaseRetry: "Couldn't start the call. Please try again.",
  lineUnreachable: "Couldn't reach that number. Please try again.",
} as const;

/**
 * Quebec French, vouvoiement throughout — the product speaks to the crew the
 * way a business speaks to a professional. Accents spelled normally: the GSM-7
 * restriction in `packages/shared/src/locale.ts` governs SMS bodies, which are
 * billed by the segment, and nothing on a web page is.
 *
 * Product names (Loonext, Telnyx, Stripe) and the ⌘K accelerator are left
 * alone, as are the browser's own button names quoted inside `micBlocked` —
 * "Allow" is what the reader will actually see in an English-locale Chrome, so
 * the French sentence names it as a quoted foreign word rather than
 * translating a label the browser will not use.
 */
export const shellFr: Translated<typeof shellEn> = {
  meteredHint: "Vous êtes sur les données mobiles. Touchez pour charger la photo en pleine résolution.",
  wifiOnlyLabel: "Photos en pleine résolution sur Wi-Fi seulement",
  wifiOnlyDescription: "Tout le reste se charge. Sur les données mobiles, touchez une photo pour la voir en pleine résolution.",
  handOverAction: "Confier ce téléphone à quelqu'un d'autre",
  handOverBody: "Vous serez déconnecté et tout ce qui vient de cet espace de travail quittera ce téléphone : les conversations, les coordonnées de vos clients et les compteurs de messages non lus. La prochaine personne se connectera en son propre nom.",
  handOverCancel: "Rester connecté",
  handOverConfirm: "Se déconnecter et tout effacer",
  handOverTitle: "Confier ce téléphone ?",
  handOverUnsentMany: "{count} messages ne sont pas encore envoyés et seront supprimés. Si c'est important, restez connecté jusqu'à ce que vous ayez du signal.",
  handOverUnsentOne: "Un message n'est pas encore envoyé et sera supprimé. Si c'est important, restez connecté jusqu'à ce que vous ayez du signal.",


  skipToContent: "Aller au contenu",
  recentNotifications: "Notifications récentes",
  resultShown: "1 résultat affiché pour « {query} »",
  resultsShown: "{count} résultats affichés pour « {query} »",
  offline:
    "Vous êtes hors ligne. Ce qui est déjà ouvert reste lisible, et Loonext " +
    "se remettra à jour tout seul dès votre retour.",
  sessionExpired: "Votre session a expiré. Reconnectez-vous pour continuer.",
  goToSignIn: "Aller à la connexion",
  newConversation: "Nouveau texto",

  you: "Vous",
  signOut: "Se déconnecter",
  signingOut: "Déconnexion…",
  signOutFailed:
    "Impossible de vous déconnecter. Vérifiez votre connexion et réessayez.",
  workspaces: "Espaces de travail",
  switchWorkspace: "Changer d'espace de travail",
  workspaceClosed: "Fermé",
  workspaceNamed: "Espace de travail : {name}",
  accountAndSettings: "Compte et paramètres",
  youAccount: "Vous, compte et paramètres",
  youAccountUnread: "Vous, compte et paramètres, {count} notifications non lues",
  accountSheetDescription:
    "Espace de travail, numéros d'entreprise, notifications, thème et " +
    "déconnexion.",
  businessNumbers: "Numéros d'entreprise",
  notifications: "Notifications",
  unreadCount: "{count} non lues",

  theme: "Thème",
  themeSystem: "Système",
  themeLight: "Clair",
  themeDark: "Sombre",

  roleOwner: "Propriétaire",
  roleAdmin: "Administrateur",
  roleMember: "Membre",
  roleReadOnly: "Consultation seulement",
  roleBookkeeper: "Comptable",

  navForYou: "Pour vous",
  navForYouTitleCase: "Pour vous",
  navInbox: "Boîte de réception",
  navInboxTab: "Réception",
  navLou: "Lou",
  navMore: "Plus",
  navPlanner: "Planificateur",
  phoneLine: "Ligne téléphonique",
  switchNumber: "Changer de numéro",
  sourceLine: "Ligne d’origine",
  phoneLineNamed: "Ligne téléphonique, {name}",
  louDescription: "Lou rédige des brouillons et des notes pour votre équipe. Il n’écrit jamais à un client de lui-même.",
  louLimitReached: "La limite de ce mois-ci est atteinte. Le compte repart le 1er.",
  louNearLimit: "{used} sur {cap} utilisés ce mois-ci.",
  louSettings: "Réglages de Lou",
  louAskField: "Question sur un client ou une tâche",
  louAskFieldActs: "Demandez, ou dites quoi changer",
  louAskSend: "Demander à Lou",
  louStartToday: "Qu’est-ce qui est à faire aujourd’hui ?",
  louStartWaiting: "Quels clients attendent une réponse de notre part ?",
  louStartUnpaid: "Quelles demandes de paiement sont encore impayées ?",
  louStartAssign: "Donne-moi les tâches à faire aujourd’hui que personne n’a.",
  louLooking: "Lou cherche dans vos dossiers",
  louClear: "Effacer",
  louBusy: "Lou est occupé en ce moment. Réessayez dans un instant.",
  louTooMuch: "C’était trop pour une seule question. Demandez-en moins à la fois.",
  louUnclear: "Lou n’a pas trouvé de réponse claire. Posez la question autrement.",
  louNotAllowed: "Vous n’avez pas accès à Lou ici.",
  louNotSetUp: "Lou n’est pas encore configuré.",
  louDayLimit: "La limite d’aujourd’hui est atteinte. Le compte repart demain.",
  louFailed: "Lou n’a pas pu répondre.",
  louDraftCopy: "Copier le brouillon",
  louDraftCopied: "Brouillon copié.",
  louProposes: "Ce que Lou propose",
  louConfirm: "Confirmer",
  louConfirmChanges: "Confirmer {count} changements",
  louDismiss: "Écarter",
  louWas: "Avant :",
  louDone: "Fait",
  louDoneForGood: "Irréversible",
  louUndoChange: "Annuler le changement",
  louChanges: "{count} changements",
  louPressing: "En cours",
  louUndoChanges: "Annuler {count} changements",
  louUndone: "Annulé",
  louSkipped: "Pas essayé, parce que le changement d’avant s’est arrêté.",
  louDismissed: "Écarté",
  louGone: "Cela n’attendait plus. C’est peut-être déjà fait, alors vérifiez avant de redemander.",
  louCantTell: "Impossible de savoir si cela a passé. Vérifiez avant de redemander.",
  louNoAnswer: "Aucune réponse n’est revenue, alors impossible de savoir si cela a passé. Appuyez de nouveau pour le savoir. Ce ne sera pas fait deux fois.",
  louNeedsProof: "Celui-ci demande un code pour s’assurer que c’est bien vous. Faites le changement dans l’application même.",
  louRefused: "Loonext n’a pas permis celui-ci, alors il reste comme avant.",
  louTextNotSent: "Le texto n’est pas parti.",
  louChanged: "Cela a changé après la proposition de Lou. Redemandez à Lou.",
  louNotAllowedChange: "Vous n’avez pas le droit de faire cela.",
  louLost: "Lou a proposé un changement qui n’a pas pu être affiché, donc rien n’attend. Redemandez.",
  louPressUnreachable: "Impossible de joindre Loonext. Réessayez.",
  louNotAsShown: "Certains n’attendent plus. Vérifiez ce qui reste.",
  louUndoRefused: "Loonext n’a pas pu le remettre comme avant.",
  louUndoChanged: "Cela a encore changé depuis, alors c’est laissé tel quel.",
  louUndoCantTell: "Impossible de savoir si cela a été remis comme avant. Vérifiez avant de réessayer.",
  louBusinessLabel: "Ce que fait votre entreprise",
  louBusinessHow: "Lou s’en sert dans ses réponses.",
  louBusinessPlaceholder: "Par exemple : Nous peignons des maisons à Calgary.",
  louOwnersOnly: "Seuls les propriétaires et les administrateurs peuvent modifier ces réglages.",
  louReplyName: "Rédiger une réponse",
  louReplyHow: "Appuyez sur « {button} ».",
  louCatchUpName: "Résumer une conversation",
  louCatchUpHow: "Appuyez sur « {button} ».",
  louTaskName: "Remplir une tâche",
  louTaskHow: "Trouve l’adresse et la date.",
  louTranscriptName: "Transcrire un message vocal",
  louTranscriptHow: "À lire dans Appels.",
  louIntakeName: "Dégager la demande",
  louIntakeHow: "La demande et l’adresse, dans Appels.",
  louWrapupName: "Noter votre appel",
  louWrapupHow: "Seule votre voix est enregistrée.",
  plannerSchedule: "Horaire",
  plannerWorkload: "Charge de travail",
  plannerRoutes: "Itinéraires",
  documentTitle: "{name} · Loonext",
  navCalls: "Appels",
  navTasks: "Tâches",
  navContacts: "Clients",
  navScheduled: "Programmés",
  navSettings: "Paramètres",
  navBilling: "Facturation",
  navCount: "{label}, {count}",
  primaryNav: "Navigation principale",

  search: "Rechercher",
  searchShortcut: "Rechercher (⌘K)",
  collapseSidebar: "Réduire la barre latérale",
  expandSidebar: "Agrandir la barre latérale",

  numberCopied: "Numéro copié.",
  copyBlocked:
    "Impossible de copier. Votre navigateur a bloqué l'accès au presse-papiers.",
  copyNumber: "Copier {number}",
  numberSetupFailed: "Configuration impossible. Choisissez un numéro",
  regNumberProvisioning:
    "Configuration de votre numéro d'entreprise, généralement en moins d'une minute.",
  regNumberDelayed:
    "Nous configurons encore votre numéro. Cela prend un peu plus de temps que d'habitude.",
  regNumberActionNeededAreaCode:
    "Nous n'avons pas pu obtenir de numéro dans l'indicatif régional {areaCode}. Choisissez-en un autre pour terminer la configuration.",
  regNumberActionNeeded:
    "Nous n'avons pas pu terminer la configuration de votre numéro. Choisissez un numéro pour terminer.",
  regHostedReview:
    "Activation des textos sur votre numéro actuel. L'examen par le fournisseur prend habituellement quelques jours ouvrables. Les appels continuent de fonctionner pendant tout ce temps.",
  regPending:
    "Les textos vers les États-Unis s'activent en environ 3 à 7 jours ouvrables (approbation du fournisseur). Les appels, la réception de textos et les textos vers les numéros canadiens fonctionnent déjà.",
  regBusinessDetailsNeeded: "Fournissez les renseignements sur votre entreprise pour les textos vers les États-Unis",
  regTextingDetailsNeeded: "Terminez la configuration des textos vers les États-Unis",
  regFinishRegistration: "Continuer la configuration",
  needsYouRegistrationRejected: "Vos textos vers les États-Unis demandent une correction",
  needsYouRegistrationSuspended: "Vos textos vers les États-Unis sont arrêtés",
  needsYouRegistrationCode: "Vos textos vers les États-Unis attendent un code",
  needsYouTransferRejected: "{number} est bloqué en route",
  needsYouTransferDocuments: "Il manque deux documents pour {number}",
  needsYouTextingFailed: "{number} ne peut pas encore texter",
  needsYouChooseNumber: "Votre numéro n'est pas encore configuré",
  needsYouFix: "Corriger",
  needsYouEnterCode: "Entrer le code",
  needsYouAddDocuments: "Les ajouter",
  needsYouSeeMore: "En savoir plus",
  regOtpPending:
    "Une dernière étape : entrez le code de vérification envoyé au {phone} pour terminer l'inscription américaine.",
  regApproved: "Les textos vers les États-Unis sont en service.",
  regApprovedToast:
    "Tout est prêt. Les textos vers les États-Unis sont activés.",
  regSetupUnfinishedMember:
    "La configuration de votre espace de travail n'est pas terminée. Demandez au propriétaire du compte de la compléter.",
  regSubscriptionCanceled:
    "Votre abonnement est annulé. L'envoi de textos est désactivé. Réabonnez-vous pour le réactiver.",
  needsYouPaymentFailed: "Paiement refusé, textos en pause",
  regWaitLonger:
    "Votre numéro prend un peu plus de temps que d'habitude. Nous nous en occupons. Vous n'avez pas à attendre ici.",
  regWaitStill:
    "Configuration de votre numéro en cours. Cela prend un peu plus de temps que d'habitude. Patientez un instant.",
  needsYouUpdateCard: "Changer de carte",
  regBannerChooseNumber: "Choisir un numéro",
  regBannerDetails: "Détails",
  numberSettingUp: "Configuration de votre numéro…",

  mfaSetupDeadline: "Configurez la double authentification avant le {when} pour garder accès à cet espace.",
  mfaSetupAction: "Configurer la double authentification",
  mfaRequiredTitle:
    "Cet espace de travail exige la double authentification",
  mfaRequiredBody:
    "Le propriétaire l'a activée et la période de grâce est terminée. " +
    "Configurez-la une seule fois et vous reprenez le travail.",
  mfaDone: "Je l'ai configurée sur un autre appareil",

  updateReadyTitle: "Une nouvelle version de Loonext est prête",
  updateReadyBody: "Rechargez pour obtenir les derniers correctifs.",
  updateReload: "Recharger maintenant",
  updateDismiss: "Masquer l'avis de mise à jour",
  updateBlockTitle: "Loonext a besoin d'une mise à jour",
  updateBlockBody:
    "Cette version ne peut plus se connecter en toute sécurité. Rechargez " +
    "pour obtenir la version actuelle.",
  updateBlockAction: "Recharger Loonext",
  updateVersion: "Vous utilisez {version}",
  updateUnknownVersion: "une version inconnue",
  updateMinimum: ", {version} ou plus récente est requise",

  paletteTitle: "Palette de commandes",
  paletteDescription:
    "Accédez à une conversation, un client, une tâche, un fichier, une " +
    "réponse enregistrée ou une page, ou agissez sur la conversation ouverte",
  paletteSearchPlaceholder: "Rechercher partout",
  noMatches: "Aucun résultat.",
  searching: "Recherche…",
  searchFailed:
    "Recherche impossible. Vérifiez votre connexion et réessayez.",
  thisConversation: "cette conversation",
  conversationActionsContext:
    "{name}, les actions s'appliquent à cette conversation",
  actionsOnConversation: "Actions sur cette conversation",
  markDone: "Marquer comme terminée",
  conversationClosed: "Conversation fermée",
  updateFailed: "Mise à jour impossible.",
  unassign: "Désassigner",
  unassigned: "Assignation retirée",
  assignTo: "Assigner à {name}",
  assignedTo: "Assignée à {name}",
  teammate: "Coéquipier",
  teammateInline: "coéquipier",
  changeStatus: "Changer le statut",
  statusNew: "Nouvelle",
  statusOpen: "Ouverte",
  statusWaiting: "En attente du client",
  statusClosed: "Fermée",
  markedStatus: "Marquée {status}",
  groupConversations: "Textos",
  searchSeeAll: "Tout voir dans la boîte de réception",
  groupAttachments: "Pièces jointes",
  groupVoicemails: "Messages vocaux",
  groupTemplates: "Réponses enregistrées",
  groupActions: "Actions",
  groupGoTo: "Aller à",
  chipNote: "Note",
  chipTask: "Tâche",
  chipDone: "Terminée",

  loading: "Chargement…",
  voicemail: "Message vocal",

  phoneReady: "Prêt",
  phoneCantRing: "Ne sonne pas",
  phoneConnecting: "Connexion…",
  phoneReadyTitle: "Votre navigateur sonnera pour les appels entrants",
  phoneFailedTitle:
    "Ce navigateur ne sonnera pas pour les appels entrants. Il continue " +
    "d'essayer, et recharger la page relance la tentative tout de suite.",
  phoneConnectingTitle:
    "Connexion de votre téléphone. Les appels entrants ne sonneront pas " +
    "tant que ce n'est pas prêt",

  transferTo: "Transférer à",
  noTransferTargets: "Aucun coéquipier ne peut prendre cet appel en ce moment.",
  transferAlertsAvailable: "Alertes push configurées",
  transferNoAlerts: "Aucune alerte push",
  transfer: "Transférer",
  transferToTeammate: "Transférer à {name}",
  talkFirst: "Consulter d'abord",
  talkFirstWith: "Consulter {name} d'abord",
  consultingWith: "Consultation avec {name}",
  backToCaller: "Reprendre l'appel",
  handOver: "Confier l'appel",
  consultUnavailable: "Impossible de démarrer la consultation.",
  transferring: "Transfert à {name}…",
  transferFailed: "Le transfert a échoué. Réessayez.",
  onACall: "En appel",
  onACallEllipsis: "En appel…",
  incomingCallFrom: "Appel entrant de",
  callConnected: "En ligne avec {name}",
  leavingEndsCall: "Vous êtes en appel avec {name}. Partir met fin à l’appel.",
  declineOrHangUp: "Refuser ou raccrocher",
  muteOrUnmute: "Couper ou réactiver le micro",
  answer: "Répondre",
  decline: "Refuser",
  answerFailed: "Impossible de répondre à l'appel.",
  callOnHold: "{name}, en attente",
  onHold: "En attente",
  hold: "Attente",
  resume: "Reprendre",
  callFinished: "Appel terminé",
  resumeCall: "Reprendre l'appel avec {name}",
  hangUpHeldCall: "Raccrocher l'appel en attente",
  callEnded: "{name}, terminé",
  dismiss: "Masquer",
  keypad: "Clavier",
  closeKeypad: "Fermer le clavier",
  calling: "Appel en cours…",
  openConversationForNotes: "Ouvrir la conversation pour prendre des notes",
  findingConversation: "Recherche de la conversation de cet appel…",
  noConversationForCallAria:
    "Cet appel n'a aucune conversation où prendre des notes",
  noConversationForCall: "Aucune conversation pour cet appel",
  transferThisCall: "Transférer cet appel",
  connectingCallToServer: "Connexion de cet appel au serveur…",
  putOnHold: "Mettre en attente",
  mute: "Couper le micro",
  unmute: "Réactiver le micro",
  hangUp: "Raccrocher",

  callingUnavailable:
    "Les appels ne sont pas disponibles en ce moment. Essayez de recharger " +
    "l'application.",
  callStartFailedRetry: "Impossible de lancer l'appel. Réessayez.",
  callStartFailed: "Impossible de lancer l'appel.",
  callContact: "Appeler {name} depuis votre numéro d'entreprise",
  dial: "Composer",
  emergencyCallsUnavailable: "Loonext ne peut pas passer d’appels d’urgence. Composez le {code} sur votre téléphone.",
  usePhoneForServiceCode: "Composez le {code} sur votre téléphone.",
  dialANumber: "Composer un numéro",
  enterANumber: "Entrez un numéro",
  matchingContacts: "Contacts correspondants",
  callFrom: "Appeler depuis",
  fromNumber: "Depuis {number}",
  call: "Appeler",
  textAction: "Texter",
  deleteLastDigit: "Effacer le dernier chiffre",
  openContact: "Ouvrir le client",
  addContact: "Ajouter un client",

  filterAll: "Tous",
  filterMissed: "Manqués",
  filterVoicemail: "Boîte vocale",
  filterCalls: "Filtrer les appels",
  textBackOfferBody: "Quand personne ne répond, l'appelant reçoit ce texto.",
  textBackOn: "Les appels manqués reçoivent maintenant un texto",
  recentCalls: "Appels récents",
  callsLoadFailed: "Impossible de charger vos appels.",
  checkConnection: "Vérifiez votre connexion et réessayez.",
  emptyMissed: "Aucun appel manqué. Parfait.",
  emptyVoicemail: "Aucun message vocal.",
  emptyCalls: "Les appels à votre numéro d'entreprise apparaîtront ici.",
  emptyCallsDescription:
    "Les appels sonnent ici même dans l'application ; ceux qui restent sans " +
    "réponse vont à votre boîte vocale et se retrouvent dans ce journal. " +
    "Votre message d'accueil, le filtrage des appels et le texto de rappel " +
    "automatique se trouvent dans Paramètres › Appels.",
  setUpCalls: "Configurer les appels",
  loadMore: "Afficher plus",

  ringing: "Sonnerie…",
  goingToVoicemail: "Vers la boîte vocale",
  outgoingCall: "Appel sortant",
  withMember: "Avec {name}",
  aTeammate: "un coéquipier",
  onLine: "sur {number}",
  ongoing: "En cours",
  ongoingCalls: "Appels en cours",

  unknownCaller: "Appelant inconnu",
  notLinkedToConversation: "Non lié à une conversation",
  callFromAria: "Appel de {name}, {outcome}",
  loadingCall: "Chargement de l'appel",
  allCalls: "Tous les appels",
  callerVerified: "Appelant vérifié",
  callerVerifiedPartly: "Partiellement ({attestation})",
  navTrash: "Corbeille",
  navTrashKeywords: "poubelle supprimé restaurer",
  callActionCallBack: "Rappeler",
  callActionContact: "Contact",
  callActionAddContact: "Ajouter le client",
  callActionTask: "Créer une tâche",
  callActionDetails: "Détails",
  callActionCallBackFor: "Rappeler {name}",

  outcomeInProgress: "En cours",
  transcriptRecordingLost:
    "Le client a commencé à laisser un message vocal, mais l'enregistrement " +
    "n'a pas été conservé.",
  transcriptNoWords:
    "Nous n'avons distingué aucun mot dans celui-ci. L'enregistrement se lit " +
    "toujours.",
  transcriptNotYet:
    "Ce message vocal n'a pas encore été transcrit. Le lire s'en chargera.",

  voicemailRecording: "Enregistrement du message vocal",
  voicemailLoadFailed: "Chargement impossible. Réessayer",
  playVoicemail: "Écouter le message vocal",
  playVoicemailWithLength: "Écouter ({duration})",
  spamLikely: "Probablement du pourriel",
  copyTranscript: "Copier la transcription",
  transcriptCopied: "Transcription copiée.",

  micNoBrowserSupport:
    "Ce navigateur ne peut pas accéder à un microphone. Essayez une version " +
    "récente de Chrome, Edge ou Safari.",
  micNotFound:
    "Aucun microphone trouvé. Branchez ou activez un micro, puis relancez " +
    "l'appel.",
  micBlocked:
    "L'accès au microphone est bloqué. Cliquez sur l'icône 🎤 ou 🔒 dans la " +
    "barre d'adresse de votre navigateur, choisissez « Autoriser », puis " +
    "relancez l'appel.",
  micFailed:
    "Impossible d'accéder à votre microphone. Vérifiez l'autorisation du " +
    "micro dans votre navigateur et réessayez.",
  incomingCall: "Appel entrant",
  registrationFailed:
    "Votre navigateur ne peut pas recevoir d'appels en ce moment.",
  callingTemporarilyUnavailable:
    "Les appels sont temporairement indisponibles.",
  tooManyCalls: "Vous avez déjà deux appels en cours. Raccrochez-en un d'abord.",
  callStartFailedPleaseRetry:
    "Impossible de lancer l'appel. Veuillez réessayer.",
  lineUnreachable: "Impossible de joindre la ligne. Veuillez réessayer.",
};

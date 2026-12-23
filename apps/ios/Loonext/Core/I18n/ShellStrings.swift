import Foundation

/// #228 — the app's PLUMBING, in both languages: the front door, the shell
/// around every screen, the You sheet, the update notice, the two-factor wall,
/// the joining orientation and its notification ask, and the app lock.
///
/// These are the words nobody opens the app to read, which is exactly why they
/// matter: a French reader who meets an English sign-in screen, an English tab
/// bar and an English unlock screen has a French app in the middle and an
/// English one around the edges, and that reads as a translation somebody
/// abandoned halfway.
///
/// ## The register, and where it came from
///
/// Quebec French, VOUVOIEMENT, accents spelled normally — the GSM-7 restriction
/// in `MessageLocale` governs the automated TEXTS, which are billed per segment,
/// and nothing on a screen is. Vocabulary held steady with the other two
/// clients: texto · conversation · client · équipe · espace de travail · numéro ·
/// tâche · paramètres · boîte de réception.
///
/// Where Android or web has already translated the same sentence, its key name
/// AND its French are copied character for character rather than written again —
/// `apps/android/.../core/i18n/ShellStrings.kt` for the nav, the You sheet, the
/// lock and the orientation, `apps/web/src/i18n/sections/shell.ts` for the
/// update notice, and `.../onboarding.ts` for the sign-in words. Two clients
/// each having a go at "Sign out" is how a product ends up with two names for
/// one button.
///
/// A HANDFUL OF KEYS ARE iOS'S ALONE, and each is here because this app says a
/// different sentence rather than because nobody looked: the avatar reads "You"
/// where Android's reads "Account", the update card asks somebody to update
/// where web asks them to reload, and the app-switcher cover has no Android twin
/// at all (that platform has `FLAG_SECURE` instead). Changing any of them to
/// match would be a copy change wearing a translation's clothes.
///
/// Product names (Loonext, Stripe, Telnyx, Lou, Google, Apple), the domain in
/// the hand-off copy, and the carrier keywords are never translated: a carrier
/// matches on them, and a person told to open app.loonext.com needs the address
/// they will actually type.
enum ShellStrings {
    static let section = AppStrings.Section(
        name: "ShellStrings",
        en: [
            // #228 — the Wi-Fi-only photo setting, named by packages/shared.
            "shell.meteredHint": "You're on mobile data. Tap to load the full-size photo.",
            "shell.wifiOnlyLabel": "Full-size photos on Wi-Fi only",
            "shell.offline": "You’re offline.",
            "shell.serverUnreachable": "Can’t reach Loonext right now. Trying again.",
            "shell.wifiOnlyDescription": "Conversations and galleries always load. Only full-size photos and downloads wait for Wi-Fi — tap one to load it anyway.",
            // ── The front door (#166) ─────────────────────────────────────────
            "shell.authLoginTitle": "The whole crew,\none business number.",
            "shell.authLoginSub":
                "Texts, calls, and the tasks that come from them — together in one inbox.",
            "shell.authContinueGoogle": "Continue with Google",
            "shell.authOr": "or",
            "shell.authEmail": "Email",
            "shell.authPassword": "Password",
            "shell.authName": "Your name",
            "shell.authSignIn": "Sign in",
            "shell.authSigningIn": "Signing in…",
            "shell.authForgot": "Forgot password?",
            "shell.authInvitePassword": "Joined from an invite? Set your password",
            "shell.authNewHere": "New to Loonext? Create your account",
            "shell.authSignUpTitle": "Create your account",
            "shell.authSignUpSub": "Your business number in minutes.",
            "shell.authPasswordHint": "At least 8 characters.",
            "shell.authCreateAccount": "Create account",
            "shell.authCreating": "Creating account…",
            "shell.authHaveAccount": "Already have an account? Sign in",
            "shell.authCheckEmailTitle": "Check your email",
            "shell.authCheckEmailSub":
                "Confirm your account from the email we just sent, then sign in.",
            "shell.authCheckEmailNote":
                "Check your email to confirm your account, then sign in.",
            "shell.authCheckEmailSpam": "Check your spam folder if you don’t see the email.",
            "shell.authConfirmResend": "Resend confirmation email",
            "shell.authConfirmResent": "We requested another confirmation email.",
            "shell.authConfirmWait": "You can ask for another email after one minute.",
            "shell.authConfirmResendFailed": "The confirmation email could not be sent. Try again shortly.",
            "shell.authBackToSignIn": "Back to sign in",
            "shell.authResetTitle": "Reset your password",
            "shell.authResetSub": "We'll email you a reset link. It works for an hour.",
            "shell.authResetNote":
                "If that email has an account, a reset link is on its way. "
                + "Didn't get it? Check spam.",
            "shell.authSendResetLink": "Send reset link",
            "shell.authSending": "Sending…",
            "shell.authRemembered": "Remembered it? Back to sign in",
            /*
             * The three fallbacks, used only when a failure arrives with nothing
             * to say. Every other auth failure renders the server's own sentence
             * verbatim, because those are the API's to word and to translate.
             */
            "shell.authSignInFailed": "Sign-in failed.",
            "shell.authSignUpFailed": "Sign-up failed.",
            "shell.authResetFailed": "Couldn't send the reset email.",
            "shell.authCaptchaRejected":
                "That security check didn't go through. Please try again.",

            /*
             * ── The two native sign-in buttons, when they go wrong ────────────
             *
             * Android's `auth.googleNotConfigured` and its French are copied
             * verbatim; so is `settingsMore.cantReachSignIn`'s. The rest have no
             * twin on either other client and are written here: Android hands
             * OAuth to an external browser and has no Apple button at all, so
             * its failures are not these failures.
             *
             * Google and Apple are product names and are never translated.
             */
            "shell.authGoogleNotConfigured": "Google sign-in isn't set up for this app yet.",
            "shell.authSignInInterrupted": "Sign-in was interrupted. Try again.",
            "shell.authGoogleFailed": "Google sign-in failed ({error}). Try again.",
            "shell.authGoogleNoCode": "Google didn't return a sign-in code. Try again.",
            "shell.authGoogleWindowFailed":
                "Couldn't open the Google sign-in window. Try again.",
            "shell.authSignInUnreachable":
                "Can't reach the sign-in service. Check your connection.",
            "shell.authAppleNotConfigured": "Apple sign-in isn't set up for this app yet.",
            "shell.authAppleIncomplete": "Apple sign-in didn't complete. Try again.",
            "shell.authAppleNoCredential":
                "Apple didn't return a usable credential. Try again.",

            // ── The captcha bridge ────────────────────────────────────────────
            "shell.captchaTitle": "Quick security check",
            "shell.captchaLoadFailed":
                "Couldn't load the security check. Check your connection.",

            // ── The two-factor wall (#496/#314) ───────────────────────────────
            "shell.mfaChallengeTitle": "Enter your code",
            "shell.mfaChallengeBody":
                "Open your authenticator app and type the six digits it shows.",
            "shell.mfaEnrolTitle": "This workspace needs two-factor",
            "shell.mfaSetupDeadline": "Set up two-factor authentication by {when} to keep access to this workspace.",
            "shell.mfaSetupAction": "Set up two-factor",
            "shell.mfaEnrolBody":
                "The owner turned it on, and the grace period has ended. Open your "
                + "authenticator app, add the key below, then type the six digits it shows.",
            "shell.mfaRecoveryTitle": "Use a recovery code",
            "shell.mfaRecoveryBody":
                "One of the ten codes you saved when you set two-factor up. Using one "
                + "turns two-factor OFF so you can get in and set it up again.",
            "shell.mfaOpenAuthenticator": "Open my authenticator",
            "shell.mfaNoAuthenticatorApp":
                "No authenticator app answered. Copy the key below instead.",
            "shell.mfaSixDigitLabel": "Six-digit code",
            "shell.mfaRecoveryCodeLabel": "Recovery code",
            "shell.mfaChecking": "Checking…",
            "shell.mfaUseThisCode": "Use this code",
            "shell.mfaContinue": "Continue",
            "shell.mfaHaveItAfterAll": "I have my authenticator after all",
            "shell.mfaNoAuthenticator": "I don't have my authenticator",
            "shell.mfaSetupFailed": "Couldn't start setup.",
            "shell.mfaCodeInvalid": "That code is not valid.",
            "shell.mfaNoFactorFound":
                "We couldn't find an authenticator on this account. Sign out and back in.",
            "shell.mfaCodeMismatch":
                "That code didn't match. Check your app and try the next one.",

            // ── The two signed-in interstitials the web still owns ────────────
            "shell.needsWorkspaceTitle": "Let's set up your workspace",
            "shell.needsWorkspaceBody":
                "Workspace creation and checkout live on the web for now. "
                + "Create yours at app.loonext.com, then come back and refresh.",
            "shell.needsWorkspaceCta": "Open app.loonext.com",
            "shell.needsCheckoutTitle": "Finish setting up",
            "shell.regBusinessDetailsNeeded": "Enter your business details for US texting",
            "shell.regTextingDetailsNeeded": "Finish your US texting setup",
            "shell.regFinishRegistration": "Continue setup",
            "shell.regInboxWaitingForApproval": "Your inbox opens after carriers approve your US texting registration.",
            "shell.regViewSetup": "View setup",
            "shell.needsCheckoutBody":
                "Your workspace hasn't completed checkout yet. Finish on the web "
                + "and your number, texting, and calling light up here.",
            "shell.needsCheckoutCta": "Finish checkout",
            "shell.externalRefresh": "I've done this — refresh",
            /**
             * The bootstrap's own last resort, written where there is no view —
             * see `RootViewModel`. Every OTHER failure on that path renders the
             * server's own sentence verbatim.
             */
            "shell.bootstrapFailed": "Couldn't load your workspace.",

            // ── The nav pill, and what a screen reader calls it ───────────────
            "shell.navForYou": "For you",
            "shell.navInbox": "Inbox",
            "shell.navLou": "Lou",
            "shell.navMore": "More",
            "shell.phoneLine": "Phone line",
            "shell.sourceLine": "Source line",
            "shell.allPhoneLines": "All phone lines",
            "shell.navPlanner": "Planner",
            "shell.plannerSchedule": "Schedule",
            "shell.plannerWorkload": "Workload",
            "shell.plannerRoutes": "Routes",
            "shell.louOverview": "Overview",
            "shell.louActivity": "Activity",
            "shell.louOverviewDescription": "Lou writes drafts and notes for your crew. It never texts a customer by itself.",
            "shell.louOn": "On",
            "shell.louThisMonth": "{count} this month",
            "shell.louLimitReached": "This month’s limit is used up. It starts again on the 1st.",
            "shell.louTurnOn": "Turn on",
            "shell.louTurnOnAria": "Turn on: {name}",
            "shell.louReplyName": "Draft a reply",
            "shell.louReplyHow": "In a conversation, press “{button}”. Change anything before you send.",
            "shell.louCatchUpName": "Catch up on a long conversation",
            "shell.louCatchUpHow": "Press “{button}” to see what was asked, what your crew said and what is still open.",
            "shell.louTaskName": "Fill in a task",
            "shell.louTaskHow": "Make a task from a message. The address and due date it mentions are filled in for you to check.",
            "shell.louTranscriptName": "Write out a voicemail",
            "shell.louTranscriptHow": "Read what the caller said beside the recording, in Calls.",
            "shell.louIntakeName": "Pick out what a caller needs",
            "shell.louIntakeHow": "Shows the request and the address above the voicemail, so you know both before you call back.",
            "shell.louWrapupName": "Write down your call notes",
            "shell.louWrapupHow": "After a call, press the microphone in the note box and say what happened.",
            "shell.louActivityEmpty": "No voicemail intake yet.",
            "shell.navCalls": "Calls",
            "shell.navTasks": "Tasks",
            "shell.navContacts": "Contacts",
            "shell.newMessage": "New message",
            "shell.you": "You",
            /**
             * iOS's avatar says "You" where Android's says "Account", so this is
             * NOT `shell.accountUnread`. Same feature, different sentence — and
             * an extraction does not get to pick.
             */
            "shell.youUnread": "You, {count} unread notifications",

            // ── The You sheet ─────────────────────────────────────────────────
            "shell.identityLine": "{name} · {role}",
            "shell.theme": "Theme",
            "shell.notifications": "Notifications",
            "shell.settings": "Settings",
            "shell.signOut": "Sign out",
            "shell.unreadNew": "{count} new",
            "shell.workspaces": "Workspaces",
            "shell.currentWorkspace": "Current",
            "shell.copyNumber": "Copy number",
            "shell.toastView": "View",
            "shell.inboundToastNewMessage": "New message",
            "shell.inboundToastLine": "{who}: {snippet}",
            "shell.inboundToastSentMessage": "Sent a message",
            "shell.inboundToastSentOne": "Sent {noun}",
            "shell.inboundToastSentMany": "Sent {count} {noun}",
            "shell.inboundToastImageOne": "a photo",
            "shell.inboundToastImageMany": "photos",
            "shell.inboundToastAudioOne": "an audio message",
            "shell.inboundToastAudioMany": "audio messages",
            "shell.inboundToastVideoOne": "a video",
            "shell.inboundToastVideoMany": "videos",
            "shell.inboundToastContactOne": "a contact card",
            "shell.inboundToastContactMany": "contact cards",
            "shell.inboundToastCalendarOne": "a calendar invite",
            "shell.inboundToastCalendarMany": "calendar invites",
            "shell.inboundToastDocumentOne": "a PDF",
            "shell.inboundToastDocumentMany": "PDFs",
            "shell.inboundToastTextOne": "a text file",
            "shell.inboundToastTextMany": "text files",
            "shell.inboundToastFileOne": "an attachment",
            "shell.inboundToastFileMany": "attachments",

            // ── The update notice, and the floor (#339) ───────────────────────
            "shell.updateReadyTitle": "A newer version of Loonext is ready",
            "shell.updateReadyBody": "Update to pick up the latest fixes.",
            "shell.updateAction": "Update",
            "shell.updateDismiss": "Dismiss update notice",
            "shell.updateBlockTitle": "Loonext needs an update",
            "shell.updateBlockBody":
                "This version can no longer connect safely. Update to continue.",
            "shell.updateBlockAction": "Update Loonext",
            "shell.updateVersion": "You are on {version}",
            "shell.updateUnknownVersion": "an unknown version",
            "shell.updateMinimum": " · {version} or newer is required",

            // ── Handing this phone to the next person (#330) ────────────────
            "shell.handOverAction": "Hand this phone to someone else",
            "shell.handOverTitle": "Hand this phone over?",
            "shell.handOverConfirm": "Sign out and clear",
            "shell.handOverCancel": "Stay signed in",
            "shell.handOverBody":
                "You'll be signed out and everything from this workspace comes "
                + "off this phone: the conversations, your customers' details, and the "
                + "unread counts. The next person signs in as themselves.",
            "shell.handOverUnsentOne":
                "One message hasn't sent yet and will be discarded. If it matters, "
                + "stay signed in until you have signal.",
            "shell.handOverUnsentMany":
                "{count} messages haven't sent yet and will be discarded. If they "
                + "matter, stay signed in until you have signal.",

            // ── The app lock (#330) and the switcher cover (#581) ─────────────
            // Never a fault, in either language: nothing has gone wrong, the
            // person turned this on, and the phone is theirs. `AppLockTests`
            // pins that for the English (it forbids "expired", "error",
            // "failed", "invalid", "denied"), so a French rewording must hold
            // the same promise.
            "shell.lockHeadlineInbox": "Unlock to see your inbox",
            "shell.lockHeadlineFinish": "Unlock to finish turning this on",
            // Says whose data it is protecting, not whose fault this is.
            "shell.lockBody": "Your customers' conversations are on this phone.",
            "shell.lockAction": "Unlock",
            "shell.lockPromptSubtitle": "Your customers' conversations are on this phone",
            "shell.lockCannotEnable":
                "Set a passcode, Face ID or Touch ID on this phone first — without one "
                + "there is nothing for this to ask you for.",
            /**
             * The one word on the app-switcher card. iOS-only: Android sets
             * `FLAG_SECURE` and gets a blank from the system instead.
             */
            "shell.lockedCover": "Locked",

            /*
             * ── The joining member's orientation (#286/#521) ──────────────────
             *
             * These four screens are ALSO on web and Android, and
             * `packages/shared/src/member-orientation-copy.test.ts` reads all
             * three sources so the ports cannot drift. That guard reads THIS
             * file for the iOS half — the words moved here, so the guard
             * followed them, exactly as it already follows Android's into
             * `core/i18n/ShellStrings.kt` and web's into
             * `i18n/sections/onboarding.ts`.
             *
             * The order of the four is load-bearing too: the guard asserts the
             * notification screen comes after the inbox one, because "requested
             * with context, not cold" is three screens of reason and then the ask.
             */
            "shell.orientationInboxTitle": "One inbox, the whole crew",
            "shell.orientationInboxBody":
                "Every text your customers send lands here, and everyone on the "
                + "crew can see it. Nothing sits unanswered in one person's phone.",
            "shell.orientationNumberTitle": "You answer as the business",
            "shell.orientationNumberBody":
                "Your replies go out from the workspace's number, so customers "
                + "never get your personal one. If a number isn't shared with you, "
                + "Settings tells you which and why.",
            "shell.orientationNotesTitle": "Notes stay inside",
            "shell.orientationNotesBody":
                "Switch the composer to Note and only the crew sees it — the "
                + "customer never does. Mention a teammate in one and it lands on "
                + "their For you.",
            "shell.orientationNotificationsTitle": "You choose when we buzz you",
            "shell.orientationNotificationsBody":
                "You're joining a workspace that already has traffic. Turn on "
                + "notifications for the work meant for you, and change them any "
                + "time in Settings.",
            "shell.orientationSays": "{name} says",
            "shell.orientationTheySaid": "They said",
            "shell.orientationSkip": "Skip",
            "shell.orientationNext": "Next",
            "shell.orientationStartWorking": "Start working",
            "shell.orientationStepOf": "Step {index} of {total}",

            // ── The notification ask, standalone and at the end of the flow ───
            "shell.notificationsTurnOn": "Turn on notifications",
            "shell.notificationsNotNow": "Not now",
            "shell.primerTitle": "Want a nudge when work comes in?",
            "shell.primerBody":
                "We'll buzz you for new customer texts, missed calls and "
                + "the work assigned to you — nothing else. You can "
                + "change what reaches you, and when, in Settings.",

            // ── Settings › Profile: the language THIS person reads (#228) ─────
            "shell.languageTitle": "Your language",
            "shell.languageDescription":
                "The language this app is drawn in for you. Everyone on the crew "
                + "picks their own, so changing it here changes nothing for anybody else.",
            "shell.languageSameAsPhone": "Same as my phone",
            "shell.languageFollowingDevice": "Right now that is {language}.",
            "shell.languageNotCustomers":
                "This is not the language your customers are texted in. That one "
                + "belongs to the workspace, under Workspace.",
            "shell.languageSaved": "Language updated.",

            // ── The country picker (#214) ─────────────────────────────────────
            "shell.country": "Country",
            "shell.countryNotSet": "Not set",
            "shell.countrySearch": "Search countries",
            "shell.countryNoMatch": "No countries match \"{query}\".",

            /*
             * ── When calling itself refuses (#136…) ──────────────────────────
             *
             * The live call's own words — Answer, Decline, Hold, the transfer
             * sheet — are NOT here: `ContactsTasksStrings` carries them, because
             * that is where Android files the whole call screen
             * (`contactsTasks.answer`, `contactsTasks.transferThisCall`) and
             * where this app's `CallsView` already reads them from. A second
             * copy under `shell.` would be the drift the catalogue exists to
             * prevent.
             *
             * What IS here is the handful `SoftphoneCore` throws before there is
             * a call to talk about, plus the four words the ongoing-call CARD
             * says. Those have no `contactsTasks.` twin, and web keeps its
             * equivalents under `shell.` (`i18n/sections/shell.ts`:
             * `tooManyCalls`, `lineUnreachable`), so the key names below are
             * that file's.
             */
            "shell.ringing": "Ringing…",
            // #721: why no phone rang, after a missed call or voicemail.
            "shell.callRoutingBlocked": "Blocked number",
            "shell.callRoutingLineBusy": "Number busy",
            "shell.callRoutingScreened": "Screened as spam",
            "shell.callRoutingAfterHours": "After hours, nobody on call",
            "shell.callRoutingPaused": "Number paused",
            "shell.callRoutingOverCap": "Calling limit reached",
            "shell.callRoutingNobodyReachable": "Nobody could be rung",
            "shell.navTrash": "Trash",
            "trash.title": "Trash",
            "trash.description": "Deleted conversations, messages, calls and voicemails wait here for 30 days, then they're erased for good.",
            "trash.emptyTitle": "The Trash is empty",
            "trash.emptyBody": "When someone deletes a conversation, message, call or voicemail, it waits here for 30 days.",
            "trash.kindConversation": "Conversation",
            "trash.kindMessage": "Message",
            "trash.kindNote": "Note",
            "trash.kindCall": "Call",
            "trash.kindVoicemail": "Voicemail",
            "trash.kindContact": "Contact",
            "trash.contactDeleted": "Contact moved to Trash",
            "trash.unknownContact": "Unknown contact",
            "trash.messageCountOne": "{count} message",
            "trash.messageCountMany": "{count} messages",
            "trash.noSnippet": "No text",
            "trash.callOutcomeAnswered": "Answered",
            "trash.callOutcomeMissed": "Missed",
            "trash.callOutcomeVoicemail": "Went to voicemail",
            "trash.callWithVoicemail": "Includes a voicemail",
            "trash.voicemailLength": "{seconds}s voicemail",
            "trash.deletedByLine": "Deleted {when} by {who}",
            "trash.deletedByUnknown": "Deleted {when}",
            "trash.someone": "someone",
            "trash.you": "you",
            "trash.daysLeftMany": "{count} days left",
            "trash.daysLeftOne": "1 day left",
            "trash.daysLeftToday": "Erased within a day",
            "trash.restore": "Restore",
            "trash.restoreAria": "Restore {what}",
            "trash.deleteForever": "Delete forever",
            "trash.deleteForeverAria": "Delete {what} forever",
            "trash.loadMore": "Show more",
            "trash.loadingMore": "Loading…",
            "trash.keep": "Keep it",
            "trash.moveToTrash": "Move to Trash",
            "trash.sourceDeleteBody": "You can restore this item from Trash for 30 days.",
            "trash.linkedJobErase": "Task #{number} is linked to this record. If you keep a task, its date, crew, comments and files stay. Its title, description and address are cleared when this record is permanently erased.",
            "trash.linkedJobLoadFailed": "Couldn't check the linked task.",
            "trash.linkedJob": "Linked task #{number}",
            "trash.includesJob": "Includes task #{number}",
            "trash.deleteMessage": "Delete message",
            "trash.deleteMessageOnly": "Delete text only",
            "trash.deleteMessageAndJob": "Delete text and task",
            "trash.deleteNote": "Delete note",
            "trash.deleteNoteOnly": "Delete note only",
            "trash.deleteNoteAndJob": "Delete note and task",
            "trash.deleteCall": "Delete call",
            "trash.deleteCallOnly": "Delete call only",
            "trash.deleteCallAndJob": "Delete call and task",
            "trash.deleteForeverTitle": "Delete this forever?",
            "trash.deleteForeverBody": "{what} will be erased now, along with its recordings, photos and transcripts. This can't be undone and nobody can restore it. Opt-outs and billing records are kept.",
            "trash.deleteForeverConfirm": "Delete forever",
            "trash.restored": "Restored",
            "trash.restoredOneMissed": "Restored. One scheduled text missed its send time.",
            "trash.restoredManyMissed": "Restored. {count} scheduled texts missed their send times.",
            "trash.deletedForever": "Deleted forever",
            "shell.callActionMessage": "Message",
            "shell.callActionCallBack": "Call back",
            "shell.callActionContact": "Contact",
            "shell.callActionAddContact": "Add contact",
            "shell.callActionTask": "Task",
            "shell.callActionDetails": "Details",
            "shell.callActionMessageFor": "Message {name}",
            "shell.callActionCallBackFor": "Call back {name}",
            "shell.howItEnded": "How it ended",
            "shell.openConversation": "Open the conversation",
            "shell.viewContact": "View contact",
            "shell.allCalls": "All calls",
            "shell.loadingCall": "Loading call",
            "shell.voicemail": "Voicemail",
            "shell.directionLabel": "Direction",
            "shell.directionOutgoing": "Outgoing",
            "shell.directionIncoming": "Incoming",
            "shell.numberLabel": "Number",
            "shell.placedBy": "Placed by",
            "shell.answeredBy": "Answered by",
            "shell.startedLabel": "Started",
            "shell.endedLabel": "Ended",
            "shell.callerVerified": "Caller verified",
            "shell.callerVerifiedYes": "Yes",
            "shell.callerVerifiedPartly": "Partly ({attestation})",
            "shell.whyNoPhoneRang": "Why no phone rang",
            "shell.outcomeInProgress": "In progress",
            "shell.outcomeAnswered": "Answered",
            "shell.outcomeNoAnswer": "No answer",
            "shell.outcomeLeftVoicemail": "Left a voicemail",
            "shell.outcomeMissed": "Missed",
            "shell.callHistoryVoicemail": "Voicemail",
            "shell.callHistoryYouCalled": "You called",
            "shell.callHistoryPlacedBy": "{name} called",
            "shell.callHistoryAnsweredBy": "Answered by {name}",
            "shell.callHistoryCalling": "Calling…",
            "shell.callDurationHours": "{count}h",
            "shell.callDurationMinutes": "{count}m",
            "shell.callDurationSeconds": "{count}s",
            "shell.transcriptRecordingLost": "They started leaving a voicemail, but the recording didn't save.",
            "shell.transcriptNoVoicemail": "No voicemail was left on this call.",
            "shell.transcriptNoWords": "We couldn't make out any words in this one. The recording still plays.",
            "shell.transcriptNotYet": "This voicemail hasn't been written down yet. Playing it will do that.",
            // #725: how a call ended.
            "shell.callEndedCallerHungUp": "The caller hung up",
            "shell.callEndedNoAnswerInTime": "Nobody answered in time",
            "shell.callEndedDeclinedByEveryone": "Everyone declined",
            "shell.callEndedNobodyReachable": "Nobody could be rung",
            "shell.callEndedRejectedBlocked": "Blocked number",
            "shell.callEndedRejectedOverLimit": "Calling limit reached",
            "shell.callEndedLinePaused": "Number paused",
            "shell.callEndedStuckCallCleanedUp": "The call stopped responding and was ended",
            "shell.callEndedIntentExpired": "The transfer timed out",
            "shell.callEndedVoicemailFailed": "The voicemail could not record",
            "shell.callEndedCarrierRefused": "The carrier refused the call",
            "shell.callEndedPlacerHungUp": "Hung up on our side",
            "shell.callEndedCustomerHungUp": "The customer hung up",
            "shell.withMember": "With {who}",
            "shell.onTheLine": "On a call",
            "shell.leavingVoicemail": "Leaving a voicemail",
            "shell.callingTemporarilyUnavailable": "Calling is temporarily unavailable.",
            "shell.callingNotReady": "Calling isn't ready yet. Try again in a moment.",
            "shell.tooManyCalls": "You're already on two calls.",
            "shell.callStartFailedPleaseRetry": "Couldn't start the call. Please try again.",
            "shell.lineUnreachable": "Couldn't reach that number. Please try again.",
            "shell.phoneConnectFailed":
                "Couldn't connect your phone. Check your connection and try again.",

            /*
             * ── What a push says when the server sent no words ────────────────
             *
             * The server writes the real title and body; these are the
             * last-resort fallbacks for a payload that arrived with neither, and
             * they are the Android twin's (`push/PushPayload.kt`) verbatim so a
             * crew carrying one of each phone reads one product.
             */
            "shell.pushCallTitle": "Incoming call",
            "shell.pushCallBody": "Someone is calling your business number.",
            "shell.pushGenericBody": "You have a new notification.",
            "shell.pushReply": "Reply",

            // ── A voicemail's words, and lifting them off the screen (#566) ───
            "shell.copyTranscript": "Copy transcript",
        ],
        frCA: [
            "shell.meteredHint": "Vous êtes sur les données mobiles. Touchez pour charger la photo en pleine résolution.",
            "shell.wifiOnlyLabel": "Photos en pleine résolution sur Wi-Fi seulement",
            "shell.offline": "Vous êtes hors ligne.",
            "shell.serverUnreachable": "Impossible de joindre Loonext pour l’instant. Nouvel essai en cours.",
            "shell.wifiOnlyDescription": "Les conversations et les galeries se chargent toujours. Seules les photos en pleine résolution et les téléchargements attendent le Wi-Fi — touchez-en une pour la charger quand même.",
            "shell.authLoginTitle": "Toute l'équipe,\nun seul numéro d'entreprise.",
            "shell.authLoginSub":
                "Les textos, les appels et les tâches qui en découlent — réunis dans une seule boîte de réception.",
            "shell.authContinueGoogle": "Continuer avec Google",
            "shell.authOr": "ou",
            "shell.authEmail": "Courriel",
            "shell.authPassword": "Mot de passe",
            "shell.authName": "Votre nom",
            "shell.authSignIn": "Se connecter",
            "shell.authSigningIn": "Connexion…",
            "shell.authForgot": "Mot de passe oublié ?",
            "shell.authInvitePassword": "Vous avez reçu une invitation? Choisissez votre mot de passe",
            "shell.authNewHere": "Nouveau sur Loonext ? Créez votre compte",
            "shell.authSignUpTitle": "Créez votre compte",
            "shell.authSignUpSub": "Votre numéro d'entreprise en quelques minutes.",
            "shell.authPasswordHint": "Au moins 8 caractères.",
            "shell.authCreateAccount": "Créer le compte",
            "shell.authCreating": "Création du compte…",
            "shell.authHaveAccount": "Vous avez déjà un compte ? Connectez-vous",
            "shell.authCheckEmailTitle": "Vérifiez vos courriels",
            "shell.authCheckEmailSub":
                "Confirmez votre compte à partir du courriel que nous venons "
                + "d'envoyer, puis connectez-vous.",
            "shell.authCheckEmailNote":
                "Vérifiez vos courriels pour confirmer votre compte, puis connectez-vous.",
            "shell.authCheckEmailSpam": "Vérifiez le dossier des courriels indésirables si le message n’apparaît pas.",
            "shell.authConfirmResend": "Renvoyer le courriel de confirmation",
            "shell.authConfirmResent": "Nous avons demandé un autre courriel de confirmation.",
            "shell.authConfirmWait": "Vous pouvez demander un autre courriel après une minute.",
            "shell.authConfirmResendFailed": "L’envoi du courriel de confirmation a échoué. Réessayez dans un instant.",
            "shell.authBackToSignIn": "Retour à la connexion",
            "shell.authResetTitle": "Réinitialisez votre mot de passe",
            "shell.authResetSub":
                "Nous vous enverrons un lien de réinitialisation par courriel. "
                + "Il est valide une heure.",
            "shell.authResetNote":
                "Si un compte existe pour ce courriel, un lien de réinitialisation "
                + "est en route. Rien reçu ? Vérifiez vos pourriels.",
            "shell.authSendResetLink": "Envoyer le lien",
            "shell.authSending": "Envoi…",
            "shell.authRemembered": "Ça vous revient ? Retour à la connexion",
            "shell.authSignInFailed": "La connexion a échoué.",
            "shell.authSignUpFailed": "La création du compte a échoué.",
            "shell.authResetFailed": "Impossible d'envoyer le courriel de réinitialisation.",
            "shell.authCaptchaRejected":
                "La vérification de sécurité n'a pas abouti. Veuillez réessayer.",

            "shell.authGoogleNotConfigured":
                "La connexion avec Google n'est pas encore configurée pour cette application.",
            "shell.authSignInInterrupted": "La connexion a été interrompue. Réessayez.",
            "shell.authGoogleFailed":
                "La connexion avec Google a échoué ({error}). Réessayez.",
            "shell.authGoogleNoCode":
                "Google n'a pas renvoyé de code de connexion. Réessayez.",
            "shell.authGoogleWindowFailed":
                "Impossible d'ouvrir la fenêtre de connexion avec Google. Réessayez.",
            "shell.authSignInUnreachable":
                "Impossible de joindre le service de connexion. Vérifiez votre connexion.",
            "shell.authAppleNotConfigured":
                "La connexion avec Apple n'est pas encore configurée pour cette application.",
            "shell.authAppleIncomplete":
                "La connexion avec Apple ne s'est pas terminée. Réessayez.",
            "shell.authAppleNoCredential":
                "Apple n'a pas renvoyé d'identifiant utilisable. Réessayez.",

            "shell.captchaTitle": "Petite vérification de sécurité",
            "shell.captchaLoadFailed":
                "Impossible de charger la vérification de sécurité. Vérifiez votre connexion.",

            "shell.mfaChallengeTitle": "Entrez votre code",
            "shell.mfaChallengeBody":
                "Ouvrez votre application d'authentification et tapez les six chiffres affichés.",
            "shell.mfaSetupDeadline": "Configurez l’authentification à deux facteurs avant le {when} pour garder accès à cet espace.",
            "shell.mfaSetupAction": "Configurer l’authentification",
            "shell.mfaEnrolTitle":
                "Cet espace de travail exige l'authentification à deux facteurs",
            "shell.mfaEnrolBody":
                "Le propriétaire l'a activée et la période de grâce est terminée. "
                + "Ouvrez votre application d'authentification, ajoutez la clé "
                + "ci-dessous, puis tapez les six chiffres affichés.",
            "shell.mfaRecoveryTitle": "Utiliser un code de récupération",
            "shell.mfaRecoveryBody":
                "Un des dix codes que vous avez conservés lors de la configuration. "
                + "En utiliser un DÉSACTIVE l'authentification à deux facteurs pour "
                + "que vous puissiez entrer et la reconfigurer.",
            "shell.mfaOpenAuthenticator": "Ouvrir mon application d'authentification",
            "shell.mfaNoAuthenticatorApp":
                "Aucune application d'authentification n'a répondu. Copiez plutôt la clé ci-dessous.",
            "shell.mfaSixDigitLabel": "Code à six chiffres",
            "shell.mfaRecoveryCodeLabel": "Code de récupération",
            "shell.mfaChecking": "Vérification…",
            "shell.mfaUseThisCode": "Utiliser ce code",
            "shell.mfaContinue": "Continuer",
            "shell.mfaHaveItAfterAll": "J'ai finalement mon application d'authentification",
            "shell.mfaNoAuthenticator": "Je n'ai pas mon application d'authentification",
            "shell.mfaSetupFailed": "Impossible de démarrer la configuration.",
            "shell.mfaCodeInvalid": "Ce code n'est pas valide.",
            "shell.mfaNoFactorFound":
                "Nous n'avons trouvé aucune application d'authentification sur ce "
                + "compte. Déconnectez-vous et reconnectez-vous.",
            "shell.mfaCodeMismatch":
                "Ce code ne correspond pas. Vérifiez votre application et essayez le suivant.",

            "shell.needsWorkspaceTitle": "Configurons votre espace de travail",
            "shell.needsWorkspaceBody":
                "La création de l'espace de travail et le paiement se font sur le "
                + "Web pour l'instant. Créez le vôtre sur app.loonext.com, puis "
                + "revenez et actualisez.",
            "shell.needsWorkspaceCta": "Ouvrir app.loonext.com",
            "shell.needsCheckoutTitle": "Terminer la configuration",
            "shell.regBusinessDetailsNeeded": "Fournissez les renseignements sur votre entreprise pour les textos vers les États-Unis",
            "shell.regTextingDetailsNeeded": "Terminez la configuration des textos vers les États-Unis",
            "shell.regFinishRegistration": "Continuer la configuration",
            "shell.regInboxWaitingForApproval": "Votre boîte de réception s’ouvrira après l’approbation de votre inscription par les opérateurs.",
            "shell.regViewSetup": "Voir la configuration",
            "shell.needsCheckoutBody":
                "Votre espace de travail n'a pas encore terminé le paiement. "
                + "Terminez sur le Web et votre numéro, les textos et les appels "
                + "s'activeront ici.",
            "shell.needsCheckoutCta": "Terminer le paiement",
            "shell.externalRefresh": "C'est fait — actualiser",
            "shell.bootstrapFailed": "Impossible de charger votre espace de travail.",

            "shell.navForYou": "Pour vous",
            "shell.navInbox": "Boîte de réception",
            "shell.navLou": "Lou",
            "shell.navMore": "Plus",
            "shell.phoneLine": "Ligne téléphonique",
            "shell.sourceLine": "Ligne d’origine",
            "shell.allPhoneLines": "Toutes les lignes",
            "shell.navPlanner": "Planificateur",
            "shell.plannerSchedule": "Horaire",
            "shell.plannerWorkload": "Charge de travail",
            "shell.plannerRoutes": "Itinéraires",
            "shell.louOverview": "Vue d’ensemble",
            "shell.louActivity": "Activité",
            "shell.louOverviewDescription": "Lou rédige des brouillons et des notes pour votre équipe. Il n’écrit jamais à un client de lui-même.",
            "shell.louOn": "Activé",
            "shell.louThisMonth": "{count} ce mois-ci",
            "shell.louLimitReached": "La limite de ce mois-ci est atteinte. Le compte repart le 1er.",
            "shell.louTurnOn": "Activer",
            "shell.louTurnOnAria": "Activer : {name}",
            "shell.louReplyName": "Rédiger une réponse",
            "shell.louReplyHow": "Dans une conversation, appuyez sur « {button} ». Modifiez ce que vous voulez avant d’envoyer.",
            "shell.louCatchUpName": "Résumer une longue conversation",
            "shell.louCatchUpHow": "Appuyez sur « {button} » pour voir ce qui a été demandé, ce que votre équipe a répondu et ce qui reste à régler.",
            "shell.louTaskName": "Remplir une tâche",
            "shell.louTaskHow": "Créez une tâche à partir d’un message. L’adresse et la date qu’il mentionne sont remplies, à vérifier.",
            "shell.louTranscriptName": "Transcrire un message vocal",
            "shell.louTranscriptHow": "Lisez ce que l’appelant a dit à côté de l’enregistrement, dans Appels.",
            "shell.louIntakeName": "Dégager la demande d’un appelant",
            "shell.louIntakeHow": "Affiche la demande et l’adresse au-dessus du message vocal, pour les connaître avant de rappeler.",
            "shell.louWrapupName": "Noter votre appel",
            "shell.louWrapupHow": "Après un appel, appuyez sur le micro dans la zone de note et dites ce qui s’est passé.",
            "shell.louActivityEmpty": "Aucune prise en charge de message vocal pour le moment.",
            "shell.navCalls": "Appels",
            "shell.navTasks": "Tâches",
            "shell.navContacts": "Contacts",
            "shell.newMessage": "Nouveau texto",
            "shell.you": "Vous",
            "shell.youUnread": "Vous, {count} notifications non lues",

            "shell.identityLine": "{name} · {role}",
            "shell.theme": "Thème",
            "shell.notifications": "Notifications",
            "shell.settings": "Paramètres",
            "shell.signOut": "Se déconnecter",
            "shell.unreadNew": "{count} nouvelles",
            "shell.workspaces": "Espaces de travail",
            "shell.currentWorkspace": "Actuel",
            "shell.copyNumber": "Copier le numéro",
            "shell.toastView": "Voir",
            "shell.inboundToastNewMessage": "Nouveau message",
            "shell.inboundToastLine": "{who} : {snippet}",
            "shell.inboundToastSentMessage": "A envoyé un message",
            "shell.inboundToastSentOne": "A envoyé {noun}",
            "shell.inboundToastSentMany": "A envoyé {count} {noun}",
            "shell.inboundToastImageOne": "une photo",
            "shell.inboundToastImageMany": "photos",
            "shell.inboundToastAudioOne": "un message audio",
            "shell.inboundToastAudioMany": "messages audio",
            "shell.inboundToastVideoOne": "une vidéo",
            "shell.inboundToastVideoMany": "vidéos",
            "shell.inboundToastContactOne": "une fiche de contact",
            "shell.inboundToastContactMany": "fiches de contact",
            "shell.inboundToastCalendarOne": "une invitation d'agenda",
            "shell.inboundToastCalendarMany": "invitations d'agenda",
            "shell.inboundToastDocumentOne": "un PDF",
            "shell.inboundToastDocumentMany": "PDF",
            "shell.inboundToastTextOne": "un fichier texte",
            "shell.inboundToastTextMany": "fichiers texte",
            "shell.inboundToastFileOne": "une pièce jointe",
            "shell.inboundToastFileMany": "pièces jointes",

            "shell.updateReadyTitle": "Une nouvelle version de Loonext est prête",
            "shell.updateReadyBody": "Mettez à jour pour obtenir les derniers correctifs.",
            "shell.updateAction": "Mettre à jour",
            "shell.updateDismiss": "Masquer l'avis de mise à jour",
            "shell.updateBlockTitle": "Loonext a besoin d'une mise à jour",
            "shell.updateBlockBody":
                "Cette version ne peut plus se connecter en toute sécurité. "
                + "Mettez à jour pour continuer.",
            "shell.updateBlockAction": "Mettre à jour Loonext",
            "shell.updateVersion": "Vous utilisez {version}",
            "shell.updateUnknownVersion": "une version inconnue",
            "shell.updateMinimum": " · {version} ou plus récente est requise",

            "shell.handOverAction": "Confier ce téléphone à quelqu'un d'autre",
            "shell.handOverTitle": "Confier ce téléphone ?",
            "shell.handOverConfirm": "Se déconnecter et tout effacer",
            "shell.handOverCancel": "Rester connecté",
            "shell.handOverBody":
                "Vous serez déconnecté et tout ce qui vient de cet espace de travail "
                + "quittera ce téléphone : les conversations, les coordonnées de vos "
                + "clients et les compteurs de messages non lus. La prochaine personne "
                + "se connectera en son propre nom.",
            "shell.handOverUnsentOne":
                "Un message n'est pas encore envoyé et sera supprimé. Si c'est "
                + "important, restez connecté jusqu'à ce que vous ayez du signal.",
            "shell.handOverUnsentMany":
                "{count} messages ne sont pas encore envoyés et seront supprimés. "
                + "S'ils sont importants, restez connecté jusqu'à ce que vous ayez du signal.",

            "shell.lockHeadlineInbox":
                "Déverrouillez pour voir votre boîte de réception",
            "shell.lockHeadlineFinish": "Déverrouillez pour terminer l'activation",
            "shell.lockBody": "Les conversations de vos clients sont sur ce téléphone.",
            "shell.lockAction": "Déverrouiller",
            "shell.lockPromptSubtitle":
                "Les conversations de vos clients sont sur ce téléphone",
            "shell.lockCannotEnable":
                "Configurez d'abord un code d'accès, Face ID ou Touch ID sur ce téléphone — "
                + "sans cela, il n'y a rien à vous demander.",
            "shell.lockedCover": "Verrouillé",

            "shell.orientationInboxTitle": "Une boîte de réception, toute l'équipe",
            "shell.orientationInboxBody":
                "Chaque texto que vos clients envoient arrive ici, et toute l'équipe "
                + "peut le voir. Rien ne reste sans réponse dans le téléphone d'une "
                + "seule personne.",
            "shell.orientationNumberTitle": "Vous répondez au nom de l'entreprise",
            "shell.orientationNumberBody":
                "Vos réponses partent du numéro de l'espace de travail, alors les "
                + "clients n'obtiennent jamais votre numéro personnel. Si un numéro "
                + "n'est pas partagé avec vous, les paramètres vous disent lequel et "
                + "pourquoi.",
            "shell.orientationNotesTitle": "Les notes restent à l'interne",
            "shell.orientationNotesBody":
                "Basculez le rédacteur en mode Note et seule l'équipe la voit — "
                + "jamais le client. Mentionnez un coéquipier dans une note et elle "
                + "arrive dans son Pour vous.",
            "shell.orientationNotificationsTitle":
                "Vous choisissez quand nous vous avertissons",
            "shell.orientationNotificationsBody":
                "Vous joignez un espace de travail qui a déjà du trafic. Activez les "
                + "notifications pour le travail qui vous est destiné, et modifiez-les "
                + "quand vous voulez dans les paramètres.",
            "shell.orientationSays": "{name} dit",
            "shell.orientationTheySaid": "On a écrit",
            "shell.orientationSkip": "Passer",
            "shell.orientationNext": "Suivant",
            "shell.orientationStartWorking": "Commencer à travailler",
            "shell.orientationStepOf": "Étape {index} sur {total}",

            "shell.notificationsTurnOn": "Activer les notifications",
            "shell.notificationsNotNow": "Pas maintenant",
            "shell.primerTitle": "Voulez-vous être averti quand du travail arrive ?",
            "shell.primerBody":
                "Nous vous avertirons pour les nouveaux textos de clients, les appels "
                + "manqués et le travail qui vous est attribué — rien d'autre. Vous "
                + "pouvez changer ce qui vous parvient, et quand, dans les paramètres.",

            "shell.languageTitle": "Votre langue",
            "shell.languageDescription":
                "La langue dans laquelle cette application vous est présentée. Chaque "
                + "membre de l'équipe choisit la sienne, alors la changer ici ne change "
                + "rien pour les autres.",
            "shell.languageSameAsPhone": "Comme mon téléphone",
            "shell.languageFollowingDevice": "En ce moment, c'est {language}.",
            "shell.languageNotCustomers":
                "Ce n'est pas la langue des textos envoyés à vos clients. Celle-là "
                + "appartient à l'espace de travail, sous Espace de travail.",
            "shell.languageSaved": "Langue mise à jour.",

            "shell.country": "Pays",
            "shell.countryNotSet": "Non défini",
            "shell.countrySearch": "Rechercher un pays",
            "shell.countryNoMatch": "Aucun pays ne correspond à « {query} ».",

            // ── When calling itself refuses ───────────────────────────────────
            "shell.ringing": "Sonnerie…",
            "shell.callRoutingBlocked": "Numéro bloqué",
            "shell.callRoutingLineBusy": "Ligne occupée",
            "shell.callRoutingScreened": "Filtré comme pourriel",
            "shell.callRoutingAfterHours": "Hors des heures, personne de garde",
            "shell.callRoutingPaused": "Ligne en pause",
            "shell.callRoutingOverCap": "Limite d'appels atteinte",
            "shell.callRoutingNobodyReachable": "Aucun téléphone n'a pu sonner",
            "shell.navTrash": "Corbeille",
            "trash.title": "Corbeille",
            "trash.description": "Les conversations, messages, appels et messages vocaux supprimés attendent ici pendant 30 jours, puis ils sont effacés définitivement.",
            "trash.emptyTitle": "La corbeille est vide",
            "trash.emptyBody": "Quand quelqu'un supprime une conversation, un message, un appel ou un message vocal, il attend ici pendant 30 jours.",
            "trash.kindConversation": "Conversation",
            "trash.kindMessage": "Message",
            "trash.kindNote": "Note",
            "trash.kindCall": "Appel",
            "trash.kindVoicemail": "Message vocal",
            "trash.kindContact": "Contact",
            "trash.contactDeleted": "Contact déplacé dans la corbeille",
            "trash.unknownContact": "Contact inconnu",
            "trash.messageCountOne": "{count} message",
            "trash.messageCountMany": "{count} messages",
            "trash.noSnippet": "Aucun texte",
            "trash.callOutcomeAnswered": "Répondu",
            "trash.callOutcomeMissed": "Manqué",
            "trash.callOutcomeVoicemail": "Allé à la boîte vocale",
            "trash.callWithVoicemail": "Comprend un message vocal",
            "trash.voicemailLength": "Message vocal de {seconds} s",
            "trash.deletedByLine": "Supprimé {when} par {who}",
            "trash.deletedByUnknown": "Supprimé {when}",
            "trash.someone": "quelqu'un",
            "trash.you": "vous",
            "trash.daysLeftMany": "{count} jours restants",
            "trash.daysLeftOne": "1 jour restant",
            "trash.daysLeftToday": "Effacé d'ici un jour",
            "trash.restore": "Restaurer",
            "trash.restoreAria": "Restaurer {what}",
            "trash.deleteForever": "Supprimer définitivement",
            "trash.deleteForeverAria": "Supprimer {what} définitivement",
            "trash.loadMore": "Afficher plus",
            "trash.loadingMore": "Chargement…",
            "trash.keep": "Le garder",
            "trash.moveToTrash": "Mettre à la corbeille",
            "trash.sourceDeleteBody": "Vous pouvez restaurer cet élément depuis la corbeille pendant 30 jours.",
            "trash.linkedJobErase": "La tâche nº {number} est liée à cet élément. Si vous conservez une tâche, sa date, son équipe, ses commentaires et ses fichiers restent. Son titre, sa description et son adresse sont effacés lors de la suppression définitive de cet élément.",
            "trash.linkedJobLoadFailed": "Impossible de vérifier la tâche liée.",
            "trash.linkedJob": "Tâche liée nº {number}",
            "trash.includesJob": "Inclut la tâche nº {number}",
            "trash.deleteMessage": "Supprimer le message",
            "trash.deleteMessageOnly": "Supprimer le texto seulement",
            "trash.deleteMessageAndJob": "Supprimer le texto et la tâche",
            "trash.deleteNote": "Supprimer la note",
            "trash.deleteNoteOnly": "Supprimer la note seulement",
            "trash.deleteNoteAndJob": "Supprimer la note et la tâche",
            "trash.deleteCall": "Supprimer l’appel",
            "trash.deleteCallOnly": "Supprimer l’appel seulement",
            "trash.deleteCallAndJob": "Supprimer l’appel et la tâche",
            "trash.deleteForeverTitle": "Supprimer définitivement?",
            "trash.deleteForeverBody": "{what} sera effacé maintenant, avec ses enregistrements, photos et transcriptions. Cette action est irréversible et personne ne pourra le restaurer. Les désabonnements et les dossiers de facturation sont conservés.",
            "trash.deleteForeverConfirm": "Supprimer définitivement",
            "trash.restored": "Restauré",
            "trash.restoredOneMissed": "Restauré. Un texto programmé a dépassé son heure d’envoi.",
            "trash.restoredManyMissed": "Restauré. {count} textos programmés ont dépassé leur heure d’envoi.",
            "trash.deletedForever": "Supprimé définitivement",
            "shell.callActionMessage": "Texto",
            "shell.callActionCallBack": "Rappeler",
            "shell.callActionContact": "Contact",
            "shell.callActionAddContact": "Ajouter le contact",
            "shell.callActionTask": "Tâche",
            "shell.callActionDetails": "Détails",
            "shell.callActionMessageFor": "Envoyer un texto à {name}",
            "shell.callActionCallBackFor": "Rappeler {name}",
            "shell.howItEnded": "Comment il s'est terminé",
            "shell.openConversation": "Ouvrir la conversation",
            "shell.viewContact": "Voir le contact",
            "shell.allCalls": "Tous les appels",
            "shell.loadingCall": "Chargement de l'appel",
            "shell.voicemail": "Message vocal",
            "shell.directionLabel": "Sens",
            "shell.directionOutgoing": "Sortant",
            "shell.directionIncoming": "Entrant",
            "shell.numberLabel": "Numéro",
            "shell.placedBy": "Placé par",
            "shell.answeredBy": "Répondu par",
            "shell.startedLabel": "Début",
            "shell.endedLabel": "Fin",
            "shell.callerVerified": "Appelant vérifié",
            "shell.callerVerifiedYes": "Oui",
            "shell.callerVerifiedPartly": "Partiellement ({attestation})",
            "shell.whyNoPhoneRang": "Pourquoi aucun téléphone n'a sonné",
            "shell.outcomeInProgress": "En cours",
            "shell.outcomeAnswered": "Répondu",
            "shell.outcomeNoAnswer": "Sans réponse",
            "shell.outcomeLeftVoicemail": "A laissé un message vocal",
            "shell.outcomeMissed": "Manqué",
            "shell.callHistoryVoicemail": "Message vocal",
            "shell.callHistoryYouCalled": "Vous avez appelé",
            "shell.callHistoryPlacedBy": "{name} a appelé",
            "shell.callHistoryAnsweredBy": "Répondu par {name}",
            "shell.callHistoryCalling": "Appel en cours…",
            "shell.callDurationHours": "{count} h",
            "shell.callDurationMinutes": "{count} min",
            "shell.callDurationSeconds": "{count} s",
            "shell.transcriptRecordingLost": "Le client a commencé à laisser un message vocal, mais l'enregistrement n'a pas été conservé.",
            "shell.transcriptNoVoicemail": "Aucun message vocal n'a été laissé sur cet appel.",
            "shell.transcriptNoWords": "Nous n'avons distingué aucun mot dans celui-ci. L'enregistrement se lit toujours.",
            "shell.transcriptNotYet": "Ce message vocal n'a pas encore été transcrit. Le lire s'en chargera.",
            "shell.callEndedCallerHungUp": "L'appelant a raccroché",
            "shell.callEndedNoAnswerInTime": "Personne n'a répondu à temps",
            "shell.callEndedDeclinedByEveryone": "Tout le monde a refusé",
            "shell.callEndedNobodyReachable": "Aucun téléphone n'a pu sonner",
            "shell.callEndedRejectedBlocked": "Numéro bloqué",
            "shell.callEndedRejectedOverLimit": "Limite d'appels atteinte",
            "shell.callEndedLinePaused": "Ligne en pause",
            "shell.callEndedStuckCallCleanedUp": "L'appel ne répondait plus et a été terminé",
            "shell.callEndedIntentExpired": "Le transfert a expiré",
            "shell.callEndedVoicemailFailed": "Le message vocal n'a pas pu être enregistré",
            "shell.callEndedCarrierRefused": "L'opérateur a refusé l'appel",
            "shell.callEndedPlacerHungUp": "Raccroché de notre côté",
            "shell.callEndedCustomerHungUp": "Le client a raccroché",
            "shell.withMember": "Avec {who}",
            "shell.onTheLine": "En ligne",
            "shell.leavingVoicemail": "Laisse un message vocal",
            "shell.callingTemporarilyUnavailable":
                "Les appels sont temporairement indisponibles.",
            "shell.callingNotReady":
                "Les appels ne sont pas encore prêts. Réessayez dans un moment.",
            "shell.tooManyCalls": "Vous avez déjà deux appels en cours.",
            "shell.callStartFailedPleaseRetry":
                "Impossible de lancer l'appel. Veuillez réessayer.",
            "shell.lineUnreachable": "Impossible de joindre la ligne. Veuillez réessayer.",
            "shell.phoneConnectFailed":
                "Impossible de connecter votre téléphone. Vérifiez votre connexion "
                + "et réessayez.",

            "shell.pushCallTitle": "Appel entrant",
            "shell.pushCallBody": "Quelqu'un appelle le numéro de votre entreprise.",
            "shell.pushGenericBody": "Vous avez une nouvelle notification.",
            "shell.pushReply": "Répondre",

            "shell.copyTranscript": "Copier la transcription",
        ]
    )
}

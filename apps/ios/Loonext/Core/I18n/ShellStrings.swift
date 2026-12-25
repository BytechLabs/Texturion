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
/// Product names (Loonext, Stripe, Telnyx, Lou, Google, Apple) and the carrier
/// keywords are never translated: a carrier matches on them.
enum ShellStrings {
    static let section = AppStrings.Section(
        name: "ShellStrings",
        en: [
            // #228 — the Wi-Fi-only photo setting, named by packages/shared.
            "shell.meteredHint": "You're on mobile data. Tap to load the full-size photo.",
            "shell.wifiOnlyLabel": "Full-size photos on Wi-Fi only",
            "shell.offline": "You’re offline.",
            "shell.offlineKept": "You’re offline. What you did is saved and sends by itself.",
            "shell.serverUnreachable": "Can’t reach Loonext right now. Trying again.",
            "shell.wifiOnlyDescription":
                "Everything else still loads. On mobile data, tap a photo to see it full size.",
            // ── The front door (#166) ─────────────────────────────────────────
            "shell.authContinueGoogle": "Continue with Google",
            "shell.authOr": "or",
            "shell.authEmail": "Email",
            "shell.authPassword": "Password",
            "shell.authShowPassword": "Show password",
            "shell.authHidePassword": "Hide password",
            "shell.authName": "Your name",
            "shell.authSignIn": "Sign in",
            "shell.authSigningIn": "Signing in…",
            "shell.authForgot": "Forgot password?",
            "shell.authSignUpTitle": "Create your account",
            "shell.authPasswordHint": "At least 8 characters.",
            "shell.authCreateAccount": "Create account",
            "shell.authCreating": "Creating account…",
            "shell.authBackToSignIn": "Back to sign in",
            // {terms} and {policy} are the two names under it, drawn as links.
            "shell.authLegal": "By continuing you agree to the {terms} and the {policy}.",
            "shell.authLegalTerms": "Terms",
            "shell.authLegalTermsPage": "https://loonext.com/legal/terms",
            "shell.authLegalUsePolicy": "Acceptable Use Policy",
            "shell.authLegalUsePolicyPage": "https://loonext.com/legal/aup",
            "shell.authCheckEmailTitle": "Check your email",
            "shell.authCodeSentTo": "We sent a code to {email}.",
            "shell.authResetCodeSentTo":
                "If an account exists for {email}, we sent it a code.",
            "shell.authCodeCheckSpam": "No email yet? Check your spam folder.",
            "shell.authEmailedCodeLabel": "Code from the email",
            "shell.authCodeResend": "Send a new code",
            "shell.authCodeResendIn": "Send a new code in {seconds} s",
            "shell.authCodeResent": "We sent a new code. Only the newest one works.",
            "shell.authUseAnotherEmail": "Use a different email",
            "shell.authResetTitle": "Reset your password",
            "shell.authResetSub": "We'll email you a code.",
            "shell.authSendCode": "Send code",
            "shell.authSending": "Sending…",
            "shell.authNewPasswordTitle": "Choose a new password",
            "shell.authNewPassword": "New password",
            "shell.authSavePassword": "Save password",
            "shell.authNotNow": "Not now",
            /*
             * The fallbacks, used only when a failure arrives with nothing to say.
             * The refusals people can do something about have our own sentence
             * below; every other one renders the server's.
             */
            "shell.authSignInFailed": "Sign-in failed.",
            "shell.authSignUpFailed": "Sign-up failed.",
            "shell.authCodeNotSent": "Couldn't send the code. Try again shortly.",
            "shell.authNewPasswordFailed": "Couldn't save your password. Try again shortly.",
            "shell.authErrInvalidCredentials": "That email or password isn't right. Try again.",
            "shell.authErrEmailTaken": "You already have an account with this email. Sign in instead.",
            "shell.authErrWeakPassword": "That password is easy to guess or has leaked online. Choose a different one with at least 8 characters.",
            "shell.authErrSamePassword": "That's already your password. Pick a new one.",
            "shell.authErrCodeRefused":
                "That code isn't right or has expired. Check it, or send a new one.",
            "shell.authErrTooManyAttempts": "Too many attempts. Wait a minute and try again.",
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

            "shell.regBusinessDetailsNeeded": "Enter your business details for US texting",
            "shell.regTextingDetailsNeeded": "Finish your US texting setup",
            "shell.regFinishRegistration": "Continue setup",
            "shell.needsYouRegistrationRejected": "The carriers need a change before your US texts can go out",
            "shell.needsYouRegistrationSuspended": "The carriers stopped your US texts. We're sorting it out",
            "shell.needsYouRegistrationCode": "Enter the code we texted you to start texting the US",
            "shell.needsYouTransferRejected": "{number} can't move yet. Your old provider needs a change",
            "shell.needsYouTransferDocuments": "{number} can't move until you add two documents",
            "shell.needsYouTransferCampaign": "{number} can't text yet. Your old provider still has its texting",
            "shell.needsYouTextingFailed": "We couldn't turn on texting for {number}",
            "shell.needsYouFix": "Fix it",
            "shell.needsYouEnterCode": "Enter code",
            "shell.needsYouAddDocuments": "Add them",
            "shell.needsYouSeeMore": "See more",
            "shell.invitedTitle": "You're invited",
            "shell.joinCompany": "Join {company}",
            "shell.joining": "Joining…",
            "shell.aLoonextWorkspace": "a Loonext workspace",
            "shell.setUpOwnBusiness": "Set up my own business",
            "shell.workspaceClosed": "Closed",
            "shell.closedTitle": "{name} is closed",
            "shell.closedForOwner":
                "It will be erased on {date}. Until then you can reopen it and get everything "
                + "back, phone numbers included.",
            "shell.closedForCrew": "The owner can reopen it until {date}. After that it is erased.",
            "shell.closedPlanRenews": "Your plan picks up where it left off and renews on {date}.",
            "shell.reopenWorkspace": "Reopen {name}",
            "shell.reopening": "Reopening…",
            "shell.startNewWorkspace": "Start a new workspace",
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
            "shell.allPhoneLines": "All phone lines",
            "shell.louDescription": "Lou writes drafts and notes for your crew. It never texts a customer by itself.",
            "shell.louLimitReached": "This month’s limit is used up. It starts again on the 1st.",
            "shell.louNearLimit": "{used} of {cap} used this month.",
            "shell.louBusinessLabel": "What your business does",
            "shell.louBusinessHow": "Lou uses this in replies. Without it, Lou never says what you offer.",
            "shell.louBusinessPlaceholder": "For example: We paint houses in Calgary.",
            "shell.louOwnersOnly": "Only owners and admins can change these.",
            "shell.louReplyName": "Draft a reply",
            "shell.louReplyHow": "In a conversation, press “{button}”. Change anything before you send.",
            "shell.louCatchUpName": "Catch up on a long conversation",
            "shell.louCatchUpHow":
                "Press “{button}” to see what was asked, what your crew said and what is still open. Internal notes are left out.",
            "shell.louTaskName": "Fill in a task",
            "shell.louTaskHow": "Make a task from a message. The address and due date it mentions are filled in for you to check.",
            "shell.louTranscriptName": "Write out a voicemail",
            "shell.louTranscriptHow": "Read what the caller said beside the recording, in Calls.",
            "shell.louIntakeName": "Pick out what a caller needs",
            "shell.louIntakeHow": "Shows the request and the address above the voicemail, so you know both before you call back.",
            "shell.louWrapupName": "Write down your call notes",
            "shell.louWrapupHow":
                "After a call, press the microphone in the note box and say what happened. It records only you, never the call.",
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
            "shell.identityLine": "{name}, {role}",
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
            "shell.updateMinimum": ", {version} or newer is required",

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
            "shell.lockCannotEnable": "Set a passcode, Face ID or Touch ID on this phone first.",
            /**
             * The one word on the app-switcher card. iOS-only: Android sets
             * `FLAG_SECURE` and gets a blank from the system instead.
             */
            "shell.lockedCover": "Locked",

            /*
             * ── The joining member's orientation (#286/#521) ──────────────────
             *
             * The website and the other phone say the same words, held together by
             * `packages/shared/src/member-orientation-copy.test.ts`.
             */
            "shell.orientationTitle": "Welcome to {workspace}",
            "shell.orientationInbox": "Your crew shares one inbox for every text and call.",
            "shell.orientationNumber": "Customers see the business number, not yours.",
            "shell.orientationNotes": "Notes are for the crew. Customers never see them.",
            "shell.orientationNotifications": "We can notify you about the texts, calls and tasks meant for you.",
            "shell.orientationSays": "{name} says",
            "shell.orientationTheySaid": "They said",
            "shell.orientationStartWorking": "Start working",

            // ── The notification ask, standalone and at the end of the flow ───
            "shell.notificationsTurnOn": "Turn on notifications",
            "shell.notificationsNotNow": "Not now",
            "shell.primerTitle": "Know when a customer texts or calls",
            "shell.primerBody":
                "We can notify you about new texts, missed calls and tasks assigned "
                + "to you. You can change this in Settings.",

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
            "shell.offlineKept": "Vous êtes hors ligne. Ce que vous avez fait est gardé et partira tout seul.",
            "shell.serverUnreachable": "Impossible de joindre Loonext pour l’instant. Nouvel essai en cours.",
            "shell.wifiOnlyDescription":
                "Tout le reste se charge. Sur les données mobiles, touchez une photo pour la "
                + "voir en pleine résolution.",
            "shell.authContinueGoogle": "Continuer avec Google",
            "shell.authOr": "ou",
            "shell.authEmail": "Courriel",
            "shell.authPassword": "Mot de passe",
            "shell.authShowPassword": "Afficher le mot de passe",
            "shell.authHidePassword": "Masquer le mot de passe",
            "shell.authName": "Votre nom",
            "shell.authSignIn": "Se connecter",
            "shell.authSigningIn": "Connexion…",
            "shell.authForgot": "Mot de passe oublié ?",
            "shell.authSignUpTitle": "Créez votre compte",
            "shell.authPasswordHint": "Au moins 8 caractères.",
            "shell.authCreateAccount": "Créer un compte",
            "shell.authCreating": "Création du compte…",
            "shell.authBackToSignIn": "Retour à la connexion",
            "shell.authLegal": "En continuant, vous acceptez les {terms} et la {policy}.",
            "shell.authLegalTerms": "Conditions",
            "shell.authLegalTermsPage": "https://loonext.com/fr/conditions-utilisation",
            "shell.authLegalUsePolicy": "Politique d'utilisation acceptable",
            "shell.authLegalUsePolicyPage": "https://loonext.com/fr/utilisation-acceptable",
            "shell.authCheckEmailTitle": "Vérifiez vos courriels",
            "shell.authCodeSentTo": "Nous avons envoyé un code à {email}.",
            "shell.authResetCodeSentTo":
                "Si un compte existe pour {email}, nous lui avons envoyé un code.",
            "shell.authCodeCheckSpam": "Rien reçu ? Vérifiez vos courriels indésirables.",
            "shell.authEmailedCodeLabel": "Code reçu par courriel",
            "shell.authCodeResend": "Envoyer un nouveau code",
            "shell.authCodeResendIn": "Envoyer un nouveau code dans {seconds} s",
            "shell.authCodeResent":
                "Nous avons envoyé un nouveau code. Seul le plus récent fonctionne.",
            "shell.authUseAnotherEmail": "Utiliser un autre courriel",
            "shell.authResetTitle": "Réinitialisez votre mot de passe",
            "shell.authResetSub": "Nous vous enverrons un code par courriel.",
            "shell.authSendCode": "Envoyer le code",
            "shell.authSending": "Envoi…",
            "shell.authNewPasswordTitle": "Choisissez un nouveau mot de passe",
            "shell.authNewPassword": "Nouveau mot de passe",
            "shell.authSavePassword": "Enregistrer le mot de passe",
            "shell.authNotNow": "Pas maintenant",
            "shell.authSignInFailed": "La connexion a échoué.",
            "shell.authSignUpFailed": "La création du compte a échoué.",
            "shell.authCodeNotSent": "Impossible d'envoyer le code. Réessayez dans un instant.",
            "shell.authNewPasswordFailed":
                "Impossible d'enregistrer votre mot de passe. Réessayez dans un instant.",
            "shell.authErrInvalidCredentials":
                "Ce courriel ou ce mot de passe n'est pas le bon. Réessayez.",
            "shell.authErrEmailTaken":
                "Vous avez déjà un compte avec ce courriel. Connectez-vous plutôt.",
            "shell.authErrWeakPassword":
                "Ce mot de passe est facile à deviner ou a fuité en ligne. Choisissez-en un autre d'au moins 8 caractères.",
            "shell.authErrSamePassword": "C'est déjà votre mot de passe. Choisissez-en un nouveau.",
            "shell.authErrCodeRefused":
                "Ce code n'est pas le bon ou a expiré. Vérifiez-le ou envoyez-en un nouveau.",
            "shell.authErrTooManyAttempts": "Trop de tentatives. Attendez une minute et réessayez.",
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

            "shell.regBusinessDetailsNeeded": "Fournissez les renseignements sur votre entreprise pour les textos vers les États-Unis",
            "shell.regTextingDetailsNeeded": "Terminez la configuration des textos vers les États-Unis",
            "shell.regFinishRegistration": "Continuer la configuration",
            "shell.needsYouRegistrationRejected": "Les fournisseurs demandent une correction avant vos textos vers les États-Unis",
            "shell.needsYouRegistrationSuspended": "Les fournisseurs ont arrêté vos textos vers les États-Unis. Nous nous en occupons",
            "shell.needsYouRegistrationCode": "Entrez le code reçu par texto pour texter aux États-Unis",
            "shell.needsYouTransferRejected": "{number} est bloqué en route. Votre ancien fournisseur demande une correction",
            "shell.needsYouTransferDocuments": "Il manque deux documents pour transférer {number}",
            "shell.needsYouTransferCampaign": "{number} ne peut pas encore texter. Votre ancien fournisseur retient ses textos",
            "shell.needsYouTextingFailed": "Les textos n'ont pas pu être activés pour {number}",
            "shell.needsYouFix": "Corriger",
            "shell.needsYouEnterCode": "Entrer le code",
            "shell.needsYouAddDocuments": "Les ajouter",
            "shell.needsYouSeeMore": "En savoir plus",
            "shell.invitedTitle": "Vous êtes invité",
            "shell.joinCompany": "Rejoindre {company}",
            "shell.joining": "Adhésion…",
            "shell.aLoonextWorkspace": "un espace de travail Loonext",
            "shell.setUpOwnBusiness": "Configurer ma propre entreprise",
            "shell.workspaceClosed": "Fermé",
            "shell.closedTitle": "{name} est fermé",
            "shell.closedForOwner":
                "Cet espace de travail sera effacé le {date}. D’ici là, vous pouvez le rouvrir "
                + "et tout retrouver, y compris vos numéros de téléphone.",
            "shell.closedForCrew":
                "Le propriétaire peut le rouvrir jusqu’au {date}. Ensuite, il sera effacé.",
            "shell.closedPlanRenews": "Votre forfait reprend là où il en était et se renouvelle le {date}.",
            "shell.reopenWorkspace": "Rouvrir {name}",
            "shell.reopening": "Réouverture…",
            "shell.startNewWorkspace": "Créer un nouvel espace de travail",
            "shell.bootstrapFailed": "Impossible de charger votre espace de travail.",

            "shell.navForYou": "Pour vous",
            "shell.navInbox": "Boîte de réception",
            "shell.navLou": "Lou",
            "shell.navMore": "Plus",
            "shell.phoneLine": "Ligne téléphonique",
            "shell.allPhoneLines": "Toutes les lignes",
            "shell.louDescription": "Lou rédige des brouillons et des notes pour votre équipe. Il n’écrit jamais à un client de lui-même.",
            "shell.louLimitReached": "La limite de ce mois-ci est atteinte. Le compte repart le 1er.",
            "shell.louNearLimit": "{used} sur {cap} utilisés ce mois-ci.",
            "shell.louBusinessLabel": "Ce que fait votre entreprise",
            "shell.louBusinessHow":
                "Lou s’en sert dans ses réponses. Sans cette phrase, il ne dit jamais ce que vous offrez.",
            "shell.louBusinessPlaceholder": "Par exemple : Nous peignons des maisons à Calgary.",
            "shell.louOwnersOnly": "Seuls les propriétaires et les administrateurs peuvent modifier ces réglages.",
            "shell.louReplyName": "Rédiger une réponse",
            "shell.louReplyHow": "Dans une conversation, appuyez sur « {button} ». Modifiez ce que vous voulez avant d’envoyer.",
            "shell.louCatchUpName": "Résumer une longue conversation",
            "shell.louCatchUpHow":
                "Appuyez sur « {button} » pour voir ce qui a été demandé, ce que votre équipe a répondu et ce qui reste à régler. Les notes internes sont laissées de côté.",
            "shell.louTaskName": "Remplir une tâche",
            "shell.louTaskHow": "Créez une tâche à partir d’un message. L’adresse et la date qu’il mentionne sont remplies, à vérifier.",
            "shell.louTranscriptName": "Transcrire un message vocal",
            "shell.louTranscriptHow": "Lisez ce que l’appelant a dit à côté de l’enregistrement, dans Appels.",
            "shell.louIntakeName": "Dégager la demande d’un appelant",
            "shell.louIntakeHow": "Affiche la demande et l’adresse au-dessus du message vocal, pour les connaître avant de rappeler.",
            "shell.louWrapupName": "Noter votre appel",
            "shell.louWrapupHow":
                "Après un appel, appuyez sur le micro dans la zone de note et dites ce qui s’est passé. Il n’enregistre que vous, jamais l’appel.",
            "shell.navCalls": "Appels",
            "shell.navTasks": "Tâches",
            "shell.navContacts": "Contacts",
            "shell.newMessage": "Nouveau texto",
            "shell.you": "Vous",
            "shell.youUnread": "Vous, {count} notifications non lues",

            "shell.identityLine": "{name}, {role}",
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
            "shell.updateMinimum": ", {version} ou plus récente est requise",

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
                "Configurez d'abord un code d'accès, Face ID ou Touch ID sur ce téléphone.",
            "shell.lockedCover": "Verrouillé",

            "shell.orientationTitle": "Bienvenue chez {workspace}",
            "shell.orientationInbox":
                "Votre équipe partage une seule boîte de réception pour les textos et les appels.",
            "shell.orientationNumber": "Les clients voient le numéro de l'entreprise, pas le vôtre.",
            "shell.orientationNotes": "Les notes sont pour l'équipe. Les clients ne les voient jamais.",
            "shell.orientationNotifications":
                "Nous pouvons vous aviser des textos, des appels et des tâches qui vous concernent.",
            "shell.orientationSays": "{name} dit",
            "shell.orientationTheySaid": "On a écrit",
            "shell.orientationStartWorking": "Commencer à travailler",

            "shell.notificationsTurnOn": "Activer les notifications",
            "shell.notificationsNotNow": "Pas maintenant",
            "shell.primerTitle": "Sachez quand un client vous écrit ou vous appelle",
            "shell.primerBody":
                "Nous pouvons vous aviser des nouveaux textos, des appels manqués et "
                + "des tâches qui vous sont assignées. Vous pouvez changer cela dans "
                + "les paramètres.",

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

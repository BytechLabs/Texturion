package com.loonext.android.core.i18n

/**
 * #228 — the second half of Settings: numbers, the team, usage, and everything
 * a workspace configures once and then argues about later.
 *
 * The register is the one `CommonStrings` sets out: Quebec French,
 * VOUVOIEMENT, accents spelled normally, a normal space before `:`. Product
 * names (Loonext, Stripe, Telnyx, Lou) and the carrier keywords (STOP, HELP,
 * START, URGENT) are NEVER translated — a carrier matches on those literally,
 * and a helpful translation of "STOP" is a customer who cannot opt out.
 *
 * Two things in this section are worth knowing before adding to it:
 *
 * - **Some sentences are assembled from a stem and a tail.** A switch that a
 *   member may read but not change says so at the END of its own description,
 *   rather than in a second line somewhere else. Splitting it means the long
 *   part is written once instead of twice, which is the only version that
 *   cannot drift between the two halves.
 * - **The carrier's and the registry's own words are not here.** A rejection
 *   reason, a Stripe requirement, an API refusal — each is rendered verbatim
 *   because it is somebody else's sentence, and a translation of it here would
 *   be a second copy that goes stale the moment they reword theirs.
 */
object SettingsMoreStrings : AppStrings.Section {
    override val en = mapOf(
        // -- Notifications ---------------------------------------------------
        "settingsMore.leadChaseLabel" to "Tell the whole crew after {minutes} minutes",
        "settingsMore.leadChaseSupporting" to
            "When the person a conversation is assigned to hasn't replied. During business " +
            "hours only.",
        "settingsMore.pushContentLabel" to "Show message text on lock screens",
        "settingsMore.pushContentSupporting" to
            "When off, notifications show who wrote but not the message.",
        "settingsMore.notifTeamTitle" to "For everyone on your team",
        // The two ways the sentence above finishes. A clause rather than a
        // whole second copy of the paragraph, so the long half is written once.
        "settingsMore.emailUnreachableTitle" to "We can't email you at {email}",
        "settingsMore.emailBouncingBody" to
            "Emails to this address are bouncing, so we've stopped sending them. " +
            "Push notifications still work. If the address was mistyped, fix it " +
            "in your account first, then tell us to try again.",
        "settingsMore.emailRetryQueued" to
            "We'll try that address again on your next notification.",
        "settingsMore.emailRetrying" to "Trying…",
        "settingsMore.emailRetryAction" to "Try this address again",
        "settingsMore.emailComplainedBody" to
            "This address reported our email as spam, so we've stopped sending to " +
            "it for good. Push notifications still work. To get email again, " +
            "change your account to a different address.",

        // -- On call ---------------------------------------------------------
        "settingsMore.onCallTitle" to "On call",
        "settingsMore.onCallChecking" to "Checking the rota…",
        "settingsMore.onCallEndShift" to "End shift",
        "settingsMore.onCallPut" to "Put somebody on call",
        "settingsMore.onCallAlone" to "It's only you here, so every call comes to you.",
        "settingsMore.onCallUpcoming" to "{name}, {start} to {end}",
        "settingsMore.onCallNowOn" to "{name} is on call",
        "settingsMore.someone" to "Someone",
        "settingsMore.remove" to "Remove",

        // -- One number's own clock and identity ------------------------------
        "settingsMore.loading" to "Loading…",
        // "Use the workspace's" rather than "Clear": clear implies empty, and
        // empty is the one thing it cannot mean — the line goes back to the
        // workspace's greeting rather than falling silent.
        "settingsMore.inheritSame" to "Same as your workspace",
        "settingsMore.inheritSameNamed" to "Same as your workspace ({value})",
        "settingsMore.inheritUse" to "Use the workspace's",
        "settingsMore.numberHoursTitle" to "When this number is open",
        "settingsMore.numberHoursIntro" to
            "The after-hours reply on this number follows this clock. " +
            "Leave it alone and it follows your workspace.",
        "settingsMore.timezone" to "Timezone",
        "settingsMore.chooseTimezone" to "Choose a timezone",
        "settingsMore.roleLabel" to "Role",
        "settingsMore.openHours" to "Open hours",
        "settingsMore.numberIdentityTitle" to "How this number answers",
        "settingsMore.numberIdentityIntro" to
            "Anything you leave alone follows your workspace. Change one " +
            "here and it only affects this number.",
        "settingsMore.voicemailVoice" to "Voicemail voice",
        "settingsMore.writtenGreeting" to "The written greeting, read aloud",
        "settingsMore.recordingFallbackHint" to
            "A recording that will not play falls back to the " +
            "words below, so a caller never hears silence.",
        "settingsMore.afterHoursCalls" to "After-hours calls",
        "settingsMore.afterHoursRingEveryone" to "Ring everyone",
        "settingsMore.afterHoursOnCallOnly" to "Ring only whoever's on call",
        "settingsMore.afterHoursVoicemail" to "Send to voicemail",
        "settingsMore.afterHoursHint" to
            "Outside this number's hours. If nobody is on call, “Ring only " +
            "whoever's on call” rings everyone.",
        "settingsMore.ringHow" to "How the phones ring",
        "settingsMore.ringAll" to "All at once",
        "settingsMore.ringInTurn" to "One at a time",
        "settingsMore.ringHowLong" to "How long they ring",
        "settingsMore.ringSeconds" to "{seconds} seconds",
        "settingsMore.lineNameTitle" to "Name for this number",
        "settingsMore.lineNameHint" to
            "Used in the greeting, on missed-call texts, and " +
            "wherever this number introduces itself.",
        "settingsMore.voicemailGreetingTitle" to "Voicemail greeting",
        "settingsMore.voicemailGreetingHint" to
            "What a caller hears when nobody picks up.",
        "settingsMore.afterHoursReplyTitle" to "After-hours reply",
        "settingsMore.afterHoursReplyHint" to
            "The text sent when somebody messages this number outside your hours.",
        "settingsMore.missedCallBackTitle" to "Text back a missed caller",
        "settingsMore.missedCallBackHint" to
            "Sent from this number when a call goes unanswered.",
        "settingsMore.missedCallTextTitle" to "Missed-call text",
        "settingsMore.missedCallTextHint" to
            "What a caller gets when nobody picks up and they hang up.",

        // -- Picking a number ------------------------------------------------
        "numberPicker.areaCode" to "City or area code",
        "numberPicker.exampleUs" to "Denver or 720",
        "numberPicker.exampleCa" to "Toronto or 416",
        "numberPicker.noMatch" to "No US or Canadian area code matches that.",
        "numberPicker.assigned" to "You'll get a ({code}) number",
        "numberPicker.assignedNearby" to
            "No ({code}) numbers right now, so you'll get one nearby",
        "numberPicker.assignedNote" to
            "Canadian carriers show the exact number once it's yours. If ({code}) " +
            "runs out, you'll get one nearby.",
        "numberPicker.nearby" to "No ({code}) numbers right now. These are nearby.",
        "numberPicker.none" to "No numbers here right now. Try another city or area code.",
        "numberPicker.noneWithDigits" to
            "No numbers with {digits} right now. Try fewer digits.",
        "numberPicker.more" to "Show more",
        "numberPicker.byDigits" to "Search by digits",
        "numberPicker.digits" to "Digits you'd like",
        "numberPicker.order" to "Get this number",
        "numberPicker.ordering" to "Ordering…",

        // -- The numbers a workspace holds -----------------------------------
        "settingsMore.yourNumber" to "Your number",
        "settingsMore.noNumberYet" to
            "No number yet. It's created automatically when your subscription starts.",
        "settingsMore.areaCodeIs" to "Area code {areaCode}",
        // Loonext is the product's name, so it is the same word in both.
        "settingsMore.phoneNumberClipLabel" to "Phone number",
        "settingsMore.copyNumber" to "Copy number",
        "settingsMore.numberCopied" to "Number copied.",
        "settingsMore.numberUnreliable" to
            "Messages from this number aren't arriving reliably",
        "settingsMore.chooseNumber" to "Choose a number",
        "settingsMore.chooseNumberFinish" to "Choose a number to finish setup",
        "settingsMore.whoCanUse" to "Who can use this number",
        "settingsMore.release" to "Release",
        "settingsMore.statusSettingUp" to "Setting up",
        "settingsMore.statusOnHold" to "On hold",
        "settingsMore.statusActionNeeded" to "Action needed",
        "settingsMore.statusFailed" to "Couldn't set up",
        "settingsMore.releaseTitle" to "Release {number}?",
        "settingsMore.releaseConfirm" to "Release number",
        "settingsMore.keepNumber" to "Keep the number",
        "settingsMore.typeToConfirm" to "Type {text} to confirm",
        "settingsMore.numberReleased" to "{number} released.",
        "settingsMore.codeSent" to "Sent. Check your email.",
        "settingsMore.numberBeingSetUp" to "Your number is being set up.",
        "settingsMore.setupRestarted" to "Setup restarted. You won't be charged again.",
        "settingsMore.addNumber" to "Add a number",
        "settingsMore.addNumberNew" to "Get a new number",
        "settingsMore.addNumberNewIncluded" to "Included in your plan.",
        "settingsMore.addNumberNewPrice" to "{price} a month.",
        "settingsMore.addNumberPaidNote" to
            "{price} a month, charged from today. All your numbers share your plan's messages.",
        "settingsMore.addNumberBringNote" to "Free. It keeps working until the switch.",
        "settingsMore.addNumberLandline" to "Add texting to a landline",
        "settingsMore.addNumberLandlineNote" to "Calls stay with your current carrier.",
        "settingsMore.addNumberNeedsRoom" to
            "To bring a number or add texting to a landline, you need a free number in your " +
            "plan. They're all in use.",
        "settingsMore.addNumberAllInUse" to "Your plan's numbers are all in use. {reason}",
        "settingsMore.seePlans" to "See plans",
        // The reason is the server's own sentence, so it arrives already worded.

        // -- Who can use one number ------------------------------------------
        "settingsMore.thisNumber" to "this number",
        "settingsMore.whoCanUseNumber" to "Who can use {number}?",
        "settingsMore.adminsAlwaysUse" to
            "Owners and admins can always use every number.",
        "settingsMore.noMembersToPick" to
            "No active members to pick. Everyone else on the team is an owner or admin.",
        "settingsMore.teammate" to "Teammate",
        "settingsMore.levelText" to "Can text",
        "settingsMore.levelNote" to "View & notes only",
        "settingsMore.pickAtLeastOne" to "Pick at least one person, or choose Everyone.",
        "settingsMore.accessUpdated" to "Access to {number} updated.",
        "settingsMore.accessEveryone" to "Everyone",
        "settingsMore.accessEveryoneDetail" to "The whole team can text, like today.",
        "settingsMore.accessMembersView" to "Members: view & notes only",
        "settingsMore.accessMembersViewDetail" to
            "Members can read and add notes, but not text. Admins still text.",
        "settingsMore.accessAdmins" to "Admins only",
        "settingsMore.accessAdminsDetail" to "Members can't see this number at all.",
        "settingsMore.accessUsers" to "Specific people",
        "settingsMore.accessUsersDetail" to "Only the people you pick. Admins still text.",
        "settingsMore.whatYouReach" to "What you can reach",
        "settingsMore.whatYouReachDesc" to
            "Some of this workspace's numbers are not shared with " +
            "you. Here is which, and what decided it.",
        "settingsMore.aNumber" to "A number",

        // -- Who owns the workspace ------------------------------------------
        /*
         * #228 — a handover in flight, which is the one place in Settings
         * where a person has a DEADLINE and a veto. Read in the wrong
         * language it reads as something that has already happened.
         */
        "settingsMore.ownershipOffered" to "Ownership has been offered to {name}.",
        "settingsMore.ownershipAskedToTakeOver" to
            "{name} has asked to take over this workspace.",
        "settingsMore.ownershipOfferExpires" to
            "Nothing changes until they accept. The offer expires {when}.",
        "settingsMore.ownershipWaitOver" to
            "The waiting period is over. They can complete this at any time.",
        "settingsMore.ownershipCompletesAt" to
            "This completes {when} unless the owner stops it. Stopping it " +
            "takes effect immediately.",
        /*
         * Same call, same outcome, two readers: an owner is vetoing something
         * aimed at them, and a recipient is turning something down.
         */
        "settingsMore.ownershipStopThis" to "Stop this",
        "settingsMore.ownershipTitle" to "Ownership",
        "settingsMore.ownershipDesc" to
            "The owner controls billing, the spending cap, and your numbers. " +
            "Only they can hand that on.",
        "settingsMore.owner" to "Owner",
        "settingsMore.you" to "You",
        "settingsMore.aTeammate" to "a teammate",
        "settingsMore.aTeammateCapital" to "A teammate",
        "settingsMore.them" to "them",
        "settingsMore.nobody" to "Nobody",
        "settingsMore.nobodyNamed" to "Nobody named",
        "settingsMore.backupOwner" to "Backup owner",
        "settingsMore.backupOwnerExplain" to
            "If you ever can't get in — you lose your email, or worse — this is the " +
            "one person who can ask to take over. They wait a week, you can stop " +
            "it with one click, and everyone gets told. Nothing changes today.",
        "settingsMore.inviteBackupFirst" to
            "Invite someone first — a backup has to be on the team.",
        "settingsMore.backupCleared" to "Backup owner cleared.",
        "settingsMore.backupSet" to "{name} is your backup owner.",
        "settingsMore.handOverTitle" to "Hand the workspace over",
        "settingsMore.handOverNote" to
            "They have to accept. You stay on the team as an admin.",
        "settingsMore.chooseTeammate" to "Choose a teammate",
        "settingsMore.handItOver" to "Hand it over",
        "settingsMore.handToTitle" to "Hand this workspace to {name}?",
        "settingsMore.handOverBody" to
            "Nothing changes until they accept. When they do, they control " +
            "billing, the spending cap, and your numbers — and you stay on the team " +
            "as an admin. You can cancel any time before they accept, and everyone " +
            "will be told either way.",
        "settingsMore.offerIt" to "Offer it",
        "settingsMore.offeredTo" to "Offered to {name}. They have 7 days to accept.",
        "settingsMore.youAreBackup" to "You are the backup owner",
        "settingsMore.claimExplain" to
            "If the owner can't act, you can ask to take over. They get a week to " +
            "stop it, and everyone on the team is told straight away.",
        "settingsMore.askTakeOver" to "Ask to take over",
        "settingsMore.claimTitle" to "Ask to take over this workspace?",
        "settingsMore.claimBody" to
            "The owner will be emailed straight away and can stop this with one " +
            "click for the next 7 days. Everyone on the team is told too. If nobody " +
            "stops it, you can complete the takeover after 7 days. Only do this if " +
            "the owner genuinely cannot act.",
        "settingsMore.claimAsked" to "Asked. The owner has 7 days to stop it.",
        "settingsMore.nowOwn" to "You now own this workspace.",
        "settingsMore.handoverStopped" to "Stopped. Nothing changed hands.",
        "settingsMore.acceptOwnership" to "Accept ownership",
        "settingsMore.completeTakeover" to "Complete the takeover",

        // -- Getting paid ----------------------------------------------------
        // The title and "Stripe still needs:" are PaymentsStrings' already; a
        // second copy here would be the drift the catalogue exists to prevent.
        "settingsMore.onlyOwnerConnectsBank" to
            "Only the owner can connect the bank account. Once they " +
            "have, you can open Stripe from here to issue refunds " +
            "and read payouts.",
        "settingsMore.opening" to "Opening…",
        "settingsMore.payouts" to "Payouts",
        "settingsMore.payoutsOn" to "On — money reaches your bank",
        "settingsMore.payoutsOff" to "Stripe has not switched payouts on yet",
        "settingsMore.chargedIn" to "Charged in",
        "settingsMore.stripeDashboardNote" to
            "Refunds, receipts and payout history all live in your Stripe " +
            "dashboard. We never hold your money and we take nothing on " +
            "top of what you charge — Stripe's own card fee is the only " +
            "deduction.",

        // -- Bringing a number in from another carrier -----------------------
        "settingsMore.stateLabel" to "State",
        "settingsMore.provinceLabel" to "Province",
        "settingsMore.zipLabel" to "ZIP code",
        "settingsMore.postalLabel" to "Postal code",
        "settingsMore.portStepInProgress" to ", in progress",
        "settingsMore.portFormIntro" to
            "Enter these exactly as they appear on your current carrier's bill. " +
            "Mismatches are the top cause of rejections.",
        "settingsMore.accountHolder" to "Account holder",
        "settingsMore.authorizedPerson" to "Authorized person",
        "settingsMore.accountNumber" to "Account number",
        "settingsMore.portWirelessNote" to
            "Get the transfer PIN for this mobile number from your current carrier.",
        "settingsMore.transferPin" to "Transfer PIN",
        "settingsMore.streetAddress" to "Street address",
        "settingsMore.city" to "City",
        "settingsMore.bringNumber" to "Bring your existing number",
        "settingsMore.portTransferring" to "Transferring to Loonext",
        "settingsMore.portSwitchDateUnknown" to "your switch-over date",
        "settingsMore.portStepSubmittedLabel" to "Transfer requested",
        "settingsMore.portStepDateConfirmedLabel" to "Switch-over date confirmed",
        "settingsMore.portStepNumberSwitchedLabel" to "Number switched",
        "settingsMore.portStepTextingLiveLabel" to "Texting live",
        "settingsMore.portStepDone" to ", done",
        "settingsMore.portStepUpcoming" to ", upcoming",
        "settingsMore.portStateSubmitted" to
            "Transfer in progress. We've sent the request to your current carrier. They usually " +
            "respond within a couple of business days. Your number still works on your old " +
            "carrier for now.",
        "settingsMore.portStateFocConfirmed" to
            "Locked in. Your number switches to Loonext on {date}. Nothing works differently " +
            "until then. We'll email you when it switches.",
        "settingsMore.portStateNumberSwitched" to
            "Your number moved to Loonext. We're turning on texting now, usually about 10 " +
            "minutes, occasionally a business day or two. We'll email you the moment it's ready.",
        "settingsMore.portStateMessagingException" to
            "Your number moved over, but texting is taking a bit longer. Your old provider " +
            "hasn't released the texting routing yet. We're escalating with the carrier on your " +
            "behalf; this usually clears within a business day or two and there's nothing you " +
            "need to do.",
        "settingsMore.portStateAssignmentBlocked" to
            "One more step: ask your previous texting provider to remove {number} from their " +
            "carrier campaign, then we'll finish connecting it. We'll retry automatically once " +
            "they do.",
        "settingsMore.portStateDocumentsPending" to
            "Almost there. Upload your signed authorization (LOA) and a recent bill, then submit " +
            "the transfer to your carrier.",
        "settingsMore.portOwnerSubmits" to
            "An owner or admin uploads the documents and submits the transfer.",
        "settingsMore.portAskOwnerToFix" to
            "Ask an owner or admin to fix the flagged details and resubmit.",
        "settingsMore.bridgeNumber" to "Temporary number while you wait: {number}.",
        "settingsMore.transferSubmitted" to "Transfer submitted to the carriers.",
        "settingsMore.submitting" to "Submitting…",
        "settingsMore.submitTransfer" to "Submit transfer",
        "settingsMore.fixResubmit" to "Fix and resubmit",
        "settingsMore.cancelTransfer" to "Cancel transfer",
        "settingsMore.cancelTransferTitle" to "Cancel this transfer?",
        "settingsMore.cancelTransferBody" to
            "Your number stays with your current carrier and nothing changes " +
            "there. You can start a new transfer any time.",
        "settingsMore.keepItGoing" to "Keep it going",
        "settingsMore.transferCancelled" to "Transfer cancelled.",
        "settingsMore.beforeSwitch" to "Before your number switches",
        // The order is the copy here: cancelling early is the one mistake that
        // can genuinely lose the number, so it stays first in both languages.
        "settingsMore.cutoverKeepOld" to "Keep your old service active.",
        "settingsMore.cutoverKeepOldDetail" to
            "Cancelling before the transfer finishes can release the number back to " +
            "the carrier, and that is the one way to genuinely lose it.",
        "settingsMore.cutoverExport" to "Export your message history.",
        "settingsMore.cutoverExportDetail" to
            "The number moves, your old conversations do not.",
        "settingsMore.cutoverTellCrew" to "Tell the crew the switch date.",
        "settingsMore.cutoverTellCrewDetail" to
            "From that morning, calls and texts arrive in this inbox instead of the " +
            "old one.",
        "settingsMore.cutoverTextsTrail" to "Expect texting to trail calls.",
        "settingsMore.cutoverTextsTrailDetail" to
            "Voice and texting can finish on different clocks, so texts may take an " +
            "extra day. We will tell you when both are live.",
        "settingsMore.loaUploaded" to "Signed authorization uploaded.",
        "settingsMore.billUploaded" to "Carrier bill uploaded.",
        "settingsMore.portDocsNote" to "PDF, PNG, or JPEG, up to 10 MB each.",
        "settingsMore.portDocCaTemplate" to "Download the Canadian authorization template",
        "settingsMore.replaceLoa" to "Replace authorization",
        "settingsMore.uploadLoa" to "Upload authorization",
        "settingsMore.replaceBill" to "Replace bill",
        "settingsMore.uploadBill" to "Upload bill",
        "settingsMore.uploading" to "Uploading…",
        "settingsMore.numberToTransfer" to "Number to transfer",
        "settingsMore.phoneSample" to "(416) 555-0182",
        "settingsMore.notPortable" to "That number can't be transferred automatically.",
        "settingsMore.canBeTransferred" to "{number} can be transferred.",
        "settingsMore.wirelessRequires" to
            " It's a mobile number, so a transfer PIN and ID check are required.",
        "settingsMore.mayNotText" to
            "Heads up: this number may not support texting after the " +
            "transfer. Calls will still work.",
        "settingsMore.wantBridge" to "Give me a temporary number while it transfers",
        "settingsMore.wantBridgeSupporting" to
            "Optional. Texting starts right away on the " +
            "temporary number; your own number takes over when the " +
            "transfer completes.",
        "settingsMore.enterFullNanp" to "Enter a full 10-digit US or Canadian number.",
        "settingsMore.checking" to "Checking…",
        "settingsMore.checkNumber" to "Check the number",
        "settingsMore.transferCreated" to
            "Transfer created. Upload the two documents to submit it.",
        "settingsMore.creating" to "Creating…",
        "settingsMore.createTransfer" to "Create the transfer",
        "settingsMore.reenterSecrets" to
            "The account number and PIN are never shown back for security. " +
            "Re-enter them.",
        "settingsMore.transferResubmitted" to "Transfer resubmitted.",
        "settingsMore.resubmitting" to "Resubmitting…",
        "settingsMore.resubmit" to "Resubmit",

        // -- A carrier or registry refusal -----------------------------------
        // The refusal ITSELF stays the carrier's own words; only our framing
        // around it is here.
        "settingsMore.subjectTransfer" to "transfer",
        "settingsMore.subjectRegistration" to "registration",
        "settingsMore.rejectionUnknownWhat" to
            "The carrier turned down this {subject} and did not say why in a way " +
            "we can translate.",
        "settingsMore.rejectionUnknownFix" to
            "Check the details below against your official registration paperwork, " +
            "and reply to us if nothing looks wrong.",
        "settingsMore.carrierSaid" to "The carrier said: {reason}",
        "settingsMore.takeMeToIt" to "Take me to it",
        "settingsMore.getHelp" to "Get help from us",

        // -- You, your account, and this device ------------------------------
        "settingsMore.yourName" to "Your name",
        "settingsMore.yourNameDesc" to
            "Shown to teammates on messages, notes, tasks, and the members list.",
        "settingsMore.nameLength" to "1 to 80 characters.",
        "settingsMore.nameSaved" to "Name saved.",
        "settingsMore.theme" to "Theme",
        "settingsMore.themeSystem" to "System",
        "settingsMore.themeLight" to "Light",
        "settingsMore.themeDark" to "Dark",
        "settingsMore.account" to "Account",
        "settingsMore.signedInAs" to "Signed in as {email}.",
        "settingsMore.signedOut" to "You're signed out.",
        "settingsMore.changeEmail" to "Change email",
        "settingsMore.newEmail" to "New email",
        "settingsMore.enterNewEmail" to "Enter your new email address.",
        "settingsMore.emailConfirmSent" to
            "Check both inboxes. Confirmation links went to your old " +
            "and new address. Nothing changes until you confirm.",
        "settingsMore.sending" to "Sending…",
        "settingsMore.sendConfirmLinks" to "Send confirmation links",
        "settingsMore.passwordTooShort" to "Use at least 8 characters.",
        "settingsMore.passwordUpdated" to "Password updated.",
        "settingsMore.newPassword" to "New password",
        "settingsMore.atLeast8" to "At least 8 characters.",
        "settingsMore.reauthCodeNote" to
            "To confirm it's you, we emailed you a one-time code. Enter it here " +
            "and save again.",
        "settingsMore.codeFromEmail" to "Code from the email",
        "settingsMore.savePassword" to "Save password",
        "settingsMore.signOut" to "Sign out",
        "settingsMore.signOutThisDevice" to "Sign out on this device",

        // -- US carrier registration (10DLC) ---------------------------------
        "settingsMore.textingRegistration" to "Texting registration",
        "settingsMore.textingRegistrationDesc" to
            "US carriers must approve your business before you can text US numbers. " +
            "It usually takes a few days.",
        "settingsMore.businessIdentity" to "Your business",
        "settingsMore.messagingCampaign" to "Your texts",
        "settingsMore.resubmitRegistration" to "Resubmit registration",
        "settingsMore.submitRegistration" to "Submit registration",
        "settingsMore.registrationResubmitted" to "Registration resubmitted.",
        "settingsMore.resubmitNoChanges" to "Resubmit without changes",
        "settingsMore.onlyAdminsRegistration" to
            "Only owners and admins can change registration.",
        "settingsMore.usTexting" to "US texting",
        "settingsMore.starting" to "Starting…",
        "settingsMore.notNow" to "Not now",
        "settingsMore.regNotStarted" to "Not started",
        "settingsMore.regApproved" to "Approved",
        "settingsMore.regRejected" to "Rejected",
        "settingsMore.regInReview" to "In review",
        "settingsMore.regApprovedOn" to "Approved {date}. You can text US customers.",
        "settingsMore.regLive" to "US texting is live.",
        "settingsMore.regDeactivated" to
            "US texting is paused while your subscription is inactive. Resubscribing restarts " +
            "carrier approval automatically.",
        "settingsMore.regDraftLine" to "Not sent yet",
        "settingsMore.regWaitsForBusiness" to "Carriers read these once your business is approved",
        "settingsMore.agoSuffix" to " {ago}",
        "settingsMore.submittedSuffix" to ", sent {ago}",
        "settingsMore.solePropPin" to
            "We texted a 6-digit code to your mobile. Enter it to finish registering.",
        "settingsMore.sixDigitPin" to "6-digit code",
        "settingsMore.otpVerified" to "Verified. Carriers are reviewing your registration.",
        "settingsMore.verify" to "Verify",
        "settingsMore.newPinSent" to "A new code is on its way.",
        "settingsMore.resendPin" to "Send a new code",

        // -- The registration form -------------------------------------------
        "settingsMore.editDetails" to "Edit your details",
        "settingsMore.enterDetails" to "Enter your details",
        "settingsMore.editTexts" to "Edit your texts",
        "settingsMore.hasEin" to "Do you have an EIN?",
        "settingsMore.hasBusinessNumber" to "Do you have a business number?",
        "settingsMore.hasIdYes" to "Yes",
        "settingsMore.hasIdNo" to "No",
        "settingsMore.oneNumberLimit" to "Without one, carriers allow you a single phone number.",
        "settingsMore.firstName" to "Legal first name",
        "settingsMore.lastName" to "Legal last name",
        "settingsMore.legalBusinessName" to "Legal business name",
        "settingsMore.knownBusinessName" to "Business name customers know",
        "settingsMore.einLabel" to "EIN",
        "settingsMore.businessNumberLabel" to "Business number",
        "settingsMore.contactEmail" to "Contact email",
        "settingsMore.contactPhone" to "Contact phone",
        "settingsMore.mobileForCode" to "Mobile for the verification text",
        "settingsMore.websiteOptional" to "Website (optional)",
        "settingsMore.industry" to "Kind of work",
        "settingsMore.verticalProfessional" to "Professional & home services",
        "settingsMore.verticalConstruction" to "Construction & trades",
        "settingsMore.verticalAgriculture" to "Agriculture & landscaping",
        "settingsMore.verticalRetail" to "Retail",
        "settingsMore.verticalHospitality" to "Hospitality, food & travel",
        "settingsMore.verticalRealEstate" to "Real estate & property",
        "settingsMore.verticalHealthcare" to "Healthcare & wellness",
        "settingsMore.verticalTransportation" to "Transportation & moving",
        "settingsMore.verticalEducation" to "Education",
        "settingsMore.verticalFinancial" to "Financial services",
        "settingsMore.verticalInsurance" to "Insurance",
        "settingsMore.verticalLegal" to "Legal",
        "settingsMore.verticalTechnology" to "Technology",
        "settingsMore.verticalManufacturing" to "Manufacturing",
        "settingsMore.verticalEnergy" to "Energy & utilities",
        "settingsMore.verticalCommunication" to "Communications & media",
        "settingsMore.verticalEntertainment" to "Entertainment & events",
        "settingsMore.verticalHumanResources" to "Staffing & HR",
        "settingsMore.verticalPostal" to "Postal & delivery",
        "settingsMore.verticalNgo" to "Nonprofit",
        "settingsMore.verticalGovernment" to "Government",
        "settingsMore.verticalPolitical" to "Political",
        "settingsMore.verticalGambling" to "Gambling",
        "settingsMore.campaignIntro" to "What carriers read about your texts",
        "settingsMore.howCustomersOptIn" to "How customers agree to texts",
        "settingsMore.sampleText1" to "A text you'd send",
        "settingsMore.sampleText2" to "Another text you'd send",
        "settingsMore.changeCarrierTexts" to "Change",
        "settingsMore.defaultOptIn" to
            "Customers text or call our business, ask us to text them in person or " +
            "by phone, or request a text on our website. We never send marketing " +
            "blasts.",
        "settingsMore.defaultSample1" to
            "Hi, it's {name}. We can fit you in tomorrow between 9 and 11am. Does " +
            "that still work for you?",
        "settingsMore.defaultSample2" to
            "{name} here. Your quote is ready. Reply YES to book it, or text us with " +
            "any questions.",
        "settingsMore.registrationSubmitted" to
            "Submitted. We'll email you when carriers approve it.",
        // One message at a time, and the field's name is substituted in — see
        // the note in `firstProblem`.
        "settingsMore.enterField" to "Enter {field}.",
        "settingsMore.fieldTooLong" to "Keep {field} under {max} characters.",
        "settingsMore.fieldKnownName" to "the business name customers know",
        "settingsMore.fieldStreet" to "the street address",
        "settingsMore.fieldCity" to "the city",
        "settingsMore.fieldState" to "the state",
        "settingsMore.fieldProvince" to "the province",
        "settingsMore.fieldZip" to "the ZIP code",
        "settingsMore.fieldPostal" to "the postal code",
        "settingsMore.fieldFirstName" to "your first name",
        "settingsMore.fieldLastName" to "your last name",
        "settingsMore.fieldLegalName" to "your legal business name",
        "settingsMore.enterContactEmail" to "Enter a contact email address.",
        "settingsMore.enterContactPhone" to "Enter a contact phone number.",
        "settingsMore.enterMobileForCode" to
            "Enter a US or Canadian mobile number; it gets the verification text.",
        "settingsMore.enterEin" to "Enter your 9-digit EIN (numbers only, dashes ok).",
        "settingsMore.enterCra" to "Enter your CRA business number.",
        "settingsMore.enterWebsite" to
            "Enter a web address (e.g. mikesplumbing.com) or leave it blank.",
        "settingsMore.optInTooShort" to
            "Carriers need at least 40 characters here: describe how customers " +
            "ask you to text them.",
        "settingsMore.optInTooLong" to
            "Keep the opt-in description under 2,048 characters.",
        "settingsMore.sampleTooShort" to
            "Each sample needs at least 20 characters: a real text you'd send.",
        "settingsMore.sampleTooLong" to "Keep each sample under 1,024 characters.",

        // -- Paying for a year -----------------------------------------------
        "settingsMore.prepaidYearOpenTitle" to "Your plan is paid until {date}",
        "settingsMore.prepaidYearTitle" to "Pay for a year",
        "settingsMore.prepaidYearOffer" to
            "Pay {price} now instead of {monthly} over {months} months. That's about " +
            "{perDay} a day, and you save {saving}.",
        "settingsMore.prepaidYearExtras" to
            "Extra texts, extra numbers and add-ons are still billed each month.",
        "settingsMore.prepaidYearPayAction" to "Pay {price}",

        // -- Referrals -------------------------------------------------------
        // The card's other words are in DomainStrings, shared with the ask.
        "settingsMore.freeMonthEarned" to "1 free month earned so far.",
        "settingsMore.freeMonthsEarned" to "{count} free months earned so far.",

        // -- Appointment reminders -------------------------------------------
        "settingsMore.remindersTitle" to "Appointment reminders",
        "settingsMore.remindersDesc" to "A text to the customer before each appointment.",
        "settingsMore.remindersOffBody" to "Reminders are off.",
        "settingsMore.remindersRemovedUnsaved" to
            "You removed every reminder. They still go out until you save.",
        "settingsMore.remindersSetUp" to "Set up reminders",
        "settingsMore.remindersAddAnother" to "Add another",
        "settingsMore.remindersSave" to "Save reminders",
        "settingsMore.discard" to "Discard",
        "settingsMore.remindersBodyLabel" to "What it says",
        "settingsMore.remindersNowOff" to
            "Reminders are off. Nothing will go out automatically.",
        "settingsMore.remindersSaved" to "Saved. New tasks will carry these reminders.",
        "settingsMore.remindersUpdatingOne" to "Saved. Reminders for one booked task are being updated.",
        "settingsMore.remindersUpdatingMany" to "Saved. Reminders for {count} booked tasks are being updated.",

        // -- The settings index ----------------------------------------------
        "settingsMore.sectionWorkspace" to "Workspace",
        "settingsMore.sectionWorkspaceBlurb" to "Name, business identification, timezone",
        "settingsMore.sectionHours" to "Business hours & away reply",
        "settingsMore.sectionHoursBlurb" to
            "When you're open, and what after-hours texters hear",
        "settingsMore.sectionCalling" to "Calling",
        "settingsMore.sectionCallingBlurb" to
            "Missed-call text-back, voicemail, screening, caller ID",
        "settingsMore.sectionTemplates" to "Templates & tags",
        "settingsMore.sectionTemplatesBlurb" to
            "Saved replies, and the tags you file conversations under",
        "settingsMore.sectionTeam" to "Team",
        "settingsMore.sectionTeamBlurb" to
            "Who can see and answer your customers' texts",
        "settingsMore.sectionNumbers" to "Numbers",
        "settingsMore.sectionNumbersBlurb" to
            "Your numbers, ports, text-enablement, registration",
        "settingsMore.sectionBlockedNumbers" to "Blocked numbers",
        "settingsMore.sectionBlockedNumbersBlurb" to "Their texts and calls go straight to spam",
        "settingsMore.blockedNumbersIntro" to
            "Texts and calls from these numbers go straight to spam.",
        "settingsMore.blockedNumbersEmpty" to "No blocked numbers",
        "settingsMore.blockedNumbersEmptyBody" to
            "Texts and calls from a number you block go straight to spam. Block one " +
            "from its conversation or contact page.",
        "settingsMore.blockedNumbersBy" to "Blocked by {name}, {date}",
        "settingsMore.blockedNumbersOn" to "Blocked {date}",
        "settingsMore.blockedNumbersReason" to "Reason: {reason}",
        "settingsMore.blockedNumbersUnblock" to "Unblock",
        "settingsMore.blockedNumbersBlock" to "Block",
        "settingsMore.sectionAuditLog" to "Audit log",
        "settingsMore.sectionAuditLogBlurb" to "Who changed what in the last 12 months",
        "settingsMore.auditPerson" to "Person",
        "settingsMore.auditChange" to "Change",
        "settingsMore.auditAllChanges" to "All changes",
        "settingsMore.auditWhen" to "When",
        "settingsMore.auditAnyTime" to "Any time",
        "settingsMore.auditLastWeek" to "Last 7 days",
        "settingsMore.auditKindTeam" to "Team",
        "settingsMore.auditKindCustomers" to "Customers",
        "settingsMore.auditKindDeletions" to "Deletions and exports",
        "settingsMore.auditKindNumbers" to "Phone numbers",
        "settingsMore.auditKindSettings" to "Settings",
        "settingsMore.auditKindBilling" to "Billing and account",
        "settingsMore.auditShowOlder" to "Show older",
        "settingsMore.auditEmpty" to "No changes yet",
        "settingsMore.auditEmptyBody" to
            "Changes to your team, numbers and settings show up here.",
        "settingsMore.auditNoMatch" to "No changes match",
        "settingsMore.auditExported" to "Audit log saved",
        "settingsMore.sectionUsage" to "Usage",
        "settingsMore.sectionUsageBlurb" to "Fair use, your spending cap, and the numbers",
        "settingsMore.sectionBilling" to "Billing",
        "settingsMore.sectionBillingBlurb" to "Plan, payment, and invoices",
        "settingsMore.sectionPayments" to "Getting paid",
        "settingsMore.sectionPaymentsBlurb" to
            "Take a deposit or a final payment straight from a conversation",
        "settingsMore.sectionNotifications" to "Notifications",
        "settingsMore.sectionNotificationsBlurb" to "Email and push for new conversations",
        // Lou is the assistant's name and Loonext is the product's — neither is
        // translated, on any client.
        "settingsMore.sectionAi" to "Lou",
        "settingsMore.sectionAiBlurb" to
            "Loonext's assistant: drafts replies and fills in task details",
        "settingsMore.sectionProfile" to "Profile & account",
        "settingsMore.sectionProfileBlurb" to "Your name, theme, email, and password",
        "settingsMore.sectionDevices" to "Signed-in devices",
        "settingsMore.sectionDevicesBlurb" to "Every browser and phone with access right now",
        "settingsMore.sectionHelp" to "Help",
        "settingsMore.sectionHelpBlurb" to "Get in touch when something isn't right",
        "settingsMore.searchPlaceholder" to "Search settings",
        "settingsMore.searchClear" to "Clear search",
        "settingsMore.searchEmpty" to "No setting matches \"{query}\".",
        "settingsMore.searchPath" to "{group} › {section}",
        "settingsMore.groupWorkspace" to "Business",
        "settingsMore.groupMessages" to "Messages",
        "settingsMore.groupPhone" to "Calls and numbers",
        "settingsMore.groupBilling" to "Billing and payments",
        "settingsMore.groupYou" to "You",
        "settingsMore.groupDevelopers" to "Developers",
        "settingsMore.groupSupport" to "Help and what's new",
        "settingsMore.sectionWhatsNew" to "What's new",
        "settingsMore.sectionWhatsNewBlurb" to "What shipped recently, and where to find it",
        "settingsMore.captionSpendingCap" to "Spending cap",
        "settingsMore.captionPacing" to "Pacing ahead",
        "settingsMore.captionFairUse" to "Fair use",
        "settingsMore.hubCapReached" to
            "Spending cap reached. Sending and calling are paused until you raise it.",
        "settingsMore.hubCapPercent" to
            "{percent}% of your spending cap used. Sending and calling pause at the cap.",
        "settingsMore.pacingMessages" to "Messages",
        "settingsMore.pacingMinutes" to "Calling minutes",
        "settingsMore.pacingBoth" to "Messages and calling minutes",
        "settingsMore.hubPacing" to "{subject} are pacing past your plan.",
        "settingsMore.hubPacingExtra" to " About {amount} extra at this pace.",
        "settingsMore.hubQuiet" to "Well within fair use this month.",
        "settingsMore.resetsToday" to "resets today",
        "settingsMore.resetsTomorrow" to "resets tomorrow",
        "settingsMore.resetsInDays" to "resets in {days} days",

        // -- Tags ------------------------------------------------------------
        "settingsMore.tagsTitle" to "Tags",
        "settingsMore.tagsDesc" to
            "What the crew has been tagging, and how often. The " +
            "quiet ones at the bottom are usually duplicates of something above.",
        "settingsMore.describe" to "Describe",
        "settingsMore.edit" to "Edit",
        "settingsMore.merge" to "Merge",
        "settingsMore.merging" to "Merging…",
        "settingsMore.tagDescribePlaceholder" to "What does this one mean?",
        // "never used" reads as a verdict; "0 threads" reads as a loading state.
        "settingsMore.tagNeverUsed" to "never used",
        "settingsMore.tagOneThread" to "1 conversation",
        "settingsMore.tagThreads" to "{count} conversations",
        "settingsMore.tagLastUsed" to " · last {ago}",
        "settingsMore.mergeTitle" to "Merge \"{tag}\" into another tag",
        "settingsMore.mergeBody" to
            "Every conversation tagged \"{tag}\" keeps its place under " +
            "the tag you pick, and this one goes away. Nothing is untagged.",
        // Said back in the direction people get backwards: "merge A into B" is
        // ambiguous to almost everybody, a sentence naming what survives is not.
        "settingsMore.mergeDirection" to
            "{uses} moves to \"{target}\". \"{tag}\" stops existing.",
        "settingsMore.mergedInto" to "Merged into \"{target}\".",
        "settingsMore.tagLockTitle" to "Who can create tags",
        "settingsMore.tagLockDesc" to
            "Anyone on the crew can add a tag by default. Lock it once " +
            "your list is the list.",
        "settingsMore.tagLockLabel" to "Only owners and admins can create tags",
        "settingsMore.tagLockSupporting" to
            "Everyone can still use every tag you already have. This only " +
            "stops new ones being invented mid-job.",
        "settingsMore.tagLockedNote" to
            "A tech who needs a category you do not have will leave the conversation " +
            "untagged rather than ask. Check the list below now and then.",

        // -- The team --------------------------------------------------------
        "settingsMore.members" to "Members",
        "settingsMore.membersDesc" to "Who can see and answer your customers' texts.",
        "settingsMore.removedHeading" to "Removed",
        "settingsMore.invites" to "Invites",
        "settingsMore.onlyAdminsInvite" to
            "Only owners and admins can invite or remove teammates.",
        "settingsMore.roleOwner" to "Owner",
        "settingsMore.roleAdmin" to "Admin",
        "settingsMore.roleMember" to "Member",
        "settingsMore.roleReadOnly" to "View only",
        "settingsMore.roleBookkeeper" to "Bookkeeper",
        "settingsMore.roleAdminBlurb" to
            "Everything except transferring ownership and closing the workspace",
        "settingsMore.roleReadOnlyBlurb" to
            "Can see conversations, cannot reply or change anything",
        "settingsMore.roleBookkeeperBlurb" to
            "Billing and invoices only; no access to conversations",
        "settingsMore.roleMemberBlurb" to
            "Read and answer customers; no billing, team or settings",
        "settingsMore.roleChanged" to "{name} is now {role}.",
        "settingsMore.giveUpAccessTitle" to "Give up your own access?",
        "settingsMore.makeMeRole" to "Make me {role}",
        "settingsMore.keepMyAccess" to "Keep my access",
        "settingsMore.nameYou" to "{name} (you)",
        "settingsMore.removedAgo" to "Removed {ago}",
        "settingsMore.joinedAgo" to "Joined {ago}",
        "settingsMore.numbersLink" to "Numbers",
        "settingsMore.removeTitle" to "Remove {name}?",
        "settingsMore.removeBody" to "They lose access now. Their messages stay.",
        "settingsMore.takesOver" to "Who takes over {work}?",
        "settingsMore.nobodyYet" to "Nobody yet",
        "settingsMore.taskOne" to "1 task",
        "settingsMore.taskMany" to "{count} tasks",
        "settingsMore.memberRemoved" to "{name} removed.",
        "settingsMore.inviteTeammate" to "Invite a teammate",
        "settingsMore.email" to "Email",
        "settingsMore.inviteNoteLabel" to "What to tell them (optional)",
        "settingsMore.inviteNotePlaceholder" to
            "You'll be running the Bathurst jobs. Text Dave before quoting anything big.",
        "settingsMore.inviteNoteOneShot" to
            "They see this once, when they join. You cannot change it after the " +
            "invite goes out.",
        "settingsMore.enterTeammateEmail" to "Enter the teammate's email address.",
        "settingsMore.inviteEmailFailed" to
            "We couldn't email that invite. Use Copy link below and share it yourself.",
        "settingsMore.inviteSentTo" to "Invite sent to {email}.",
        "settingsMore.inviting" to "Inviting…",
        "settingsMore.invite" to "Invite",
        "settingsMore.seatsFull" to
            "All seats are taken. Remove a teammate or revoke a pending invite first.",
        "settingsMore.seatsUsed" to "{used} of {limit} seats",
        "settingsMore.seatsUsedWithUpgrade" to "{used} of {limit} seats. Upgrade for more",
        "settingsMore.pendingInvites" to "Pending invites",
        "settingsMore.invitePending" to "{role} · {when}",
        "settingsMore.inviteExpired" to "Expired, doesn't hold a seat",
        "settingsMore.inviteExpires" to "Expires {date}",
        "settingsMore.inviteLinkClipLabel" to "Invite link",
        "settingsMore.inviteLinkCopied" to "Invite link copied.",
        "settingsMore.copyLink" to "Copy link",
        "settingsMore.inviteRevoked" to "Invite revoked.",
        "settingsMore.resendInvite" to "Resend",
        "settingsMore.inviteResent" to "Invite resent.",
        "settingsMore.revoking" to "Revoking…",
        "settingsMore.revoke" to "Revoke",
        "settingsMore.done" to "Done",
        "settingsMore.memberNumbersTitle" to "Numbers {name} can reach",
        "settingsMore.memberNumbersDesc" to
            "What they can do on each number, and the rule that decided it.",
        "settingsMore.memberAccessFailed" to "Couldn't load their access. Try again.",
        "settingsMore.noNumbersInWorkspace" to "This workspace has no numbers yet.",

        // -- Saved replies ---------------------------------------------------
        // The merge-field chips are `MergeFields.VARIABLES`', in the composer.
        "settingsMore.templatesIntro" to
            "Replies you type all the time, saved once. Tap Templates in the composer " +
            "to insert one. Anyone on the crew can add or change them.",
        "settingsMore.savedReplies" to "Saved replies",
        "settingsMore.noTemplatesYet" to
            "No templates yet. Save a reply you send often, then insert " +
            "it from Templates in the composer.",
        "settingsMore.createFirstTemplate" to "Create your first template",
        "settingsMore.newTemplate" to "New template",
        "settingsMore.editTemplate" to "Edit template",
        "settingsMore.createTemplate" to "Create template",
        "settingsMore.savedReply" to "Saved reply",
        "settingsMore.updatedJustNow" to "Updated just now",
        "settingsMore.updatedAgo" to "Updated {ago}",
        "settingsMore.updatedOn" to "Updated {when}",
        "settingsMore.updatedBy" to "{line} by {editor}",
        "settingsMore.templateName" to "Name",
        "settingsMore.templateNameSample" to "On my way",
        "settingsMore.templateMessage" to "Message",
        "settingsMore.templateMessageSample" to
            "On our way. See you in about 20 minutes.",
        "settingsMore.templateCounter" to "{used}/{max} · ",
        "settingsMore.oneSegmentPerSend" to "1 segment per send",
        "settingsMore.segmentsPerSend" to "{count} segments per send",
        "settingsMore.templateCategory" to "Category (optional)",
        "settingsMore.templateCategorySample" to "Quoting",
        "settingsMore.variablesTapToInsert" to "Variables: tap to insert",
        "settingsMore.previewFor" to "Preview for {name}",
        "settingsMore.templateCreated" to "Template created.",
        "settingsMore.templateSaved" to "Template saved.",
        "settingsMore.deleteTemplateTitle" to "Delete \"{name}\"?",
        "settingsMore.deleteTemplateBody" to
            "It disappears from the composer's Templates picker for the whole crew. " +
            "This can't be undone.",
        "settingsMore.keepIt" to "Keep it",
        "settingsMore.templateDeleted" to "Template deleted.",

        // -- Text-enabling a landline ----------------------------------------
        // The two ways a sentence above continues once the carrier's own reason
        // is or is not there. The reason itself is never translated.
        "settingsMore.fullStop" to ".",
        "settingsMore.plainBillUploaded" to "Bill uploaded.",
        "settingsMore.codeSentBySms" to "Code sent by text to your number.",
        "settingsMore.codeComingByCall" to
            "You'll get a call at your number with the code.",
        "settingsMore.textMeTheCode" to "Text me the code",
        "settingsMore.callMeInstead" to "Call me instead",
        "settingsMore.verificationCode" to "Verification code",
        "settingsMore.numberVerified" to "Number verified.",
        "settingsMore.landlineNumberLabel" to "Your landline or VoIP number",
        "settingsMore.textEnableDialogBody" to
            "Calls stay with your current carrier. It reviews the request, usually within a few " +
            "business days, and then texting starts.",
        "settingsMore.textEnableStartAction" to "Add texting",
        "settingsMore.textEnableStarted" to
            "We're adding texting. Upload your signed authorization and a recent bill next.",
        "settingsMore.hostedAdding" to "Adding texting",
        "settingsMore.hostedStatePending" to
            "Waiting on carrier review, typically a few business days. Calls keep working with " +
            "your current carrier the whole time.",
        "settingsMore.hostedStateActionRequired" to
            "The carrier needs your signed authorization (LOA) and a recent bill before it can " +
            "continue.",
        "settingsMore.hostedStateInProgress" to
            "Your documents are with the carrier for review. Nothing to do; texting turns on " +
            "here the moment it completes.",
        "settingsMore.hostedStateFailedFallback" to
            "The carrier couldn't complete this. Check your documents and resubmit.",
        "settingsMore.hostedOwnerUploads" to
            "An owner or admin uploads the authorization and bill.",
        "settingsMore.hostedAskOwnerToFix" to
            "Ask an owner or admin to fix the documents and resubmit.",
        "settingsMore.hostedDocsNote" to "PDF only, under 5 MB each.",
        "settingsMore.hostedVerifyBody" to
            "If the carrier asks for proof, get a one-time code at {number} (by text, or an " +
            "automated call if it can't receive texts) and enter it below.",
        "settingsMore.hostedResubmitted" to "Resubmitted. We'll run it past the carrier again.",
        "settingsMore.hostedRemoveTitle" to "Remove texting from {number}?",
        "settingsMore.hostedRemoveBody" to
            "This releases the number from Loonext: texting stops and its plan slot frees up. " +
            "Calls aren't affected; the number itself stays with your current carrier. Adding " +
            "texting again later means a fresh carrier review.",
        "settingsMore.hostedKeepTexting" to "Keep texting",
        "settingsMore.hostedRemoveTexting" to "Remove texting",
        "settingsMore.hostedTextingRemoved" to "Texting removed from {number}.",
        "settingsMore.hostedCancelAction" to "Stop adding texting",
        "settingsMore.hostedCancelTitle" to "Stop adding texting to {number}?",
        "settingsMore.hostedCancelBody" to
            "Your number is untouched; calls and service stay with your current carrier. You can " +
            "start again any time.",
        "settingsMore.hostedKeepGoing" to "Keep going",
        "settingsMore.hostedCancelled" to "We stopped adding texting.",

        // -- Two-factor ------------------------------------------------------
        "settingsMore.twoFactorTitle" to "Two-factor authentication",
        "settingsMore.twoFactorDesc" to
            "A code from an app, on top of your password. It is what stops a " +
            "stolen password becoming somebody texting your customers as you.",
        // #473 — the summary names WHICH kinds are on, because two can be.
        // These four are the shared rule's return values (mfa-factors.ts); a
        // catalogue whose names differ from those renders the key itself.
        "settingsMore.tfaAuthenticatorOn" to "Authenticator app is on",
        "settingsMore.tfaPasskeyOn" to "Passkey is on",
        "settingsMore.tfaBothOn" to "Passkey and authenticator app are on",
        "settingsMore.tfaOn" to "Two-factor authentication is on",
        // Offered from inside the already-on state, and only for the kind that
        // is missing: an option that does not apply is absent, not greyed out.
        "settingsMore.tfaAddPasskey" to "Add a passkey",
        "settingsMore.tfaAddAuthenticator" to "Add an authenticator app",
        "settingsMore.tfaUsePasskey" to "Use a passkey",
        "settingsMore.tfaPasskeyPitch" to
            "Use your fingerprint, face or screen lock as the second step. " +
            "Nothing to type and nothing to lose — it stays on this phone. We " +
            "will give you backup codes for the day the phone doesn't.",
        "settingsMore.tfaPasskeyFactorName" to "Passkey on Android",
        "settingsMore.tfaPasskeyFailed" to
            "Couldn't add a passkey. Try again, or use an authenticator app.",
        "settingsMore.oneRecoveryCodeLeft" to "1 recovery code left.",
        "settingsMore.recoveryCodesLeft" to "{count} recovery codes left.",
        "settingsMore.noRecoveryCodesLeft" to "No recovery codes left",
        "settingsMore.newRecoveryCodes" to "New recovery codes",
        "settingsMore.turnOff" to "Turn off",
        "settingsMore.twoFactorHow" to
            "You will add Loonext to an authenticator app — Google Authenticator, " +
            "1Password, whatever you already use — and enter the six-digit code " +
            "it shows. We will give you backup codes for the day you lose the phone.",
        "settingsMore.setUpTwoFactor" to "Set up two-factor",
        "settingsMore.addToAuthenticator" to "Add Loonext to your authenticator",
        "settingsMore.addToAuthenticatorBody" to
            "Tap below to hand it to your authenticator app, or copy the key in " +
            "by hand. Then enter the six-digit code it shows.",
        "settingsMore.turnItOn" to "Turn it on",
        "settingsMore.codeDidNotMatch" to
            "That code didn't match. Check your app and try the next one.",
        "settingsMore.noAuthenticatorApp" to
            "No authenticator app answered. Copy the key below instead.",
        "settingsMore.openAuthenticator" to "Open my authenticator app",
        "settingsMore.orEnterKey" to "Or enter this key by hand:",
        "settingsMore.setupKeyClipLabel" to "Setup key",
        "settingsMore.copyKey" to "Copy key",
        "settingsMore.sixDigitCode" to "Six-digit code",
        "settingsMore.saveRecoveryCodes" to "Save your recovery codes",
        "settingsMore.saveRecoveryCodesBody" to
            "This is the only time you will see these. If you lose your phone, one " +
            "of these codes is how you get back in — without them, getting back into " +
            "your business number takes us weeks.",
        "settingsMore.savedThem" to "I've saved them",
        "settingsMore.twoFactorOn" to "Two-factor authentication is on.",
        "settingsMore.recoveryCodesClipLabel" to "Recovery codes",
        "settingsMore.copied" to "Copied",
        "settingsMore.copyAllCodes" to "Copy all codes",
        "settingsMore.turnOffTwoFactorTitle" to "Turn off two-factor authentication?",
        "settingsMore.turnOffTwoFactorBody" to
            "Your account goes back to a password alone. If this workspace requires " +
            "two-factor, you will be asked to set it up again the next time you open " +
            "the app.",
        "settingsMore.turnItOff" to "Turn it off",
        "settingsMore.twoFactorOff" to "Two-factor authentication is off.",

        // -- Two-factor for the whole team -------------------------------------
        "settingsMore.securityTitle" to "Security",
        "settingsMore.requireTwoFactor" to "Require two-factor for everyone",
        "settingsMore.requireTwoFactorOff" to
            "Without it, a stolen password is enough to text your customers as you.",
        "settingsMore.twoFactorRequiredFrom" to "Required from {when}.",
        "settingsMore.twoFactorInForce" to "Nobody gets in without it.",
        "settingsMore.twoFactorTeamReady" to "{enrolled} of {total} people have set it up.",
        "settingsMore.requireTwoFactorTitle" to "Require two-factor for everyone?",
        "settingsMore.requireTwoFactorBody" to
            "We email everyone the deadline and how to set it up. After that, nobody " +
            "gets in without it.",
        "settingsMore.requireTwoFactorConfirm" to "Require two-factor",
        "settingsMore.graceLabel" to "Time to set it up",
        "settingsMore.graceDays" to "{count} days",
        "settingsMore.graceNone" to "None, starts now",
        "settingsMore.graceNoneWarning" to
            "Anyone without it is locked out until they set it up.",
        "settingsMore.graceNoneYou" to "You don't have it yet.",

        // -- The usage export ------------------------------------------------
        // EXPORT_USAGE_ACTION / _BLURB / _NOTE stay in `UsageExportCard` — they
        // are asserted against `packages/shared/src/usage-export.ts`.
        "settingsMore.usageExportTitle" to "Usage export",
        "settingsMore.exportFrom" to "From",
        "settingsMore.exportTo" to "To",
        "settingsMore.exportAlreadyBuilding" to
            "Another one is still being put together. Ask again once it's ready.",
        "settingsMore.startIt" to "Start it",
        "settingsMore.export" to "Export",
        "settingsMore.download" to "Download",
        "settingsMore.exportQueued" to "Queued.",
        "settingsMore.exportRunning" to "Being put together…",
        "settingsMore.exportFailed" to "That one could not be built.",
        "settingsMore.exportExpired" to "Ready, but the file has expired.",
        "settingsMore.exportReady" to "Ready.",
        "settingsMore.useThisDay" to "Use this day",

        // -- A copy of the whole workspace -----------------------------------
        "settingsMore.exportDataTitle" to "Export your data",
        "settingsMore.exportDataDescription" to
            "One zip file with your contacts, texts, calls and tasks as spreadsheets, and every " +
            "photo, file and voicemail in a folder for each contact.",
        "settingsMore.exportDataAction" to "Export my data",
        "settingsMore.exportDataBuilding" to "Putting it together. We'll email you when it's ready.",
        "settingsMore.exportDataFailed" to "The last export didn't finish. Try again.",
        "settingsMore.exportDataDownload" to "Download",
        "settingsMore.exportDataDownloadSize" to "Download ({size})",
        "settingsMore.exportDataDownloadPart" to "Download {number} of {total} ({size})",
        "settingsMore.exportDataKept" to "Made on {made}. We delete it on {deleted}.",
        "settingsMore.exportDataAgain" to "Make a new one",

        // -- Usage -----------------------------------------------------------
        "settingsMore.usageTitle" to "Usage",
        "settingsMore.usageNone" to
            "No usage yet. Finish setup under Billing to pick a plan and get your number.",
        "settingsMore.usageQuiet" to
            "Well within fair use this month. Almost every crew stays inside " +
            "what their plan covers, and we reach out early if usage ever " +
            "paces past it.",
        "settingsMore.seeFairUse" to "See the fair use policy",
        "settingsMore.headsUp" to "Heads up",
        "settingsMore.pacingBody" to
            "{subject} are pacing past what your plan includes this period.",
        "settingsMore.pacingProjection" to
            " At the current pace, that adds about {amount} in overage to your " +
            "next invoice.",
        "settingsMore.pacingReassurance" to
            "This is the early flag, not a surprise bill. Your spending cap " +
            "below is the backstop: sending and calling pause there, and " +
            "nothing bills past it.",
        "settingsMore.atCapTitle" to "At your spending cap",
        "settingsMore.callEffectOne" to "This touched {count} call in the last {days} days.",
        "settingsMore.callEffectOther" to "This touched {count} calls in the last {days} days.",
        "settingsMore.callEffectView" to "See them",
        "settingsMore.choiceChosenBy" to "{name} chose this on {date}. The default is {default}.",
        "settingsMore.choiceChangedFromDefault" to "Changed from the default, which is {default}.",
        "settingsMore.choiceOn" to "on",
        "settingsMore.choiceOff" to "off",
        "settingsMore.nearCapTitle" to "Approaching your spending cap",
        "settingsMore.atCapBody" to
            "You've reached the spending cap you set. Sending and calling " +
            "are paused until you raise the cap. Nothing bills past it.",
        "settingsMore.nearCapBody" to
            "You've used {percent}% of the spending cap you set. At the cap, " +
            "sending and calling pause until you raise it. Nothing bills past it.",
        "settingsMore.spendingCap" to "Spending cap",
        "settingsMore.spendingCapDesc" to
            "Your protection against surprise bills. The cap is a " +
            "multiple of your included usage. At the cap, sending and calling " +
            "pause until you raise it. Nothing bills past it.",
        "settingsMore.capReadOnly" to
            "Spending cap: {cap} your included usage. Only the account owner can " +
            "change it.",
        "settingsMore.sendingPausesAt" to "Sending pauses at",
        "settingsMore.messagesThisPeriod" to "messages this period",
        "settingsMore.oneTimesIncluded" to "1x included",
        "settingsMore.capMax" to "{cap} max",
        "settingsMore.saveCap" to "Save cap",
        "settingsMore.setTheCap" to "Set the cap",
        "settingsMore.capSetTo" to "Spending cap set to {cap}.",
        "settingsMore.usedOfCap" to "{used} of {cap}",
        "settingsMore.off" to "Off",
        "settingsMore.aiNearLimit" to "Close to this month's limit. It resets on the 1st.",
        "settingsMore.aiNoOutcomes" to
            "Nothing recorded yet about whether these got used.",
        "settingsMore.storageReceived" to "Attachments received",
        "settingsMore.storageSent" to "Attachments sent",
        "settingsMore.storageNotes" to "Files on notes",
        "settingsMore.storageVoicemail" to "Voicemail recordings",
        "settingsMore.storageOther" to "Other files",
        "settingsMore.storedFree" to "{size} stored. Free on every plan, no caps.",
        "settingsMore.details" to "Details",
        "settingsMore.detailsBlurb" to "The raw numbers, month by month, if you want them.",
        "settingsMore.hideNumbers" to "Hide the numbers",
        "settingsMore.showNumbers" to "Show the numbers",
        "settingsMore.storage" to "Storage",
        "settingsMore.louThisMonth" to "Lou this month",
        "settingsMore.louThisMonthLine" to
            "What Lou has drafted, filled in, and written down. Each resets on the 1st.",
        "settingsMore.lastSixMonths" to "Last 6 months",
        "settingsMore.lastSixMonthsLine" to "Outbound messages by calendar month.",
        "settingsMore.howCounted" to "How messages are counted",
        "settingsMore.howCountedLine" to
            "A text up to 160 characters counts as one message; longer texts " +
            "split into 160-character segments (70 with emoji or accents). " +
            "A photo message counts as three. Incoming messages are always free.",
        "settingsMore.messages" to "Messages",
        "settingsMore.messagesUsed" to
            "{used} of {included} included messages used{range}.",
        "settingsMore.commaRange" to ", {range}",
        "settingsMore.messagesOverage" to
            "{over} over your included amount: {amount} in overage on your next invoice.",
        "settingsMore.messagesNoOverage" to "No overage this period. $0.00 extra so far.",
        "settingsMore.messagesPauseAt" to "Sending pauses at {count} messages",
        "settingsMore.messagesPauseMax" to
            ", the maximum, which is 10 times your included messages.",
        "settingsMore.messagesInbound" to
            "{count} messages received this period. Inbound is always free.",
        "settingsMore.callingMinutes" to "Calling minutes",
        "settingsMore.minutesUsed" to "{used} of {included} included minutes used.",
        "settingsMore.minutesOverage" to
            "{extra} extra minutes so far: {amount} on your next invoice.",
        "settingsMore.minutesBilled" to
            "Past your included minutes, extra minutes bill at 1¢ each. Calling " +
            "pauses at your spending cap, never mid-call.",
        "settingsMore.minutesNotBilled" to "Extra minutes aren't billed on your plan.",
        "settingsMore.countryUs" to "United States",
        "settingsMore.countryCa" to "Canada",
        "settingsMore.countryElsewhere" to "Elsewhere",
        "settingsMore.deliveryTitle" to "Are your texts arriving?",
        "settingsMore.deliveryDesc" to
            "Carrier-reported delivery this period. A carrier confirming it " +
            "took the message is not the same as someone reading it, so this is the " +
            "most we can honestly tell you.",
        "settingsMore.deliveryDelivered" to "{count} confirmed delivered",
        "settingsMore.deliveryFailed" to " · {count} didn't get through",
        "settingsMore.deliveryPending" to " · {count} still on their way",
        "settingsMore.deliveryByCountry" to "{country}: {figure}",
        "settingsMore.deliveryCounts" to "{delivered} of {total}",
        "settingsMore.deliveryPercent" to "{percent}%",
        "settingsMore.deliveryFailureNote" to
            "A text that doesn't get through is usually a disconnected number " +
            "or a handset that has been off for days. Open the conversation " +
            "and the message itself says what the carrier reported.",
        "settingsMore.deliveryNothingBounced" to "Nothing has bounced this period.",

        // -- A greeting in the owner's own voice ------------------------------
        "settingsMore.takeWontPlay" to "That recording would not play back. Record it again.",
        "settingsMore.micUnavailable" to
            "The microphone is not available. Close any call and try again.",
        "settingsMore.micRefused" to
            "Allow the microphone in Settings and try again, or record by phone.",
        "settingsMore.nothingRecorded" to
            "Nothing was recorded. Try holding the phone closer.",
        "settingsMore.greetingSaved" to "Callers now hear your recording.",
        "settingsMore.greetingSavedAfterHours" to "Callers now hear your recording after hours.",
        "settingsMore.greetingDefaultName" to "Voicemail greeting",
        "settingsMore.greetingDefaultNameAfterHours" to "After-hours greeting",
        "settingsMore.recordedLength" to "Your recording ({length})",
        "settingsMore.hearItBack" to "Play",
        "settingsMore.nameIt" to "Name",
        "settingsMore.recordAgain" to "Record again",
        "settingsMore.saveGreeting" to "Use this recording",
        "settingsMore.recordingNow" to "Recording. Speak now, up to two minutes.",
        "settingsMore.stop" to "Stop",
        "settingsMore.record" to "Record your own voice",
        "settingsMore.recordAfterHours" to "Record an after-hours greeting",
        "settingsMore.recordAnother" to "Record another",
        "settingsMore.deleteGreetingTitle" to "Delete \"{name}\"?",
        "settingsMore.deleteGreetingBody" to
            "Any number using it goes back to the written words, read " +
            "aloud. Callers hear the change on the next call.",
        "settingsMore.deletedToast" to "Deleted.",
        "settingsMore.callingNow" to "Calling {number} now",
        "settingsMore.captureSteps" to
            "Answer, speak after the beep, then hang up. You can close this window.",
        "settingsMore.recordOnPhone" to "Record by phone",
        "settingsMore.recordOnPhoneBody" to "We'll call you. Speak after the beep, then hang up.",
        "settingsMore.captureNumberSample" to "(613) 555-0199",
        "settingsMore.calling" to "Calling…",
        "settingsMore.callMe" to "Call me",
        "settingsMore.deleteGreeting" to "Delete {name}",

        // -- What's new ------------------------------------------------------
        "settingsMore.whatsNewIntro" to
            "Everything here has already shipped and is in the product now.",
        "settingsMore.whatsNewBadge" to "New",
        "settingsMore.whatsNewFooter" to
            "Smaller repairs ship most days and are not listed. If you reported " +
            "something and want to know where it got to, ask us on the Help page.",

        // -- The workspace itself --------------------------------------------
        // `{business_name}` in the description below is a MERGE FIELD, not an
        // interpolation: it is what an owner types into a text, so it stays
        // spelled exactly that way in both languages.
        "settingsMore.workspaceName" to "Company name",
        "settingsMore.workspaceBusinessTitle" to "Your business",
        "settingsMore.workspaceNameSaved" to "Company name saved.",
        "settingsMore.businessIdCard" to "Business identification",
        "settingsMore.businessIdCardDesc" to
            "What phone carriers have on file for your business.",
        "settingsMore.manageRegistration" to "Manage registration",
        "settingsMore.legalName" to "Legal name",
        "settingsMore.addressLabel" to "Address",
        "settingsMore.websiteLabel" to "Website",
        "settingsMore.contactLabel" to "Contact",
        "settingsMore.timezoneDesc" to
            "It's {time} now. Your business hours and reports use this time.",
        "settingsMore.noTimezoneMatch" to "No timezone matches \"{query}\".",
        "settingsMore.signFirstText" to "Sign your first text",
        "settingsMore.newCustomerTitle" to "Texting a new customer",
        "settingsMore.signFirstTextSupporting" to
            "Adds your business name, so people who don't know your number can " +
            "see who it's from.",
        "settingsMore.signaturePreview" to
            "Adds “{suffix}”. A long text can then count as two.",
        "settingsMore.nightTextTitle" to "Ask before texting at night",
        "settingsMore.nightTextDesc" to
            "From 8pm to 8am the customer's time, you confirm before it sends. " +
            "Replies are never held up.",
        "settingsMore.nightTextOff" to
            "Your texts go out at any hour. Automatic texts still wait for the " +
            "customer's morning.",
        "settingsMore.automatedLanguageTitle" to "Language of automatic texts",
        "settingsMore.automatedLanguageDesc" to
            "Messages you wrote yourself are never translated. A customer with " +
            "a language set on their contact gets that one.",

        // -- The shared confirm dialog ---------------------------------------
        "settingsMore.working" to "Working…",

        // -- #366: a crew bigger than one call can ring ----------------------
        // `{limit}` appears TWICE, which is the reason this is one sentence
        // rather than two: the number that rings and the number that takes a
        // turn are the same number, and a translation that let them drift would
        // be telling a tech two different things about their own phone.
        "settingsMore.ringCeilingLine" to
            "{targets} people can answer this number, but each call rings only {limit} of " +
            "them. They take turns.",

        // -- What the app calls itself inside an authenticator (#228) ---------
        // Web translates its own factor name (`tfaAuthenticatorFactorName`), so
        // this does too. Loonext is a product and Android is a platform: both
        // stay as they are in either language.
        "settingsMore.tfaFactorName" to "Loonext on Android",

        // -- The usage export, moved out of `UsageExportCard` (#228) ----------
        // These three are the words `packages/shared/src/usage-export.ts` owns
        // for all three clients, and `UsageExportCardTest` compares the English
        // here against that module character for character. Change one and the
        // guard fails, which is the point of it.
        "settingsMore.exportUsageAction" to "Export usage",
        "settingsMore.exportUsageBlurb" to
            "Your texts, calls and storage for a period, as a file for whoever does " +
            "your books.",
        "settingsMore.exportUsageNote" to
            "It counts what we measured. It has no prices and is not a copy of your Stripe invoice.",

        // -- The two refusals the settings screens raise themselves -----------
        // Everything the API refuses with arrives already phrased for a person
        // and is rendered as written; these two are OURS, raised before any
        // request reached anybody. `settingsMore.signedOut` above is the third.
        "settingsMore.cantReachLoonext" to "Can't reach Loonext. Check your connection.",
        "settingsMore.cantReachSignIn" to
            "Can't reach the sign-in service. Check your connection.",
        // The last resort when GoTrue refused in a shape we could not read. The
        // status code rides along because it is the one thing a support email
        // can be looked up by.
        "settingsMore.somethingWentWrongStatus" to "Something went wrong ({status}).",

        // -- A carrier is filtering this number (#235) --------------------------
        // It never says "spam" or "flagged": we know delivery fell, we do not
        // know which vendor labelled it or whether one did.
        "settingsMore.numberHealthRate" to
            "About {percent}% of your recent texts were delivered, " +
            "which is below normal for this number.",
        "settingsMore.numberHealthNoRate" to
            "Fewer of your texts are getting through than usual.",
        "settingsMore.numberHealthCause" to
            "Carriers sometimes start filtering a number — often one that was " +
            "reused from a previous business. We've been alerted and we're on it; " +
            "you don't need to do anything yet.",

        // -- Giving a number up for good (#523) -------------------------------
        // Two whole sentences, because the last clause of the plain one is false
        // for a hold: a workspace on hold is over its allowance by definition, so
        // releasing brings it back TO the allowance and no further.
        "settingsMore.releaseBody" to
            "This gives the number up for good. Customers who text it won't reach you, " +
            "and you can't get the same number back. It doesn't change your plan or " +
            "what you pay. A number is included, so you can set up a new one here " +
            "afterward. Type the number to confirm.",
        "settingsMore.releaseBodyHeld" to
            "This is a number your plan doesn't cover, and releasing it is the other way " +
            "out of that hold — it ends the hold by giving the number up rather than " +
            "by bringing it back. Customers who text it won't reach you afterward, and " +
            "you can't get the same number back. Your plan stops being over its " +
            "allowance, and what you pay doesn't change. Type the number to confirm.",

        // -- Why this workspace cannot buy one more number (#464, #522) -------
        "settingsMore.extraNumberCountry" to
            "Extra numbers are available for US and Canadian workspaces.",
        "settingsMore.extraNumberUsTexting" to
            "An extra number needs US texting turned on for your workspace first.",
        "settingsMore.extraNumberCurrency" to
            "Extra numbers are priced in US dollars and can't be added to a " +
            "subscription billed in another currency yet. Contact support and " +
            "we'll sort it out.",
        "settingsMore.extraNumberStarterCap" to
            "Starter tops out at {max} numbers (1 included + 1 extra). Move to Pro for more.",
    )

    override val frCA = mapOf(
        // -- Notifications ---------------------------------------------------
        "settingsMore.leadChaseLabel" to "Avertir toute l'équipe après {minutes} minutes",
        "settingsMore.leadChaseSupporting" to
            "Quand la personne à qui une conversation est assignée n'a pas répondu. Pendant " +
            "les heures d'ouverture seulement.",
        "settingsMore.pushContentLabel" to
            "Afficher le texte des messages sur l'écran verrouillé",
        "settingsMore.pushContentSupporting" to
            "Si désactivé, les notifications montrent qui a écrit, mais pas le message.",
        "settingsMore.notifTeamTitle" to "Pour toute votre équipe",
        "settingsMore.emailUnreachableTitle" to
            "Impossible de vous écrire à {email}",
        "settingsMore.emailBouncingBody" to
            "Les courriels envoyés à cette adresse rebondissent, alors nous avons " +
            "cessé d'en envoyer. Les notifications poussées fonctionnent toujours. " +
            "Si l'adresse comporte une faute, corrigez-la d'abord dans votre compte, " +
            "puis demandez-nous de réessayer.",
        "settingsMore.emailRetryQueued" to
            "Nous réessaierons cette adresse à votre prochaine notification.",
        "settingsMore.emailRetrying" to "Envoi en cours…",
        "settingsMore.emailRetryAction" to "Réessayer cette adresse",
        "settingsMore.emailComplainedBody" to
            "Cette adresse a signalé nos courriels comme indésirables, alors nous " +
            "avons cessé définitivement d'y écrire. Les notifications poussées " +
            "fonctionnent toujours. Pour recevoir des courriels de nouveau, " +
            "changez l'adresse de votre compte.",

        // -- On call ---------------------------------------------------------
        "settingsMore.onCallTitle" to "De garde",
        "settingsMore.onCallChecking" to "Vérification du tour de garde…",
        "settingsMore.onCallEndShift" to "Terminer le quart",
        "settingsMore.onCallPut" to "Mettre quelqu'un de garde",
        "settingsMore.onCallAlone" to
            "Il n'y a que vous ici, alors tous les appels vous parviennent.",
        "settingsMore.onCallUpcoming" to "{name}, de {start} à {end}",
        "settingsMore.onCallNowOn" to "{name} est de garde",
        "settingsMore.someone" to "Quelqu'un",
        "settingsMore.remove" to "Retirer",

        // -- One number's own clock and identity ------------------------------
        "settingsMore.loading" to "Chargement…",
        "settingsMore.inheritSame" to "Comme votre espace de travail",
        "settingsMore.inheritSameNamed" to "Comme votre espace de travail ({value})",
        "settingsMore.inheritUse" to "Utiliser celui de l'espace de travail",
        "settingsMore.numberHoursTitle" to "Heures d'ouverture de cette ligne",
        "settingsMore.numberHoursIntro" to
            "La réponse hors des heures sur ce numéro suit cet horaire. " +
            "Laissez-le tel quel et il suit votre espace de travail.",
        "settingsMore.timezone" to "Fuseau horaire",
        "settingsMore.chooseTimezone" to "Choisir un fuseau horaire",
        "settingsMore.roleLabel" to "Rôle",
        "settingsMore.openHours" to "Heures d'ouverture",
        "settingsMore.numberIdentityTitle" to "Comment cette ligne répond",
        "settingsMore.numberIdentityIntro" to
            "Tout ce que vous ne touchez pas suit votre espace de travail. " +
            "Un changement ici ne vise que ce numéro.",
        "settingsMore.voicemailVoice" to "Voix de la boîte vocale",
        "settingsMore.writtenGreeting" to "Le message écrit, lu à voix haute",
        "settingsMore.recordingFallbackHint" to
            "Un enregistrement qui ne joue pas est remplacé par les mots " +
            "ci-dessous : un appelant n'entend jamais le silence.",
        "settingsMore.afterHoursCalls" to "Appels hors des heures",
        "settingsMore.afterHoursRingEveryone" to "Faire sonner tout le monde",
        "settingsMore.afterHoursOnCallOnly" to "Faire sonner seulement la personne de garde",
        "settingsMore.afterHoursVoicemail" to "Envoyer à la messagerie vocale",
        "settingsMore.afterHoursHint" to
            "En dehors des heures de cette ligne. Si personne n'est de garde, « Faire " +
            "sonner seulement la personne de garde » fait sonner tout le monde.",
        "settingsMore.ringHow" to "Comment les téléphones sonnent",
        "settingsMore.ringAll" to "Tous en même temps",
        "settingsMore.ringInTurn" to "Un à la fois",
        "settingsMore.ringHowLong" to "Combien de temps ils sonnent",
        "settingsMore.ringSeconds" to "{seconds} secondes",
        "settingsMore.lineNameTitle" to "Nom de cette ligne",
        "settingsMore.lineNameHint" to
            "Utilisé dans le message d'accueil, dans les textos d'appel manqué " +
            "et partout où cette ligne se présente.",
        "settingsMore.voicemailGreetingTitle" to "Message de la boîte vocale",
        "settingsMore.voicemailGreetingHint" to
            "Ce qu'un appelant entend quand personne ne répond.",
        "settingsMore.afterHoursReplyTitle" to "Réponse hors des heures",
        "settingsMore.afterHoursReplyHint" to
            "Le texto envoyé quand quelqu'un écrit à cette ligne en dehors de vos heures.",
        "settingsMore.missedCallBackTitle" to "Renvoyer un texto à un appelant manqué",
        "settingsMore.missedCallBackHint" to
            "Envoyé depuis cette ligne quand un appel reste sans réponse.",
        "settingsMore.missedCallTextTitle" to "Texto d'appel manqué",
        "settingsMore.missedCallTextHint" to
            "Ce qu'un appelant reçoit quand personne ne répond et qu'il raccroche.",

        // -- Picking a number ------------------------------------------------
        "numberPicker.areaCode" to "Ville ou indicatif régional",
        "numberPicker.exampleUs" to "Denver ou 720",
        "numberPicker.exampleCa" to "Toronto ou 416",
        "numberPicker.noMatch" to
            "Aucun indicatif régional américain ou canadien ne correspond.",
        "numberPicker.assigned" to "Vous aurez un numéro en ({code})",
        "numberPicker.assignedNearby" to
            "Aucun numéro en ({code}) en ce moment, vous en aurez donc un tout près",
        "numberPicker.assignedNote" to
            "Les opérateurs canadiens montrent le numéro exact une fois qu'il est à vous. " +
            "S'il n'y en a plus en ({code}), vous en aurez un tout près.",
        "numberPicker.nearby" to "Aucun numéro en ({code}) en ce moment. En voici à proximité.",
        "numberPicker.none" to
            "Aucun numéro ici en ce moment. Essayez une autre ville ou un autre indicatif régional.",
        "numberPicker.noneWithDigits" to
            "Aucun numéro avec {digits} en ce moment. Essayez moins de chiffres.",
        "numberPicker.more" to "En voir plus",
        "numberPicker.byDigits" to "Chercher par chiffres",
        "numberPicker.digits" to "Chiffres souhaités",
        "numberPicker.order" to "Obtenir ce numéro",
        "numberPicker.ordering" to "Commande en cours…",

        // -- The numbers a workspace holds -----------------------------------
        "settingsMore.yourNumber" to "Votre numéro",
        "settingsMore.noNumberYet" to
            "Aucun numéro pour l'instant. Il est créé automatiquement au début de " +
            "votre abonnement.",
        "settingsMore.areaCodeIs" to "Indicatif {areaCode}",
        "settingsMore.phoneNumberClipLabel" to "Numéro de téléphone",
        "settingsMore.copyNumber" to "Copier le numéro",
        "settingsMore.numberCopied" to "Numéro copié.",
        "settingsMore.numberUnreliable" to
            "Les textos de ce numéro n'arrivent pas de façon fiable",
        "settingsMore.chooseNumber" to "Choisir un numéro",
        "settingsMore.chooseNumberFinish" to
            "Choisir un numéro pour terminer la configuration",
        "settingsMore.whoCanUse" to "Qui peut utiliser ce numéro",
        "settingsMore.release" to "Libérer",
        "settingsMore.statusSettingUp" to "Configuration en cours",
        "settingsMore.statusOnHold" to "En attente",
        "settingsMore.statusActionNeeded" to "Action requise",
        "settingsMore.statusFailed" to "Configuration impossible",
        "settingsMore.releaseTitle" to "Libérer {number} ?",
        "settingsMore.releaseConfirm" to "Libérer le numéro",
        "settingsMore.keepNumber" to "Garder le numéro",
        "settingsMore.typeToConfirm" to "Tapez {text} pour confirmer",
        "settingsMore.numberReleased" to "{number} libéré.",
        "settingsMore.codeSent" to "Envoyé. Vérifiez vos courriels.",
        "settingsMore.numberBeingSetUp" to "Votre numéro est en cours de configuration.",
        "settingsMore.setupRestarted" to
            "Configuration relancée. Vous ne serez pas facturé de nouveau.",
        "settingsMore.addNumber" to "Ajouter un numéro",
        "settingsMore.addNumberNew" to "Obtenir un nouveau numéro",
        "settingsMore.addNumberNewIncluded" to "Inclus dans votre forfait.",
        "settingsMore.addNumberNewPrice" to "{price} par mois.",
        "settingsMore.addNumberPaidNote" to
            "{price} par mois, facturé dès aujourd'hui. Tous vos numéros partagent les messages " +
            "de votre forfait.",
        "settingsMore.addNumberBringNote" to
            "Gratuit. Il continue de fonctionner jusqu'au transfert.",
        "settingsMore.addNumberLandline" to "Ajouter les textos à une ligne fixe",
        "settingsMore.addNumberLandlineNote" to "Les appels restent chez votre fournisseur actuel.",
        "settingsMore.addNumberNeedsRoom" to
            "Pour amener un numéro ou ajouter les textos à une ligne fixe, il vous faut un " +
            "numéro libre dans votre forfait. Ils sont tous utilisés.",
        "settingsMore.addNumberAllInUse" to
            "Les numéros de votre forfait sont tous utilisés. {reason}",
        "settingsMore.seePlans" to "Voir les forfaits",

        // -- Who can use one number ------------------------------------------
        "settingsMore.thisNumber" to "ce numéro",
        "settingsMore.whoCanUseNumber" to "Qui peut utiliser {number} ?",
        "settingsMore.adminsAlwaysUse" to
            "Les propriétaires et les admins peuvent toujours utiliser chaque numéro.",
        "settingsMore.noMembersToPick" to
            "Aucun membre actif à choisir. Tous les autres membres de l'équipe sont " +
            "propriétaires ou admins.",
        "settingsMore.teammate" to "Coéquipier",
        "settingsMore.levelText" to "Peut texter",
        "settingsMore.levelNote" to "Consultation et notes seulement",
        "settingsMore.pickAtLeastOne" to
            "Choisissez au moins une personne, ou sélectionnez Tout le monde.",
        "settingsMore.accessUpdated" to "L'accès à {number} a été mis à jour.",
        "settingsMore.accessEveryone" to "Tout le monde",
        "settingsMore.accessEveryoneDetail" to
            "Toute l'équipe peut texter, comme aujourd'hui.",
        "settingsMore.accessMembersView" to "Membres : consultation et notes seulement",
        "settingsMore.accessMembersViewDetail" to
            "Les membres peuvent lire et ajouter des notes, mais pas texter. Les " +
            "admins textent toujours.",
        "settingsMore.accessAdmins" to "Admins seulement",
        "settingsMore.accessAdminsDetail" to
            "Les membres ne voient pas ce numéro du tout.",
        "settingsMore.accessUsers" to "Personnes précises",
        "settingsMore.accessUsersDetail" to
            "Seulement les personnes que vous choisissez. Les admins textent toujours.",
        "settingsMore.whatYouReach" to "Ce que vous pouvez joindre",
        "settingsMore.whatYouReachDesc" to
            "Certains numéros de cet espace de travail ne sont pas partagés avec " +
            "vous. Voici lesquels, et ce qui l'a décidé.",
        "settingsMore.aNumber" to "Un numéro",

        // -- Who owns the workspace ------------------------------------------
        "settingsMore.ownershipOffered" to "La propriété a été offerte à {name}.",
        "settingsMore.ownershipAskedToTakeOver" to
            "{name} a demandé à reprendre cet espace de travail.",
        "settingsMore.ownershipOfferExpires" to
            "Rien ne change tant que la personne n'a pas accepté. L'offre " +
            "expire le {when}.",
        "settingsMore.ownershipWaitOver" to
            "La période d'attente est terminée. La personne peut compléter la " +
            "reprise à tout moment.",
        "settingsMore.ownershipCompletesAt" to
            "Cela se conclut le {when} à moins que le propriétaire l'arrête. " +
            "L'arrêter prend effet immédiatement.",
        "settingsMore.ownershipStopThis" to "Arrêter",
        "settingsMore.ownershipTitle" to "Propriété",
        "settingsMore.ownershipDesc" to
            "Le propriétaire contrôle la facturation, le plafond de dépenses et vos " +
            "numéros. Lui seul peut céder ce rôle.",
        "settingsMore.owner" to "Propriétaire",
        "settingsMore.you" to "Vous",
        "settingsMore.aTeammate" to "un coéquipier",
        "settingsMore.aTeammateCapital" to "Un coéquipier",
        "settingsMore.them" to "cette personne",
        "settingsMore.nobody" to "Personne",
        "settingsMore.nobodyNamed" to "Personne de désigné",
        "settingsMore.backupOwner" to "Propriétaire suppléant",
        "settingsMore.backupOwnerExplain" to
            "Si un jour vous ne pouvez plus entrer — vous perdez votre courriel, ou " +
            "pire — voici la seule personne qui peut demander à reprendre l'espace " +
            "de travail. Elle attend une semaine, vous pouvez l'arrêter d'un seul " +
            "clic, et tout le monde en est informé. Rien ne change aujourd'hui.",
        "settingsMore.inviteBackupFirst" to
            "Invitez d'abord quelqu'un — un suppléant doit faire partie de l'équipe.",
        "settingsMore.backupCleared" to "Propriétaire suppléant retiré.",
        "settingsMore.backupSet" to "{name} est votre propriétaire suppléant.",
        "settingsMore.handOverTitle" to "Céder l'espace de travail",
        "settingsMore.handOverNote" to
            "La personne doit accepter. Vous restez dans l'équipe comme admin.",
        "settingsMore.chooseTeammate" to "Choisir un coéquipier",
        "settingsMore.handItOver" to "Céder",
        "settingsMore.handToTitle" to "Céder cet espace de travail à {name} ?",
        "settingsMore.handOverBody" to
            "Rien ne change tant que la personne n'a pas accepté. Une fois acceptée, " +
            "elle contrôle la facturation, le plafond de dépenses et vos numéros — " +
            "et vous restez dans l'équipe comme admin. Vous pouvez annuler à tout " +
            "moment avant son acceptation, et tout le monde sera informé dans les " +
            "deux cas.",
        "settingsMore.offerIt" to "Proposer",
        "settingsMore.offeredTo" to
            "Proposé à {name}. La personne a 7 jours pour accepter.",
        "settingsMore.youAreBackup" to "Vous êtes le propriétaire suppléant",
        "settingsMore.claimExplain" to
            "Si le propriétaire ne peut pas agir, vous pouvez demander à reprendre " +
            "l'espace de travail. Il a une semaine pour l'arrêter, et toute " +
            "l'équipe en est informée sur-le-champ.",
        "settingsMore.askTakeOver" to "Demander à reprendre",
        "settingsMore.claimTitle" to "Demander à reprendre cet espace de travail ?",
        "settingsMore.claimBody" to
            "Le propriétaire recevra un courriel sur-le-champ et pourra arrêter " +
            "cette demande d'un seul clic pendant les 7 prochains jours. Toute " +
            "l'équipe en est informée aussi. Si personne ne l'arrête, vous pourrez " +
            "conclure la reprise après 7 jours. Ne faites cela que si le " +
            "propriétaire est vraiment incapable d'agir.",
        "settingsMore.claimAsked" to
            "Demande envoyée. Le propriétaire a 7 jours pour l'arrêter.",
        "settingsMore.nowOwn" to "Vous êtes maintenant propriétaire de cet espace de travail.",
        "settingsMore.handoverStopped" to "Arrêté. Rien n'a changé de mains.",
        "settingsMore.acceptOwnership" to "Accepter la propriété",
        "settingsMore.completeTakeover" to "Conclure la reprise",

        // -- Getting paid ----------------------------------------------------
        "settingsMore.onlyOwnerConnectsBank" to
            "Seul le propriétaire peut relier le compte bancaire. Une fois que ce " +
            "sera fait, vous pourrez ouvrir Stripe d'ici pour émettre des " +
            "remboursements et consulter les versements.",
        "settingsMore.opening" to "Ouverture…",
        "settingsMore.payouts" to "Versements",
        "settingsMore.payoutsOn" to "Activés — l'argent se rend à votre banque",
        "settingsMore.payoutsOff" to "Stripe n'a pas encore activé les versements",
        "settingsMore.chargedIn" to "Facturé en",
        "settingsMore.stripeDashboardNote" to
            "Les remboursements, les reçus et l'historique des versements se " +
            "trouvent tous dans votre tableau de bord Stripe. Nous ne gardons " +
            "jamais votre argent et nous ne prenons rien de plus que ce que vous " +
            "facturez — les frais de carte de Stripe sont la seule retenue.",

        // -- Bringing a number in from another carrier -----------------------
        "settingsMore.stateLabel" to "État",
        "settingsMore.provinceLabel" to "Province",
        "settingsMore.zipLabel" to "Code ZIP",
        "settingsMore.postalLabel" to "Code postal",
        "settingsMore.portStepInProgress" to ", en cours",
        "settingsMore.portFormIntro" to
            "Entrez ces renseignements exactement comme ils apparaissent sur la " +
            "facture de votre fournisseur actuel. Les écarts sont la première " +
            "cause de refus.",
        "settingsMore.accountHolder" to "Titulaire du compte",
        "settingsMore.authorizedPerson" to "Personne autorisée",
        "settingsMore.accountNumber" to "Numéro de compte",
        "settingsMore.portWirelessNote" to
            "Demandez à votre fournisseur actuel le NIP de transfert de ce numéro de cellulaire.",
        "settingsMore.transferPin" to "NIP de transfert",
        "settingsMore.streetAddress" to "Adresse",
        "settingsMore.city" to "Ville",
        "settingsMore.bringNumber" to "Amener votre numéro actuel",
        "settingsMore.portTransferring" to "Transfert vers Loonext en cours",
        "settingsMore.portSwitchDateUnknown" to "votre date de basculement",
        "settingsMore.portStepSubmittedLabel" to "Transfert demandé",
        "settingsMore.portStepDateConfirmedLabel" to "Date de basculement confirmée",
        "settingsMore.portStepNumberSwitchedLabel" to "Numéro basculé",
        "settingsMore.portStepTextingLiveLabel" to "Textos en service",
        "settingsMore.portStepDone" to ", terminé",
        "settingsMore.portStepUpcoming" to ", à venir",
        "settingsMore.portStateSubmitted" to
            "Transfert en cours. Nous avons envoyé la demande à votre fournisseur actuel. Il " +
            "répond habituellement en deux jours ouvrables. Votre numéro fonctionne encore chez " +
            "votre ancien fournisseur pour l'instant.",
        "settingsMore.portStateFocConfirmed" to
            "C'est confirmé. Votre numéro passe à Loonext le {date}. Rien ne change d'ici là. " +
            "Nous vous écrirons au moment du basculement.",
        "settingsMore.portStateNumberSwitched" to
            "Votre numéro est passé à Loonext. Nous activons les textos, généralement en une " +
            "dizaine de minutes, parfois en un ou deux jours ouvrables. Nous vous écrirons dès " +
            "que ce sera prêt.",
        "settingsMore.portStateMessagingException" to
            "Votre numéro a été transféré, mais les textos prennent un peu plus de temps. Votre " +
            "ancien fournisseur n'a pas encore libéré l'acheminement des textos. Nous faisons le " +
            "suivi auprès du fournisseur pour vous ; cela se règle habituellement en un ou deux " +
            "jours ouvrables et vous n'avez rien à faire.",
        "settingsMore.portStateAssignmentBlocked" to
            "Une dernière étape : demandez à votre ancien fournisseur de textos de retirer le " +
            "{number} de sa campagne, puis nous terminerons le raccordement. Nous réessaierons " +
            "automatiquement dès que ce sera fait.",
        "settingsMore.portStateDocumentsPending" to
            "Presque terminé. Téléversez votre autorisation signée (LOA) et une facture récente, " +
            "puis envoyez le transfert à votre fournisseur.",
        "settingsMore.portOwnerSubmits" to
            "Un propriétaire ou un administrateur téléverse les documents et envoie le transfert.",
        "settingsMore.portAskOwnerToFix" to
            "Demandez à un propriétaire ou à un administrateur de corriger les renseignements " +
            "signalés et de renvoyer la demande.",
        "settingsMore.bridgeNumber" to
            "Numéro temporaire pendant l'attente : {number}.",
        "settingsMore.transferSubmitted" to "Transfert soumis aux fournisseurs.",
        "settingsMore.submitting" to "Envoi en cours…",
        "settingsMore.submitTransfer" to "Soumettre le transfert",
        "settingsMore.fixResubmit" to "Corriger et soumettre de nouveau",
        "settingsMore.cancelTransfer" to "Annuler le transfert",
        "settingsMore.cancelTransferTitle" to "Annuler ce transfert ?",
        "settingsMore.cancelTransferBody" to
            "Votre numéro reste chez votre fournisseur actuel et rien n'y change. " +
            "Vous pouvez démarrer un nouveau transfert à tout moment.",
        "settingsMore.keepItGoing" to "Poursuivre",
        "settingsMore.transferCancelled" to "Transfert annulé.",
        "settingsMore.beforeSwitch" to "Avant la bascule de votre numéro",
        "settingsMore.cutoverKeepOld" to "Gardez votre ancien service actif.",
        "settingsMore.cutoverKeepOldDetail" to
            "Annuler avant la fin du transfert peut rendre le numéro au " +
            "fournisseur, et c'est la seule façon de le perdre pour de bon.",
        "settingsMore.cutoverExport" to "Exportez votre historique de messages.",
        "settingsMore.cutoverExportDetail" to
            "Le numéro change de main, pas vos anciennes conversations.",
        "settingsMore.cutoverTellCrew" to "Dites la date de bascule à l'équipe.",
        "settingsMore.cutoverTellCrewDetail" to
            "À partir de ce matin-là, les appels et les textos arrivent dans cette " +
            "boîte de réception plutôt que dans l'ancienne.",
        "settingsMore.cutoverTextsTrail" to
            "Les textos peuvent suivre les appels avec du retard.",
        "settingsMore.cutoverTextsTrailDetail" to
            "La voix et les textos peuvent se terminer à des moments différents : " +
            "les textos peuvent prendre une journée de plus. Nous vous dirons " +
            "quand les deux seront actifs.",
        "settingsMore.loaUploaded" to "Autorisation signée téléversée.",
        "settingsMore.billUploaded" to "Facture du fournisseur téléversée.",
        "settingsMore.portDocsNote" to "PDF, PNG ou JPEG, 10 Mo au maximum chacun.",
        "settingsMore.portDocCaTemplate" to "Télécharger le modèle d'autorisation canadien",
        "settingsMore.replaceLoa" to "Remplacer l'autorisation",
        "settingsMore.uploadLoa" to "Téléverser l'autorisation",
        "settingsMore.replaceBill" to "Remplacer la facture",
        "settingsMore.uploadBill" to "Téléverser la facture",
        "settingsMore.uploading" to "Téléversement…",
        "settingsMore.numberToTransfer" to "Numéro à transférer",
        "settingsMore.phoneSample" to "(416) 555-0182",
        "settingsMore.notPortable" to
            "Ce numéro ne peut pas être transféré automatiquement.",
        "settingsMore.canBeTransferred" to "{number} peut être transféré.",
        "settingsMore.wirelessRequires" to
            " C'est un numéro mobile : un NIP de transfert et une vérification " +
            "d'identité sont requis.",
        "settingsMore.mayNotText" to
            "À noter : ce numéro pourrait ne pas prendre les textos après le " +
            "transfert. Les appels fonctionneront quand même.",
        "settingsMore.wantBridge" to
            "Donnez-moi un numéro temporaire pendant le transfert",
        "settingsMore.wantBridgeSupporting" to
            "Facultatif. Les textos démarrent tout de suite sur le numéro " +
            "temporaire ; votre propre numéro prend le relais à la fin du transfert.",
        "settingsMore.enterFullNanp" to
            "Entrez un numéro américain ou canadien complet à 10 chiffres.",
        "settingsMore.checking" to "Vérification…",
        "settingsMore.checkNumber" to "Vérifier le numéro",
        "settingsMore.transferCreated" to
            "Transfert créé. Téléversez les deux documents pour le soumettre.",
        "settingsMore.creating" to "Création…",
        "settingsMore.createTransfer" to "Créer le transfert",
        "settingsMore.reenterSecrets" to
            "Le numéro de compte et le NIP ne sont jamais réaffichés, par sécurité. " +
            "Entrez-les de nouveau.",
        "settingsMore.transferResubmitted" to "Transfert soumis de nouveau.",
        "settingsMore.resubmitting" to "Nouvelle soumission…",
        "settingsMore.resubmit" to "Soumettre de nouveau",

        // -- A carrier or registry refusal -----------------------------------
        "settingsMore.subjectTransfer" to "transfert",
        "settingsMore.subjectRegistration" to "inscription",
        "settingsMore.rejectionUnknownWhat" to
            "Le fournisseur a refusé ce {subject} sans en donner la raison d'une " +
            "façon que nous pouvons traduire.",
        "settingsMore.rejectionUnknownFix" to
            "Comparez les renseignements ci-dessous avec vos documents officiels " +
            "d'entreprise, et répondez-nous si tout semble correct.",
        "settingsMore.carrierSaid" to "Le fournisseur a dit : {reason}",
        "settingsMore.takeMeToIt" to "M'y amener",
        "settingsMore.getHelp" to "Obtenir de l'aide",

        // -- You, your account, and this device ------------------------------
        "settingsMore.yourName" to "Votre nom",
        "settingsMore.yourNameDesc" to
            "Affiché à vos coéquipiers sur les messages, les notes, les tâches et " +
            "la liste des membres.",
        "settingsMore.nameLength" to "De 1 à 80 caractères.",
        "settingsMore.nameSaved" to "Nom enregistré.",
        "settingsMore.theme" to "Thème",
        "settingsMore.themeSystem" to "Système",
        "settingsMore.themeLight" to "Clair",
        "settingsMore.themeDark" to "Sombre",
        "settingsMore.account" to "Compte",
        "settingsMore.signedInAs" to "Connecté en tant que {email}.",
        "settingsMore.signedOut" to "Vous êtes déconnecté.",
        "settingsMore.changeEmail" to "Changer le courriel",
        "settingsMore.newEmail" to "Nouveau courriel",
        "settingsMore.enterNewEmail" to "Entrez votre nouvelle adresse courriel.",
        "settingsMore.emailConfirmSent" to
            "Vérifiez les deux boîtes de réception. Des liens de confirmation ont " +
            "été envoyés à votre ancienne et à votre nouvelle adresse. Rien ne " +
            "change tant que vous n'avez pas confirmé.",
        "settingsMore.sending" to "Envoi…",
        "settingsMore.sendConfirmLinks" to "Envoyer les liens de confirmation",
        "settingsMore.passwordTooShort" to "Utilisez au moins 8 caractères.",
        "settingsMore.passwordUpdated" to "Mot de passe mis à jour.",
        "settingsMore.newPassword" to "Nouveau mot de passe",
        "settingsMore.atLeast8" to "Au moins 8 caractères.",
        "settingsMore.reauthCodeNote" to
            "Pour confirmer que c'est bien vous, nous vous avons envoyé un code à " +
            "usage unique par courriel. Entrez-le ici et enregistrez de nouveau.",
        "settingsMore.codeFromEmail" to "Code reçu par courriel",
        "settingsMore.savePassword" to "Enregistrer le mot de passe",
        "settingsMore.signOut" to "Déconnexion",
        "settingsMore.signOutThisDevice" to "Se déconnecter sur cet appareil",

        // -- US carrier registration (10DLC) ---------------------------------
        "settingsMore.textingRegistration" to "Inscription pour les textos",
        "settingsMore.textingRegistrationDesc" to
            "Les fournisseurs américains doivent approuver votre entreprise avant " +
            "que vous puissiez texter des numéros américains. Cela prend " +
            "généralement quelques jours.",
        "settingsMore.businessIdentity" to "Votre entreprise",
        "settingsMore.messagingCampaign" to "Vos textos",
        "settingsMore.resubmitRegistration" to "Soumettre l'inscription de nouveau",
        "settingsMore.submitRegistration" to "Soumettre l'inscription",
        "settingsMore.registrationResubmitted" to "Inscription soumise de nouveau.",
        "settingsMore.resubmitNoChanges" to "Soumettre de nouveau sans changement",
        "settingsMore.onlyAdminsRegistration" to
            "Seuls les propriétaires et les admins peuvent modifier l'inscription.",
        "settingsMore.usTexting" to "Textos vers les États-Unis",
        "settingsMore.starting" to "Démarrage…",
        "settingsMore.notNow" to "Pas maintenant",
        "settingsMore.regNotStarted" to "Pas commencé",
        "settingsMore.regApproved" to "Approuvé",
        "settingsMore.regRejected" to "Refusé",
        "settingsMore.regInReview" to "En révision",
        "settingsMore.regApprovedOn" to
            "Approuvée le {date}. Vous pouvez texter vos clients américains.",
        "settingsMore.regLive" to "Les textos américains sont en service.",
        "settingsMore.regDeactivated" to
            "Les textos américains sont en pause pendant que votre abonnement est inactif. Vous " +
            "réabonner relance automatiquement l'approbation des fournisseurs.",
        "settingsMore.regDraftLine" to "Pas encore envoyé",
        "settingsMore.regWaitsForBusiness" to
            "Les opérateurs les lisent une fois votre entreprise approuvée",
        "settingsMore.agoSuffix" to " {ago}",
        "settingsMore.submittedSuffix" to ", envoyé {ago}",
        "settingsMore.solePropPin" to
            "Nous avons envoyé un code à 6 chiffres à votre mobile. Entrez-le pour " +
            "terminer l'inscription.",
        "settingsMore.sixDigitPin" to "Code à 6 chiffres",
        "settingsMore.otpVerified" to "Vérifié. Les fournisseurs examinent votre inscription.",
        "settingsMore.verify" to "Vérifier",
        "settingsMore.newPinSent" to "Un nouveau code est en route.",
        "settingsMore.resendPin" to "Envoyer un nouveau code",

        // -- The registration form -------------------------------------------
        "settingsMore.editDetails" to "Modifier vos renseignements",
        "settingsMore.enterDetails" to "Entrer vos renseignements",
        "settingsMore.editTexts" to "Modifier vos textos",
        "settingsMore.hasEin" to "Avez-vous un EIN ?",
        "settingsMore.hasBusinessNumber" to "Avez-vous un numéro d'entreprise ?",
        "settingsMore.hasIdYes" to "Oui",
        "settingsMore.hasIdNo" to "Non",
        "settingsMore.oneNumberLimit" to
            "Sans cela, les fournisseurs vous permettent un seul numéro de téléphone.",
        "settingsMore.firstName" to "Prénom légal",
        "settingsMore.lastName" to "Nom de famille légal",
        "settingsMore.legalBusinessName" to "Dénomination sociale",
        "settingsMore.knownBusinessName" to "Nom d'entreprise que les clients connaissent",
        "settingsMore.einLabel" to "EIN",
        "settingsMore.businessNumberLabel" to "Numéro d'entreprise",
        "settingsMore.contactEmail" to "Courriel de contact",
        "settingsMore.contactPhone" to "Téléphone de contact",
        "settingsMore.mobileForCode" to "Mobile pour le texto de vérification",
        "settingsMore.websiteOptional" to "Site Web (facultatif)",
        "settingsMore.industry" to "Type de travail",
        "settingsMore.verticalProfessional" to "Services professionnels et à domicile",
        "settingsMore.verticalConstruction" to "Construction et métiers",
        "settingsMore.verticalAgriculture" to "Agriculture et aménagement paysager",
        "settingsMore.verticalRetail" to "Commerce de détail",
        "settingsMore.verticalHospitality" to "Hôtellerie, restauration et voyage",
        "settingsMore.verticalRealEstate" to "Immobilier et gestion immobilière",
        "settingsMore.verticalHealthcare" to "Santé et mieux-être",
        "settingsMore.verticalTransportation" to "Transport et déménagement",
        "settingsMore.verticalEducation" to "Éducation",
        "settingsMore.verticalFinancial" to "Services financiers",
        "settingsMore.verticalInsurance" to "Assurance",
        "settingsMore.verticalLegal" to "Droit",
        "settingsMore.verticalTechnology" to "Technologie",
        "settingsMore.verticalManufacturing" to "Fabrication",
        "settingsMore.verticalEnergy" to "Énergie et services publics",
        "settingsMore.verticalCommunication" to "Communications et médias",
        "settingsMore.verticalEntertainment" to "Divertissement et événements",
        "settingsMore.verticalHumanResources" to "Dotation et ressources humaines",
        "settingsMore.verticalPostal" to "Services postaux et livraison",
        "settingsMore.verticalNgo" to "Organisme sans but lucratif",
        "settingsMore.verticalGovernment" to "Gouvernement",
        "settingsMore.verticalPolitical" to "Politique",
        "settingsMore.verticalGambling" to "Jeux d'argent",
        "settingsMore.campaignIntro" to "Ce que les fournisseurs lisent sur vos textos",
        "settingsMore.howCustomersOptIn" to "Comment vos clients acceptent les textos",
        "settingsMore.sampleText1" to "Un texto que vous enverriez",
        "settingsMore.sampleText2" to "Un autre texto que vous enverriez",
        "settingsMore.changeCarrierTexts" to "Modifier",
        "settingsMore.defaultOptIn" to
            "Customers text or call our business, ask us to text them in person or " +
            "by phone, or request a text on our website. We never send marketing " +
            "blasts.",
        "settingsMore.defaultSample1" to
            "Hi, it's {name}. We can fit you in tomorrow between 9 and 11am. Does " +
            "that still work for you?",
        "settingsMore.defaultSample2" to
            "{name} here. Your quote is ready. Reply YES to book it, or text us with " +
            "any questions.",
        "settingsMore.registrationSubmitted" to
            "Soumis. Nous vous écrirons quand les fournisseurs l'approuveront.",
        "settingsMore.enterField" to "Entrez {field}.",
        "settingsMore.fieldTooLong" to "Limitez {field} à {max} caractères.",
        "settingsMore.fieldKnownName" to "le nom d'entreprise que les clients connaissent",
        "settingsMore.fieldStreet" to "l'adresse",
        "settingsMore.fieldCity" to "la ville",
        "settingsMore.fieldState" to "l'État",
        "settingsMore.fieldProvince" to "la province",
        "settingsMore.fieldZip" to "le code ZIP",
        "settingsMore.fieldPostal" to "le code postal",
        "settingsMore.fieldFirstName" to "votre prénom",
        "settingsMore.fieldLastName" to "votre nom de famille",
        "settingsMore.fieldLegalName" to "votre dénomination sociale",
        "settingsMore.enterContactEmail" to "Entrez une adresse courriel de contact.",
        "settingsMore.enterContactPhone" to "Entrez un numéro de téléphone de contact.",
        "settingsMore.enterMobileForCode" to
            "Entrez un numéro mobile américain ou canadien ; c'est lui qui recevra " +
            "le texto de vérification.",
        "settingsMore.enterEin" to
            "Entrez votre EIN à 9 chiffres (chiffres seulement, tirets acceptés).",
        "settingsMore.enterCra" to "Entrez votre numéro d'entreprise de l'ARC.",
        "settingsMore.enterWebsite" to
            "Entrez une adresse Web (p. ex. mikesplumbing.com) ou laissez le champ vide.",
        "settingsMore.optInTooShort" to
            "Les fournisseurs exigent au moins 40 caractères ici : décrivez comment " +
            "vos clients vous demandent de leur écrire.",
        "settingsMore.optInTooLong" to
            "Limitez la description du consentement à 2 048 caractères.",
        "settingsMore.sampleTooShort" to
            "Chaque exemple doit compter au moins 20 caractères : un vrai texto que " +
            "vous enverriez.",
        "settingsMore.sampleTooLong" to "Limitez chaque exemple à 1 024 caractères.",

        // -- Paying for a year -----------------------------------------------
        "settingsMore.prepaidYearOpenTitle" to "Votre forfait est payé jusqu'au {date}",
        "settingsMore.prepaidYearTitle" to "Payer pour un an",
        "settingsMore.prepaidYearOffer" to
            "Payez {price} maintenant au lieu de {monthly} sur {months} mois. Cela " +
            "revient à environ {perDay} par jour, et vous économisez {saving}.",
        "settingsMore.prepaidYearExtras" to
            "Les textos et numéros supplémentaires et les modules complémentaires " +
            "restent facturés chaque mois.",
        "settingsMore.prepaidYearPayAction" to "Payer {price}",

        // -- Referrals -------------------------------------------------------
        "settingsMore.freeMonthEarned" to "1 mois gratuit obtenu jusqu'ici.",
        "settingsMore.freeMonthsEarned" to "{count} mois gratuits obtenus jusqu'ici.",

        // -- Appointment reminders -------------------------------------------
        "settingsMore.remindersTitle" to "Rappels de rendez-vous",
        "settingsMore.remindersDesc" to "Un texto au client avant chaque rendez-vous.",
        "settingsMore.remindersOffBody" to "Les rappels sont désactivés.",
        "settingsMore.remindersRemovedUnsaved" to
            "Vous avez retiré tous les rappels. Ils partent encore tant que vous n'enregistrez pas.",
        "settingsMore.remindersSetUp" to "Configurer les rappels",
        "settingsMore.remindersAddAnother" to "Ajouter un autre rappel",
        "settingsMore.remindersSave" to "Enregistrer les rappels",
        "settingsMore.discard" to "Abandonner",
        "settingsMore.remindersBodyLabel" to "Ce que dit le rappel",
        "settingsMore.remindersNowOff" to
            "Les rappels sont désactivés. Rien ne partira automatiquement.",
        "settingsMore.remindersSaved" to
            "Enregistré. Les nouvelles tâches porteront ces rappels.",
        "settingsMore.remindersUpdatingOne" to
            "Enregistré. Les rappels d'une tâche planifiée sont en cours de mise à jour.",
        "settingsMore.remindersUpdatingMany" to
            "Enregistré. Les rappels de {count} tâches planifiées sont en cours de mise à jour.",

        // -- The settings index ----------------------------------------------
        "settingsMore.sectionWorkspace" to "Espace de travail",
        "settingsMore.sectionWorkspaceBlurb" to
            "Nom, identification de l'entreprise, fuseau horaire",
        "settingsMore.sectionHours" to "Heures d'ouverture et réponse d'absence",
        "settingsMore.sectionHoursBlurb" to
            "Quand vous êtes ouvert, et ce qu'entendent ceux qui écrivent hors des heures",
        "settingsMore.sectionCalling" to "Appels",
        "settingsMore.sectionCallingBlurb" to
            "Texto d'appel manqué, boîte vocale, filtrage, afficheur",
        "settingsMore.sectionTemplates" to "Modèles et étiquettes",
        "settingsMore.sectionTemplatesBlurb" to
            "Réponses enregistrées, et les étiquettes qui classent vos conversations",
        "settingsMore.sectionTeam" to "Équipe",
        "settingsMore.sectionTeamBlurb" to
            "Qui peut voir et répondre aux textos de vos clients",
        "settingsMore.sectionNumbers" to "Numéros",
        "settingsMore.sectionNumbersBlurb" to
            "Vos numéros, transferts, activation des textos, inscription",
        "settingsMore.sectionBlockedNumbers" to "Numéros bloqués",
        "settingsMore.sectionBlockedNumbersBlurb" to "Leurs textos et appels vont aux pourriels",
        "settingsMore.blockedNumbersIntro" to
            "Les textos et appels de ces numéros vont directement aux pourriels.",
        "settingsMore.blockedNumbersEmpty" to "Aucun numéro bloqué",
        "settingsMore.blockedNumbersEmptyBody" to
            "Les textos et appels d’un numéro bloqué vont directement aux pourriels. " +
            "Bloquez-en un depuis sa conversation ou sa fiche client.",
        "settingsMore.blockedNumbersBy" to "Bloqué par {name}, {date}",
        "settingsMore.blockedNumbersOn" to "Bloqué le {date}",
        "settingsMore.blockedNumbersReason" to "Raison : {reason}",
        "settingsMore.blockedNumbersUnblock" to "Débloquer",
        "settingsMore.blockedNumbersBlock" to "Bloquer",
        "settingsMore.sectionAuditLog" to "Journal d'audit",
        "settingsMore.sectionAuditLogBlurb" to "Qui a changé quoi depuis 12 mois",
        "settingsMore.auditPerson" to "Personne",
        "settingsMore.auditChange" to "Changement",
        "settingsMore.auditAllChanges" to "Tous les changements",
        "settingsMore.auditWhen" to "Quand",
        "settingsMore.auditAnyTime" to "N'importe quand",
        "settingsMore.auditLastWeek" to "7 derniers jours",
        "settingsMore.auditKindTeam" to "Équipe",
        "settingsMore.auditKindCustomers" to "Clients",
        "settingsMore.auditKindDeletions" to "Suppressions et exportations",
        "settingsMore.auditKindNumbers" to "Numéros de téléphone",
        "settingsMore.auditKindSettings" to "Paramètres",
        "settingsMore.auditKindBilling" to "Facturation et compte",
        "settingsMore.auditShowOlder" to "Afficher plus ancien",
        "settingsMore.auditEmpty" to "Aucun changement pour l'instant",
        "settingsMore.auditEmptyBody" to
            "Les changements à votre équipe, à vos numéros et à vos paramètres " +
            "apparaissent ici.",
        "settingsMore.auditNoMatch" to "Aucun changement ne correspond",
        "settingsMore.auditExported" to "Journal d'audit enregistré",
        "settingsMore.sectionUsage" to "Utilisation",
        "settingsMore.sectionUsageBlurb" to
            "Usage raisonnable, votre plafond de dépenses et les chiffres",
        "settingsMore.sectionBilling" to "Facturation",
        "settingsMore.sectionBillingBlurb" to "Forfait, paiement et factures",
        "settingsMore.sectionPayments" to "Encaisser les paiements",
        "settingsMore.sectionPaymentsBlurb" to
            "Prenez un acompte ou un paiement final directement depuis une conversation",
        "settingsMore.sectionNotifications" to "Notifications",
        "settingsMore.sectionNotificationsBlurb" to
            "Courriel et notifications poussées pour les nouvelles conversations",
        "settingsMore.sectionAi" to "Lou",
        "settingsMore.sectionAiBlurb" to
            "L'assistant de Loonext : rédige des réponses et remplit les détails des tâches",
        "settingsMore.sectionProfile" to "Profil et compte",
        "settingsMore.sectionProfileBlurb" to
            "Votre nom, le thème, le courriel et le mot de passe",
        "settingsMore.sectionDevices" to "Appareils connectés",
        "settingsMore.sectionDevicesBlurb" to
            "Chaque navigateur et téléphone qui a accès en ce moment",
        "settingsMore.sectionHelp" to "Aide",
        "settingsMore.sectionHelpBlurb" to
            "Écrivez-nous quand quelque chose ne va pas",
        "settingsMore.searchPlaceholder" to "Rechercher dans les paramètres",
        "settingsMore.searchClear" to "Effacer la recherche",
        "settingsMore.searchEmpty" to "Aucun paramètre ne correspond à « {query} ».",
        "settingsMore.searchPath" to "{group} › {section}",
        "settingsMore.groupWorkspace" to "Entreprise",
        "settingsMore.groupMessages" to "Messages",
        "settingsMore.groupPhone" to "Appels et numéros",
        "settingsMore.groupBilling" to "Facturation et paiements",
        "settingsMore.groupYou" to "Vous",
        "settingsMore.groupDevelopers" to "Développeurs",
        "settingsMore.groupSupport" to "Aide et nouveautés",
        "settingsMore.sectionWhatsNew" to "Nouveautés",
        "settingsMore.sectionWhatsNewBlurb" to
            "Ce qui a été livré récemment, et où le trouver",
        "settingsMore.captionSpendingCap" to "Plafond de dépenses",
        "settingsMore.captionPacing" to "Rythme élevé",
        "settingsMore.captionFairUse" to "Utilisation équitable",
        "settingsMore.hubCapReached" to
            "Plafond de dépenses atteint. Les envois et les appels sont en pause " +
            "tant que vous ne l'augmentez pas.",
        "settingsMore.hubCapPercent" to
            "{percent} % de votre plafond de dépenses est utilisé. Les envois et " +
            "les appels s'arrêtent au plafond.",
        "settingsMore.pacingMessages" to "Les textos",
        "settingsMore.pacingMinutes" to "Les minutes d'appel",
        "settingsMore.pacingBoth" to "Les textos et les minutes d'appel",
        "settingsMore.hubPacing" to "{subject} dépassent le rythme de votre forfait.",
        "settingsMore.hubPacingExtra" to " Environ {amount} de plus à ce rythme.",
        "settingsMore.hubQuiet" to "Bien à l'intérieur de l'usage raisonnable ce mois-ci.",
        "settingsMore.resetsToday" to "réinitialisation aujourd'hui",
        "settingsMore.resetsTomorrow" to "réinitialisation demain",
        "settingsMore.resetsInDays" to "réinitialisation dans {days} jours",

        // -- Tags ------------------------------------------------------------
        "settingsMore.tagsTitle" to "Étiquettes",
        "settingsMore.tagsDesc" to
            "Ce que l'équipe étiquette, et à quelle fréquence. Celles qui " +
            "traînent en bas sont souvent des doublons de quelque chose plus haut.",
        "settingsMore.describe" to "Décrire",
        "settingsMore.edit" to "Modifier",
        "settingsMore.merge" to "Fusionner",
        "settingsMore.merging" to "Fusion…",
        "settingsMore.tagDescribePlaceholder" to "Qu'est-ce que celle-ci veut dire ?",
        "settingsMore.tagNeverUsed" to "jamais utilisée",
        "settingsMore.tagOneThread" to "1 conversation",
        "settingsMore.tagThreads" to "{count} conversations",
        "settingsMore.tagLastUsed" to " · dernière fois {ago}",
        "settingsMore.mergeTitle" to "Fusionner « {tag} » avec une autre étiquette",
        "settingsMore.mergeBody" to
            "Chaque conversation étiquetée « {tag} » garde sa place sous " +
            "l'étiquette que vous choisissez, et celle-ci disparaît. Rien n'est " +
            "laissé sans étiquette.",
        "settingsMore.mergeDirection" to
            "{uses} passe à « {target} ». « {tag} » cesse d'exister.",
        "settingsMore.mergedInto" to "Fusionnée avec « {target} ».",
        "settingsMore.tagLockTitle" to "Qui peut créer des étiquettes",
        "settingsMore.tagLockDesc" to
            "Par défaut, toute l'équipe peut ajouter une étiquette. Verrouillez " +
            "une fois que votre liste est la bonne.",
        "settingsMore.tagLockLabel" to
            "Seuls les propriétaires et les admins peuvent créer des étiquettes",
        "settingsMore.tagLockSupporting" to
            "Tout le monde peut encore utiliser les étiquettes existantes. Cela " +
            "empêche seulement d'en inventer de nouvelles en plein travail.",
        "settingsMore.tagLockedNote" to
            "Un technicien qui a besoin d'une catégorie que vous n'avez pas " +
            "laissera la conversation sans étiquette plutôt que de demander. " +
            "Revoyez la liste ci-dessous de temps en temps.",

        // -- The team --------------------------------------------------------
        "settingsMore.members" to "Membres",
        "settingsMore.membersDesc" to
            "Qui peut voir et répondre aux textos de vos clients.",
        "settingsMore.removedHeading" to "Retirés",
        "settingsMore.invites" to "Invitations",
        "settingsMore.onlyAdminsInvite" to
            "Seuls les propriétaires et les administrateurs peuvent inviter ou retirer " +
            "des collègues.",
        "settingsMore.roleOwner" to "Propriétaire",
        "settingsMore.roleAdmin" to "Admin",
        "settingsMore.roleMember" to "Membre",
        "settingsMore.roleReadOnly" to "Consultation seulement",
        "settingsMore.roleBookkeeper" to "Comptable",
        "settingsMore.roleAdminBlurb" to
            "Tout, sauf céder la propriété et fermer l'espace de travail",
        "settingsMore.roleReadOnlyBlurb" to
            "Peut voir les conversations, sans répondre ni rien changer",
        "settingsMore.roleBookkeeperBlurb" to
            "Facturation et factures seulement ; aucun accès aux conversations",
        "settingsMore.roleMemberBlurb" to
            "Lit et répond aux clients ; ni facturation, ni équipe, ni paramètres",
        "settingsMore.roleChanged" to "{name} est maintenant {role}.",
        "settingsMore.giveUpAccessTitle" to "Renoncer à votre propre accès ?",
        "settingsMore.makeMeRole" to "Faites de moi un {role}",
        "settingsMore.keepMyAccess" to "Garder mon accès",
        "settingsMore.nameYou" to "{name} (vous)",
        "settingsMore.removedAgo" to "Retiré {ago}",
        "settingsMore.joinedAgo" to "Arrivé {ago}",
        "settingsMore.numbersLink" to "Numéros",
        "settingsMore.removeTitle" to "Retirer {name} ?",
        "settingsMore.removeBody" to "Cette personne perd l'accès. Ses messages restent.",
        "settingsMore.takesOver" to "Qui prend le relais pour {work} ?",
        "settingsMore.nobodyYet" to "Personne pour le moment",
        "settingsMore.taskOne" to "1 tâche",
        "settingsMore.taskMany" to "{count} tâches",
        "settingsMore.memberRemoved" to "{name} ne fait plus partie de l'équipe.",
        "settingsMore.inviteTeammate" to "Inviter un coéquipier",
        "settingsMore.email" to "Courriel",
        "settingsMore.inviteNoteLabel" to "Ce qu'il faut lui dire (facultatif)",
        "settingsMore.inviteNotePlaceholder" to
            "Tu t'occuperas des chantiers de Bathurst. Écris à Dave avant de " +
            "donner un gros prix.",
        "settingsMore.inviteNoteOneShot" to
            "La personne le voit une seule fois, à son arrivée. Vous ne pouvez " +
            "plus le changer une fois l'invitation partie.",
        "settingsMore.enterTeammateEmail" to
            "Entrez l'adresse courriel du coéquipier.",
        "settingsMore.inviteEmailFailed" to
            "Nous n'avons pas pu envoyer cette invitation par courriel. Utilisez " +
            "Copier le lien ci-dessous et partagez-le vous-même.",
        "settingsMore.inviteSentTo" to "Invitation envoyée à {email}.",
        "settingsMore.inviting" to "Invitation…",
        "settingsMore.invite" to "Inviter",
        "settingsMore.seatsFull" to
            "Toutes les places sont prises. Retirez un collègue ou révoquez " +
            "une invitation en attente d'abord.",
        "settingsMore.seatsUsed" to "{used} sur {limit} places",
        "settingsMore.seatsUsedWithUpgrade" to
            "{used} sur {limit} places. Passez au forfait supérieur pour en ajouter.",
        "settingsMore.pendingInvites" to "Invitations en attente",
        "settingsMore.invitePending" to "{role} · {when}",
        "settingsMore.inviteExpired" to "Expirée, n'occupe pas de place",
        "settingsMore.inviteExpires" to "Expire le {date}",
        "settingsMore.inviteLinkClipLabel" to "Lien d'invitation",
        "settingsMore.inviteLinkCopied" to "Lien d'invitation copié.",
        "settingsMore.copyLink" to "Copier le lien",
        "settingsMore.inviteRevoked" to "Invitation révoquée.",
        "settingsMore.resendInvite" to "Renvoyer",
        "settingsMore.inviteResent" to "Invitation renvoyée.",
        "settingsMore.revoking" to "Révocation…",
        "settingsMore.revoke" to "Révoquer",
        "settingsMore.done" to "Terminé",
        "settingsMore.memberNumbersTitle" to "Numéros que {name} peut joindre",
        "settingsMore.memberNumbersDesc" to
            "Ce que cette personne peut faire sur chaque numéro, et la règle qui " +
            "l'a décidé.",
        "settingsMore.memberAccessFailed" to
            "Impossible de charger son accès. Réessayez.",
        "settingsMore.noNumbersInWorkspace" to
            "Cet espace de travail n'a encore aucun numéro.",

        // -- Saved replies ---------------------------------------------------
        "settingsMore.templatesIntro" to
            "Les réponses que vous tapez tout le temps, enregistrées une fois. " +
            "Touchez Modèles dans le composeur pour en insérer une. Toute " +
            "l'équipe peut en ajouter ou les modifier.",
        "settingsMore.savedReplies" to "Réponses enregistrées",
        "settingsMore.noTemplatesYet" to
            "Aucun modèle pour l'instant. Enregistrez une réponse que vous envoyez " +
            "souvent, puis insérez-la depuis Modèles dans le composeur.",
        "settingsMore.createFirstTemplate" to "Créer votre premier modèle",
        "settingsMore.newTemplate" to "Nouveau modèle",
        "settingsMore.editTemplate" to "Modifier le modèle",
        "settingsMore.createTemplate" to "Créer le modèle",
        "settingsMore.savedReply" to "Réponse enregistrée",
        "settingsMore.updatedJustNow" to "Mis à jour à l'instant",
        "settingsMore.updatedAgo" to "Mis à jour {ago}",
        "settingsMore.updatedOn" to "Mis à jour le {when}",
        "settingsMore.updatedBy" to "{line} par {editor}",
        "settingsMore.templateName" to "Nom",
        "settingsMore.templateNameSample" to "En route",
        "settingsMore.templateMessage" to "Message",
        "settingsMore.templateMessageSample" to
            "Nous sommes en route. On arrive dans une vingtaine de minutes.",
        "settingsMore.templateCounter" to "{used}/{max} · ",
        "settingsMore.oneSegmentPerSend" to "1 segment par envoi",
        "settingsMore.segmentsPerSend" to "{count} segments par envoi",
        "settingsMore.templateCategory" to "Catégorie (facultatif)",
        "settingsMore.templateCategorySample" to "Soumissions",
        "settingsMore.variablesTapToInsert" to "Variables : touchez pour insérer",
        "settingsMore.previewFor" to "Aperçu pour {name}",
        "settingsMore.templateCreated" to "Modèle créé.",
        "settingsMore.templateSaved" to "Modèle enregistré.",
        "settingsMore.deleteTemplateTitle" to "Supprimer « {name} » ?",
        "settingsMore.deleteTemplateBody" to
            "Il disparaît du sélecteur Modèles du composeur pour toute l'équipe. " +
            "Cette action est irréversible.",
        "settingsMore.keepIt" to "Le garder",
        "settingsMore.templateDeleted" to "Modèle supprimé.",

        // -- Text-enabling a landline ----------------------------------------
        "settingsMore.fullStop" to ".",
        "settingsMore.plainBillUploaded" to "Facture téléversée.",
        "settingsMore.codeSentBySms" to "Code envoyé par texto à votre numéro.",
        "settingsMore.codeComingByCall" to
            "Vous recevrez un appel à votre numéro avec le code.",
        "settingsMore.textMeTheCode" to "Envoyez-moi le code par texto",
        "settingsMore.callMeInstead" to "Appelez-moi plutôt",
        "settingsMore.verificationCode" to "Code de vérification",
        "settingsMore.numberVerified" to "Numéro vérifié.",
        "settingsMore.landlineNumberLabel" to "Votre ligne fixe ou numéro VoIP",
        "settingsMore.textEnableDialogBody" to
            "Les appels restent chez votre fournisseur actuel. Il examine la demande, " +
            "habituellement en quelques jours ouvrables, puis les textos commencent.",
        "settingsMore.textEnableStartAction" to "Ajouter les textos",
        "settingsMore.textEnableStarted" to
            "Nous ajoutons les textos. Téléversez ensuite votre autorisation signée et une " +
            "facture récente.",
        "settingsMore.hostedAdding" to "Ajout des textos en cours",
        "settingsMore.hostedStatePending" to
            "En attente de l'examen du fournisseur, habituellement quelques jours ouvrables. Les " +
            "appels continuent de fonctionner avec votre fournisseur actuel pendant tout ce " +
            "temps.",
        "settingsMore.hostedStateActionRequired" to
            "Le fournisseur a besoin de votre autorisation signée (LOA) et d'une facture récente " +
            "avant de pouvoir continuer.",
        "settingsMore.hostedStateInProgress" to
            "Vos documents sont chez le fournisseur pour examen. Rien à faire ; les textos " +
            "s'activent ici dès que c'est terminé.",
        "settingsMore.hostedStateFailedFallback" to
            "Le fournisseur n'a pas pu compléter la demande. Vérifiez vos documents et " +
            "renvoyez-la.",
        "settingsMore.hostedOwnerUploads" to
            "Un propriétaire ou un administrateur téléverse l'autorisation et la facture.",
        "settingsMore.hostedAskOwnerToFix" to
            "Demandez à un propriétaire ou à un administrateur de corriger les documents et de " +
            "renvoyer la demande.",
        "settingsMore.hostedDocsNote" to "PDF seulement, moins de 5 Mo chacun.",
        "settingsMore.hostedVerifyBody" to
            "Si le fournisseur demande une preuve, obtenez un code à usage unique au {number} " +
            "(par texto, ou par appel automatisé si la ligne ne reçoit pas de textos) et " +
            "entrez-le ci-dessous.",
        "settingsMore.hostedResubmitted" to
            "Demande renvoyée. Nous la soumettrons de nouveau au fournisseur.",
        "settingsMore.hostedRemoveTitle" to "Retirer les textos du {number} ?",
        "settingsMore.hostedRemoveBody" to
            "Cela libère le numéro de Loonext : les textos s'arrêtent et sa place dans le " +
            "forfait se libère. Les appels ne sont pas touchés ; le numéro lui-même reste chez " +
            "votre fournisseur actuel. Y réactiver les textos plus tard exige un nouvel examen " +
            "du fournisseur.",
        "settingsMore.hostedKeepTexting" to "Garder les textos",
        "settingsMore.hostedRemoveTexting" to "Retirer les textos",
        "settingsMore.hostedTextingRemoved" to "Textos retirés du {number}.",
        "settingsMore.hostedCancelAction" to "Arrêter l'ajout des textos",
        "settingsMore.hostedCancelTitle" to "Arrêter l'ajout des textos au {number} ?",
        "settingsMore.hostedCancelBody" to
            "Votre numéro reste intact ; les appels et le service restent chez votre fournisseur " +
            "actuel. Vous pouvez recommencer à tout moment.",
        "settingsMore.hostedKeepGoing" to "Continuer",
        "settingsMore.hostedCancelled" to "L'ajout des textos est arrêté.",

        // -- Two-factor ------------------------------------------------------
        "settingsMore.twoFactorTitle" to "Authentification à deux facteurs",
        "settingsMore.twoFactorDesc" to
            "Un code venant d'une application, en plus de votre mot de passe. " +
            "C'est ce qui empêche un mot de passe volé de devenir quelqu'un qui " +
            "texte vos clients en votre nom.",
        "settingsMore.tfaAuthenticatorOn" to
            "L'application d'authentification est active",
        "settingsMore.tfaPasskeyOn" to "La clé d'accès est activée",
        "settingsMore.tfaBothOn" to
            "La clé d'accès et l'application d'authentification sont activées",
        "settingsMore.tfaOn" to "La double authentification est activée",
        "settingsMore.tfaAddPasskey" to "Ajouter une clé d'accès",
        "settingsMore.tfaAddAuthenticator" to
            "Ajouter une application d'authentification",
        "settingsMore.tfaUsePasskey" to "Utiliser une clé d'accès",
        "settingsMore.tfaPasskeyPitch" to
            "Utilisez votre empreinte, votre visage ou le verrouillage de votre " +
            "écran comme deuxième étape. Rien à taper et rien à perdre — cela " +
            "reste sur ce téléphone. Nous vous donnerons des codes de secours " +
            "pour le jour où le téléphone vous fera défaut.",
        "settingsMore.tfaPasskeyFactorName" to "Clé d'accès sur Android",
        "settingsMore.tfaPasskeyFailed" to
            "Impossible d'ajouter une clé d'accès. Réessayez, ou utilisez une " +
            "application d'authentification.",
        "settingsMore.oneRecoveryCodeLeft" to "1 code de récupération restant.",
        "settingsMore.recoveryCodesLeft" to "{count} codes de récupération restants.",
        "settingsMore.noRecoveryCodesLeft" to "Aucun code de récupération restant",
        "settingsMore.newRecoveryCodes" to "Nouveaux codes de récupération",
        "settingsMore.turnOff" to "Désactiver",
        "settingsMore.twoFactorHow" to
            "Vous ajouterez Loonext à une application d'authentification — Google " +
            "Authenticator, 1Password, celle que vous utilisez déjà — et vous " +
            "entrerez le code à six chiffres qu'elle affiche. Nous vous donnerons " +
            "des codes de secours pour le jour où vous perdrez le téléphone.",
        "settingsMore.setUpTwoFactor" to "Configurer la double authentification",
        "settingsMore.addToAuthenticator" to
            "Ajouter Loonext à votre application d'authentification",
        "settingsMore.addToAuthenticatorBody" to
            "Touchez ci-dessous pour la transmettre à votre application " +
            "d'authentification, ou copiez la clé à la main. Entrez ensuite le " +
            "code à six chiffres qu'elle affiche.",
        "settingsMore.turnItOn" to "Activer",
        "settingsMore.codeDidNotMatch" to
            "Ce code ne correspond pas. Vérifiez votre application et essayez le suivant.",
        "settingsMore.noAuthenticatorApp" to
            "Aucune application d'authentification n'a répondu. Copiez plutôt la " +
            "clé ci-dessous.",
        "settingsMore.openAuthenticator" to "Ouvrir mon application d'authentification",
        "settingsMore.orEnterKey" to "Ou entrez cette clé à la main :",
        "settingsMore.setupKeyClipLabel" to "Clé de configuration",
        "settingsMore.copyKey" to "Copier la clé",
        "settingsMore.sixDigitCode" to "Code à six chiffres",
        "settingsMore.saveRecoveryCodes" to "Enregistrez vos codes de récupération",
        "settingsMore.saveRecoveryCodesBody" to
            "C'est la seule fois où vous les verrez. Si vous perdez votre " +
            "téléphone, l'un de ces codes est votre moyen de revenir — sans eux, " +
            "récupérer l'accès à votre ligne d'affaires nous prend des semaines.",
        "settingsMore.savedThem" to "Je les ai enregistrés",
        "settingsMore.twoFactorOn" to "L'authentification à deux facteurs est active.",
        "settingsMore.recoveryCodesClipLabel" to "Codes de récupération",
        "settingsMore.copied" to "Copié",
        "settingsMore.copyAllCodes" to "Copier tous les codes",
        "settingsMore.turnOffTwoFactorTitle" to
            "Désactiver l'authentification à deux facteurs ?",
        "settingsMore.turnOffTwoFactorBody" to
            "Votre compte revient au mot de passe seul. Si cet espace de travail " +
            "exige la double authentification, on vous demandera de la configurer " +
            "de nouveau à votre prochaine ouverture de l'application.",
        "settingsMore.turnItOff" to "Désactiver",
        "settingsMore.twoFactorOff" to "L'authentification à deux facteurs est désactivée.",

        // -- La double authentification pour toute l'équipe --------------------
        "settingsMore.securityTitle" to "Sécurité",
        "settingsMore.requireTwoFactor" to "Exiger la double authentification pour tout le monde",
        "settingsMore.requireTwoFactorOff" to
            "Sans elle, un mot de passe volé suffit pour texter vos clients en votre nom.",
        "settingsMore.twoFactorRequiredFrom" to "Exigée à partir du {when}.",
        "settingsMore.twoFactorInForce" to "Personne n'entre sans elle.",
        "settingsMore.twoFactorTeamReady" to "{enrolled} personnes sur {total} l'ont configurée.",
        "settingsMore.requireTwoFactorTitle" to
            "Exiger la double authentification pour tout le monde ?",
        "settingsMore.requireTwoFactorBody" to
            "Nous envoyons à tout le monde la date limite et la marche à suivre par " +
            "courriel. Ensuite, personne n'entre sans elle.",
        "settingsMore.requireTwoFactorConfirm" to "Exiger",
        "settingsMore.graceLabel" to "Délai pour la configurer",
        "settingsMore.graceDays" to "{count} jours",
        "settingsMore.graceNone" to "Aucun, dès maintenant",
        "settingsMore.graceNoneWarning" to
            "Toute personne qui ne l'a pas est bloquée jusqu'à ce qu'elle la configure.",
        "settingsMore.graceNoneYou" to "Vous ne l'avez pas encore.",

        // -- The usage export ------------------------------------------------
        "settingsMore.usageExportTitle" to "Exportation de l'utilisation",
        "settingsMore.exportFrom" to "Du",
        "settingsMore.exportTo" to "Au",
        "settingsMore.exportAlreadyBuilding" to
            "Une autre est encore en préparation. Redemandez une fois qu'elle sera prête.",
        "settingsMore.startIt" to "Lancer",
        "settingsMore.export" to "Exportation",
        "settingsMore.download" to "Télécharger",
        "settingsMore.exportQueued" to "En file d'attente.",
        "settingsMore.exportRunning" to "En préparation…",
        "settingsMore.exportFailed" to "Celle-là n'a pas pu être produite.",
        "settingsMore.exportExpired" to "Prête, mais le fichier a expiré.",
        "settingsMore.exportReady" to "Prête.",
        "settingsMore.useThisDay" to "Utiliser ce jour",

        // -- Une copie de tout l'espace --------------------------------------
        "settingsMore.exportDataTitle" to "Exporter vos données",
        "settingsMore.exportDataDescription" to
            "Un fichier zip avec vos clients, textos, appels et tâches en feuilles de calcul, et " +
            "chaque photo, fichier et message vocal dans un dossier par client.",
        "settingsMore.exportDataAction" to "Exporter mes données",
        "settingsMore.exportDataBuilding" to "En préparation. Nous vous écrirons quand ce sera prêt.",
        "settingsMore.exportDataFailed" to
            "La dernière exportation ne s'est pas terminée. Réessayez.",
        "settingsMore.exportDataDownload" to "Télécharger",
        "settingsMore.exportDataDownloadSize" to "Télécharger ({size})",
        "settingsMore.exportDataDownloadPart" to "Télécharger {number} sur {total} ({size})",
        "settingsMore.exportDataKept" to "Créée le {made}. Nous la supprimons le {deleted}.",
        "settingsMore.exportDataAgain" to "En créer une nouvelle",

        // -- Usage -----------------------------------------------------------
        "settingsMore.usageTitle" to "Utilisation",
        "settingsMore.usageNone" to
            "Aucune utilisation pour l'instant. Terminez la configuration sous " +
            "Facturation pour choisir un forfait et obtenir votre numéro.",
        "settingsMore.usageQuiet" to
            "Bien à l'intérieur de l'usage raisonnable ce mois-ci. Presque toutes " +
            "les équipes restent dans ce que leur forfait couvre, et nous " +
            "communiquons avec vous tôt si l'utilisation dépasse le rythme.",
        "settingsMore.seeFairUse" to "Voir la politique d'usage raisonnable",
        "settingsMore.headsUp" to "À noter",
        "settingsMore.pacingBody" to
            "{subject} dépassent le rythme de ce que votre forfait comprend pour " +
            "cette période.",
        "settingsMore.pacingProjection" to
            " À ce rythme, cela ajoute environ {amount} en dépassement à votre " +
            "prochaine facture.",
        "settingsMore.pacingReassurance" to
            "C'est un avertissement précoce, pas une facture-surprise. Votre " +
            "plafond de dépenses ci-dessous est le filet : les envois et les " +
            "appels s'arrêtent là, et rien n'est facturé au-delà.",
        "settingsMore.atCapTitle" to "À votre plafond de dépenses",
        "settingsMore.callEffectOne" to "Ce réglage a touché {count} appel ces {days} derniers jours.",
        "settingsMore.callEffectOther" to "Ce réglage a touché {count} appels ces {days} derniers jours.",
        "settingsMore.callEffectView" to "Les voir",
        "settingsMore.choiceChosenBy" to "{name} a fait ce choix le {date}. Par défaut : {default}.",
        "settingsMore.choiceChangedFromDefault" to "Différent du réglage par défaut : {default}.",
        "settingsMore.choiceOn" to "activé",
        "settingsMore.choiceOff" to "désactivé",
        "settingsMore.nearCapTitle" to "Proche de votre plafond de dépenses",
        "settingsMore.atCapBody" to
            "Vous avez atteint le plafond de dépenses que vous avez fixé. Les " +
            "envois et les appels sont en pause tant que vous ne l'augmentez pas. " +
            "Rien n'est facturé au-delà.",
        "settingsMore.nearCapBody" to
            "Vous avez utilisé {percent} % du plafond de dépenses que vous avez " +
            "fixé. Au plafond, les envois et les appels s'arrêtent tant que vous " +
            "ne l'augmentez pas. Rien n'est facturé au-delà.",
        "settingsMore.spendingCap" to "Plafond de dépenses",
        "settingsMore.spendingCapDesc" to
            "Votre protection contre les factures-surprises. Le plafond est un " +
            "multiple de l'utilisation comprise dans votre forfait. Au plafond, " +
            "les envois et les appels s'arrêtent tant que vous ne l'augmentez " +
            "pas. Rien n'est facturé au-delà.",
        "settingsMore.capReadOnly" to
            "Plafond de dépenses : {cap} l'utilisation comprise. Seul le " +
            "propriétaire du compte peut le changer.",
        "settingsMore.sendingPausesAt" to "Les envois s'arrêtent à",
        "settingsMore.messagesThisPeriod" to "textos pour cette période",
        "settingsMore.oneTimesIncluded" to "1x compris",
        "settingsMore.capMax" to "{cap} max",
        "settingsMore.saveCap" to "Enregistrer le plafond",
        "settingsMore.setTheCap" to "Fixer le plafond",
        "settingsMore.capSetTo" to "Plafond de dépenses fixé à {cap}.",
        "settingsMore.usedOfCap" to "{used} sur {cap}",
        "settingsMore.off" to "Désactivé",
        "settingsMore.aiNearLimit" to
            "Proche de la limite du mois. Elle se réinitialise le 1er.",
        "settingsMore.aiNoOutcomes" to
            "Rien n'est encore enregistré sur l'utilisation qui en a été faite.",
        "settingsMore.storageReceived" to "Pièces jointes reçues",
        "settingsMore.storageSent" to "Pièces jointes envoyées",
        "settingsMore.storageNotes" to "Fichiers dans les notes",
        "settingsMore.storageVoicemail" to "Enregistrements de boîte vocale",
        "settingsMore.storageOther" to "Autres fichiers",
        "settingsMore.storedFree" to
            "{size} stockés. Gratuit sur tous les forfaits, sans plafond.",
        "settingsMore.details" to "Détails",
        "settingsMore.detailsBlurb" to
            "Les chiffres bruts, mois par mois, si vous les voulez.",
        "settingsMore.hideNumbers" to "Masquer les chiffres",
        "settingsMore.showNumbers" to "Afficher les chiffres",
        "settingsMore.storage" to "Stockage",
        "settingsMore.louThisMonth" to "Lou ce mois-ci",
        "settingsMore.louThisMonthLine" to
            "Ce que Lou a rédigé, rempli et transcrit. Chaque compteur se " +
            "réinitialise le 1er.",
        "settingsMore.lastSixMonths" to "6 derniers mois",
        "settingsMore.lastSixMonthsLine" to "Textos sortants par mois civil.",
        "settingsMore.howCounted" to "Comment les textos sont comptés",
        "settingsMore.howCountedLine" to
            "Un texto d'au plus 160 caractères compte pour un message ; les " +
            "textos plus longs se divisent en segments de 160 caractères (70 avec " +
            "des émojis ou des accents). Un message avec photo compte pour trois. " +
            "Les messages entrants sont toujours gratuits.",
        "settingsMore.messages" to "Textos",
        "settingsMore.messagesUsed" to
            "{used} des {included} textos compris utilisés{range}.",
        "settingsMore.commaRange" to ", {range}",
        "settingsMore.messagesOverage" to
            "{over} au-delà de ce qui est compris : {amount} en dépassement sur " +
            "votre prochaine facture.",
        "settingsMore.messagesNoOverage" to
            "Aucun dépassement pour cette période. 0,00 $ de plus jusqu'ici.",
        "settingsMore.messagesPauseAt" to "Les envois s'arrêtent à {count} textos",
        "settingsMore.messagesPauseMax" to
            ", le maximum, soit 10 fois les textos compris dans votre forfait.",
        "settingsMore.messagesInbound" to
            "{count} textos reçus pour cette période. La réception est toujours gratuite.",
        "settingsMore.callingMinutes" to "Minutes d'appel",
        "settingsMore.minutesUsed" to "{used} des {included} minutes comprises utilisées.",
        "settingsMore.minutesOverage" to
            "{extra} minutes de plus jusqu'ici : {amount} sur votre prochaine facture.",
        "settingsMore.minutesBilled" to
            "Au-delà des minutes comprises, chaque minute supplémentaire coûte 1 ¢. " +
            "Les appels s'arrêtent à votre plafond de dépenses, jamais en plein appel.",
        "settingsMore.minutesNotBilled" to
            "Les minutes supplémentaires ne sont pas facturées sur votre forfait.",
        "settingsMore.countryUs" to "États-Unis",
        "settingsMore.countryCa" to "Canada",
        "settingsMore.countryElsewhere" to "Ailleurs",
        "settingsMore.deliveryTitle" to "Vos textos arrivent-ils ?",
        "settingsMore.deliveryDesc" to
            "Livraison rapportée par les fournisseurs pour cette période. Qu'un " +
            "fournisseur confirme avoir pris le message ne veut pas dire que " +
            "quelqu'un l'a lu : c'est le plus que nous pouvons honnêtement vous dire.",
        "settingsMore.deliveryDelivered" to "{count} livrés avec confirmation",
        "settingsMore.deliveryFailed" to " · {count} ne se sont pas rendus",
        "settingsMore.deliveryPending" to " · {count} encore en route",
        "settingsMore.deliveryByCountry" to "{country} : {figure}",
        "settingsMore.deliveryCounts" to "{delivered} sur {total}",
        "settingsMore.deliveryPercent" to "{percent} %",
        "settingsMore.deliveryFailureNote" to
            "Un texto qui ne se rend pas vient généralement d'un numéro débranché " +
            "ou d'un appareil éteint depuis des jours. Ouvrez la conversation : le " +
            "message lui-même dit ce que le fournisseur a rapporté.",
        "settingsMore.deliveryNothingBounced" to "Rien n'a rebondi pour cette période.",

        // -- A greeting in the owner's own voice ------------------------------
        "settingsMore.takeWontPlay" to
            "Cet enregistrement ne peut pas être joué. Enregistrez-le de nouveau.",
        "settingsMore.micUnavailable" to
            "Le microphone n'est pas disponible. Terminez tout appel et réessayez.",
        "settingsMore.micRefused" to
            "Autorisez le microphone dans les Paramètres et réessayez, ou enregistrez par téléphone.",
        "settingsMore.nothingRecorded" to
            "Rien n'a été enregistré. Essayez de tenir le téléphone plus près.",
        "settingsMore.greetingSaved" to "Vos appelants entendent maintenant votre enregistrement.",
        "settingsMore.greetingSavedAfterHours" to
            "Vos appelants entendent maintenant votre enregistrement en dehors des heures.",
        "settingsMore.greetingDefaultName" to "Message d'accueil",
        "settingsMore.greetingDefaultNameAfterHours" to "Message d'accueil hors des heures",
        "settingsMore.recordedLength" to "Votre enregistrement ({length})",
        "settingsMore.hearItBack" to "Écouter",
        "settingsMore.nameIt" to "Nom",
        "settingsMore.recordAgain" to "Enregistrer de nouveau",
        "settingsMore.saveGreeting" to "Utiliser cet enregistrement",
        "settingsMore.recordingNow" to "Enregistrement en cours. Parlez, jusqu'à deux minutes.",
        "settingsMore.stop" to "Arrêter",
        "settingsMore.record" to "Enregistrer votre voix",
        "settingsMore.recordAfterHours" to "Enregistrer un message hors des heures",
        "settingsMore.recordAnother" to "Enregistrer un autre message",
        "settingsMore.deleteGreetingTitle" to "Supprimer « {name} » ?",
        "settingsMore.deleteGreetingBody" to
            "Tout numéro qui l'utilise revient aux mots écrits, lus à voix haute. " +
            "Les appelants entendent le changement au prochain appel.",
        "settingsMore.deletedToast" to "Supprimé.",
        "settingsMore.callingNow" to "Appel en cours au {number}",
        "settingsMore.captureSteps" to
            "Répondez, parlez après le bip, puis raccrochez. Vous pouvez fermer cette fenêtre.",
        "settingsMore.recordOnPhone" to "Enregistrer par téléphone",
        "settingsMore.recordOnPhoneBody" to
            "Nous vous appelons. Parlez après le bip, puis raccrochez.",
        "settingsMore.captureNumberSample" to "(613) 555-0199",
        "settingsMore.calling" to "Appel en cours…",
        "settingsMore.callMe" to "Appelez-moi",
        "settingsMore.deleteGreeting" to "Supprimer {name}",

        // -- What's new ------------------------------------------------------
        "settingsMore.whatsNewIntro" to
            "Tout ce qui est ici est déjà livré et se trouve dans le produit.",
        "settingsMore.whatsNewBadge" to "Nouveau",
        "settingsMore.whatsNewFooter" to
            "De petites corrections sortent presque tous les jours et ne sont pas " +
            "listées. Si vous avez signalé quelque chose et voulez savoir où ça en " +
            "est, écrivez-nous depuis la page Aide.",

        // -- The workspace itself --------------------------------------------
        "settingsMore.workspaceName" to "Nom de l'entreprise",
        "settingsMore.workspaceBusinessTitle" to "Votre entreprise",
        "settingsMore.workspaceNameSaved" to "Nom de l'entreprise enregistré.",
        "settingsMore.businessIdCard" to "Identification de l'entreprise",
        "settingsMore.businessIdCardDesc" to
            "Ce que les fournisseurs de téléphonie ont au dossier pour votre " +
            "entreprise.",
        "settingsMore.manageRegistration" to "Gérer l'inscription",
        "settingsMore.legalName" to "Dénomination sociale",
        "settingsMore.addressLabel" to "Adresse",
        "settingsMore.websiteLabel" to "Site Web",
        "settingsMore.contactLabel" to "Contact",
        "settingsMore.timezoneDesc" to
            "Il est {time}. Vos heures d'ouverture et vos rapports utilisent " +
            "cette heure.",
        "settingsMore.noTimezoneMatch" to "Aucun fuseau horaire ne correspond à « {query} ».",
        "settingsMore.signFirstText" to "Signer votre premier texto",
        "settingsMore.newCustomerTitle" to "Texter un nouveau client",
        "settingsMore.signFirstTextSupporting" to
            "Ajoute le nom de votre entreprise, pour que les gens qui ne " +
            "connaissent pas votre numéro voient qui leur écrit.",
        "settingsMore.signaturePreview" to
            "Ajoute « {suffix} ». Un long texto peut alors compter comme deux.",
        "settingsMore.nightTextTitle" to "Demander avant de texter la nuit",
        "settingsMore.nightTextDesc" to
            "De 20 h à 8 h, à l'heure du client, vous confirmez avant l'envoi. " +
            "Les réponses ne sont jamais retardées.",
        "settingsMore.nightTextOff" to
            "Vos textos partent à toute heure. Les textos automatiques " +
            "attendent quand même le matin du client.",
        "settingsMore.automatedLanguageTitle" to "Langue des textos automatiques",
        "settingsMore.automatedLanguageDesc" to
            "Les messages que vous avez écrits vous-même ne sont jamais " +
            "traduits. Un client dont la fiche indique une langue reçoit " +
            "celle-là.",

        // -- The shared confirm dialog ---------------------------------------
        "settingsMore.working" to "En cours…",

        // -- #366: a crew bigger than one call can ring ----------------------
        "settingsMore.ringCeilingLine" to
            "{targets} personnes peuvent répondre à ce numéro, mais chaque appel n'en fait " +
            "sonner que {limit}. Elles se relaient.",

        "settingsMore.tfaFactorName" to "Loonext sur Android",

        "settingsMore.exportUsageAction" to "Exporter l'utilisation",
        "settingsMore.exportUsageBlurb" to
            "Vos textos, vos appels et votre stockage pour une période, sous forme " +
            "de fichier pour la personne qui tient vos livres.",
        "settingsMore.exportUsageNote" to
            "Le fichier compte ce que nous avons mesuré. Il ne contient aucun prix et n'est pas " +
            "une copie de votre facture Stripe.",

        // Copié de `thread.cantReachLoonext` : même refus, mêmes mots.
        "settingsMore.cantReachLoonext" to
            "Impossible de joindre Loonext. Vérifiez votre connexion.",
        "settingsMore.cantReachSignIn" to
            "Impossible de joindre le service de connexion. Vérifiez votre connexion.",
        "settingsMore.somethingWentWrongStatus" to
            "Une erreur s'est produite ({status}).",

        // Copié de `settingsMore.numberHealthRate` / `numberHealthRateUnknown` /
        // `numberHealthBody` sur le web, caractère pour caractère.
        "settingsMore.numberHealthRate" to
            "Environ {percent} % de vos textos récents ont été livrés, ce qui est " +
            "sous la normale pour ce numéro.",
        "settingsMore.numberHealthNoRate" to
            "Moins de vos textos se rendent à destination qu'à l'habitude.",
        "settingsMore.numberHealthCause" to
            "Les fournisseurs se mettent parfois à filtrer un numéro — souvent un " +
            "numéro réutilisé d'une entreprise précédente. Nous avons été avertis et " +
            "nous nous en occupons ; vous n'avez rien à faire pour le moment.",

        // Copié de `settingsMore.releaseBodyPlain` / `releaseBodyOverAllowance`
        // sur le web, caractère pour caractère.
        "settingsMore.releaseBody" to
            "Cela abandonne le numéro pour de bon. Les clients qui le textent ne vous " +
            "joindront plus, et vous ne pouvez pas récupérer le même numéro. Cela ne " +
            "change ni votre forfait ni ce que vous payez — un numéro est inclus, " +
            "alors vous pouvez en configurer un nouveau ici par la suite. Tapez le " +
            "numéro pour confirmer.",
        "settingsMore.releaseBodyHeld" to
            "Ce numéro n'est pas couvert par votre forfait, et le libérer est l'autre " +
            "façon de sortir de cette attente — cela met fin à l'attente en " +
            "abandonnant le numéro plutôt qu'en le rétablissant. Les clients qui le " +
            "textent ne vous joindront plus par la suite, et vous ne pouvez pas " +
            "récupérer le même numéro. Votre forfait cesse de dépasser son allocation, " +
            "et ce que vous payez ne change pas. Tapez le numéro pour confirmer.",

        "settingsMore.extraNumberCountry" to
            "Les numéros supplémentaires sont offerts aux espaces de travail " +
            "américains et canadiens.",
        "settingsMore.extraNumberUsTexting" to
            "Un numéro supplémentaire exige d'abord que les textos américains " +
            "soient activés pour votre espace de travail.",
        "settingsMore.extraNumberCurrency" to
            "Les numéros supplémentaires sont facturés en dollars américains et ne " +
            "peuvent pas encore être ajoutés à un abonnement facturé dans une autre " +
            "devise. Écrivez au soutien et nous arrangerons cela.",
        "settingsMore.extraNumberStarterCap" to
            "Le forfait Starter s'arrête à {max} numéros (1 inclus + 1 supplémentaire). Passez à " +
            "Pro pour en avoir plus.",
    )
}

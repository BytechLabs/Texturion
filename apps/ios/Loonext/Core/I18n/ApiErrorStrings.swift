import Foundation

/// #228 — what a refusal from the server says to somebody who does not read
/// English.
///
/// Hand-port of `apps/web/src/i18n/sections/apiErrors.ts`, and the reasoning
/// lives there in full. The short version, because it is the part somebody
/// would reasonably undo:
///
/// The API composes one English sentence per call site — 370 of them — and all
/// three clients render it exactly as it arrived. That stays for an English
/// reader: "No such API key" is specific in a way no per-code sentence can be.
///
/// It is the wrong default for the reader this issue exists for. The comparison
/// is not against that sentence as READ but as MET by somebody who does not
/// read English, which carries nothing but the fact that something failed. A
/// correct generic sentence in their own language is less specific and strictly
/// more informative — so this only ever replaces a sentence the reader could
/// not use.
///
/// The key set is held equal to web's and Android's, in both directions, by
/// `packages/shared/src/api-error-vocabulary-parity.test.ts`. A code added to
/// `packages/shared/src/error-codes.ts` and missed here would resolve to its
/// own name on screen, which is worse than the English it replaced.
enum ApiErrorStrings {
    static let section = AppStrings.Section(
        name: "ApiErrorStrings",
        en: [
            "apiRefusals.areaCodeChooseCountry":
                "Area code {areaCode} does not match the selected country ({country}).",
            "apiRefusals.billingAddOnsRequireSubscription":
                "Complete checkout before changing add-ons.",
            "apiRefusals.billingAlreadyOnPlan":
                "You’re already on the {plan} plan.",
            "apiRefusals.billingAlreadyPaused":
                "Your plan is already paused.",
            "apiRefusals.billingCallingIncluded":
                "Calling is included on every plan. Refresh the app to see your current plan.",
            "apiRefusals.billingCheckoutCurrencyChanged":
                "The checkout currency changed. Review the updated plan price.",
            "apiRefusals.billingCheckoutSeatLimit":
                "The {plan} plan allows {seats} members. Your workspace has {members}. Remove {over} before checking out.",
            "apiRefusals.billingConfirmPrepaidConversion":
                "Your prepaid year of {plan} runs through {date}. Switching plans ends it. Confirm the change to continue.",
            "apiRefusals.billingConfirmPrepaidConversionCredit":
                "Your prepaid year of {plan} runs through {date}. Confirm the change to end it and apply {credit} to your next invoices.",
            "apiRefusals.billingDowngradeMemberLimit":
                "Starter allows {seats} members. Remove extra members before downgrading.",
            "apiRefusals.billingDowngradeSeatLimit":
                "Starter allows {seats} seats. Revoke extra invites or remove members before downgrading.",
            "apiRefusals.billingInvalidModuleRequest":
                "Provide the add-on name and whether you want to enable it.",
            "apiRefusals.billingInvalidNumberId":
                "Provide a valid phone number ID.",
            "apiRefusals.billingInvalidPlan":
                "Choose the Starter or Pro plan.",
            "apiRefusals.billingModuleUnavailable":
                "The {module} add-on isn't available yet.",
            "apiRefusals.billingNumberChangeRetry":
                "Another change to your numbers is being processed. Try again in a moment.",
            "apiRefusals.billingPauseFixPayment":
                "Sort out your payment method first, then you can pause.",
            "apiRefusals.billingPauseMayTakeTime":
                "Your plan hasn’t paused yet. If you resumed today, try again tomorrow. You won’t be charged twice for pausing.",
            "apiRefusals.billingPausePrepaid":
                "You have already paid for a year, through {date}. Pausing would put those months toward the hold.",
            "apiRefusals.billingPausePrepaidContact":
                "Your prepaid year is still active. Contact us before pausing.",
            "apiRefusals.billingPauseSubscribeFirst":
                "Subscribe before putting a plan on hold.",
            "apiRefusals.billingPauseUnavailable":
                "Pausing isn't available right now.",
            "apiRefusals.billingPauseWaitForPlanChange":
                "Wait for your scheduled plan change before pausing.",
            "apiRefusals.billingPauseWaitForReferral":
                "You have a free referral month on your next bill. Wait for it to apply before pausing.",
            "apiRefusals.billingPrepaidCurrencyMismatch":
                "Your prepaid year was paid in {paid}. Your workspace is billed in {current}. Contact us to apply the unused credit.",
            "apiRefusals.billingPrepaidPlanLocked":
                "Your prepaid year is still active. Contact us before switching plans.",
            "apiRefusals.billingPrepayActivateFirst":
                "Send your first message first, then you can pay for a year up front.",
            "apiRefusals.billingPrepayAlreadyPaid":
                "You have already paid for a year. It runs until {date}.",
            "apiRefusals.billingPrepayFixPayment":
                "Sort out your payment method before paying for a year up front.",
            "apiRefusals.billingPrepaySubscribeFirst":
                "Subscribe before paying for a year up front.",
            "apiRefusals.billingPrepayUnavailable":
                "Paying for a year up front isn't available right now.",
            "apiRefusals.billingPrepayWaitForPlanChange":
                "Wait for your scheduled plan change before paying for a year up front.",
            "apiRefusals.billingPrepayWaitForReferral":
                "You have a free referral month on your next bill. Wait for it to apply before paying for a year.",
            "apiRefusals.billingRestoreNumberLimit":
                "Starter allows up to {count} numbers. Switch to Pro to restore this one.",
            "apiRefusals.billingRestoreWaitForNumberSetup":
                "Another number is still being set up. Try restoring this number once setup finishes.",
            "apiRefusals.billingRestoreWaitForPlanChange":
                "Restore this number after the scheduled plan change takes effect.",
            "apiRefusals.billingResubscribeForAddOns":
                "Your subscription is cancelled. Resubscribe to change add-ons.",
            "apiRefusals.billingResumeBeforeAddingModule":
                "Resume your plan before turning on {module}. Choose when the add-on starts billing.",
            "apiRefusals.billingResumeBeforeChanging":
                "Resume your plan before changing it. This lets you choose when the new rate starts.",
            "apiRefusals.billingResumeMayTakeTime":
                "Your plan hasn’t resumed yet. Try again in a minute. You won’t be charged twice for resuming.",
            "apiRefusals.billingResumeUnavailable":
                "Resuming isn't available right now.",
            "apiRefusals.billingResumeWaitForPlanChange":
                "Resume after your scheduled plan change takes effect.",
            "apiRefusals.billingSessionRequired":
                "Provide a checkout session ID.",
            "apiRefusals.billingSubscriptionChanged":
                "Your subscription just changed. Refresh Billing and try again.",
            "apiRefusals.billingUnknownModule":
                "Unknown add-on: {module}.",
            "apiRefusals.extraNumberPlanLimit":
                "Check the plan and its number limit before adding another number.",
            "apiRefusals.numberBillingChangedRetry":
                "Billing was just updated. Try adding the number again.",
            "apiRefusals.numberCheckNewPurchase":
                "Another number was just added. Check Settings › Numbers before trying again.",
            "apiRefusals.numberDocumentFileRequired":
                "Attach a file for {field}.",
            "apiRefusals.numberDocumentSize":
                "Upload a non-empty file under {limit} MB for {field}.",
            "apiRefusals.numberInvalidBusinessHours":
                "Enter opening and closing times in HH:MM for weekdays mon through sun.",
            "apiRefusals.numberInvalidClosedDates":
                "Enter a start and end date in YYYY-MM-DD for each closure. The end date must be on or after the start date. Hours, if supplied, use HH:MM.",
            "apiRefusals.numberInvalidTimezone":
                "Enter a valid IANA time zone such as America/Toronto.",
            "apiRefusals.numberLocalCountryRequired":
                "Choose a local number in {country}.",
            "apiRefusals.numberMembersMustBeActive":
                "Every person must be an active member of this workspace.",
            "apiRefusals.numberNotAwaitingSetup":
                "This number isn't waiting to be set up.",
            "apiRefusals.numberOrderStillRunning":
                "We're finishing an earlier order. Try choosing again in a minute.",
            "apiRefusals.numberPurchaseInProgress":
                "Another number purchase just went through. Try again in a moment.",
            "apiRefusals.numberSetupLimit":
                "You've set up new numbers many times on this account. Contact support to add another.",
            "apiRefusals.numberSetupUnavailable":
                "This number can't be set up this way.",
            "apiRefusals.numberWaitForPlanChange":
                "A plan change is scheduled. Add the number after it takes effect.",
            "apiRefusals.portCannotCancel":
                "This transfer can no longer be cancelled.",
            "apiRefusals.portCannotEdit":
                "This transfer can no longer be edited.",
            "apiRefusals.portCannotSubmit":
                "This transfer cannot be submitted in its current state.",
            "apiRefusals.portCarrierRefused":
                "The carrier says this number cannot be transferred.",
            "apiRefusals.portDocumentType":
                "Upload a PDF, PNG, or JPEG for {field}.",
            "apiRefusals.portNeedsFreeNumberSlot":
                "Your plan has room for {count} numbers. Release one or upgrade before transferring a number.",
            "apiRefusals.portNumberIneligible":
                "Enter an eligible US or Canadian local number.",
            "apiRefusals.portResubmitUnavailable":
                "This transfer could not be resubmitted. Check its status before trying again.",
            "apiRefusals.portTollFreeUnsupported":
                "Toll-free numbers can't be transferred in this flow. Start with a new local number instead.",
            "apiRefusals.portUploadDocumentRequired":
                "Attach the letter of authorization or a recent bill.",
            "apiRefusals.portUploadForm":
                "Use multipart/form-data to upload the letter of authorization or a recent bill.",
            "apiRefusals.teamCannotLeave":
                "You can't leave this workspace.",
            "apiRefusals.teamHandoffRequiresActiveMember":
                "Assign the work to an active team member or leave it unassigned.",
            "apiRefusals.teamInviteSeatLimit":
                "The {plan} plan allows {seats} seats. This workspace has {active} active members and {pending} pending invitations.",
            "apiRefusals.teamSeatLimit":
                "The {plan} plan allows {seats} seats.",
            "apiRefusals.textEnablementCannotCancel":
                "This request can no longer be cancelled.",
            "apiRefusals.textEnablementCannotResubmit":
                "Only a request that failed or requires action can be resubmitted.",
            "apiRefusals.textEnablementCannotUpload":
                "Documents can no longer be uploaded to this request.",
            "apiRefusals.textEnablementCannotVerify":
                "Ownership verification no longer applies to this request.",
            "apiRefusals.textEnablementCodeSendFailed":
                "The verification code could not be sent. Try again or choose another method.",
            "apiRefusals.textEnablementDocumentType":
                "Upload a PDF for {field}.",
            "apiRefusals.textEnablementNeedsFreeSlot":
                "Your plan has room for {count} numbers. Release one or upgrade before enabling texting on another number.",
            "apiRefusals.textEnablementUploadDocumentRequired":
                "Attach the letter of authorization or a bill.",
            "apiRefusals.textEnablementUploadForm":
                "Use multipart/form-data to upload the letter of authorization or a bill.",
            "apiRefusals.workspaceNumberCountry":
                "The number is from {numberCountry}. Your workspace is registered in {workspaceCountry}.",
            "apiRefusals.workspaceBeingErased":
                "This workspace is being erased and can't be reopened.",
            "apiRefusals.accountDeleteSignInAgain":
                "To delete your account, sign out, sign in again, and delete it within 10 minutes.",
            "apiRefusals.tooManyCodesToday":
                "Too many codes for one day. Try again tomorrow.",
            "apiRefusals.teamRoleJustChanged":
                "This person's role just changed. Refresh and try again.",
            "apiRefusals.workspaceReopenOwnerOnly":
                "Only the owner can reopen this workspace.",
            "apiRefusals.billingAccountRequired":
                "No billing account yet. Complete checkout first.",
            "apiRefusals.billingDowngradeReleaseNumber":
                "Release your extra phone number before downgrading to Starter.",
            "apiRefusals.billingNoSubscriptionToResume":
                "No subscription to resume.",
            "apiRefusals.billingPlanChangeApplied":
                "The plan change has already taken effect. Refresh Billing.",
            "apiRefusals.billingPlanNotPaused":
                "Your plan isn't paused.",
            "apiRefusals.billingResubscribeToChange":
                "Your subscription is canceled. Resubscribe to change plans.",
            "apiRefusals.billingStartBeforeRestoringNumber":
                "Start your subscription again first. Then you can bring this number back.",
            "apiRefusals.billingSubscriptionRequired":
                "No subscription to change. Complete checkout first.",
            "apiRefusals.extraNumberUnavailable":
                "Extra numbers aren't available yet. Contact support.",
            "apiRefusals.idempotencyKeyRequired":
                "Idempotency-Key header (a client-generated UUID) is required.",
            "apiRefusals.numberAlreadyReleased":
                "This number is already released.",
            "apiRefusals.numberRetryInProgress":
                "A retry is already in progress.",
            "apiRefusals.portDocumentsRequired":
                "Upload the signed authorization and a recent bill before submitting the transfer.",
            "apiRefusals.portResubmitDocumentsRequired":
                "Upload the signed authorization and a recent bill before resubmitting the transfer.",
            "apiRefusals.portResubmitNeedsFix":
                "Only a port that needs a fix can be resubmitted.",
            "apiRefusals.portWirelessPinRequired":
                "This is a wireless number. The port-out PIN / passcode from your current carrier is required to transfer it.",
            "apiRefusals.scheduledPlanNumberLimit":
                "Your scheduled plan has no room for another phone number.",
            "apiRefusals.soleProprietorNumberLimit":
                "Sole Proprietor registration allows 1 phone number.",
            "apiRefusals.teamAlreadyMember":
                "Already a member of this company.",
            "apiRefusals.teamInviteGone": "This invite was already used or canceled.",
            "apiRefusals.workspaceLocked":
                "This workspace is locked while our support finds out whose it is. Nothing is sent from it.",
            "apiRefusals.recoveryCodeWrong":
                "That code is wrong. Try the next one.",
            "apiRefusals.recoveryNotYours":
                "This link belongs to somebody else. Sign in with the address we wrote to.",
            "apiRefusals.changesStopped":
                "Somebody who runs this workspace said a change wasn’t theirs. Nobody can delete, export, close it or change the team until {until}.",
            "apiRefusals.teamInviteNoLongerValid":
                "This invite has expired or was already used. Ask your team for a new one.",
            "apiRefusals.personHasEveryNumber": "Owners and admins can use every number.",
            "apiRefusals.numberGone": "This number is no longer in your workspace.",
            "apiRefusals.personLeft": "This person is no longer on the team.",
            "apiRefusals.teamLinkNeedsName": "Say who the link is for.",
            "apiRefusals.teamAdminInviteNeedsEmail":
                "An admin can only be invited by email.",
            "apiRefusals.teamInviteNeedsPlan":
                "Invites by email need an active plan. You can share a link instead.",
            "apiRefusals.teamInvitePlanChanged":
                "Your plan changed. Try the invite again.",
            "apiRefusals.teamInviteScheduledSeatLimit":
                "This workspace has reached the seat limit for its scheduled plan.",
            "apiRefusals.teamOwnerCannotDeactivate":
                "The owner can't be removed.",
            "apiRefusals.teamOwnerCannotLeave":
                "An owner can't leave their own workspace. Close it in settings, or contact us to move it to someone else.",
            "apiRefusals.teamOwnerRoleFixed":
                "The owner role cannot be changed.",
            "apiRefusals.textEnablementResubmitLimit":
                "This order has been resubmitted too many times. Cancel it and start again, or contact support.",
            "apiRefusals.textEnablementUnsupportedNumber":
                "This number isn't a US or Canadian local number we can text-enable.",
            "apiRefusals.textEnablementVerificationLimit":
                "Too many tries to confirm this number. Try again tomorrow, or contact support if it still doesn't work.",
            "apiRefusals.textEnablementVerificationUnavailable":
                "The hosted-messaging order hasn't been created yet; verification isn't available until it exists.",
            "apiRefusals.areaCodeCountryMismatch":
                "requested_area_code must be a {country} area code (the company's country).",
            "apiRefusals.areaCodeNotAssigned":
                "requested_area_code is not an assigned US/CA geographic area code.",
            "apiRefusals.billingAlreadySubscribed":
                "This company already has a subscription.",
            "apiRefusals.carrierOptOutNeedsStart":
                "This customer texted STOP, so their carrier is blocking your texts. Only they can undo it, by texting START to your number.",
            "apiRefusals.tooLongTogether": "A colleague wrote here too, and together it's too long. Shorten what you wrote.",
            "apiRefusals.contactBusy": "Somebody else is changing this customer. Try again.",
            "apiRefusals.contactNotFound": "No such contact.",
            "apiRefusals.contactInTrash":
                "This contact is in the Trash. Ask an owner or admin to restore it.",
            "apiRefusals.fileDeleteNotYours":
                "Only the person who added this file, or an owner or admin, can delete it.",
            "apiRefusals.fileStorageFull":
                "Your workspace's file storage is full. Delete files you don't need, then delete them forever from the Trash. Contact support if you need more room.",
            "apiRefusals.uploadNeedsPlan":
                "Adding files needs an active plan. An owner can restart it in billing.",
            "apiRefusals.exportsTooFast":
                "Too many exports in a row. Wait a minute and try again.",
            "apiRefusals.uploadsTooFast":
                "Too many files at once. Wait a minute and add the rest.",
            "apiRefusals.contactNumberNotFound":
                "No such contact number.",
            "apiRefusals.contactUnmergeMainNumberInUse":
                "Choose a different main number before undoing this merge.",
            "apiRefusals.conversationNotFound": "No such conversation.",
            "apiRefusals.idempotencyKeyLength": "Idempotency-Key must contain 1 to 255 characters.",
            "apiRefusals.billingCheckoutTextingRequired":
                "Update your rejected US texting registration before restarting your subscription.",
            "apiRefusals.inviteAlreadyPending":
                "A pending invite for this email already exists.",
            "apiRefusals.numberCountryMismatch":
                "chosen_number_e164 must be a {country} number (the company's country).",
            "apiRefusals.privateLinkRetryUnavailable": "Send a new private link to this customer.",
            "apiRefusals.quoteTextRetry": "The quote text failed. Retry it in the conversation.",
            "apiRefusals.quoteNotFound": "No such quote.",
            "apiRefusals.quoteExpiryFuture": "Choose a future expiry for this quote.",
            "apiRefusals.quoteAlreadyAccepted": "The customer just accepted the earlier quote.",
            "apiRefusals.photosNoConversation": "This task has no conversation to send the photos in.",
            "apiRefusals.photosTextRetry": "The text with the photos failed. Retry it in the conversation.",
            "apiRefusals.photosGone": "Those photos were already deleted.",
            "apiRefusals.quoteReminderUnavailable": "The customer doesn't need a reminder about this quote right now.",
            "apiRefusals.paymentNotFound": "That payment couldn't be found.",
            "apiRefusals.paymentCalledOff": "This payment was called off.",
            "apiRefusals.paymentByCardNotOpen": "Getting paid by card isn't open yet. We're finishing our setup with Stripe and have been told. Try again later.",
            "apiRefusals.paymentByCardStays": "A card payment can't be undone here. Refund it from Stripe instead.",
            "apiRefusals.paymentReminderUnavailable": "The customer doesn't need a reminder about this right now.",
            "apiRefusals.paymentReminderFailed": "The reminder failed. Retry it in the conversation.",
            "apiRefusals.quoteDraftLocked": "This quote draft can no longer be changed.",
            "apiRefusals.quoteAcceptUnavailable": "This quote can no longer be accepted.",
            "apiRefusals.quotePriceNeeded": "Choose which price they said yes to.",
            "apiRefusals.quoteDeclineUnavailable": "This quote can no longer be declined.",
            "apiRefusals.quoteUndoUnavailable": "This quote can no longer be reopened.",
            "apiRefusals.quoteWithdrawalUnavailable": "This quote can no longer be withdrawn.",
            "apiRefusals.numberNotAssigned":
                "chosen_number_e164 is not an assigned US/CA geographic number.",
            "apiRefusals.optOutNotActive": "This number is not opted out.",
            "apiRefusals.supportTooFast":
                "That's a lot of messages at once. Wait a minute and try again.",
            "apiRefusals.supportTooMany":
                "Your team has sent a lot of messages today. Email support@loonext.com instead.",
            "apiRefusals.outboundDestination":
                "Use a US or Canadian number, or a supported toll-free number.",
            "apiRefusals.outboundLocalTextDestination":
                "This text can only go to an eligible US or Canadian number.",
            "apiRefusals.outboundSendPaused":
                "Texting is paused while we fix a problem. Nothing you sent was lost.",
            "apiRefusals.paymentsNotSetUp":
                "This workspace has not set up payments yet.",
            "apiRefusals.tooManyTries": "Too many tries. Wait a minute and try again.",
            "apiRefusals.callingSignInPaused":
                "Calling is off for you for now, because calls were placed from outside Loonext. Try again tomorrow, or contact support.",
            "apiRefusals.dailyCallLimit":
                "You've reached today's limit for calling out. It opens again in about {hours} h. People can still call you.",
            "apiRefusals.greetingLimit":
                "You have {count} greetings, the most a workspace can keep. Delete one to record another.",
            "apiRefusals.portNumberInUse":
                "This number is already in service on Loonext, so it can't be transferred in. Contact support if it's yours.",
            "apiRefusals.textEnablementDailyLimit":
                "You've started texting on several numbers today. Try again tomorrow.",
            "apiRefusals.textEnablementUnconfirmedLimit":
                "Several numbers you asked for were never confirmed. Contact support to add another.",
            "apiRefusals.portAlreadyPending":
                "A transfer for this number is already in progress.",
            "apiRefusals.publicTaskInvalidRepeat": "repeat: not a valid rule.",
            "apiRefusals.publicTaskInvalidRepeatField": "repeat: {field}.",
            "apiRefusals.publicTaskRepeatNeedsDueDate": "repeat: a schedule needs a due date to start from.",
            "apiRefusals.publicTaskUnknownTag": "That tag is not in this workspace.",
            "apiRefusals.remindersNeedCustomer": "Link a customer conversation to turn on reminders.",
            "apiRefusals.bookingNotFound": "No such task.",
            "apiRefusals.timeOffNotFound": "That time off was already removed.",
            "apiRefusals.offerTimes": "Choose two or three different times, at least two hours from now.",
            "apiRefusals.offerTaken": "One of these times was just taken. Look at them again.",
            "apiRefusals.offerChanged": "The text changed. Read it again before you send it.",
            "apiRefusals.offerBooked": "This task is already booked or done.",
            "apiRefusals.offerNotSent": "The text didn’t go. Offer the times again.",
            "apiRefusals.offerOver": "This time can’t be booked any more. Pick another in the Planner.",
            "apiRefusals.offerOld": "These times are too old to send again. Offer new ones.",
            "apiRefusals.questionEmpty": "Write what to ask.",
            "apiRefusals.questionLink": "A question can't have a link in it.",
            "apiRefusals.questionField": "Take out the curly brackets. A question goes out exactly as you type it.",
            "apiRefusals.questionLong": "That question is too long for one text message.",
            "apiRefusals.frontDeskOld": "This question isn't sent again. Write to them yourself.",
            "apiRefusals.phoneNetworkBusy": "The phone network is busy right now. Try that again in a moment.",
            "apiRefusals.tooManyDownloads": "That's a lot of downloads at once. Give it a moment and try again.",
            "apiRefusals.numberReadOnly": "This number is view-and-notes only for you. Ask an owner or admin for texting access.",
            "apiRefusals.paymentsSetUpFirst": "Set up payments in Settings before asking a customer to pay. It takes a couple of minutes and the money goes straight to your bank account.",
            "apiRefusals.paymentsDetailsMissing": "Stripe still needs a few details about your business before it can take a payment. Finish setting up in Settings › Getting paid.",
            "apiRefusals.paymentsPausedByStripe": "Stripe has paused payments on your account. Open your Stripe dashboard from Settings › Getting paid to see what it needs.",
            "apiRefusals.paymentsBeingChecked": "Stripe is still checking your details. We will switch payment requests on as soon as it clears. There is nothing for you to do.",
            "apiRefusals.conversationNumberCantText": "This conversation's number can't send texts right now.",
            "apiRefusals.timeAlreadyPassed": "That time has already passed. Pick one in the future.",
            "apiRefusals.conversationWaitingLimit": "This conversation already has {limit} messages waiting to send.",
            "apiRefusals.workspaceWaitingLimit": "Your workspace already has {limit} messages waiting to send.",
            "apiRefusals.conversationNumberNotReady": "This conversation's number is still provisioning.",
            "apiRefusals.conversationNumberInactive": "This conversation's number is not active, so it can't send texts.",
            "apiRefusals.reviewOptOutFirst": "Review the customer's opt-out request before retrying this text.",
            "apiRefusals.sendingTooQuickly": "Sending too quickly. Try again in a moment.",
            "apiRefusals.accountOwnsWorkspaces": "You own {names}. Hand each one to someone else in Settings › Team › Ownership, or close it, and then you can delete your account.",
            "apiRefusals.accountOwnsWorkspace": "You own a workspace. Hand it to someone else, or close it, and then you can delete your account.",
            "apiRefusals.apiKeyLimit": "A workspace may have at most {limit} active API keys.",
            "apiRefusals.remindersSameTime": "Two reminders cannot go out the same length of time before an appointment. The customer would get the same text twice.",
            "apiRefusals.areaCodeSearchEmpty": "Search for a city, a province, a state or an area code.",
            "apiRefusals.tooManyNumberSearches": "Too many number searches. Wait a minute and try again.",
            "apiRefusals.numberNotOnWorkspace": "That number isn't on this workspace.",
            "apiRefusals.phoneNumberIncomplete": "Enter a complete phone number.",
            "apiRefusals.blockedLimit": "You can block up to {limit} numbers. Unblock one to add another.",
            "apiRefusals.calendarReconnect": "The calendar connection changed. Reconnect and try again.",
            "apiRefusals.calendarNotConnected": "The calendar could not be connected. Start again from your settings.",
            "apiRefusals.calendarDisconnecting": "This calendar connection is already disconnecting.",
            "apiRefusals.numberInactiveNow": "That number isn't active right now.",
            "apiRefusals.noNumberToCallFrom": "You have no active number to call from.",
            "apiRefusals.chooseNumberToCallFrom": "Choose which of your numbers to call from.",
            "apiRefusals.conversationCantBeCalled": "This conversation has no callable number.",
            "apiRefusals.numberOnAnotherCall": "This number is on another call right now.",
            "apiRefusals.callingPausedByUs": "Calling is paused while we fix a problem. Texting still works.",
            "apiRefusals.workspaceLimit": "You already own {limit} workspaces, the most an account can create. Close one you no longer use first.",
            "apiRefusals.ownerOnlySpendingLimit": "Only the owner can change the spending cap.",
            "apiRefusals.ownerOnlyResponseTimes": "Only the owner can turn per-member response times on or off.",
            "apiRefusals.ownerOnlyAfterLeaving": "Only the owner can set what customers are told after you leave.",
            "apiRefusals.numberAlreadyOrdered": "Your number has already been ordered, so its country and area code are locked.",
            "apiRefusals.numberNotReadyToText": "This number is not ready to send yet.",
            "apiRefusals.tooManyImports": "Too many imports in a row. Wait a minute and upload the file again. An import that was interrupted picks up where it left off.",
            "apiRefusals.consentAfterOptOut": "This customer is opted out of texts, so consent cannot be recorded for them. Nothing was saved.",
            "apiRefusals.consentAlreadyKept": "This customer's consent is already on record and still counts. Recording it again would replace the real date with today's. Nothing was saved.",
            "apiRefusals.legalHold": "This workspace is under a legal hold, so nothing can be erased yet.",
            "apiRefusals.mergeSameContact": "Pick a different contact to merge into.",
            "apiRefusals.mergeAlreadyDone": "One of these has already been merged. Open the surviving contact and merge from there.",
            "apiRefusals.contactNotMerged": "That contact was not merged.",
            "apiRefusals.tagLimit": "This workspace has hit its {limit}-tag limit. Merge the duplicates in Settings, under Saved replies and tags.",
            "apiRefusals.tagListIsSet": "Your workspace keeps a set list of tags. Pick an existing one, or ask an owner or admin to add this.",
            "apiRefusals.notAPhoneNumber": "That does not look like a phone number.",
            "apiRefusals.alreadyMainNumber": "That is already this customer's main number.",
            "apiRefusals.contactNumberLimit": "A contact can hold {limit} extra numbers.",
            "apiRefusals.contactAddressLimit": "A contact can hold {limit} addresses.",
            "apiRefusals.fieldNeedsChoices": "{name} is a dropdown, so it needs some choices.",
            "apiRefusals.fieldCantHaveChoices": "{name} is not a dropdown, so it cannot have choices.",
            "apiRefusals.snoozeInTheFuture": "Pick a time in the future to bring this back.",
            "apiRefusals.snoozeLimit": "Snoozing is limited to {days} days out.",
            "apiRefusals.muteInTheFuture": "Pick a time in the future to mute until.",
            "apiRefusals.muteLimit": "Muting is limited to {days} days out. Choose “Until I unmute” instead.",
            "apiRefusals.optOutChanged": "The opt-out request changed. Review the latest message.",
            "apiRefusals.periodEndsBeforeStart": "The end of the period is before its start.",
            "apiRefusals.leadSourceExists": "You already have a source called “{name}”.",
            "apiRefusals.leadSourceArchived": "That source is archived. Bring it back first, or pick another.",
            "apiRefusals.transferPickTeammate": "Choose a teammate to take the call.",
            "apiRefusals.transferTeammateCant": "That teammate can't take calls on this number.",
            "apiRefusals.callJustEnded": "The call just ended.",
            "apiRefusals.callNotLive": "This call isn't live.",
            "apiRefusals.transferLimit": "This call has reached its transfer limit.",
            "apiRefusals.transferRunning": "A transfer or consult is already running.",
            "apiRefusals.consultPickTeammate": "Choose a teammate to consult with.",
            "apiRefusals.consultFailed": "Couldn't start the consult.",
            "apiRefusals.consultNotConnected": "The consult isn't connected yet.",
            "apiRefusals.deviceCantTakeCalls": "Your device can't take calls yet.",
            "apiRefusals.emailReportedSpam": "This address reported our email as spam, so we can't start sending to it again. Use a different address.",
            "apiRefusals.recoveryCodesNeedSecondStep": "Set up a passkey or an authenticator app first. Recovery codes are for getting back in past it.",
            "apiRefusals.tooManyWrongCodes": "Too many wrong codes. Try again in an hour.",
            "apiRefusals.codeNotValid": "That code is not valid.",
            "apiRefusals.ownerOnlySecondStep": "Only the owner can require two-factor authentication.",
            "apiRefusals.personNotInCrew": "That person is not on your team.",
            "apiRefusals.personCannotAnswer": "That person can't answer customers, so they can't be on call.",
            "apiRefusals.shiftGone": "That shift is already gone.",
            "apiRefusals.alertClosed": "That alert is no longer open.",
            "apiRefusals.ownerOnlyBackup": "Only the owner can name a backup.",
            "apiRefusals.personNotOnTeam": "Name someone who is still on the team.",
            "apiRefusals.backupIsYou": "You cannot be your own backup. Choose somebody else.",
            "apiRefusals.tooManyCodeRequests": "Too many code requests. Wait a minute and try again.",
            "apiRefusals.ownerOnlyHandOver": "Only the owner can hand it over.",
            "apiRefusals.alreadyOwner": "You already own it.",
            "apiRefusals.handoverRunning": "A handover is already in progress. Cancel that one first.",
            "apiRefusals.handoverInProgress": "A handover is already in progress.",
            "apiRefusals.backupOnly": "Only the person the owner named as backup can do this.",
            "apiRefusals.nothingToAccept": "There is nothing to accept.",
            "apiRefusals.handoverNotYours": "This handover is not yours to take.",
            "apiRefusals.handoverExpired": "That offer has expired. Ask the owner to make it again.",
            "apiRefusals.waitingPeriodRunning": "The waiting period has not finished yet.",
            "apiRefusals.paymentAlreadyPaid": "This request was already paid, so it cannot be cancelled. A refund is made in your Stripe dashboard.",
            "apiRefusals.paymentCantBeCancelled": "This request can no longer be cancelled.",
            "apiRefusals.tooManyPortChecks": "Too many portability checks. Wait a minute and try again.",
            "apiRefusals.codeWrongOrOld": "That code is wrong or has expired. Request a new one and try again.",
            "apiRefusals.usTextingAlreadyOn": "US texting is already enabled.",
            "apiRefusals.usTextingPayFirst": "Complete checkout before enabling US texting.",
            "apiRefusals.viewForCrewNotAllowed": "Only an owner or admin can save a view for the whole crew. You can still save it for yourself.",
            "apiRefusals.viewLimit": "You already have {limit} saved views, the most one list can hold. Delete one you no longer open.",
            "apiRefusals.viewNameTaken": "A view with that name already exists.",
            "apiRefusals.viewOfCrew": "This view belongs to the whole crew. Ask an owner or admin to change it.",
            "apiRefusals.viewShareNotAllowed": "Only an owner or admin can share a view with the crew.",
            "apiRefusals.viewOfCrewDelete": "This view belongs to the whole crew. Ask an owner or admin to delete it.",
            "apiRefusals.messageNotWaiting": "That message is no longer waiting to send.",
            "apiRefusals.deviceIsThisOne": "That is the device you are using. Sign out from the menu instead.",
            "apiRefusals.ownerOnlyOwnDevices": "Only the owner can sign the owner's devices out.",
            "apiRefusals.mergeSameTag": "Pick a different tag to merge into.",
            "apiRefusals.commentAuthorOnlyEdit": "Only the author can edit a comment.",
            "apiRefusals.commentAuthorOnlyDelete": "Only the author, or an owner or admin, can delete a comment.",
            "apiRefusals.taskHasParent": "That task is already part of another one. Remove that link first.",
            "apiRefusals.taskLinkLimit": "A task has at most 50 links.",
            "apiRefusals.tooManyInvites": "Too many invite attempts. Wait a minute and try again.",
            "apiRefusals.inviteOtherAddress": "This invite was issued to a different email address.",
            "apiRefusals.notInTrash": "That item is not in the Trash.",
            "apiRefusals.conversationInTrashFirst": "Its conversation is in the Trash. Restore the conversation first.",
            "apiRefusals.greetingTooLong": "That greeting is longer than two minutes. A caller will hang up before it ends.",
            "apiRefusals.greetingExists": "You already have a greeting called “{name}”.",
            "apiRefusals.greetingCallPaused": "Calling is paused while we fix a problem. You can still record a greeting in the app.",
            "apiRefusals.greetingNumberInvalid": "Enter a valid US or Canada number for us to call.",
            "apiRefusals.callCouldntStart": "We couldn't start the call just now. Try again in a moment.",
            "apiRefusals.numberCouldntRing": "We couldn't ring that number. Check it and try again.",
            "apiRefusals.webhookLimit": "A workspace may have at most {limit} connections.",
            "apiRefusals.fileOnHold": "Someone on your team reported this file, so it's on hold. An owner or admin can release it.",
            "apiRefusals.dispatchStale": "The plan changed. Reload the schedule and review your changes.",
            "apiRefusals.dispatchLocked": "Reschedule the locked appointment explicitly before moving it.",
            "apiRefusals.dispatchOverlap": "This person already has work during that time.",
            "apiRefusals.dispatchWindow": "The work falls outside the customer's available times.",
            "apiRefusals.dispatchTravel": "This plan leaves too little travel time between visits.",
            "apiRefusals.taskSourceRequired": "Choose a text or call source for the task.",
            "apiRefusals.dispatchAddress": "Confirm the service address before scheduling the visit.",
            "apiRefusals.dispatchHours": "Choose a time within the dispatch day and available hours.",
            "apiRefusals.dispatchShift": "Use a shift with a start before its end and breaks that fit without overlapping.",
            "apiRefusals.dispatchDuration": "Use a duration between 5 minutes and 12 hours.",
            "apiRefusals.dispatchAssignee": "Choose an active teammate who can open this task.",
            "apiRefusals.dispatchCrew": "A task can have up to 10 people. Split it into two tasks to book more.",
            "apiRefusals.bookingSourceCustomer": "A task created from a text or call keeps its customer.",
            "apiRefusals.bookingCustomerUnavailable": "Choose an available customer or conversation.",
            "apiRefusals.bookingConfirmationNeedsDate": "Set a date for this open task before confirming it.",
            "apiRefusals.bookingDuePrecision": "Provide a time or a date for this task.",
            "apiRefusals.remindersWorkspaceNotFound": "No such workspace.",
            "apiRefusals.scheduledTextHorizon": "We can hold a message for up to {days} days.",
            "apiRefusals.scheduledTextTooLong": "A scheduled text can be up to {max} characters.",
            "apiRefusals.scheduledTextQuietHours":
                "That lands at {hour}:00 in the customer's quiet hours. Confirm to schedule it anyway.",
            "apiRefusals.scheduledTextKeyUsed":
                "Idempotency-Key was already used for a different scheduled text.",
            "apiRefusals.taskCreateKeyUsed": "Idempotency-Key was already used for a task.",
            "apiRefusals.registrationChanged":
                "The registration changed. Refresh before editing it.",
            "apiRefusals.registrationBusinessNumber":
                "Enter the 9 digits of your CRA business number.",
            "apiRefusals.registrationEin":
                "Enter the 9 digits of your EIN.",
            "apiRefusals.registrationPhone":
                "Enter a 10-digit US or Canadian phone number.",
            "apiRefusals.registrationPostalCode":
                "Enter a postal code like A1A 1A1.",
            "apiRefusals.registrationRegion":
                "Enter the state or province by its name or its two letters.",
            "apiRefusals.registrationZip":
                "Enter a ZIP code with 5 digits.",
            "apiRefusals.registrationCheckoutRequired":
                "Finish checkout before entering US texting registration details.",
            "apiRefusals.registrationSubmissionInProgress":
                "The registration is being submitted. Refresh before editing it.",
            "apiRefusals.textEnablementAlreadyPending":
                "This number already has a text-enablement in progress.",
            "apiRefusals.textEnablementNumberInUse":
                "This number is already in service on Loonext and can't be text-enabled.",
            "apiRefusals.textEnablementWrongCode":
                "That code didn't match. Request a new code and try again.",
            "apiRefusals.contactImportInvalidCustomFields":
                "Custom fields must be a JSON object of text values.",
            "apiRefusals.contactImportTooManyOtherNumbers":
                "Row {row} exceeds {limit} other phone numbers.",
            "apiRefusals.noActiveSendingNumber":
                "There is no active number available to send from.",
            "apiRefusals.checklistLineGone": "Somebody took that off the checklist.",
            "apiRefusals.checklistFull": "A checklist can have up to 50 items.",
            "apiErrors.unauthorized": "You're signed out. Sign in again to carry on.",
            "apiErrors.forbidden": "You don't have access to that.",
            "apiErrors.subscription_inactive": "Your subscription isn't active.",
            // #303 — a person, not a button. The English at the call sites is
            // careful not to accuse anybody, and this is careful the same way.
            "apiErrors.sending_suspended":
                "Sending is paused on this workspace. Get in touch and we'll sort it out.",
            // #277 — nothing lapsed and nothing is at risk. Says the remedy,
            // because the remedy is one button.
            "apiErrors.workspace_paused":
                "Your plan is paused. Resume it in billing to carry on.",
            "apiErrors.usage_cap_reached": "You've reached a spending cap for this period.",
            "apiErrors.registration_pending":
                "Your texting registration is still being reviewed.",
            "apiErrors.recipient_opted_out": "This person asked us to stop contacting them.",
            "apiErrors.unsupported_service_code": "Use your phone to dial this service code.",
            "apiErrors.validation_failed":
                "Something in that wasn't right. Check the details and try again.",
            "apiErrors.not_found": "We couldn't find that.",
            "apiErrors.conflict":
                "That can't be done as things stand. Refresh and take another look.",
            "apiErrors.quiet_hours_confirmation_required":
                "It's quiet hours where they are. Confirm to send anyway.",
            "apiErrors.mfa_required": "Two-step verification is needed first.",
            "apiErrors.mfa_challenge_required": "Confirm it's you to carry on.",
            "apiErrors.confirmation_code_required":
                "Enter the confirmation code to carry on.",
            "apiErrors.mfa_reprove_required": "Confirm it's you again to carry on.",
            "apiErrors.rate_limited": "Too many tries. Wait a minute and try again.",
            "apiErrors.service_unavailable": "That's busy right now. Try again in a moment.",
            "apiErrors.internal_error":
                "Something went wrong on our end. Try again in a moment.",
            "apiErrors.contactImportUndeclaredColumnsOne":
                "File column {columns} was not declared. This import never guesses what a column means because treating a do-not-text column as empty could message somebody who opted out. Every file column ({total} total) must be mapped or explicitly ignored. Send one `{field}` value per column as `<index>:<field or {ignore}>:<header>`. Nothing was imported.",
            "apiErrors.contactImportUndeclaredColumnsMany":
                "File columns {columns} were not declared. This import never guesses what a column means because treating a do-not-text column as empty could message somebody who opted out. Every file column ({total} total) must be mapped or explicitly ignored. Send one `{field}` value per column as `<index>:<field or {ignore}>:<header>`. Nothing was imported.",
            "apiErrors.contactImportUndeclaredPropertiesOne":
                "{properties} is a vCard property this import does not read. CATEGORIES, NOTE, and property parameters can carry do-not-text instructions. Send one `{field}` value for it as `<PROPERTY>:<{ignore} or opted_out>`. Nothing was imported.",
            "apiErrors.contactImportUndeclaredPropertiesMany":
                "{properties} are vCard properties this import does not read. CATEGORIES, NOTE, and property parameters can carry do-not-text instructions. Send one `{field}` value per property as `<PROPERTY>:<{ignore} or opted_out>`. Nothing was imported.",
            "apiErrors.contactImportUndeclaredPropertiesCapped":
                "{properties}, and {more} more, are vCard properties this import does not read. CATEGORIES, NOTE, and property parameters can carry do-not-text instructions. Send one `{field}` value per property as `<PROPERTY>:<{ignore} or opted_out>`. Nothing was imported.",
            "apiErrors.contactImportUnreadableFlag":
                "The do-not-text column “{header}” contains values this import cannot read as yes or no: {values}. Use true/false (yes/no, 1/0, or x on rows to block), then import again. Nothing was imported.",
            "apiErrors.contactImportUnreadableFlagCapped":
                "The do-not-text column “{header}” contains values this import cannot read as yes or no: {values}, and {more} more. Use true/false (yes/no, 1/0, or x on rows to block), then import again. Nothing was imported.",
            "apiErrors.selfDowngradeAcknowledgementRequired":
                "Confirm that you understand what you'll lose before changing your own role.",
            // #555 — a whole template rather than a suffix, because French does
            // not have to put the reference where English does.
            "apiErrors.withReference": "{message} Reference {id}.",
        ],
        frCA: [
            "apiRefusals.areaCodeChooseCountry":
                "L’indicatif {areaCode} ne correspond pas au pays sélectionné ({country}).",
            "apiRefusals.billingAddOnsRequireSubscription":
                "Terminez le paiement initial avant de modifier vos options.",
            "apiRefusals.billingAlreadyOnPlan":
                "Vous avez déjà le forfait {plan}.",
            "apiRefusals.billingAlreadyPaused":
                "Votre forfait est déjà en pause.",
            "apiRefusals.billingCallingIncluded":
                "Les appels sont inclus dans tous les forfaits. Actualisez l’application pour voir votre forfait.",
            "apiRefusals.billingCheckoutCurrencyChanged":
                "La devise du paiement a changé. Vérifiez le nouveau prix du forfait.",
            "apiRefusals.billingCheckoutSeatLimit":
                "Le forfait {plan} permet {seats} membres. Votre espace de travail en compte {members}. Retirez-en {over} avant de payer.",
            "apiRefusals.billingConfirmPrepaidConversion":
                "Votre année prépayée au forfait {plan} se termine le {date}. Le changement de forfait y mettra fin. Confirmez le changement pour continuer.",
            "apiRefusals.billingConfirmPrepaidConversionCredit":
                "Votre année prépayée au forfait {plan} se termine le {date}. Confirmez le changement pour y mettre fin et appliquer un crédit de {credit} à vos prochaines factures.",
            "apiRefusals.billingDowngradeMemberLimit":
                "Le forfait Starter permet {seats} membres. Retirez les membres excédentaires avant de changer de forfait.",
            "apiRefusals.billingDowngradeSeatLimit":
                "Le forfait Starter permet {seats} places. Révoquez des invitations ou retirez des membres avant de changer de forfait.",
            "apiRefusals.billingInvalidModuleRequest":
                "Indiquez le nom de l’option et si vous voulez l’activer.",
            "apiRefusals.billingInvalidNumberId":
                "Indiquez un identifiant de numéro de téléphone valide.",
            "apiRefusals.billingInvalidPlan":
                "Choisissez le forfait Starter ou Pro.",
            "apiRefusals.billingModuleUnavailable":
                "L’option {module} n’est pas encore disponible.",
            "apiRefusals.billingNumberChangeRetry":
                "Une autre modification de vos numéros est en cours. Réessayez dans un instant.",
            "apiRefusals.billingPauseFixPayment":
                "Mettez à jour votre mode de paiement avant de mettre votre forfait en pause.",
            "apiRefusals.billingPauseMayTakeTime":
                "Votre forfait n’est pas encore en pause. Si vous l’avez repris aujourd’hui, réessayez demain. La mise en pause ne vous sera pas facturée deux fois.",
            "apiRefusals.billingPausePrepaid":
                "Vous avez déjà payé pour un an, jusqu’au {date}. Une mise en pause utiliserait les mois déjà payés pour garder votre ligne.",
            "apiRefusals.billingPausePrepaidContact":
                "Votre année prépayée est toujours en cours. Communiquez avec nous avant de mettre votre forfait en pause.",
            "apiRefusals.billingPauseSubscribeFirst":
                "Abonnez-vous avant de mettre un forfait en pause.",
            "apiRefusals.billingPauseUnavailable":
                "La mise en pause n’est pas disponible pour le moment.",
            "apiRefusals.billingPauseWaitForPlanChange":
                "Attendez que le changement de forfait prévu entre en vigueur avant de le mettre en pause.",
            "apiRefusals.billingPauseWaitForReferral":
                "Vous avez un mois gratuit de recommandation sur votre prochaine facture. Attendez qu’il soit appliqué avant de mettre votre forfait en pause.",
            "apiRefusals.billingPrepaidCurrencyMismatch":
                "Votre année prépayée a été payée en {paid} et votre espace de travail est facturé en {current}. Communiquez avec nous pour appliquer le crédit inutilisé.",
            "apiRefusals.billingPrepaidPlanLocked":
                "Votre année prépayée est toujours en cours. Communiquez avec nous avant de changer de forfait.",
            "apiRefusals.billingPrepayActivateFirst":
                "Envoyez votre premier texto avant de payer pour un an.",
            "apiRefusals.billingPrepayAlreadyPaid":
                "Vous avez déjà payé pour un an. La période prépayée se termine le {date}.",
            "apiRefusals.billingPrepayFixPayment":
                "Mettez à jour votre mode de paiement avant de payer pour un an.",
            "apiRefusals.billingPrepaySubscribeFirst":
                "Abonnez-vous avant de payer pour un an.",
            "apiRefusals.billingPrepayUnavailable":
                "Le paiement à l’avance pour un an n’est pas disponible pour le moment.",
            "apiRefusals.billingPrepayWaitForPlanChange":
                "Attendez que le changement de forfait prévu entre en vigueur avant de payer pour un an.",
            "apiRefusals.billingPrepayWaitForReferral":
                "Vous avez un mois gratuit de recommandation sur votre prochaine facture. Attendez qu’il soit appliqué avant de payer pour un an.",
            "apiRefusals.billingRestoreNumberLimit":
                "Le forfait Starter permet jusqu’à {count} numéros. Passez à Pro pour récupérer celui-ci.",
            "apiRefusals.billingRestoreWaitForNumberSetup":
                "Un autre numéro est toujours en cours de configuration. Réessayez de récupérer ce numéro après la configuration.",
            "apiRefusals.billingRestoreWaitForPlanChange":
                "Récupérez ce numéro une fois le changement de forfait prévu en vigueur.",
            "apiRefusals.billingResubscribeForAddOns":
                "Votre abonnement est annulé. Réabonnez-vous pour modifier vos options.",
            "apiRefusals.billingResumeBeforeAddingModule":
                "Reprenez votre forfait avant d’activer l’option {module}. Vous pourrez choisir sa date de facturation.",
            "apiRefusals.billingResumeBeforeChanging":
                "Reprenez votre forfait avant de le modifier. Vous pourrez ainsi choisir la date d’entrée en vigueur du nouveau tarif.",
            "apiRefusals.billingResumeMayTakeTime":
                "Votre forfait n’est pas encore réactivé. Réessayez dans une minute. La reprise ne vous sera pas facturée deux fois.",
            "apiRefusals.billingResumeUnavailable":
                "La reprise du forfait n’est pas disponible pour le moment.",
            "apiRefusals.billingResumeWaitForPlanChange":
                "Reprenez votre forfait une fois le changement prévu en vigueur.",
            "apiRefusals.billingSessionRequired":
                "Indiquez l’identifiant de la session de paiement.",
            "apiRefusals.billingSubscriptionChanged":
                "Votre abonnement vient de changer. Actualisez la page Facturation et réessayez.",
            "apiRefusals.billingUnknownModule":
                "Option inconnue : {module}.",
            "apiRefusals.extraNumberPlanLimit":
                "Vérifiez votre forfait et sa limite de numéros avant d’en ajouter un autre.",
            "apiRefusals.numberBillingChangedRetry":
                "La facturation vient d’être mise à jour. Réessayez d’ajouter le numéro.",
            "apiRefusals.numberCheckNewPurchase":
                "Un autre numéro vient d’être ajouté. Vérifiez Paramètres › Numéros avant de réessayer.",
            "apiRefusals.numberDocumentFileRequired":
                "Joignez un fichier au champ {field}.",
            "apiRefusals.numberDocumentSize":
                "Téléversez un fichier non vide de moins de {limit} Mo pour le champ {field}.",
            "apiRefusals.numberInvalidBusinessHours":
                "Entrez les heures d’ouverture et de fermeture au format HH:MM pour les jours de mon à sun.",
            "apiRefusals.numberInvalidClosedDates":
                "Entrez des dates de début et de fin au format AAAA-MM-JJ pour chaque fermeture. La fin doit suivre le début ou tomber le même jour. Les heures, si précisées, sont au format HH:MM.",
            "apiRefusals.numberInvalidTimezone":
                "Entrez un fuseau horaire IANA valide, comme America/Toronto.",
            "apiRefusals.numberLocalCountryRequired":
                "Choisissez un numéro local dans le pays {country}.",
            "apiRefusals.numberMembersMustBeActive":
                "Chaque personne doit être membre actif de cet espace de travail.",
            "apiRefusals.numberNotAwaitingSetup":
                "Ce numéro n’est pas en attente de configuration.",
            "apiRefusals.numberOrderStillRunning":
                "Une commande précédente est en cours de traitement. Réessayez dans une minute.",
            "apiRefusals.numberPurchaseInProgress":
                "Un autre achat de numéro vient d’aboutir. Réessayez dans un instant.",
            "apiRefusals.numberSetupLimit":
                "Vous avez configuré plusieurs nouveaux numéros pour ce compte. Communiquez avec le soutien pour en ajouter un autre.",
            "apiRefusals.numberSetupUnavailable":
                "Ce numéro ne peut pas être configuré de cette façon.",
            "apiRefusals.numberWaitForPlanChange":
                "Un changement de forfait est prévu. Ajoutez le numéro une fois ce changement en vigueur.",
            "apiRefusals.portCannotCancel":
                "Ce transfert ne peut plus être annulé.",
            "apiRefusals.portCannotEdit":
                "Ce transfert ne peut plus être modifié.",
            "apiRefusals.portCannotSubmit":
                "Ce transfert ne peut pas être soumis dans son état actuel.",
            "apiRefusals.portCarrierRefused":
                "Le fournisseur indique que ce numéro ne peut pas être transféré.",
            "apiRefusals.portDocumentType":
                "Téléversez un fichier PDF, PNG ou JPEG pour le champ {field}.",
            "apiRefusals.portNeedsFreeNumberSlot":
                "Votre forfait permet {count} numéros. Libérez-en un ou changez de forfait avant d’en transférer un.",
            "apiRefusals.portNumberIneligible":
                "Entrez un numéro local admissible du Canada ou des États-Unis.",
            "apiRefusals.portResubmitUnavailable":
                "La demande de transfert n’a pas pu être soumise de nouveau. Vérifiez son état avant de réessayer.",
            "apiRefusals.portTollFreeUnsupported":
                "Les numéros sans frais ne peuvent pas être transférés de cette façon. Choisissez un nouveau numéro local.",
            "apiRefusals.portUploadDocumentRequired":
                "Joignez la lettre d’autorisation ou une facture récente.",
            "apiRefusals.portUploadForm":
                "Utilisez multipart/form-data pour téléverser la lettre d’autorisation ou une facture récente.",
            "apiRefusals.teamCannotLeave":
                "Vous ne pouvez pas quitter cet espace de travail.",
            "apiRefusals.teamHandoffRequiresActiveMember":
                "Assignez le travail à un membre actif de l’équipe ou laissez-le sans responsable.",
            "apiRefusals.teamInviteSeatLimit":
                "Le forfait {plan} permet {seats} places. Cet espace de travail compte {active} membres actifs et {pending} invitations en attente.",
            "apiRefusals.teamSeatLimit":
                "Le forfait {plan} permet {seats} places.",
            "apiRefusals.textEnablementCannotCancel":
                "Cette demande ne peut plus être annulée.",
            "apiRefusals.textEnablementCannotResubmit":
                "Vous pouvez soumettre de nouveau une demande qui a échoué ou qui nécessite une action.",
            "apiRefusals.textEnablementCannotUpload":
                "Vous ne pouvez plus téléverser de documents pour cette demande.",
            "apiRefusals.textEnablementCannotVerify":
                "La vérification de propriété ne s’applique plus à cette demande.",
            "apiRefusals.textEnablementCodeSendFailed":
                "Le code de vérification n’a pas pu être envoyé. Réessayez ou choisissez une autre méthode.",
            "apiRefusals.textEnablementDocumentType":
                "Téléversez un PDF pour le champ {field}.",
            "apiRefusals.textEnablementNeedsFreeSlot":
                "Votre forfait permet {count} numéros. Libérez-en un ou changez de forfait avant d’activer les textos sur un autre numéro.",
            "apiRefusals.textEnablementUploadDocumentRequired":
                "Joignez la lettre d’autorisation ou une facture.",
            "apiRefusals.textEnablementUploadForm":
                "Utilisez multipart/form-data pour téléverser la lettre d’autorisation ou une facture.",
            "apiRefusals.workspaceNumberCountry":
                "Ce numéro provient du pays {numberCountry}. Votre espace de travail est inscrit dans le pays {workspaceCountry}.",
            "apiRefusals.workspaceBeingErased":
                "Cet espace de travail est en cours d’effacement et ne peut plus être rouvert.",
            "apiRefusals.accountDeleteSignInAgain":
                "Pour supprimer votre compte, déconnectez-vous, reconnectez-vous, puis supprimez-le dans les 10 minutes.",
            "apiRefusals.tooManyCodesToday":
                "Trop de codes pour une journée. Réessayez demain.",
            "apiRefusals.teamRoleJustChanged":
                "Le rôle de cette personne vient de changer. Actualisez et réessayez.",
            "apiRefusals.workspaceReopenOwnerOnly":
                "Seul le propriétaire peut rouvrir cet espace de travail.",
            "apiRefusals.billingAccountRequired":
                "Terminez le paiement initial pour créer votre compte de facturation.",
            "apiRefusals.billingDowngradeReleaseNumber":
                "Libérez votre numéro supplémentaire avant de passer au forfait Starter.",
            "apiRefusals.billingNoSubscriptionToResume":
                "Il n’y a aucun abonnement à reprendre.",
            "apiRefusals.billingPlanChangeApplied":
                "Le changement de forfait est déjà en vigueur. Actualisez la page Facturation.",
            "apiRefusals.billingPlanNotPaused":
                "Votre forfait est déjà actif.",
            "apiRefusals.billingResubscribeToChange":
                "Votre abonnement est annulé. Réabonnez-vous pour changer de forfait.",
            "apiRefusals.billingStartBeforeRestoringNumber":
                "Réactivez votre abonnement pour récupérer ce numéro.",
            "apiRefusals.billingSubscriptionRequired":
                "Terminez le paiement initial pour activer votre abonnement avant de changer de forfait.",
            "apiRefusals.extraNumberUnavailable":
                "Les numéros supplémentaires ne sont pas encore disponibles. Communiquez avec le soutien.",
            "apiRefusals.idempotencyKeyRequired":
                "L’en-tête Idempotency-Key doit contenir un UUID généré par le client.",
            "apiRefusals.numberAlreadyReleased":
                "Ce numéro a déjà été libéré.",
            "apiRefusals.numberRetryInProgress":
                "Une nouvelle tentative est déjà en cours.",
            "apiRefusals.portDocumentsRequired":
                "Téléversez la lettre d’autorisation signée et une facture récente avant de soumettre le transfert.",
            "apiRefusals.portResubmitDocumentsRequired":
                "Téléversez la lettre d’autorisation signée et une facture récente avant de soumettre de nouveau le transfert.",
            "apiRefusals.portResubmitNeedsFix":
                "Vous pouvez soumettre de nouveau un transfert qui nécessite une correction.",
            "apiRefusals.portWirelessPinRequired":
                "Pour transférer ce numéro mobile, entrez le NIP de transfert fourni par votre fournisseur actuel.",
            "apiRefusals.scheduledPlanNumberLimit":
                "Le forfait prévu ne permet pas d’ajouter un autre numéro.",
            "apiRefusals.soleProprietorNumberLimit":
                "L’inscription comme entreprise individuelle permet un seul numéro.",
            "apiRefusals.teamAlreadyMember":
                "Cette personne est déjà membre de cet espace de travail.",
            "apiRefusals.teamInviteGone": "Cette invitation a déjà été utilisée ou annulée.",
            "apiRefusals.workspaceLocked":
                "Cet espace de travail est verrouillé pendant que notre équipe de soutien vérifie à qui il appartient. Rien n’en est envoyé.",
            "apiRefusals.recoveryCodeWrong":
                "Ce code n’est pas le bon. Essayez le prochain.",
            "apiRefusals.recoveryNotYours":
                "Ce lien est destiné à une autre personne. Connectez-vous avec l’adresse à laquelle nous avons écrit.",
            "apiRefusals.changesStopped":
                "Quelqu’un qui gère cet espace de travail a signalé un changement qui n’était pas le sien. Personne ne peut supprimer, exporter, fermer l’espace ni modifier l’équipe avant le {until}.",
            "apiRefusals.teamInviteNoLongerValid":
                "Cette invitation a expiré ou a déjà été utilisée. Demandez-en une nouvelle à votre équipe.",
            "apiRefusals.personHasEveryNumber": "Les propriétaires et les administrateurs peuvent utiliser tous les numéros.",
            "apiRefusals.numberGone": "Ce numéro ne fait plus partie de votre espace de travail.",
            "apiRefusals.personLeft": "Cette personne ne fait plus partie de l’équipe.",
            "apiRefusals.teamLinkNeedsName": "Indiquez pour qui est le lien.",
            "apiRefusals.teamAdminInviteNeedsEmail":
                "Un administrateur ne peut être invité que par courriel.",
            "apiRefusals.teamInviteNeedsPlan":
                "Les invitations par courriel exigent un forfait actif. Vous pouvez plutôt partager un lien.",
            "apiRefusals.teamInvitePlanChanged":
                "Votre forfait a changé. Réessayez d’envoyer l’invitation.",
            "apiRefusals.teamInviteScheduledSeatLimit":
                "Cet espace de travail a atteint la limite de places du forfait prévu.",
            "apiRefusals.teamOwnerCannotDeactivate":
                "Le propriétaire ne peut pas être retiré.",
            "apiRefusals.teamOwnerCannotLeave":
                "Un propriétaire ne peut pas quitter son espace de travail. Fermez l’espace dans les paramètres ou écrivez-nous pour transférer la propriété.",
            "apiRefusals.teamOwnerRoleFixed":
                "Le rôle du propriétaire ne peut pas être modifié.",
            "apiRefusals.textEnablementResubmitLimit":
                "Vous avez atteint la limite de soumissions pour cette demande. Annulez-la et recommencez, ou communiquez avec le soutien.",
            "apiRefusals.textEnablementUnsupportedNumber":
                "L’activation des textos est offerte pour les numéros locaux admissibles du Canada et des États-Unis.",
            "apiRefusals.textEnablementVerificationLimit":
                "Trop de tentatives pour confirmer ce numéro. Réessayez demain ou communiquez avec le soutien si le problème persiste.",
            "apiRefusals.textEnablementVerificationUnavailable":
                "Attendez la création de la demande d’activation des textos avant de vérifier le numéro.",
            "apiRefusals.areaCodeCountryMismatch":
                "Choisissez un indicatif régional du pays où votre espace de travail est enregistré ({country}).",
            "apiRefusals.areaCodeNotAssigned":
                "Choisissez un indicatif régional géographique attribué au Canada ou aux États-Unis.",
            "apiRefusals.billingAlreadySubscribed":
                "Cet espace de travail a déjà un abonnement.",
            "apiRefusals.carrierOptOutNeedsStart":
                "Ce client a texté STOP. Son fournisseur bloque vos textos. Seul le client peut lever ce blocage en textant START à votre numéro.",
            "apiRefusals.tooLongTogether": "Un collègue a écrit ici aussi, et le tout est trop long. Raccourcissez ce que vous avez écrit.",
            "apiRefusals.contactBusy": "Quelqu’un d’autre modifie ce client. Réessayez.",
            "apiRefusals.contactNotFound": "Ce client est introuvable.",
            "apiRefusals.contactInTrash":
                "Ce client est dans la corbeille. Demandez à un propriétaire ou à un administrateur de le restaurer.",
            "apiRefusals.fileDeleteNotYours":
                "Seule la personne qui a ajouté ce fichier, un propriétaire ou un administrateur peut le supprimer.",
            "apiRefusals.fileStorageFull":
                "L'espace de stockage de vos fichiers est plein. Supprimez les fichiers inutiles, puis supprimez-les définitivement de la corbeille. Écrivez au soutien s'il vous faut plus d'espace.",
            "apiRefusals.uploadNeedsPlan":
                "Il faut un forfait actif pour ajouter des fichiers. Un propriétaire peut le réactiver dans la facturation.",
            "apiRefusals.exportsTooFast":
                "Trop d'exportations de suite. Attendez une minute, puis réessayez.",
            "apiRefusals.uploadsTooFast":
                "Trop de fichiers à la fois. Attendez une minute, puis ajoutez les autres.",
            "apiRefusals.contactNumberNotFound":
                "Ce numéro ne figure pas dans la fiche de ce client.",
            "apiRefusals.contactUnmergeMainNumberInUse":
                "Choisissez un autre numéro principal avant d’annuler la fusion.",
            "apiRefusals.conversationNotFound": "Cette conversation est introuvable.",
            "apiRefusals.idempotencyKeyLength": "L’en-tête Idempotency-Key doit contenir de 1 à 255 caractères.",
            "apiRefusals.billingCheckoutTextingRequired":
                "Corrigez votre inscription rejetée pour les textos vers les États-Unis avant de réactiver votre abonnement.",
            "apiRefusals.inviteAlreadyPending":
                "Une invitation à cette adresse courriel est déjà en attente.",
            "apiRefusals.numberCountryMismatch":
                "Choisissez un numéro du pays où votre espace de travail est enregistré ({country}).",
            "apiRefusals.privateLinkRetryUnavailable": "Envoyez un nouveau lien privé à ce client.",
            "apiRefusals.quoteTextRetry": "Le texto de la soumission a échoué. Réessayez dans la conversation.",
            "apiRefusals.quoteNotFound": "Soumission introuvable.",
            "apiRefusals.quoteExpiryFuture": "Choisissez une date d’expiration future pour cette soumission.",
            "apiRefusals.quoteAlreadyAccepted": "Le client vient d'accepter la soumission précédente.",
            "apiRefusals.photosNoConversation": "Cette tâche n'a pas de conversation où envoyer les photos.",
            "apiRefusals.photosTextRetry": "Le texto avec les photos a échoué. Réessayez dans la conversation.",
            "apiRefusals.photosGone": "Ces photos ont déjà été supprimées.",
            "apiRefusals.quoteReminderUnavailable": "Le client n'a pas besoin d'un rappel pour cette soumission en ce moment.",
            "apiRefusals.paymentNotFound": "Ce paiement est introuvable.",
            "apiRefusals.paymentCalledOff": "Ce paiement a été annulé.",
            "apiRefusals.paymentByCardNotOpen": "Le paiement par carte n'est pas encore offert. Nous terminons notre configuration avec Stripe et nous avons été avertis. Réessayez plus tard.",
            "apiRefusals.paymentByCardStays": "Un paiement par carte ne peut pas être annulé ici. Remboursez-le plutôt dans Stripe.",
            "apiRefusals.paymentReminderUnavailable": "Le client n'a pas besoin d'un rappel à ce sujet en ce moment.",
            "apiRefusals.paymentReminderFailed": "Le rappel a échoué. Réessayez dans la conversation.",
            "apiRefusals.quoteDraftLocked": "Ce brouillon de soumission ne peut plus être modifié.",
            "apiRefusals.quoteAcceptUnavailable": "Cette soumission ne peut plus être acceptée.",
            "apiRefusals.quotePriceNeeded": "Choisissez le prix auquel le client a dit oui.",
            "apiRefusals.quoteDeclineUnavailable": "Cette soumission ne peut plus être refusée.",
            "apiRefusals.quoteUndoUnavailable": "Cette soumission ne peut plus être rouverte.",
            "apiRefusals.quoteWithdrawalUnavailable": "Cette soumission ne peut plus être retirée.",
            "apiRefusals.numberNotAssigned":
                "Choisissez un numéro géographique attribué au Canada ou aux États-Unis.",
            "apiRefusals.optOutNotActive": "Ce numéro ne figure pas dans la liste de désabonnement.",
            "apiRefusals.supportTooFast":
                "C’est beaucoup de messages à la fois. Attendez une minute, puis réessayez.",
            "apiRefusals.supportTooMany":
                "Votre équipe a envoyé beaucoup de messages aujourd’hui. Écrivez plutôt à support@loonext.com.",
            "apiRefusals.outboundDestination":
                "Utilisez un numéro américain ou canadien, ou un numéro sans frais pris en charge.",
            "apiRefusals.outboundLocalTextDestination":
                "Ce texto ne peut être envoyé qu’à un numéro américain ou canadien admissible.",
            "apiRefusals.outboundSendPaused":
                "L’envoi de textos est suspendu pendant que nous réglons un problème. Vos textos ont été conservés.",
            "apiRefusals.paymentsNotSetUp":
                "Les paiements ne sont pas encore configurés dans cet espace de travail.",
            "apiRefusals.tooManyTries":
                "Trop de tentatives. Attendez une minute et réessayez.",
            "apiRefusals.callingSignInPaused":
                "Vos appels sont désactivés pour le moment, car des appels ont été passés en dehors de Loonext. Réessayez demain ou communiquez avec le soutien.",
            "apiRefusals.dailyCallLimit":
                "Vous avez atteint la limite d’appels sortants pour aujourd’hui. Vous pourrez rappeler dans environ {hours} h. On peut toujours vous joindre.",
            "apiRefusals.greetingLimit":
                "Vous avez {count} messages d’accueil, le maximum par espace de travail. Supprimez-en un pour en enregistrer un autre.",
            "apiRefusals.portNumberInUse":
                "Ce numéro est déjà en service sur Loonext et ne peut pas être transféré. Communiquez avec le soutien s’il est à vous.",
            "apiRefusals.textEnablementDailyLimit":
                "Vous avez demandé l’activation des textos pour plusieurs numéros aujourd’hui. Réessayez demain.",
            "apiRefusals.textEnablementUnconfirmedLimit":
                "Plusieurs des numéros demandés n’ont jamais été confirmés. Communiquez avec le soutien pour en ajouter un autre.",
            "apiRefusals.portAlreadyPending":
                "Un transfert est déjà en cours pour ce numéro.",
            "apiRefusals.publicTaskInvalidRepeat": "La règle de récurrence n’est pas valide.",
            "apiRefusals.publicTaskInvalidRepeatField":
                "La règle de récurrence est invalide pour le champ {field}.",
            "apiRefusals.publicTaskRepeatNeedsDueDate":
                "Choisissez une date d’échéance pour démarrer la récurrence.",
            "apiRefusals.publicTaskUnknownTag": "Cette étiquette est introuvable dans cet espace de travail.",
            "apiRefusals.remindersNeedCustomer": "Associez une conversation avec un client pour activer les rappels.",
            "apiRefusals.bookingNotFound": "Cette tâche est introuvable.",
            "apiRefusals.timeOffNotFound": "Ce congé a déjà été retiré.",
            "apiRefusals.offerTimes": "Choisissez deux ou trois heures différentes, au moins deux heures à l’avance.",
            "apiRefusals.offerTaken": "Une de ces heures vient d’être prise. Vérifiez-les de nouveau.",
            "apiRefusals.offerChanged": "Le texto a changé. Relisez-le avant de l’envoyer.",
            "apiRefusals.offerBooked": "Cette tâche est déjà planifiée ou terminée.",
            "apiRefusals.offerNotSent": "Le texto n’est pas parti. Proposez les heures de nouveau.",
            "apiRefusals.offerOver": "Cette heure ne peut plus être planifiée. Choisissez-en une autre dans le Planificateur.",
            "apiRefusals.offerOld": "Ces heures sont trop vieilles pour être renvoyées. Proposez-en de nouvelles.",
            "apiRefusals.questionEmpty": "Écrivez ce qu’il faut demander.",
            "apiRefusals.questionLink": "Une question ne peut pas contenir de lien.",
            "apiRefusals.questionField": "Retirez les accolades. Une question part exactement comme vous l’écrivez.",
            "apiRefusals.questionLong": "Cette question est trop longue pour un seul texto.",
            "apiRefusals.frontDeskOld": "Cette question n’est pas renvoyée. Écrivez-leur vous-même.",
            "apiRefusals.phoneNetworkBusy": "Le réseau téléphonique est occupé en ce moment. Réessayez dans un instant.",
            "apiRefusals.tooManyDownloads": "Cela fait beaucoup de téléchargements à la fois. Attendez un moment et réessayez.",
            "apiRefusals.numberReadOnly": "Sur ce numéro, vous pouvez seulement lire et écrire des notes. Demandez à un propriétaire ou à un administrateur de vous laisser texter.",
            "apiRefusals.paymentsSetUpFirst": "Configurez les paiements dans les Paramètres avant de demander à un client de payer. Cela prend quelques minutes, et l’argent va directement dans votre compte bancaire.",
            "apiRefusals.paymentsDetailsMissing": "Stripe a encore besoin de quelques renseignements sur votre entreprise avant d’accepter un paiement. Terminez la configuration dans Paramètres › Encaisser les paiements.",
            "apiRefusals.paymentsPausedByStripe": "Stripe a suspendu les paiements de votre compte. Ouvrez votre tableau de bord Stripe depuis Paramètres › Encaisser les paiements pour voir ce qu’il lui faut.",
            "apiRefusals.paymentsBeingChecked": "Stripe vérifie encore vos renseignements. Les demandes de paiement seront activées dès que ce sera fait. Vous n’avez rien à faire.",
            "apiRefusals.conversationNumberCantText": "Le numéro de cette conversation ne peut pas envoyer de textos en ce moment.",
            "apiRefusals.timeAlreadyPassed": "Cette heure est déjà passée. Choisissez-en une à venir.",
            "apiRefusals.conversationWaitingLimit": "Cette conversation a déjà {limit} messages en attente d’envoi.",
            "apiRefusals.workspaceWaitingLimit": "Votre espace de travail a déjà {limit} messages en attente d’envoi.",
            "apiRefusals.conversationNumberNotReady": "Le numéro de cette conversation n’est pas encore prêt.",
            "apiRefusals.conversationNumberInactive": "Le numéro de cette conversation n’est pas actif, il ne peut donc pas envoyer de textos.",
            "apiRefusals.reviewOptOutFirst": "Traitez la demande de désabonnement du client avant de renvoyer ce texto.",
            "apiRefusals.sendingTooQuickly": "Vous envoyez trop vite. Réessayez dans un instant.",
            "apiRefusals.accountOwnsWorkspaces": "Vous êtes propriétaire de : {names}. Confiez chaque espace à quelqu’un d’autre dans Paramètres › Équipe › Propriété, ou fermez-le. Vous pourrez ensuite supprimer votre compte.",
            "apiRefusals.accountOwnsWorkspace": "Vous êtes propriétaire d’un espace de travail. Confiez-le à quelqu’un d’autre ou fermez-le. Vous pourrez ensuite supprimer votre compte.",
            "apiRefusals.apiKeyLimit": "Un espace de travail peut avoir au plus {limit} clés API actives.",
            "apiRefusals.remindersSameTime": "Deux rappels ne peuvent pas partir au même moment avant un rendez-vous. Le client recevrait deux fois le même texto.",
            "apiRefusals.areaCodeSearchEmpty": "Cherchez une ville, une province, un État ou un indicatif régional.",
            "apiRefusals.tooManyNumberSearches": "Trop de recherches de numéros. Attendez une minute et réessayez.",
            "apiRefusals.numberNotOnWorkspace": "Ce numéro n’appartient pas à cet espace de travail.",
            "apiRefusals.phoneNumberIncomplete": "Entrez un numéro de téléphone complet.",
            "apiRefusals.blockedLimit": "Vous pouvez bloquer jusqu’à {limit} numéros. Débloquez-en un pour en ajouter un autre.",
            "apiRefusals.calendarReconnect": "La connexion au calendrier a changé. Reconnectez-le et réessayez.",
            "apiRefusals.calendarNotConnected": "Le calendrier n’a pas pu être connecté. Recommencez depuis vos paramètres.",
            "apiRefusals.calendarDisconnecting": "Ce calendrier est déjà en cours de déconnexion.",
            "apiRefusals.numberInactiveNow": "Ce numéro n’est pas actif en ce moment.",
            "apiRefusals.noNumberToCallFrom": "Vous n’avez aucun numéro actif pour appeler.",
            "apiRefusals.chooseNumberToCallFrom": "Choisissez le numéro à utiliser pour appeler.",
            "apiRefusals.conversationCantBeCalled": "Cette conversation n’a pas de numéro que l’on peut appeler.",
            "apiRefusals.numberOnAnotherCall": "Ce numéro est déjà sur un autre appel.",
            "apiRefusals.callingPausedByUs": "Les appels sont suspendus pendant que nous réglons un problème. Les textos fonctionnent toujours.",
            "apiRefusals.workspaceLimit": "Vous possédez déjà {limit} espaces de travail, le maximum par compte. Fermez d’abord celui que vous n’utilisez plus.",
            "apiRefusals.ownerOnlySpendingLimit": "Seul le propriétaire peut changer le plafond de dépenses.",
            "apiRefusals.ownerOnlyResponseTimes": "Seul le propriétaire peut activer ou désactiver les temps de réponse par personne.",
            "apiRefusals.ownerOnlyAfterLeaving": "Seul le propriétaire peut choisir ce qui est dit aux clients après votre départ.",
            "apiRefusals.numberAlreadyOrdered": "Votre numéro est déjà commandé. Son pays et son indicatif ne peuvent plus changer.",
            "apiRefusals.numberNotReadyToText": "Ce numéro n’est pas encore prêt à envoyer des textos.",
            "apiRefusals.tooManyImports": "Trop d’importations de suite. Attendez une minute et téléversez de nouveau le fichier. Une importation interrompue reprend où elle s’est arrêtée.",
            "apiRefusals.consentAfterOptOut": "Ce client est désabonné des textos. Son consentement ne peut donc pas être enregistré. Rien n’a été enregistré.",
            "apiRefusals.consentAlreadyKept": "Le consentement de ce client est déjà au dossier et reste valable. Le noter de nouveau remplacerait la vraie date par celle d’aujourd’hui. Rien n’a été enregistré.",
            "apiRefusals.legalHold": "Cet espace de travail est soumis à une obligation de conservation. Rien ne peut être effacé pour le moment.",
            "apiRefusals.mergeSameContact": "Choisissez un autre contact pour la fusion.",
            "apiRefusals.mergeAlreadyDone": "L’un des deux est déjà fusionné. Ouvrez le contact qui reste et fusionnez à partir de là.",
            "apiRefusals.contactNotMerged": "Ce contact n’a pas été fusionné.",
            "apiRefusals.tagLimit": "Cet espace de travail a atteint sa limite de {limit} étiquettes. Fusionnez les doublons dans les Paramètres, sous Réponses enregistrées et étiquettes.",
            "apiRefusals.tagListIsSet": "Votre espace de travail a une liste d’étiquettes fixe. Choisissez-en une, ou demandez à un propriétaire ou à un administrateur d’ajouter celle-ci.",
            "apiRefusals.notAPhoneNumber": "Cela ne ressemble pas à un numéro de téléphone.",
            "apiRefusals.alreadyMainNumber": "C’est déjà le numéro principal de ce client.",
            "apiRefusals.contactNumberLimit": "Un contact peut avoir {limit} autres numéros.",
            "apiRefusals.contactAddressLimit": "Un contact peut avoir {limit} adresses.",
            "apiRefusals.fieldNeedsChoices": "{name} est une liste déroulante. Il lui faut des choix.",
            "apiRefusals.fieldCantHaveChoices": "{name} n’est pas une liste déroulante et ne peut donc pas avoir de choix.",
            "apiRefusals.snoozeInTheFuture": "Choisissez un moment à venir pour ce rappel.",
            "apiRefusals.snoozeLimit": "Un rappel peut être prévu {days} jours d’avance au plus.",
            "apiRefusals.muteInTheFuture": "Choisissez un moment à venir pour la fin de la sourdine.",
            "apiRefusals.muteLimit": "La sourdine dure {days} jours au plus. Choisissez plutôt « Jusqu’à ce que je les réactive ».",
            "apiRefusals.optOutChanged": "La demande de désabonnement a changé. Regardez le dernier message.",
            "apiRefusals.periodEndsBeforeStart": "La fin de la période est avant son début.",
            "apiRefusals.leadSourceExists": "Vous avez déjà une source nommée « {name} ».",
            "apiRefusals.leadSourceArchived": "Cette source est archivée. Réactivez-la d’abord, ou choisissez-en une autre.",
            "apiRefusals.transferPickTeammate": "Choisissez qui prend l’appel.",
            "apiRefusals.transferTeammateCant": "Cette personne ne peut pas prendre d’appels sur ce numéro.",
            "apiRefusals.callJustEnded": "L’appel vient de se terminer.",
            "apiRefusals.callNotLive": "Cet appel n’est pas en cours.",
            "apiRefusals.transferLimit": "Cet appel a atteint sa limite de transferts.",
            "apiRefusals.transferRunning": "Un transfert ou une consultation est déjà en cours.",
            "apiRefusals.consultPickTeammate": "Choisissez qui consulter.",
            "apiRefusals.consultFailed": "Impossible de démarrer la consultation.",
            "apiRefusals.consultNotConnected": "L’autre personne n’a pas encore répondu.",
            "apiRefusals.deviceCantTakeCalls": "Votre appareil ne peut pas encore prendre d’appels.",
            "apiRefusals.emailReportedSpam": "Cette adresse a signalé nos courriels comme pourriels. Nous ne pouvons plus lui écrire. Utilisez une autre adresse.",
            "apiRefusals.recoveryCodesNeedSecondStep": "Configurez d’abord une clé d’accès ou une application d’authentification. Les codes de récupération servent à entrer quand vous ne l’avez plus.",
            "apiRefusals.tooManyWrongCodes": "Trop de mauvais codes. Réessayez dans une heure.",
            "apiRefusals.codeNotValid": "Ce code n’est pas valide.",
            "apiRefusals.ownerOnlySecondStep": "Seul le propriétaire peut exiger la double authentification.",
            "apiRefusals.personNotInCrew": "Cette personne ne fait pas partie de l’équipe.",
            "apiRefusals.personCannotAnswer": "Cette personne ne peut pas répondre aux clients, alors elle ne peut pas être de garde.",
            "apiRefusals.shiftGone": "Ce quart a déjà été retiré.",
            "apiRefusals.alertClosed": "Cette alerte n’est plus ouverte.",
            "apiRefusals.ownerOnlyBackup": "Seul le propriétaire peut nommer un propriétaire de relève.",
            "apiRefusals.personNotOnTeam": "Choisissez quelqu’un qui fait encore partie de l’équipe.",
            "apiRefusals.backupIsYou": "Vous ne pouvez pas être votre propre propriétaire de relève. Choisissez quelqu’un d’autre.",
            "apiRefusals.tooManyCodeRequests": "Trop de demandes de code. Attendez une minute et réessayez.",
            "apiRefusals.ownerOnlyHandOver": "Seul le propriétaire peut transférer la propriété.",
            "apiRefusals.alreadyOwner": "Vous en êtes déjà propriétaire.",
            "apiRefusals.handoverRunning": "Un transfert de propriété est déjà en cours. Annulez-le d’abord.",
            "apiRefusals.handoverInProgress": "Un transfert de propriété est déjà en cours.",
            "apiRefusals.backupOnly": "Seul le propriétaire de relève peut faire cela.",
            "apiRefusals.nothingToAccept": "Il n’y a rien à accepter.",
            "apiRefusals.handoverNotYours": "Ce transfert de propriété ne vous est pas destiné.",
            "apiRefusals.handoverExpired": "Cette offre a expiré. Demandez au propriétaire de la refaire.",
            "apiRefusals.waitingPeriodRunning": "Le délai d’attente n’est pas encore terminé.",
            "apiRefusals.paymentAlreadyPaid": "Cette demande a déjà été payée et ne peut plus être annulée. Un remboursement se fait dans votre tableau de bord Stripe.",
            "apiRefusals.paymentCantBeCancelled": "Cette demande ne peut plus être annulée.",
            "apiRefusals.tooManyPortChecks": "Trop de vérifications de transfert. Attendez une minute et réessayez.",
            "apiRefusals.codeWrongOrOld": "Ce code est incorrect ou a expiré. Demandez-en un nouveau et réessayez.",
            "apiRefusals.usTextingAlreadyOn": "Les textos vers les États-Unis sont déjà activés.",
            "apiRefusals.usTextingPayFirst": "Terminez le paiement initial avant d’activer les textos vers les États-Unis.",
            "apiRefusals.viewForCrewNotAllowed": "Seul un propriétaire ou un administrateur peut enregistrer une vue pour toute l’équipe. Vous pouvez l’enregistrer pour vous.",
            "apiRefusals.viewLimit": "Il y a déjà {limit} vues enregistrées, le maximum pour une liste. Supprimez celle que vous n’ouvrez plus.",
            "apiRefusals.viewNameTaken": "Une vue porte déjà ce nom.",
            "apiRefusals.viewOfCrew": "Cette vue appartient à toute l’équipe. Demandez à un propriétaire ou à un administrateur de la changer.",
            "apiRefusals.viewShareNotAllowed": "Seul un propriétaire ou un administrateur peut partager une vue avec l’équipe.",
            "apiRefusals.viewOfCrewDelete": "Cette vue appartient à toute l’équipe. Demandez à un propriétaire ou à un administrateur de la supprimer.",
            "apiRefusals.messageNotWaiting": "Ce message n’est plus en attente d’envoi.",
            "apiRefusals.deviceIsThisOne": "C’est l’appareil que vous utilisez. Déconnectez-vous plutôt depuis le menu.",
            "apiRefusals.ownerOnlyOwnDevices": "Seul le propriétaire peut déconnecter les appareils du propriétaire.",
            "apiRefusals.mergeSameTag": "Choisissez une autre étiquette pour la fusion.",
            "apiRefusals.commentAuthorOnlyEdit": "Seule la personne qui a écrit un commentaire peut le modifier.",
            "apiRefusals.commentAuthorOnlyDelete": "Seuls la personne qui a écrit le commentaire, un propriétaire ou un administrateur peuvent le supprimer.",
            "apiRefusals.taskHasParent": "Cette tâche fait déjà partie d’une autre. Retirez d’abord ce lien.",
            "apiRefusals.taskLinkLimit": "Une tâche peut avoir 50 liens au plus.",
            "apiRefusals.tooManyInvites": "Trop d’invitations de suite. Attendez une minute et réessayez.",
            "apiRefusals.inviteOtherAddress": "Cette invitation a été envoyée à une autre adresse courriel.",
            "apiRefusals.notInTrash": "Cet élément n’est plus dans la corbeille.",
            "apiRefusals.conversationInTrashFirst": "Sa conversation est dans la corbeille. Restaurez d’abord la conversation.",
            "apiRefusals.greetingTooLong": "Ce message d’accueil dure plus de deux minutes. Une personne qui appelle raccrochera avant la fin.",
            "apiRefusals.greetingExists": "Vous avez déjà un message d’accueil nommé « {name} ».",
            "apiRefusals.greetingCallPaused": "Les appels sont suspendus pendant que nous réglons un problème. Vous pouvez quand même enregistrer un message dans l’application.",
            "apiRefusals.greetingNumberInvalid": "Entrez un numéro valide au Canada ou aux États-Unis que nous pouvons appeler.",
            "apiRefusals.callCouldntStart": "L’appel n’a pas pu commencer. Réessayez dans un instant.",
            "apiRefusals.numberCouldntRing": "Nous n’avons pas pu faire sonner ce numéro. Vérifiez-le et réessayez.",
            "apiRefusals.webhookLimit": "Un espace de travail peut avoir au plus {limit} connexions.",
            "apiRefusals.fileOnHold": "Quelqu’un de votre équipe a signalé ce fichier. Il est bloqué. Un propriétaire ou un administrateur peut le débloquer.",
            "apiRefusals.dispatchStale": "Le plan a changé. Rechargez l’horaire et vérifiez vos modifications.",
            "apiRefusals.dispatchLocked": "Replanifiez explicitement le rendez-vous verrouillé avant de le déplacer.",
            "apiRefusals.dispatchOverlap": "Cette personne a déjà du travail prévu à ce moment-là.",
            "apiRefusals.dispatchWindow": "Le travail est en dehors des disponibilités du client.",
            "apiRefusals.dispatchTravel": "Ce plan prévoit trop peu de temps de déplacement entre les visites.",
            "apiRefusals.taskSourceRequired": "Choisissez un texto ou un appel comme source de la tâche.",
            "apiRefusals.dispatchAddress": "Confirmez l’adresse de service avant de planifier la visite.",
            "apiRefusals.dispatchHours": "Choisissez une heure dans la journée et les heures disponibles.",
            "apiRefusals.dispatchShift": "Indiquez les heures de début et de fin du quart, puis des pauses sans chevauchement comprises dans ce quart.",
            "apiRefusals.dispatchDuration": "Utilisez une durée de 5 minutes à 12 heures.",
            "apiRefusals.dispatchAssignee": "Choisissez un collègue actif qui peut ouvrir cette tâche.",
            "apiRefusals.dispatchCrew": "Une tâche peut avoir jusqu’à 10 personnes. Séparez-la en deux tâches pour en planifier plus.",
            "apiRefusals.bookingSourceCustomer": "Une tâche créée à partir d’un texto ou d’un appel conserve son client.",
            "apiRefusals.bookingCustomerUnavailable": "Choisissez un client ou une conversation disponible.",
            "apiRefusals.bookingConfirmationNeedsDate": "Fixez une date pour cette tâche ouverte avant de la confirmer.",
            "apiRefusals.bookingDuePrecision": "Indiquez une heure ou une date pour cette tâche.",
            "apiRefusals.remindersWorkspaceNotFound": "Cet espace de travail est introuvable.",
            "apiRefusals.scheduledTextHorizon": "Vous pouvez programmer un texto jusqu’à {days} jours à l’avance.",
            "apiRefusals.scheduledTextTooLong": "Un texto programmé peut contenir jusqu’à {max} caractères.",
            "apiRefusals.scheduledTextQuietHours":
                "Ce texto arrive vers {hour} h pendant les heures de silence du client. Confirmez pour le programmer quand même.",
            "apiRefusals.scheduledTextKeyUsed":
                "Cet en-tête Idempotency-Key a déjà servi à programmer un autre texto.",
            "apiRefusals.taskCreateKeyUsed": "Cet en-tête Idempotency-Key a déjà servi à créer une tâche.",
            "apiRefusals.registrationChanged":
                "L’inscription a changé. Actualisez la page avant de la modifier.",
            "apiRefusals.registrationBusinessNumber":
                "Entrez les 9 chiffres de votre numéro d’entreprise de l’ARC.",
            "apiRefusals.registrationEin":
                "Entrez les 9 chiffres de votre EIN.",
            "apiRefusals.registrationPhone":
                "Entrez un numéro de téléphone américain ou canadien à 10 chiffres.",
            "apiRefusals.registrationPostalCode":
                "Entrez un code postal comme A1A 1A1.",
            "apiRefusals.registrationRegion":
                "Entrez l’État ou la province par son nom ou ses deux lettres.",
            "apiRefusals.registrationZip":
                "Entrez un code ZIP à 5 chiffres.",
            "apiRefusals.registrationCheckoutRequired":
                "Terminez le paiement avant de fournir les renseignements pour l’inscription aux textos vers les États-Unis.",
            "apiRefusals.registrationSubmissionInProgress":
                "La demande d’inscription est en cours d’envoi. Actualisez la page avant de la modifier.",
            "apiRefusals.textEnablementAlreadyPending":
                "L’activation des textos est déjà en cours pour ce numéro.",
            "apiRefusals.textEnablementNumberInUse":
                "Ce numéro est déjà en service sur Loonext. Vous ne pouvez pas y activer les textos de cette façon.",
            "apiRefusals.textEnablementWrongCode":
                "Ce code ne correspond pas. Demandez un nouveau code, puis réessayez.",
            "apiRefusals.contactImportInvalidCustomFields":
                "Les champs personnalisés doivent être dans un objet JSON contenant des valeurs textuelles.",
            "apiRefusals.contactImportTooManyOtherNumbers":
                "La ligne {row} contient plus de {limit} autres numéros de téléphone.",
            "apiRefusals.noActiveSendingNumber":
                "Il n’y a aucun numéro actif pour envoyer ce texto.",
            "apiRefusals.checklistLineGone": "Quelqu’un a retiré cet élément de la liste.",
            "apiRefusals.checklistFull": "Une liste peut avoir jusqu’à 50 éléments.",
            "apiErrors.unauthorized":
                "Vous êtes déconnecté. Reconnectez-vous pour continuer.",
            "apiErrors.forbidden": "Vous n'avez pas accès à cela.",
            "apiErrors.subscription_inactive": "Votre abonnement n'est pas actif.",
            "apiErrors.sending_suspended":
                "L'envoi est suspendu pour cet espace de travail. Écrivez-nous et nous réglerons cela.",
            "apiErrors.workspace_paused":
                "Votre forfait est en pause. Reprenez-le dans la facturation pour continuer.",
            "apiErrors.usage_cap_reached":
                "Vous avez atteint une limite de dépenses pour cette période.",
            "apiErrors.registration_pending":
                "Votre inscription pour les textos est encore à l'étude.",
            "apiErrors.recipient_opted_out":
                "Cette personne nous a demandé de ne plus la contacter.",
            "apiErrors.unsupported_service_code": "Composez ce numéro sur votre téléphone.",
            "apiErrors.validation_failed":
                "Quelque chose ne va pas dans cette demande. Vérifiez les détails et réessayez.",
            "apiErrors.not_found": "Nous n'avons pas trouvé cela.",
            "apiErrors.conflict":
                "Impossible dans l'état actuel. Actualisez et regardez de nouveau.",
            "apiErrors.quiet_hours_confirmation_required":
                "C'est une heure de tranquillité chez cette personne. Confirmez pour envoyer quand même.",
            "apiErrors.mfa_required": "La vérification en deux étapes est requise d'abord.",
            "apiErrors.mfa_challenge_required": "Confirmez votre identité pour continuer.",
            "apiErrors.confirmation_code_required":
                "Entrez le code de confirmation pour continuer.",
            "apiErrors.mfa_reprove_required":
                "Confirmez de nouveau votre identité pour continuer.",
            "apiErrors.rate_limited": "Trop de tentatives. Attendez une minute et réessayez.",
            "apiErrors.service_unavailable":
                "C'est occupé en ce moment. Réessayez dans un instant.",
            "apiErrors.internal_error":
                "Une erreur s'est produite de notre côté. Réessayez dans un instant.",
            "apiErrors.contactImportUndeclaredColumnsOne":
                "La colonne {columns} du fichier n’a pas été déclarée. Cette importation ne devine jamais le sens d’une colonne, car traiter une colonne d’interdiction de textos comme vide pourrait envoyer un message à une personne désabonnée. Chaque colonne du fichier ({total} au total) doit être associée à un champ ou explicitement ignorée. Envoyez une valeur `{field}` par colonne au format `<index>:<field ou {ignore}>:<header>`. Aucune donnée n’a été importée.",
            "apiErrors.contactImportUndeclaredColumnsMany":
                "Les colonnes {columns} du fichier n’ont pas été déclarées. Cette importation ne devine jamais le sens d’une colonne, car traiter une colonne d’interdiction de textos comme vide pourrait envoyer un message à une personne désabonnée. Chaque colonne du fichier ({total} au total) doit être associée à un champ ou explicitement ignorée. Envoyez une valeur `{field}` par colonne au format `<index>:<field ou {ignore}>:<header>`. Aucune donnée n’a été importée.",
            "apiErrors.contactImportUndeclaredPropertiesOne":
                "{properties} est une propriété vCard que cette importation ne lit pas. CATEGORIES, NOTE et les paramètres de propriété peuvent contenir une consigne de ne pas envoyer de textos. Envoyez pour cette propriété une valeur `{field}` au format `<PROPERTY>:<{ignore} ou opted_out>`. Aucune donnée n’a été importée.",
            "apiErrors.contactImportUndeclaredPropertiesMany":
                "{properties} sont des propriétés vCard que cette importation ne lit pas. CATEGORIES, NOTE et les paramètres de propriété peuvent contenir une consigne de ne pas envoyer de textos. Envoyez une valeur `{field}` par propriété au format `<PROPERTY>:<{ignore} ou opted_out>`. Aucune donnée n’a été importée.",
            "apiErrors.contactImportUndeclaredPropertiesCapped":
                "{properties}, ainsi que {more} autres, sont des propriétés vCard que cette importation ne lit pas. CATEGORIES, NOTE et les paramètres de propriété peuvent contenir une consigne de ne pas envoyer de textos. Envoyez une valeur `{field}` par propriété au format `<PROPERTY>:<{ignore} ou opted_out>`. Aucune donnée n’a été importée.",
            "apiErrors.contactImportUnreadableFlag":
                "La colonne d’interdiction de textos « {header} » contient des valeurs que cette importation ne peut pas interpréter comme oui ou non : {values}. Utilisez true/false (yes/no, 1/0 ou x sur les lignes à bloquer), puis recommencez l’importation. Aucune donnée n’a été importée.",
            "apiErrors.contactImportUnreadableFlagCapped":
                "La colonne d’interdiction de textos « {header} » contient des valeurs que cette importation ne peut pas interpréter comme oui ou non : {values}, ainsi que {more} autres. Utilisez true/false (yes/no, 1/0 ou x sur les lignes à bloquer), puis recommencez l’importation. Aucune donnée n’a été importée.",
            "apiErrors.selfDowngradeAcknowledgementRequired":
                "Confirmez que vous comprenez ce que vous perdrez avant de modifier votre propre rôle.",
            "apiErrors.withReference": "{message} Référence {id}.",
        ]
    )
}

package com.loonext.android.core.i18n

/**
 * #228 — what a refusal from the server says to somebody who does not read
 * English.
 *
 * Hand-port of `apps/web/src/i18n/sections/apiErrors.ts`, and the reasoning
 * lives there in full. The short version, because it is the part somebody would
 * reasonably undo:
 *
 * The API composes one English sentence per call site — 370 of them — and all
 * three clients render it exactly as it arrived. That stays for an English
 * reader: "No such API key" is specific in a way no per-code sentence can be.
 *
 * It is the wrong default for the reader this issue exists for. The comparison
 * is not against that sentence as READ but as MET by somebody who does not read
 * English, which carries nothing but the fact that something failed. A correct
 * generic sentence in their own language is less specific and strictly more
 * informative — so this only ever replaces a sentence the reader could not use.
 *
 * The key set is held equal to web's and iOS's, in both directions, by
 * `packages/shared/src/api-error-vocabulary-parity.test.ts`. A code added to
 * `packages/shared/src/error-codes.ts` and missed here would resolve to its own
 * name on screen, which is worse than the English it replaced.
 */
object ApiErrorStrings : AppStrings.Section {
    override val en = mapOf(
        "apiRefusals.areaCodeChooseCountry" to
            "Area code {areaCode} does not match the selected country ({country}).",
        "apiRefusals.billingAddOnsRequireSubscription" to
            "Complete checkout before changing add-ons.",
        "apiRefusals.billingAlreadyOnPlan" to
            "You’re already on the {plan} plan.",
        "apiRefusals.billingAlreadyPaused" to
            "Your plan is already paused.",
        "apiRefusals.billingCallingIncluded" to
            "Calling is included on every plan. Refresh the app to see your current plan.",
        "apiRefusals.billingCheckoutCurrencyChanged" to
            "The checkout currency changed. Review the updated plan price.",
        "apiRefusals.billingCheckoutSeatLimit" to
            "The {plan} plan allows {seats} members. Your workspace has {members}. Remove {over} before checking out.",
        "apiRefusals.billingConfirmPrepaidConversion" to
            "Your prepaid year of {plan} runs through {date}. Switching plans ends it. Confirm the change to continue.",
        "apiRefusals.billingConfirmPrepaidConversionCredit" to
            "Your prepaid year of {plan} runs through {date}. Confirm the change to end it and apply {credit} to your next invoices.",
        "apiRefusals.billingDowngradeMemberLimit" to
            "Starter allows {seats} members. Remove extra members before downgrading.",
        "apiRefusals.billingDowngradeSeatLimit" to
            "Starter allows {seats} seats. Revoke extra invites or remove members before downgrading.",
        "apiRefusals.billingInvalidModuleRequest" to
            "Provide the add-on name and whether you want to enable it.",
        "apiRefusals.billingInvalidNumberId" to
            "Provide a valid phone number ID.",
        "apiRefusals.billingInvalidPlan" to
            "Choose the Starter or Pro plan.",
        "apiRefusals.billingModuleUnavailable" to
            "The {module} add-on isn't available yet.",
        "apiRefusals.billingNumberChangeRetry" to
            "Another change to your numbers is being processed. Try again in a moment.",
        "apiRefusals.billingPauseFixPayment" to
            "Sort out your payment method first, then you can pause.",
        "apiRefusals.billingPauseMayTakeTime" to
            "Your plan hasn’t paused yet. If you resumed today, try again tomorrow. You won’t be charged twice for pausing.",
        "apiRefusals.billingPausePrepaid" to
            "You have already paid for a year, through {date}. Pausing would put those months toward the hold.",
        "apiRefusals.billingPausePrepaidContact" to
            "Your prepaid year is still active. Contact us before pausing.",
        "apiRefusals.billingPauseSubscribeFirst" to
            "Subscribe before putting a plan on hold.",
        "apiRefusals.billingPauseUnavailable" to
            "Pausing isn't available right now.",
        "apiRefusals.billingPauseWaitForPlanChange" to
            "Wait for your scheduled plan change before pausing.",
        "apiRefusals.billingPauseWaitForReferral" to
            "You have a free referral month on your next bill. Wait for it to apply before pausing.",
        "apiRefusals.billingPrepaidCurrencyMismatch" to
            "Your prepaid year was paid in {paid}. Your workspace is billed in {current}. Contact us to apply the unused credit.",
        "apiRefusals.billingPrepaidPlanLocked" to
            "Your prepaid year is still active. Contact us before switching plans.",
        "apiRefusals.billingPrepayActivateFirst" to
            "Send your first message first, then you can pay for a year up front.",
        "apiRefusals.billingPrepayAlreadyPaid" to
            "You have already paid for a year. It runs until {date}.",
        "apiRefusals.billingPrepayFixPayment" to
            "Sort out your payment method before paying for a year up front.",
        "apiRefusals.billingPrepaySubscribeFirst" to
            "Subscribe before paying for a year up front.",
        "apiRefusals.billingPrepayUnavailable" to
            "Paying for a year up front isn't available right now.",
        "apiRefusals.billingPrepayWaitForPlanChange" to
            "Wait for your scheduled plan change before paying for a year up front.",
        "apiRefusals.billingPrepayWaitForReferral" to
            "You have a free referral month on your next bill. Wait for it to apply before paying for a year.",
        "apiRefusals.billingRestoreNumberLimit" to
            "Starter allows up to {count} numbers. Switch to Pro to restore this one.",
        "apiRefusals.billingRestoreWaitForNumberSetup" to
            "Another number is still being set up. Try restoring this number once setup finishes.",
        "apiRefusals.billingRestoreWaitForPlanChange" to
            "Restore this number after the scheduled plan change takes effect.",
        "apiRefusals.billingResubscribeForAddOns" to
            "Your subscription is cancelled. Resubscribe to change add-ons.",
        "apiRefusals.billingResumeBeforeAddingModule" to
            "Resume your plan before turning on {module}. Choose when the add-on starts billing.",
        "apiRefusals.billingResumeBeforeChanging" to
            "Resume your plan before changing it. This lets you choose when the new rate starts.",
        "apiRefusals.billingResumeMayTakeTime" to
            "Your plan hasn’t resumed yet. Try again in a minute. You won’t be charged twice for resuming.",
        "apiRefusals.billingResumeUnavailable" to
            "Resuming isn't available right now.",
        "apiRefusals.billingResumeWaitForPlanChange" to
            "Resume after your scheduled plan change takes effect.",
        "apiRefusals.billingSessionRequired" to
            "Provide a checkout session ID.",
        "apiRefusals.billingSubscriptionChanged" to
            "Your subscription just changed. Refresh Billing and try again.",
        "apiRefusals.billingUnknownModule" to
            "Unknown add-on: {module}.",
        "apiRefusals.extraNumberPlanLimit" to
            "Check the plan and its number limit before adding another number.",
        "apiRefusals.numberBillingChangedRetry" to
            "Billing was just updated. Try adding the number again.",
        "apiRefusals.numberCheckNewPurchase" to
            "Another number was just added. Check Settings › Numbers before trying again.",
        "apiRefusals.numberDocumentFileRequired" to
            "Attach a file for {field}.",
        "apiRefusals.numberDocumentSize" to
            "Upload a non-empty file under {limit} MB for {field}.",
        "apiRefusals.numberInvalidBusinessHours" to
            "Enter opening and closing times in HH:MM for weekdays mon through sun.",
        "apiRefusals.numberInvalidClosedDates" to
            "Enter a start and end date in YYYY-MM-DD for each closure. The end date must be on or after the start date. Hours, if supplied, use HH:MM.",
        "apiRefusals.numberInvalidTimezone" to
            "Enter a valid IANA time zone such as America/Toronto.",
        "apiRefusals.numberLocalCountryRequired" to
            "Choose a local number in {country}.",
        "apiRefusals.numberMembersMustBeActive" to
            "Every person must be an active member of this workspace.",
        "apiRefusals.numberNotAwaitingSetup" to
            "This number isn't waiting to be set up.",
        "apiRefusals.numberOrderStillRunning" to
            "We're finishing an earlier order. Try choosing again in a minute.",
        "apiRefusals.numberPurchaseInProgress" to
            "Another number purchase just went through. Try again in a moment.",
        "apiRefusals.numberSetupLimit" to
            "You've set up new numbers many times on this account. Contact support to add another.",
        "apiRefusals.numberSetupUnavailable" to
            "This number can't be set up this way.",
        "apiRefusals.numberWaitForPlanChange" to
            "A plan change is scheduled. Add the number after it takes effect.",
        "apiRefusals.portCannotCancel" to
            "This transfer can no longer be cancelled.",
        "apiRefusals.portCannotEdit" to
            "This transfer can no longer be edited.",
        "apiRefusals.portCannotSubmit" to
            "This transfer cannot be submitted in its current state.",
        "apiRefusals.portCarrierRefused" to
            "The carrier says this number cannot be transferred.",
        "apiRefusals.portDocumentType" to
            "Upload a PDF, PNG, or JPEG for {field}.",
        "apiRefusals.portNeedsFreeNumberSlot" to
            "Your plan has room for {count} numbers. Release one or upgrade before transferring a number.",
        "apiRefusals.portNumberIneligible" to
            "Enter an eligible US or Canadian local number.",
        "apiRefusals.portResubmitUnavailable" to
            "This transfer could not be resubmitted. Check its status before trying again.",
        "apiRefusals.portTollFreeUnsupported" to
            "Toll-free numbers can't be transferred in this flow. Start with a new local number instead.",
        "apiRefusals.portUploadDocumentRequired" to
            "Attach the letter of authorization or a recent bill.",
        "apiRefusals.portUploadForm" to
            "Use multipart/form-data to upload the letter of authorization or a recent bill.",
        "apiRefusals.teamCannotLeave" to
            "You can't leave this workspace.",
        "apiRefusals.teamHandoffRequiresActiveMember" to
            "Assign the work to an active team member or leave it unassigned.",
        "apiRefusals.teamInviteSeatLimit" to
            "The {plan} plan allows {seats} seats. This workspace has {active} active members and {pending} pending invitations.",
        "apiRefusals.teamSeatLimit" to
            "The {plan} plan allows {seats} seats.",
        "apiRefusals.textEnablementCannotCancel" to
            "This request can no longer be cancelled.",
        "apiRefusals.textEnablementCannotResubmit" to
            "Only a request that failed or requires action can be resubmitted.",
        "apiRefusals.textEnablementCannotUpload" to
            "Documents can no longer be uploaded to this request.",
        "apiRefusals.textEnablementCannotVerify" to
            "Ownership verification no longer applies to this request.",
        "apiRefusals.textEnablementCodeSendFailed" to
            "The verification code could not be sent. Try again or choose another method.",
        "apiRefusals.textEnablementDocumentType" to
            "Upload a PDF for {field}.",
        "apiRefusals.textEnablementNeedsFreeSlot" to
            "Your plan has room for {count} numbers. Release one or upgrade before enabling texting on another number.",
        "apiRefusals.textEnablementUploadDocumentRequired" to
            "Attach the letter of authorization or a bill.",
        "apiRefusals.textEnablementUploadForm" to
            "Use multipart/form-data to upload the letter of authorization or a bill.",
        "apiRefusals.workspaceNumberCountry" to
            "The number is from {numberCountry}. Your workspace is registered in {workspaceCountry}.",
        "apiRefusals.workspaceBeingErased" to
            "This workspace is being erased and can't be reopened.",
        "apiRefusals.accountDeleteSignInAgain" to
            "To delete your account, sign out, sign in again, and delete it within 10 minutes.",
        "apiRefusals.tooManyCodesToday" to
            "Too many codes for one day. Try again tomorrow.",
        "apiRefusals.teamRoleJustChanged" to
            "This person's role just changed. Refresh and try again.",
        "apiRefusals.workspaceReopenOwnerOnly" to
            "Only the owner can reopen this workspace.",
        "apiRefusals.billingAccountRequired" to
            "No billing account yet. Complete checkout first.",
        "apiRefusals.billingDowngradeReleaseNumber" to
            "Release your extra phone number before downgrading to Starter.",
        "apiRefusals.billingNoSubscriptionToResume" to
            "No subscription to resume.",
        "apiRefusals.billingPlanChangeApplied" to
            "The plan change has already taken effect. Refresh Billing.",
        "apiRefusals.billingPlanNotPaused" to
            "Your plan isn't paused.",
        "apiRefusals.billingResubscribeToChange" to
            "Your subscription is canceled. Resubscribe to change plans.",
        "apiRefusals.billingStartBeforeRestoringNumber" to
            "Start your subscription again first. Then you can bring this number back.",
        "apiRefusals.billingSubscriptionRequired" to
            "No subscription to change. Complete checkout first.",
        "apiRefusals.extraNumberUnavailable" to
            "Extra numbers aren't available yet. Contact support.",
        "apiRefusals.idempotencyKeyRequired" to
            "Idempotency-Key header (a client-generated UUID) is required.",
        "apiRefusals.numberAlreadyReleased" to
            "This number is already released.",
        "apiRefusals.numberRetryInProgress" to
            "A retry is already in progress.",
        "apiRefusals.portDocumentsRequired" to
            "Upload the signed authorization and a recent bill before submitting the transfer.",
        "apiRefusals.portResubmitDocumentsRequired" to
            "Upload the signed authorization and a recent bill before resubmitting the transfer.",
        "apiRefusals.portResubmitNeedsFix" to
            "Only a port that needs a fix can be resubmitted.",
        "apiRefusals.portWirelessPinRequired" to
            "This is a wireless number. The port-out PIN / passcode from your current carrier is required to transfer it.",
        "apiRefusals.scheduledPlanNumberLimit" to
            "Your scheduled plan has no room for another phone number.",
        "apiRefusals.soleProprietorNumberLimit" to
            "Sole Proprietor registration allows 1 phone number.",
        "apiRefusals.teamAlreadyMember" to
            "Already a member of this company.",
        "apiRefusals.teamInviteGone" to "This invite was already used or canceled.",
        "apiRefusals.workspaceLocked" to
            "This workspace is locked while our support finds out whose it is. Nothing is sent from it.",
        "apiRefusals.recoveryCodeWrong" to
            "That code is wrong. Try the next one.",
        "apiRefusals.recoveryNotYours" to
            "This link belongs to somebody else. Sign in with the address we wrote to.",
        "apiRefusals.changesStopped" to
            "Somebody who runs this workspace said a change wasn’t theirs. Nobody can delete, export, close it or change the team until {until}.",
        "apiRefusals.teamInviteNoLongerValid" to
            "This invite has expired or was already used. Ask your team for a new one.",
        "apiRefusals.personHasEveryNumber" to "Owners and admins can use every number.",
        "apiRefusals.numberGone" to "This number is no longer in your workspace.",
        "apiRefusals.personLeft" to "This person is no longer on the team.",
        "apiRefusals.teamLinkNeedsName" to "Say who the link is for.",
        "apiRefusals.teamAdminInviteNeedsEmail" to
            "An admin can only be invited by email.",
        "apiRefusals.teamInviteNeedsPlan" to
            "Invites by email need an active plan. You can share a link instead.",
        "apiRefusals.teamInvitePlanChanged" to
            "Your plan changed. Try the invite again.",
        "apiRefusals.teamInviteScheduledSeatLimit" to
            "This workspace has reached the seat limit for its scheduled plan.",
        "apiRefusals.teamOwnerCannotDeactivate" to
            "The owner can't be removed.",
        "apiRefusals.teamOwnerCannotLeave" to
            "An owner can't leave their own workspace. Close it in settings, or contact us to move it to someone else.",
        "apiRefusals.teamOwnerRoleFixed" to
            "The owner role cannot be changed.",
        "apiRefusals.textEnablementResubmitLimit" to
            "This order has been resubmitted too many times. Cancel it and start again, or contact support.",
        "apiRefusals.textEnablementUnsupportedNumber" to
            "This number isn't a US or Canadian local number we can text-enable.",
        "apiRefusals.textEnablementVerificationLimit" to
            "Too many tries to confirm this number. Try again tomorrow, or contact support if it still doesn't work.",
        "apiRefusals.textEnablementVerificationUnavailable" to
            "The hosted-messaging order hasn't been created yet; verification isn't available until it exists.",
        "apiRefusals.areaCodeCountryMismatch" to
            "requested_area_code must be a {country} area code (the company's country).",
        "apiRefusals.areaCodeNotAssigned" to
            "requested_area_code is not an assigned US/CA geographic area code.",
        "apiRefusals.billingAlreadySubscribed" to
            "This company already has a subscription.",
        "apiRefusals.carrierOptOutNeedsStart" to
            "This customer texted STOP, so their carrier is blocking your texts. Only they can undo it, by texting START to your number.",
        "apiRefusals.tooLongTogether" to "A colleague wrote here too, and together it's too long. Shorten what you wrote.",
        "apiRefusals.contactBusy" to "Somebody else is changing this customer. Try again.",
        "apiRefusals.contactNotFound" to "No such contact.",
        "apiRefusals.contactInTrash" to
            "This contact is in the Trash. Ask an owner or admin to restore it.",
        "apiRefusals.fileDeleteNotYours" to
            "Only the person who added this file, or an owner or admin, can delete it.",
        "apiRefusals.fileStorageFull" to
            "Your workspace's file storage is full. Delete files you don't need, then delete them forever from the Trash. Contact support if you need more room.",
        "apiRefusals.uploadNeedsPlan" to
            "Adding files needs an active plan. An owner can restart it in billing.",
        "apiRefusals.exportsTooFast" to
            "Too many exports in a row. Wait a minute and try again.",
        "apiRefusals.uploadsTooFast" to
            "Too many files at once. Wait a minute and add the rest.",
        "apiRefusals.contactNumberNotFound" to
            "No such contact number.",
        "apiRefusals.contactUnmergeMainNumberInUse" to
            "Choose a different main number before undoing this merge.",
        "apiRefusals.conversationNotFound" to "No such conversation.",
        "apiRefusals.idempotencyKeyLength" to "Idempotency-Key must contain 1 to 255 characters.",
        "apiRefusals.billingCheckoutTextingRequired" to
            "Update your rejected US texting registration before restarting your subscription.",
        "apiRefusals.inviteAlreadyPending" to
            "A pending invite for this email already exists.",
        "apiRefusals.numberCountryMismatch" to
            "chosen_number_e164 must be a {country} number (the company's country).",
        "apiRefusals.privateLinkRetryUnavailable" to "Send a new private link to this customer.",
        "apiRefusals.quoteTextRetry" to "The quote text failed. Retry it in the conversation.",
        "apiRefusals.quoteNotFound" to "No such quote.",
        "apiRefusals.quoteExpiryFuture" to "Choose a future expiry for this quote.",
        "apiRefusals.quoteAlreadyAccepted" to "The customer just accepted the earlier quote.",
        "apiRefusals.photosNoConversation" to "This task has no conversation to send the photos in.",
        "apiRefusals.photosTextRetry" to "The text with the photos failed. Retry it in the conversation.",
        "apiRefusals.photosGone" to "Those photos were already deleted.",
        "apiRefusals.quoteReminderUnavailable" to "The customer doesn't need a reminder about this quote right now.",
        "apiRefusals.paymentNotFound" to "That payment couldn't be found.",
        "apiRefusals.paymentCalledOff" to "This payment was called off.",
        "apiRefusals.paymentByCardNotOpen" to "Getting paid by card isn't open yet. We're finishing our setup with Stripe and have been told. Try again later.",
        "apiRefusals.paymentByCardStays" to "A card payment can't be undone here. Refund it from Stripe instead.",
        "apiRefusals.paymentReminderUnavailable" to "The customer doesn't need a reminder about this right now.",
        "apiRefusals.paymentReminderFailed" to "The reminder failed. Retry it in the conversation.",
        "apiRefusals.quoteDraftLocked" to "This quote draft can no longer be changed.",
        "apiRefusals.quoteAcceptUnavailable" to "This quote can no longer be accepted.",
        "apiRefusals.quotePriceNeeded" to "Choose which price they said yes to.",
        "apiRefusals.quoteDeclineUnavailable" to "This quote can no longer be declined.",
        "apiRefusals.quoteUndoUnavailable" to "This quote can no longer be reopened.",
        "apiRefusals.quoteWithdrawalUnavailable" to "This quote can no longer be withdrawn.",
        "apiRefusals.numberNotAssigned" to
            "chosen_number_e164 is not an assigned US/CA geographic number.",
        "apiRefusals.optOutNotActive" to "This number is not opted out.",
        "apiRefusals.supportTooFast" to
            "That's a lot of messages at once. Wait a minute and try again.",
        "apiRefusals.supportTooMany" to
            "Your team has sent a lot of messages today. Email support@loonext.com instead.",
        "apiRefusals.outboundDestination" to
            "Use a US or Canadian number, or a supported toll-free number.",
        "apiRefusals.outboundLocalTextDestination" to
            "This text can only go to an eligible US or Canadian number.",
        "apiRefusals.outboundSendPaused" to
            "Texting is paused while we fix a problem. Nothing you sent was lost.",
        "apiRefusals.paymentsNotSetUp" to
            "This workspace has not set up payments yet.",
        "apiRefusals.tooManyTries" to "Too many tries. Wait a minute and try again.",
        "apiRefusals.callingSignInPaused" to
            "Calling is off for you for now, because calls were placed from outside Loonext. Try again tomorrow, or contact support.",
        "apiRefusals.dailyCallLimit" to
            "You've reached today's limit for calling out. It opens again in about {hours} h. People can still call you.",
        "apiRefusals.greetingLimit" to
            "You have {count} greetings, the most a workspace can keep. Delete one to record another.",
        "apiRefusals.portNumberInUse" to
            "This number is already in service on Loonext, so it can't be transferred in. Contact support if it's yours.",
        "apiRefusals.textEnablementDailyLimit" to
            "You've started texting on several numbers today. Try again tomorrow.",
        "apiRefusals.textEnablementUnconfirmedLimit" to
            "Several numbers you asked for were never confirmed. Contact support to add another.",
        "apiRefusals.portAlreadyPending" to
            "A transfer for this number is already in progress.",
        "apiRefusals.publicTaskInvalidRepeat" to "repeat: not a valid rule.",
        "apiRefusals.publicTaskInvalidRepeatField" to "repeat: {field}.",
        "apiRefusals.publicTaskRepeatNeedsDueDate" to "repeat: a schedule needs a due date to start from.",
        "apiRefusals.publicTaskUnknownTag" to "That tag is not in this workspace.",
        "apiRefusals.remindersNeedCustomer" to "Link a customer conversation to turn on reminders.",
        "apiRefusals.bookingNotFound" to "No such task.",
        "apiRefusals.timeOffNotFound" to "That time off was already removed.",
        "apiRefusals.offerTimes" to "Choose two or three different times, at least two hours from now.",
        "apiRefusals.offerTaken" to "One of these times was just taken. Look at them again.",
        "apiRefusals.offerChanged" to "The text changed. Read it again before you send it.",
        "apiRefusals.offerBooked" to "This task is already booked or done.",
        "apiRefusals.offerNotSent" to "The text didn’t go. Offer the times again.",
        "apiRefusals.offerOver" to "This time can’t be booked any more. Pick another in the Planner.",
        "apiRefusals.offerOld" to "These times are too old to send again. Offer new ones.",
        "apiRefusals.questionEmpty" to "Write what to ask.",
        "apiRefusals.questionLink" to "A question can't have a link in it.",
        "apiRefusals.questionField" to "Take out the curly brackets. A question goes out exactly as you type it.",
        "apiRefusals.questionLong" to "That question is too long for one text message.",
        "apiRefusals.frontDeskOld" to "This question isn't sent again. Write to them yourself.",
        "apiRefusals.phoneNetworkBusy" to "The phone network is busy right now. Try that again in a moment.",
        "apiRefusals.tooManyDownloads" to "That's a lot of downloads at once. Give it a moment and try again.",
        "apiRefusals.numberReadOnly" to "This number is view-and-notes only for you. Ask an owner or admin for texting access.",
        "apiRefusals.paymentsSetUpFirst" to "Set up payments in Settings before asking a customer to pay. It takes a couple of minutes and the money goes straight to your bank account.",
        "apiRefusals.paymentsDetailsMissing" to "Stripe still needs a few details about your business before it can take a payment. Finish setting up in Settings › Getting paid.",
        "apiRefusals.paymentsPausedByStripe" to "Stripe has paused payments on your account. Open your Stripe dashboard from Settings › Getting paid to see what it needs.",
        "apiRefusals.paymentsBeingChecked" to "Stripe is still checking your details. We will switch payment requests on as soon as it clears. There is nothing for you to do.",
        "apiRefusals.conversationNumberCantText" to "This conversation's number can't send texts right now.",
        "apiRefusals.timeAlreadyPassed" to "That time has already passed. Pick one in the future.",
        "apiRefusals.conversationWaitingLimit" to "This conversation already has {limit} messages waiting to send.",
        "apiRefusals.workspaceWaitingLimit" to "Your workspace already has {limit} messages waiting to send.",
        "apiRefusals.conversationNumberNotReady" to "This conversation's number is still provisioning.",
        "apiRefusals.conversationNumberInactive" to "This conversation's number is not active, so it can't send texts.",
        "apiRefusals.reviewOptOutFirst" to "Review the customer's opt-out request before retrying this text.",
        "apiRefusals.sendingTooQuickly" to "Sending too quickly. Try again in a moment.",
        "apiRefusals.accountOwnsWorkspaces" to "You own {names}. Hand each one to someone else in Settings › Team › Ownership, or close it, and then you can delete your account.",
        "apiRefusals.accountOwnsWorkspace" to "You own a workspace. Hand it to someone else, or close it, and then you can delete your account.",
        "apiRefusals.apiKeyLimit" to "A workspace may have at most {limit} active API keys.",
        "apiRefusals.remindersSameTime" to "Two reminders cannot go out the same length of time before an appointment. The customer would get the same text twice.",
        "apiRefusals.areaCodeSearchEmpty" to "Search for a city, a province, a state or an area code.",
        "apiRefusals.tooManyNumberSearches" to "Too many number searches. Wait a minute and try again.",
        "apiRefusals.numberNotOnWorkspace" to "That number isn't on this workspace.",
        "apiRefusals.phoneNumberIncomplete" to "Enter a complete phone number.",
        "apiRefusals.blockedLimit" to "You can block up to {limit} numbers. Unblock one to add another.",
        "apiRefusals.calendarReconnect" to "The calendar connection changed. Reconnect and try again.",
        "apiRefusals.calendarNotConnected" to "The calendar could not be connected. Start again from your settings.",
        "apiRefusals.calendarDisconnecting" to "This calendar connection is already disconnecting.",
        "apiRefusals.numberInactiveNow" to "That number isn't active right now.",
        "apiRefusals.noNumberToCallFrom" to "You have no active number to call from.",
        "apiRefusals.chooseNumberToCallFrom" to "Choose which of your numbers to call from.",
        "apiRefusals.conversationCantBeCalled" to "This conversation has no callable number.",
        "apiRefusals.numberOnAnotherCall" to "This number is on another call right now.",
        "apiRefusals.callingPausedByUs" to "Calling is paused while we fix a problem. Texting still works.",
        "apiRefusals.workspaceLimit" to "You already own {limit} workspaces, the most an account can create. Close one you no longer use first.",
        "apiRefusals.ownerOnlySpendingLimit" to "Only the owner can change the spending cap.",
        "apiRefusals.ownerOnlyResponseTimes" to "Only the owner can turn per-member response times on or off.",
        "apiRefusals.ownerOnlyAfterLeaving" to "Only the owner can set what customers are told after you leave.",
        "apiRefusals.numberAlreadyOrdered" to "Your number has already been ordered, so its country and area code are locked.",
        "apiRefusals.numberNotReadyToText" to "This number is not ready to send yet.",
        "apiRefusals.tooManyImports" to "Too many imports in a row. Wait a minute and upload the file again. An import that was interrupted picks up where it left off.",
        "apiRefusals.consentAfterOptOut" to "This customer is opted out of texts, so consent cannot be recorded for them. Nothing was saved.",
        "apiRefusals.consentAlreadyKept" to "This customer's consent is already on record and still counts. Recording it again would replace the real date with today's. Nothing was saved.",
        "apiRefusals.legalHold" to "This workspace is under a legal hold, so nothing can be erased yet.",
        "apiRefusals.mergeSameContact" to "Pick a different contact to merge into.",
        "apiRefusals.mergeAlreadyDone" to "One of these has already been merged. Open the surviving contact and merge from there.",
        "apiRefusals.contactNotMerged" to "That contact was not merged.",
        "apiRefusals.tagLimit" to "This workspace has hit its {limit}-tag limit. Merge the duplicates in Settings, under Saved replies and tags.",
        "apiRefusals.tagListIsSet" to "Your workspace keeps a set list of tags. Pick an existing one, or ask an owner or admin to add this.",
        "apiRefusals.notAPhoneNumber" to "That does not look like a phone number.",
        "apiRefusals.alreadyMainNumber" to "That is already this customer's main number.",
        "apiRefusals.contactNumberLimit" to "A contact can hold {limit} extra numbers.",
        "apiRefusals.contactAddressLimit" to "A contact can hold {limit} addresses.",
        "apiRefusals.fieldNeedsChoices" to "{name} is a dropdown, so it needs some choices.",
        "apiRefusals.fieldCantHaveChoices" to "{name} is not a dropdown, so it cannot have choices.",
        "apiRefusals.snoozeInTheFuture" to "Pick a time in the future to bring this back.",
        "apiRefusals.snoozeLimit" to "Snoozing is limited to {days} days out.",
        "apiRefusals.muteInTheFuture" to "Pick a time in the future to mute until.",
        "apiRefusals.muteLimit" to "Muting is limited to {days} days out. Choose “Until I unmute” instead.",
        "apiRefusals.optOutChanged" to "The opt-out request changed. Review the latest message.",
        "apiRefusals.periodEndsBeforeStart" to "The end of the period is before its start.",
        "apiRefusals.leadSourceExists" to "You already have a source called “{name}”.",
        "apiRefusals.leadSourceArchived" to "That source is archived. Bring it back first, or pick another.",
        "apiRefusals.transferPickTeammate" to "Choose a teammate to take the call.",
        "apiRefusals.transferTeammateCant" to "That teammate can't take calls on this number.",
        "apiRefusals.callJustEnded" to "The call just ended.",
        "apiRefusals.callNotLive" to "This call isn't live.",
        "apiRefusals.transferLimit" to "This call has reached its transfer limit.",
        "apiRefusals.transferRunning" to "A transfer or consult is already running.",
        "apiRefusals.consultPickTeammate" to "Choose a teammate to consult with.",
        "apiRefusals.consultFailed" to "Couldn't start the consult.",
        "apiRefusals.consultNotConnected" to "The consult isn't connected yet.",
        "apiRefusals.deviceCantTakeCalls" to "Your device can't take calls yet.",
        "apiRefusals.emailReportedSpam" to "This address reported our email as spam, so we can't start sending to it again. Use a different address.",
        "apiRefusals.recoveryCodesNeedSecondStep" to "Set up a passkey or an authenticator app first. Recovery codes are for getting back in past it.",
        "apiRefusals.tooManyWrongCodes" to "Too many wrong codes. Try again in an hour.",
        "apiRefusals.codeNotValid" to "That code is not valid.",
        "apiRefusals.ownerOnlySecondStep" to "Only the owner can require two-factor authentication.",
        "apiRefusals.personNotInCrew" to "That person is not on your team.",
        "apiRefusals.personCannotAnswer" to "That person can't answer customers, so they can't be on call.",
        "apiRefusals.shiftGone" to "That shift is already gone.",
        "apiRefusals.alertClosed" to "That alert is no longer open.",
        "apiRefusals.ownerOnlyBackup" to "Only the owner can name a backup.",
        "apiRefusals.personNotOnTeam" to "Name someone who is still on the team.",
        "apiRefusals.backupIsYou" to "You cannot be your own backup. Choose somebody else.",
        "apiRefusals.tooManyCodeRequests" to "Too many code requests. Wait a minute and try again.",
        "apiRefusals.ownerOnlyHandOver" to "Only the owner can hand it over.",
        "apiRefusals.alreadyOwner" to "You already own it.",
        "apiRefusals.handoverRunning" to "A handover is already in progress. Cancel that one first.",
        "apiRefusals.handoverInProgress" to "A handover is already in progress.",
        "apiRefusals.backupOnly" to "Only the person the owner named as backup can do this.",
        "apiRefusals.nothingToAccept" to "There is nothing to accept.",
        "apiRefusals.handoverNotYours" to "This handover is not yours to take.",
        "apiRefusals.handoverExpired" to "That offer has expired. Ask the owner to make it again.",
        "apiRefusals.waitingPeriodRunning" to "The waiting period has not finished yet.",
        "apiRefusals.paymentAlreadyPaid" to "This request was already paid, so it cannot be cancelled. A refund is made in your Stripe dashboard.",
        "apiRefusals.paymentCantBeCancelled" to "This request can no longer be cancelled.",
        "apiRefusals.tooManyPortChecks" to "Too many portability checks. Wait a minute and try again.",
        "apiRefusals.codeWrongOrOld" to "That code is wrong or has expired. Request a new one and try again.",
        "apiRefusals.usTextingAlreadyOn" to "US texting is already enabled.",
        "apiRefusals.usTextingPayFirst" to "Complete checkout before enabling US texting.",
        "apiRefusals.viewForCrewNotAllowed" to "Only an owner or admin can save a view for the whole crew. You can still save it for yourself.",
        "apiRefusals.viewLimit" to "You already have {limit} saved views, the most one list can hold. Delete one you no longer open.",
        "apiRefusals.viewNameTaken" to "A view with that name already exists.",
        "apiRefusals.viewOfCrew" to "This view belongs to the whole crew. Ask an owner or admin to change it.",
        "apiRefusals.viewShareNotAllowed" to "Only an owner or admin can share a view with the crew.",
        "apiRefusals.viewOfCrewDelete" to "This view belongs to the whole crew. Ask an owner or admin to delete it.",
        "apiRefusals.messageNotWaiting" to "That message is no longer waiting to send.",
        "apiRefusals.deviceIsThisOne" to "That is the device you are using. Sign out from the menu instead.",
        "apiRefusals.ownerOnlyOwnDevices" to "Only the owner can sign the owner's devices out.",
        "apiRefusals.mergeSameTag" to "Pick a different tag to merge into.",
        "apiRefusals.commentAuthorOnlyEdit" to "Only the author can edit a comment.",
        "apiRefusals.commentAuthorOnlyDelete" to "Only the author, or an owner or admin, can delete a comment.",
        "apiRefusals.taskHasParent" to "That task is already part of another one. Remove that link first.",
        "apiRefusals.taskLinkLimit" to "A task has at most 50 links.",
        "apiRefusals.tooManyInvites" to "Too many invite attempts. Wait a minute and try again.",
        "apiRefusals.inviteOtherAddress" to "This invite was issued to a different email address.",
        "apiRefusals.notInTrash" to "That item is not in the Trash.",
        "apiRefusals.conversationInTrashFirst" to "Its conversation is in the Trash. Restore the conversation first.",
        "apiRefusals.greetingTooLong" to "That greeting is longer than two minutes. A caller will hang up before it ends.",
        "apiRefusals.greetingExists" to "You already have a greeting called “{name}”.",
        "apiRefusals.greetingCallPaused" to "Calling is paused while we fix a problem. You can still record a greeting in the app.",
        "apiRefusals.greetingNumberInvalid" to "Enter a valid US or Canada number for us to call.",
        "apiRefusals.callCouldntStart" to "We couldn't start the call just now. Try again in a moment.",
        "apiRefusals.numberCouldntRing" to "We couldn't ring that number. Check it and try again.",
        "apiRefusals.webhookLimit" to "A workspace may have at most {limit} connections.",
        "apiRefusals.fileOnHold" to "Someone on your team reported this file, so it's on hold. An owner or admin can release it.",
        "apiRefusals.dispatchStale" to "The plan changed. Reload the schedule and review your changes.",
        "apiRefusals.dispatchLocked" to "Reschedule the locked appointment explicitly before moving it.",
        "apiRefusals.dispatchOverlap" to "This person already has work during that time.",
        "apiRefusals.dispatchWindow" to "The work falls outside the customer's available times.",
        "apiRefusals.dispatchTravel" to "This plan leaves too little travel time between visits.",
        "apiRefusals.taskSourceRequired" to "Choose a text or call source for the task.",
        "apiRefusals.dispatchAddress" to "Confirm the service address before scheduling the visit.",
        "apiRefusals.dispatchHours" to "Choose a time within the dispatch day and available hours.",
        "apiRefusals.dispatchShift" to "Use a shift with a start before its end and breaks that fit without overlapping.",
        "apiRefusals.dispatchDuration" to "Use a duration between 5 minutes and 12 hours.",
        "apiRefusals.dispatchAssignee" to "Choose an active teammate who can open this task.",
        "apiRefusals.dispatchCrew" to "A task can have up to 10 people. Split it into two tasks to book more.",
        "apiRefusals.bookingSourceCustomer" to "A task created from a text or call keeps its customer.",
        "apiRefusals.bookingCustomerUnavailable" to "Choose an available customer or conversation.",
        "apiRefusals.bookingConfirmationNeedsDate" to "Set a date for this open task before confirming it.",
        "apiRefusals.bookingDuePrecision" to "Provide a time or a date for this task.",
        "apiRefusals.remindersWorkspaceNotFound" to "No such workspace.",
        "apiRefusals.scheduledTextHorizon" to "We can hold a message for up to {days} days.",
        "apiRefusals.scheduledTextTooLong" to "A scheduled text can be up to {max} characters.",
        "apiRefusals.scheduledTextQuietHours" to
            "That lands at {hour}:00 in the customer's quiet hours. Confirm to schedule it anyway.",
        "apiRefusals.scheduledTextKeyUsed" to
            "Idempotency-Key was already used for a different scheduled text.",
        "apiRefusals.taskCreateKeyUsed" to "Idempotency-Key was already used for a task.",
        "apiRefusals.registrationChanged" to
            "The registration changed. Refresh before editing it.",
        "apiRefusals.registrationBusinessNumber" to
            "Enter the 9 digits of your CRA business number.",
        "apiRefusals.registrationEin" to
            "Enter the 9 digits of your EIN.",
        "apiRefusals.registrationPhone" to
            "Enter a 10-digit US or Canadian phone number.",
        "apiRefusals.registrationPostalCode" to
            "Enter a postal code like A1A 1A1.",
        "apiRefusals.registrationRegion" to
            "Enter the state or province by its name or its two letters.",
        "apiRefusals.registrationZip" to
            "Enter a ZIP code with 5 digits.",
        "apiRefusals.registrationCheckoutRequired" to
            "Finish checkout before entering US texting registration details.",
        "apiRefusals.registrationSubmissionInProgress" to
            "The registration is being submitted. Refresh before editing it.",
        "apiRefusals.textEnablementAlreadyPending" to
            "This number already has a text-enablement in progress.",
        "apiRefusals.textEnablementNumberInUse" to
            "This number is already in service on Loonext and can't be text-enabled.",
        "apiRefusals.textEnablementWrongCode" to
            "That code didn't match. Request a new code and try again.",
        "apiRefusals.contactImportInvalidCustomFields" to
            "Custom fields must be a JSON object of text values.",
        "apiRefusals.contactImportTooManyOtherNumbers" to
            "Row {row} exceeds {limit} other phone numbers.",
        "apiRefusals.noActiveSendingNumber" to
            "There is no active number available to send from.",
        "apiRefusals.checklistLineGone" to "Somebody took that off the checklist.",
        "apiRefusals.checklistFull" to "A checklist can have up to 50 items.",
        "apiErrors.unauthorized" to "You're signed out. Sign in again to carry on.",
        "apiErrors.forbidden" to "You don't have access to that.",
        "apiErrors.subscription_inactive" to "Your subscription isn't active.",
        // #303 — a person, not a button. The English at the call sites is
        // careful not to accuse anybody, and this is careful in the same way.
        "apiErrors.sending_suspended" to
            "Sending is paused on this workspace. Get in touch and we'll sort it out.",
        // #277 — nothing lapsed and nothing is at risk. Says the remedy,
        // because the remedy is one button.
        "apiErrors.workspace_paused" to
            "Your plan is paused. Resume it in billing to carry on.",
        "apiErrors.usage_cap_reached" to "You've reached a spending cap for this period.",
        "apiErrors.registration_pending" to "Your texting registration is still being reviewed.",
        "apiErrors.recipient_opted_out" to "This person asked us to stop contacting them.",
        "apiErrors.unsupported_service_code" to "Use your phone to dial this service code.",
        "apiErrors.validation_failed" to
            "Something in that wasn't right. Check the details and try again.",
        "apiErrors.not_found" to "We couldn't find that.",
        "apiErrors.conflict" to
            "That can't be done as things stand. Refresh and take another look.",
        "apiErrors.quiet_hours_confirmation_required" to
            "It's quiet hours where they are. Confirm to send anyway.",
        "apiErrors.mfa_required" to "Two-step verification is needed first.",
        "apiErrors.mfa_challenge_required" to "Confirm it's you to carry on.",
        "apiErrors.confirmation_code_required" to "Enter the confirmation code to carry on.",
        "apiErrors.mfa_reprove_required" to "Confirm it's you again to carry on.",
        "apiErrors.rate_limited" to "Too many tries. Wait a minute and try again.",
        "apiErrors.service_unavailable" to "That's busy right now. Try again in a moment.",
        "apiErrors.internal_error" to
            "Something went wrong on our end. Try again in a moment.",
        "apiErrors.contactImportUndeclaredColumnsOne" to
            "File column {columns} was not declared. This import never guesses what a column means because treating a do-not-text column as empty could message somebody who opted out. Every file column ({total} total) must be mapped or explicitly ignored. Send one `{field}` value per column as `<index>:<field or {ignore}>:<header>`. Nothing was imported.",
        "apiErrors.contactImportUndeclaredColumnsMany" to
            "File columns {columns} were not declared. This import never guesses what a column means because treating a do-not-text column as empty could message somebody who opted out. Every file column ({total} total) must be mapped or explicitly ignored. Send one `{field}` value per column as `<index>:<field or {ignore}>:<header>`. Nothing was imported.",
        "apiErrors.contactImportUndeclaredPropertiesOne" to
            "{properties} is a vCard property this import does not read. CATEGORIES, NOTE, and property parameters can carry do-not-text instructions. Send one `{field}` value for it as `<PROPERTY>:<{ignore} or opted_out>`. Nothing was imported.",
        "apiErrors.contactImportUndeclaredPropertiesMany" to
            "{properties} are vCard properties this import does not read. CATEGORIES, NOTE, and property parameters can carry do-not-text instructions. Send one `{field}` value per property as `<PROPERTY>:<{ignore} or opted_out>`. Nothing was imported.",
        "apiErrors.contactImportUndeclaredPropertiesCapped" to
            "{properties}, and {more} more, are vCard properties this import does not read. CATEGORIES, NOTE, and property parameters can carry do-not-text instructions. Send one `{field}` value per property as `<PROPERTY>:<{ignore} or opted_out>`. Nothing was imported.",
        "apiErrors.contactImportUnreadableFlag" to
            "The do-not-text column “{header}” contains values this import cannot read as yes or no: {values}. Use true/false (yes/no, 1/0, or x on rows to block), then import again. Nothing was imported.",
        "apiErrors.contactImportUnreadableFlagCapped" to
            "The do-not-text column “{header}” contains values this import cannot read as yes or no: {values}, and {more} more. Use true/false (yes/no, 1/0, or x on rows to block), then import again. Nothing was imported.",
        "apiErrors.selfDowngradeAcknowledgementRequired" to
            "Confirm that you understand what you'll lose before changing your own role.",
        // #555 — a whole template rather than a suffix, because French does not
        // have to put the reference where English does.
        "apiErrors.withReference" to "{message} Reference {id}.",
    )

    override val frCA = mapOf(
        "apiRefusals.areaCodeChooseCountry" to
            "L’indicatif {areaCode} ne correspond pas au pays sélectionné ({country}).",
        "apiRefusals.billingAddOnsRequireSubscription" to
            "Terminez le paiement initial avant de modifier vos options.",
        "apiRefusals.billingAlreadyOnPlan" to
            "Vous avez déjà le forfait {plan}.",
        "apiRefusals.billingAlreadyPaused" to
            "Votre forfait est déjà en pause.",
        "apiRefusals.billingCallingIncluded" to
            "Les appels sont inclus dans tous les forfaits. Actualisez l’application pour voir votre forfait.",
        "apiRefusals.billingCheckoutCurrencyChanged" to
            "La devise du paiement a changé. Vérifiez le nouveau prix du forfait.",
        "apiRefusals.billingCheckoutSeatLimit" to
            "Le forfait {plan} permet {seats} membres. Votre espace de travail en compte {members}. Retirez-en {over} avant de payer.",
        "apiRefusals.billingConfirmPrepaidConversion" to
            "Votre année prépayée au forfait {plan} se termine le {date}. Le changement de forfait y mettra fin. Confirmez le changement pour continuer.",
        "apiRefusals.billingConfirmPrepaidConversionCredit" to
            "Votre année prépayée au forfait {plan} se termine le {date}. Confirmez le changement pour y mettre fin et appliquer un crédit de {credit} à vos prochaines factures.",
        "apiRefusals.billingDowngradeMemberLimit" to
            "Le forfait Starter permet {seats} membres. Retirez les membres excédentaires avant de changer de forfait.",
        "apiRefusals.billingDowngradeSeatLimit" to
            "Le forfait Starter permet {seats} places. Révoquez des invitations ou retirez des membres avant de changer de forfait.",
        "apiRefusals.billingInvalidModuleRequest" to
            "Indiquez le nom de l’option et si vous voulez l’activer.",
        "apiRefusals.billingInvalidNumberId" to
            "Indiquez un identifiant de numéro de téléphone valide.",
        "apiRefusals.billingInvalidPlan" to
            "Choisissez le forfait Starter ou Pro.",
        "apiRefusals.billingModuleUnavailable" to
            "L’option {module} n’est pas encore disponible.",
        "apiRefusals.billingNumberChangeRetry" to
            "Une autre modification de vos numéros est en cours. Réessayez dans un instant.",
        "apiRefusals.billingPauseFixPayment" to
            "Mettez à jour votre mode de paiement avant de mettre votre forfait en pause.",
        "apiRefusals.billingPauseMayTakeTime" to
            "Votre forfait n’est pas encore en pause. Si vous l’avez repris aujourd’hui, réessayez demain. La mise en pause ne vous sera pas facturée deux fois.",
        "apiRefusals.billingPausePrepaid" to
            "Vous avez déjà payé pour un an, jusqu’au {date}. Une mise en pause utiliserait les mois déjà payés pour garder votre ligne.",
        "apiRefusals.billingPausePrepaidContact" to
            "Votre année prépayée est toujours en cours. Communiquez avec nous avant de mettre votre forfait en pause.",
        "apiRefusals.billingPauseSubscribeFirst" to
            "Abonnez-vous avant de mettre un forfait en pause.",
        "apiRefusals.billingPauseUnavailable" to
            "La mise en pause n’est pas disponible pour le moment.",
        "apiRefusals.billingPauseWaitForPlanChange" to
            "Attendez que le changement de forfait prévu entre en vigueur avant de le mettre en pause.",
        "apiRefusals.billingPauseWaitForReferral" to
            "Vous avez un mois gratuit de recommandation sur votre prochaine facture. Attendez qu’il soit appliqué avant de mettre votre forfait en pause.",
        "apiRefusals.billingPrepaidCurrencyMismatch" to
            "Votre année prépayée a été payée en {paid} et votre espace de travail est facturé en {current}. Communiquez avec nous pour appliquer le crédit inutilisé.",
        "apiRefusals.billingPrepaidPlanLocked" to
            "Votre année prépayée est toujours en cours. Communiquez avec nous avant de changer de forfait.",
        "apiRefusals.billingPrepayActivateFirst" to
            "Envoyez votre premier texto avant de payer pour un an.",
        "apiRefusals.billingPrepayAlreadyPaid" to
            "Vous avez déjà payé pour un an. La période prépayée se termine le {date}.",
        "apiRefusals.billingPrepayFixPayment" to
            "Mettez à jour votre mode de paiement avant de payer pour un an.",
        "apiRefusals.billingPrepaySubscribeFirst" to
            "Abonnez-vous avant de payer pour un an.",
        "apiRefusals.billingPrepayUnavailable" to
            "Le paiement à l’avance pour un an n’est pas disponible pour le moment.",
        "apiRefusals.billingPrepayWaitForPlanChange" to
            "Attendez que le changement de forfait prévu entre en vigueur avant de payer pour un an.",
        "apiRefusals.billingPrepayWaitForReferral" to
            "Vous avez un mois gratuit de recommandation sur votre prochaine facture. Attendez qu’il soit appliqué avant de payer pour un an.",
        "apiRefusals.billingRestoreNumberLimit" to
            "Le forfait Starter permet jusqu’à {count} numéros. Passez à Pro pour récupérer celui-ci.",
        "apiRefusals.billingRestoreWaitForNumberSetup" to
            "Un autre numéro est toujours en cours de configuration. Réessayez de récupérer ce numéro après la configuration.",
        "apiRefusals.billingRestoreWaitForPlanChange" to
            "Récupérez ce numéro une fois le changement de forfait prévu en vigueur.",
        "apiRefusals.billingResubscribeForAddOns" to
            "Votre abonnement est annulé. Réabonnez-vous pour modifier vos options.",
        "apiRefusals.billingResumeBeforeAddingModule" to
            "Reprenez votre forfait avant d’activer l’option {module}. Vous pourrez choisir sa date de facturation.",
        "apiRefusals.billingResumeBeforeChanging" to
            "Reprenez votre forfait avant de le modifier. Vous pourrez ainsi choisir la date d’entrée en vigueur du nouveau tarif.",
        "apiRefusals.billingResumeMayTakeTime" to
            "Votre forfait n’est pas encore réactivé. Réessayez dans une minute. La reprise ne vous sera pas facturée deux fois.",
        "apiRefusals.billingResumeUnavailable" to
            "La reprise du forfait n’est pas disponible pour le moment.",
        "apiRefusals.billingResumeWaitForPlanChange" to
            "Reprenez votre forfait une fois le changement prévu en vigueur.",
        "apiRefusals.billingSessionRequired" to
            "Indiquez l’identifiant de la session de paiement.",
        "apiRefusals.billingSubscriptionChanged" to
            "Votre abonnement vient de changer. Actualisez la page Facturation et réessayez.",
        "apiRefusals.billingUnknownModule" to
            "Option inconnue : {module}.",
        "apiRefusals.extraNumberPlanLimit" to
            "Vérifiez votre forfait et sa limite de numéros avant d’en ajouter un autre.",
        "apiRefusals.numberBillingChangedRetry" to
            "La facturation vient d’être mise à jour. Réessayez d’ajouter le numéro.",
        "apiRefusals.numberCheckNewPurchase" to
            "Un autre numéro vient d’être ajouté. Vérifiez Paramètres › Numéros avant de réessayer.",
        "apiRefusals.numberDocumentFileRequired" to
            "Joignez un fichier au champ {field}.",
        "apiRefusals.numberDocumentSize" to
            "Téléversez un fichier non vide de moins de {limit} Mo pour le champ {field}.",
        "apiRefusals.numberInvalidBusinessHours" to
            "Entrez les heures d’ouverture et de fermeture au format HH:MM pour les jours de mon à sun.",
        "apiRefusals.numberInvalidClosedDates" to
            "Entrez des dates de début et de fin au format AAAA-MM-JJ pour chaque fermeture. La fin doit suivre le début ou tomber le même jour. Les heures, si précisées, sont au format HH:MM.",
        "apiRefusals.numberInvalidTimezone" to
            "Entrez un fuseau horaire IANA valide, comme America/Toronto.",
        "apiRefusals.numberLocalCountryRequired" to
            "Choisissez un numéro local dans le pays {country}.",
        "apiRefusals.numberMembersMustBeActive" to
            "Chaque personne doit être membre actif de cet espace de travail.",
        "apiRefusals.numberNotAwaitingSetup" to
            "Ce numéro n’est pas en attente de configuration.",
        "apiRefusals.numberOrderStillRunning" to
            "Une commande précédente est en cours de traitement. Réessayez dans une minute.",
        "apiRefusals.numberPurchaseInProgress" to
            "Un autre achat de numéro vient d’aboutir. Réessayez dans un instant.",
        "apiRefusals.numberSetupLimit" to
            "Vous avez configuré plusieurs nouveaux numéros pour ce compte. Communiquez avec le soutien pour en ajouter un autre.",
        "apiRefusals.numberSetupUnavailable" to
            "Ce numéro ne peut pas être configuré de cette façon.",
        "apiRefusals.numberWaitForPlanChange" to
            "Un changement de forfait est prévu. Ajoutez le numéro une fois ce changement en vigueur.",
        "apiRefusals.portCannotCancel" to
            "Ce transfert ne peut plus être annulé.",
        "apiRefusals.portCannotEdit" to
            "Ce transfert ne peut plus être modifié.",
        "apiRefusals.portCannotSubmit" to
            "Ce transfert ne peut pas être soumis dans son état actuel.",
        "apiRefusals.portCarrierRefused" to
            "Le fournisseur indique que ce numéro ne peut pas être transféré.",
        "apiRefusals.portDocumentType" to
            "Téléversez un fichier PDF, PNG ou JPEG pour le champ {field}.",
        "apiRefusals.portNeedsFreeNumberSlot" to
            "Votre forfait permet {count} numéros. Libérez-en un ou changez de forfait avant d’en transférer un.",
        "apiRefusals.portNumberIneligible" to
            "Entrez un numéro local admissible du Canada ou des États-Unis.",
        "apiRefusals.portResubmitUnavailable" to
            "La demande de transfert n’a pas pu être soumise de nouveau. Vérifiez son état avant de réessayer.",
        "apiRefusals.portTollFreeUnsupported" to
            "Les numéros sans frais ne peuvent pas être transférés de cette façon. Choisissez un nouveau numéro local.",
        "apiRefusals.portUploadDocumentRequired" to
            "Joignez la lettre d’autorisation ou une facture récente.",
        "apiRefusals.portUploadForm" to
            "Utilisez multipart/form-data pour téléverser la lettre d’autorisation ou une facture récente.",
        "apiRefusals.teamCannotLeave" to
            "Vous ne pouvez pas quitter cet espace de travail.",
        "apiRefusals.teamHandoffRequiresActiveMember" to
            "Assignez le travail à un membre actif de l’équipe ou laissez-le sans responsable.",
        "apiRefusals.teamInviteSeatLimit" to
            "Le forfait {plan} permet {seats} places. Cet espace de travail compte {active} membres actifs et {pending} invitations en attente.",
        "apiRefusals.teamSeatLimit" to
            "Le forfait {plan} permet {seats} places.",
        "apiRefusals.textEnablementCannotCancel" to
            "Cette demande ne peut plus être annulée.",
        "apiRefusals.textEnablementCannotResubmit" to
            "Vous pouvez soumettre de nouveau une demande qui a échoué ou qui nécessite une action.",
        "apiRefusals.textEnablementCannotUpload" to
            "Vous ne pouvez plus téléverser de documents pour cette demande.",
        "apiRefusals.textEnablementCannotVerify" to
            "La vérification de propriété ne s’applique plus à cette demande.",
        "apiRefusals.textEnablementCodeSendFailed" to
            "Le code de vérification n’a pas pu être envoyé. Réessayez ou choisissez une autre méthode.",
        "apiRefusals.textEnablementDocumentType" to
            "Téléversez un PDF pour le champ {field}.",
        "apiRefusals.textEnablementNeedsFreeSlot" to
            "Votre forfait permet {count} numéros. Libérez-en un ou changez de forfait avant d’activer les textos sur un autre numéro.",
        "apiRefusals.textEnablementUploadDocumentRequired" to
            "Joignez la lettre d’autorisation ou une facture.",
        "apiRefusals.textEnablementUploadForm" to
            "Utilisez multipart/form-data pour téléverser la lettre d’autorisation ou une facture.",
        "apiRefusals.workspaceNumberCountry" to
            "Ce numéro provient du pays {numberCountry}. Votre espace de travail est inscrit dans le pays {workspaceCountry}.",
        "apiRefusals.workspaceBeingErased" to
            "Cet espace de travail est en cours d’effacement et ne peut plus être rouvert.",
        "apiRefusals.accountDeleteSignInAgain" to
            "Pour supprimer votre compte, déconnectez-vous, reconnectez-vous, puis supprimez-le dans les 10 minutes.",
        "apiRefusals.tooManyCodesToday" to
            "Trop de codes pour une journée. Réessayez demain.",
        "apiRefusals.teamRoleJustChanged" to
            "Le rôle de cette personne vient de changer. Actualisez et réessayez.",
        "apiRefusals.workspaceReopenOwnerOnly" to
            "Seul le propriétaire peut rouvrir cet espace de travail.",
        "apiRefusals.billingAccountRequired" to
            "Terminez le paiement initial pour créer votre compte de facturation.",
        "apiRefusals.billingDowngradeReleaseNumber" to
            "Libérez votre numéro supplémentaire avant de passer au forfait Starter.",
        "apiRefusals.billingNoSubscriptionToResume" to
            "Il n’y a aucun abonnement à reprendre.",
        "apiRefusals.billingPlanChangeApplied" to
            "Le changement de forfait est déjà en vigueur. Actualisez la page Facturation.",
        "apiRefusals.billingPlanNotPaused" to
            "Votre forfait est déjà actif.",
        "apiRefusals.billingResubscribeToChange" to
            "Votre abonnement est annulé. Réabonnez-vous pour changer de forfait.",
        "apiRefusals.billingStartBeforeRestoringNumber" to
            "Réactivez votre abonnement pour récupérer ce numéro.",
        "apiRefusals.billingSubscriptionRequired" to
            "Terminez le paiement initial pour activer votre abonnement avant de changer de forfait.",
        "apiRefusals.extraNumberUnavailable" to
            "Les numéros supplémentaires ne sont pas encore disponibles. Communiquez avec le soutien.",
        "apiRefusals.idempotencyKeyRequired" to
            "L’en-tête Idempotency-Key doit contenir un UUID généré par le client.",
        "apiRefusals.numberAlreadyReleased" to
            "Ce numéro a déjà été libéré.",
        "apiRefusals.numberRetryInProgress" to
            "Une nouvelle tentative est déjà en cours.",
        "apiRefusals.portDocumentsRequired" to
            "Téléversez la lettre d’autorisation signée et une facture récente avant de soumettre le transfert.",
        "apiRefusals.portResubmitDocumentsRequired" to
            "Téléversez la lettre d’autorisation signée et une facture récente avant de soumettre de nouveau le transfert.",
        "apiRefusals.portResubmitNeedsFix" to
            "Vous pouvez soumettre de nouveau un transfert qui nécessite une correction.",
        "apiRefusals.portWirelessPinRequired" to
            "Pour transférer ce numéro mobile, entrez le NIP de transfert fourni par votre fournisseur actuel.",
        "apiRefusals.scheduledPlanNumberLimit" to
            "Le forfait prévu ne permet pas d’ajouter un autre numéro.",
        "apiRefusals.soleProprietorNumberLimit" to
            "L’inscription comme entreprise individuelle permet un seul numéro.",
        "apiRefusals.teamAlreadyMember" to
            "Cette personne est déjà membre de cet espace de travail.",
        "apiRefusals.teamInviteGone" to "Cette invitation a déjà été utilisée ou annulée.",
        "apiRefusals.workspaceLocked" to
            "Cet espace de travail est verrouillé pendant que notre équipe de soutien vérifie à qui il appartient. Rien n’en est envoyé.",
        "apiRefusals.recoveryCodeWrong" to
            "Ce code n’est pas le bon. Essayez le prochain.",
        "apiRefusals.recoveryNotYours" to
            "Ce lien est destiné à une autre personne. Connectez-vous avec l’adresse à laquelle nous avons écrit.",
        "apiRefusals.changesStopped" to
            "Quelqu’un qui gère cet espace de travail a signalé un changement qui n’était pas le sien. Personne ne peut supprimer, exporter, fermer l’espace ni modifier l’équipe avant le {until}.",
        "apiRefusals.teamInviteNoLongerValid" to
            "Cette invitation a expiré ou a déjà été utilisée. Demandez-en une nouvelle à votre équipe.",
        "apiRefusals.personHasEveryNumber" to "Les propriétaires et les administrateurs peuvent utiliser tous les numéros.",
        "apiRefusals.numberGone" to "Ce numéro ne fait plus partie de votre espace de travail.",
        "apiRefusals.personLeft" to "Cette personne ne fait plus partie de l’équipe.",
        "apiRefusals.teamLinkNeedsName" to "Indiquez pour qui est le lien.",
        "apiRefusals.teamAdminInviteNeedsEmail" to
            "Un administrateur ne peut être invité que par courriel.",
        "apiRefusals.teamInviteNeedsPlan" to
            "Les invitations par courriel exigent un forfait actif. Vous pouvez plutôt partager un lien.",
        "apiRefusals.teamInvitePlanChanged" to
            "Votre forfait a changé. Réessayez d’envoyer l’invitation.",
        "apiRefusals.teamInviteScheduledSeatLimit" to
            "Cet espace de travail a atteint la limite de places du forfait prévu.",
        "apiRefusals.teamOwnerCannotDeactivate" to
            "Le propriétaire ne peut pas être retiré.",
        "apiRefusals.teamOwnerCannotLeave" to
            "Un propriétaire ne peut pas quitter son espace de travail. Fermez l’espace dans les paramètres ou écrivez-nous pour transférer la propriété.",
        "apiRefusals.teamOwnerRoleFixed" to
            "Le rôle du propriétaire ne peut pas être modifié.",
        "apiRefusals.textEnablementResubmitLimit" to
            "Vous avez atteint la limite de soumissions pour cette demande. Annulez-la et recommencez, ou communiquez avec le soutien.",
        "apiRefusals.textEnablementUnsupportedNumber" to
            "L’activation des textos est offerte pour les numéros locaux admissibles du Canada et des États-Unis.",
        "apiRefusals.textEnablementVerificationLimit" to
            "Trop de tentatives pour confirmer ce numéro. Réessayez demain ou communiquez avec le soutien si le problème persiste.",
        "apiRefusals.textEnablementVerificationUnavailable" to
            "Attendez la création de la demande d’activation des textos avant de vérifier le numéro.",
        "apiRefusals.areaCodeCountryMismatch" to
            "Choisissez un indicatif régional du pays où votre espace de travail est enregistré ({country}).",
        "apiRefusals.areaCodeNotAssigned" to
            "Choisissez un indicatif régional géographique attribué au Canada ou aux États-Unis.",
        "apiRefusals.billingAlreadySubscribed" to
            "Cet espace de travail a déjà un abonnement.",
        "apiRefusals.carrierOptOutNeedsStart" to
            "Ce client a texté STOP. Son fournisseur bloque vos textos. Seul le client peut lever ce blocage en textant START à votre numéro.",
        "apiRefusals.tooLongTogether" to "Un collègue a écrit ici aussi, et le tout est trop long. Raccourcissez ce que vous avez écrit.",
        "apiRefusals.contactBusy" to "Quelqu’un d’autre modifie ce client. Réessayez.",
        "apiRefusals.contactNotFound" to "Ce client est introuvable.",
        "apiRefusals.contactInTrash" to
            "Ce client est dans la corbeille. Demandez à un propriétaire ou à un administrateur de le restaurer.",
        "apiRefusals.fileDeleteNotYours" to
            "Seule la personne qui a ajouté ce fichier, un propriétaire ou un administrateur peut le supprimer.",
        "apiRefusals.fileStorageFull" to
            "L'espace de stockage de vos fichiers est plein. Supprimez les fichiers inutiles, puis supprimez-les définitivement de la corbeille. Écrivez au soutien s'il vous faut plus d'espace.",
        "apiRefusals.uploadNeedsPlan" to
            "Il faut un forfait actif pour ajouter des fichiers. Un propriétaire peut le réactiver dans la facturation.",
        "apiRefusals.exportsTooFast" to
            "Trop d'exportations de suite. Attendez une minute, puis réessayez.",
        "apiRefusals.uploadsTooFast" to
            "Trop de fichiers à la fois. Attendez une minute, puis ajoutez les autres.",
        "apiRefusals.contactNumberNotFound" to
            "Ce numéro ne figure pas dans la fiche de ce client.",
        "apiRefusals.contactUnmergeMainNumberInUse" to
            "Choisissez un autre numéro principal avant d’annuler la fusion.",
        "apiRefusals.conversationNotFound" to "Cette conversation est introuvable.",
        "apiRefusals.idempotencyKeyLength" to "L’en-tête Idempotency-Key doit contenir de 1 à 255 caractères.",
        "apiRefusals.billingCheckoutTextingRequired" to
            "Corrigez votre inscription rejetée pour les textos vers les États-Unis avant de réactiver votre abonnement.",
        "apiRefusals.inviteAlreadyPending" to
            "Une invitation à cette adresse courriel est déjà en attente.",
        "apiRefusals.numberCountryMismatch" to
            "Choisissez un numéro du pays où votre espace de travail est enregistré ({country}).",
        "apiRefusals.privateLinkRetryUnavailable" to "Envoyez un nouveau lien privé à ce client.",
        "apiRefusals.quoteTextRetry" to "Le texto de la soumission a échoué. Réessayez dans la conversation.",
        "apiRefusals.quoteNotFound" to "Soumission introuvable.",
        "apiRefusals.quoteExpiryFuture" to "Choisissez une date d’expiration future pour cette soumission.",
        "apiRefusals.quoteAlreadyAccepted" to "Le client vient d'accepter la soumission précédente.",
        "apiRefusals.photosNoConversation" to "Cette tâche n'a pas de conversation où envoyer les photos.",
        "apiRefusals.photosTextRetry" to "Le texto avec les photos a échoué. Réessayez dans la conversation.",
        "apiRefusals.photosGone" to "Ces photos ont déjà été supprimées.",
        "apiRefusals.quoteReminderUnavailable" to "Le client n'a pas besoin d'un rappel pour cette soumission en ce moment.",
        "apiRefusals.paymentNotFound" to "Ce paiement est introuvable.",
        "apiRefusals.paymentCalledOff" to "Ce paiement a été annulé.",
        "apiRefusals.paymentByCardNotOpen" to "Le paiement par carte n'est pas encore offert. Nous terminons notre configuration avec Stripe et nous avons été avertis. Réessayez plus tard.",
        "apiRefusals.paymentByCardStays" to "Un paiement par carte ne peut pas être annulé ici. Remboursez-le plutôt dans Stripe.",
        "apiRefusals.paymentReminderUnavailable" to "Le client n'a pas besoin d'un rappel à ce sujet en ce moment.",
        "apiRefusals.paymentReminderFailed" to "Le rappel a échoué. Réessayez dans la conversation.",
        "apiRefusals.quoteDraftLocked" to "Ce brouillon de soumission ne peut plus être modifié.",
        "apiRefusals.quoteAcceptUnavailable" to "Cette soumission ne peut plus être acceptée.",
        "apiRefusals.quotePriceNeeded" to "Choisissez le prix auquel le client a dit oui.",
        "apiRefusals.quoteDeclineUnavailable" to "Cette soumission ne peut plus être refusée.",
        "apiRefusals.quoteUndoUnavailable" to "Cette soumission ne peut plus être rouverte.",
        "apiRefusals.quoteWithdrawalUnavailable" to "Cette soumission ne peut plus être retirée.",
        "apiRefusals.numberNotAssigned" to
            "Choisissez un numéro géographique attribué au Canada ou aux États-Unis.",
        "apiRefusals.optOutNotActive" to "Ce numéro ne figure pas dans la liste de désabonnement.",
        "apiRefusals.supportTooFast" to
            "C’est beaucoup de messages à la fois. Attendez une minute, puis réessayez.",
        "apiRefusals.supportTooMany" to
            "Votre équipe a envoyé beaucoup de messages aujourd’hui. Écrivez plutôt à support@loonext.com.",
        "apiRefusals.outboundDestination" to
            "Utilisez un numéro américain ou canadien, ou un numéro sans frais pris en charge.",
        "apiRefusals.outboundLocalTextDestination" to
            "Ce texto ne peut être envoyé qu’à un numéro américain ou canadien admissible.",
        "apiRefusals.outboundSendPaused" to
            "L’envoi de textos est suspendu pendant que nous réglons un problème. Vos textos ont été conservés.",
        "apiRefusals.paymentsNotSetUp" to
            "Les paiements ne sont pas encore configurés dans cet espace de travail.",
        "apiRefusals.tooManyTries" to
            "Trop de tentatives. Attendez une minute et réessayez.",
        "apiRefusals.callingSignInPaused" to
            "Vos appels sont désactivés pour le moment, car des appels ont été passés en dehors de Loonext. Réessayez demain ou communiquez avec le soutien.",
        "apiRefusals.dailyCallLimit" to
            "Vous avez atteint la limite d’appels sortants pour aujourd’hui. Vous pourrez rappeler dans environ {hours} h. On peut toujours vous joindre.",
        "apiRefusals.greetingLimit" to
            "Vous avez {count} messages d’accueil, le maximum par espace de travail. Supprimez-en un pour en enregistrer un autre.",
        "apiRefusals.portNumberInUse" to
            "Ce numéro est déjà en service sur Loonext et ne peut pas être transféré. Communiquez avec le soutien s’il est à vous.",
        "apiRefusals.textEnablementDailyLimit" to
            "Vous avez demandé l’activation des textos pour plusieurs numéros aujourd’hui. Réessayez demain.",
        "apiRefusals.textEnablementUnconfirmedLimit" to
            "Plusieurs des numéros demandés n’ont jamais été confirmés. Communiquez avec le soutien pour en ajouter un autre.",
        "apiRefusals.portAlreadyPending" to
            "Un transfert est déjà en cours pour ce numéro.",
        "apiRefusals.publicTaskInvalidRepeat" to "La règle de récurrence n’est pas valide.",
        "apiRefusals.publicTaskInvalidRepeatField" to
            "La règle de récurrence est invalide pour le champ {field}.",
        "apiRefusals.publicTaskRepeatNeedsDueDate" to
            "Choisissez une date d’échéance pour démarrer la récurrence.",
        "apiRefusals.publicTaskUnknownTag" to "Cette étiquette est introuvable dans cet espace de travail.",
        "apiRefusals.remindersNeedCustomer" to "Associez une conversation avec un client pour activer les rappels.",
        "apiRefusals.bookingNotFound" to "Cette tâche est introuvable.",
        "apiRefusals.timeOffNotFound" to "Ce congé a déjà été retiré.",
        "apiRefusals.offerTimes" to "Choisissez deux ou trois heures différentes, au moins deux heures à l’avance.",
        "apiRefusals.offerTaken" to "Une de ces heures vient d’être prise. Vérifiez-les de nouveau.",
        "apiRefusals.offerChanged" to "Le texto a changé. Relisez-le avant de l’envoyer.",
        "apiRefusals.offerBooked" to "Cette tâche est déjà planifiée ou terminée.",
        "apiRefusals.offerNotSent" to "Le texto n’est pas parti. Proposez les heures de nouveau.",
        "apiRefusals.offerOver" to "Cette heure ne peut plus être planifiée. Choisissez-en une autre dans le Planificateur.",
        "apiRefusals.offerOld" to "Ces heures sont trop vieilles pour être renvoyées. Proposez-en de nouvelles.",
        "apiRefusals.questionEmpty" to "Écrivez ce qu’il faut demander.",
        "apiRefusals.questionLink" to "Une question ne peut pas contenir de lien.",
        "apiRefusals.questionField" to "Retirez les accolades. Une question part exactement comme vous l’écrivez.",
        "apiRefusals.questionLong" to "Cette question est trop longue pour un seul texto.",
        "apiRefusals.frontDeskOld" to "Cette question n’est pas renvoyée. Écrivez-leur vous-même.",
        "apiRefusals.phoneNetworkBusy" to "Le réseau téléphonique est occupé en ce moment. Réessayez dans un instant.",
        "apiRefusals.tooManyDownloads" to "Cela fait beaucoup de téléchargements à la fois. Attendez un moment et réessayez.",
        "apiRefusals.numberReadOnly" to "Sur ce numéro, vous pouvez seulement lire et écrire des notes. Demandez à un propriétaire ou à un administrateur de vous laisser texter.",
        "apiRefusals.paymentsSetUpFirst" to "Configurez les paiements dans les Paramètres avant de demander à un client de payer. Cela prend quelques minutes, et l’argent va directement dans votre compte bancaire.",
        "apiRefusals.paymentsDetailsMissing" to "Stripe a encore besoin de quelques renseignements sur votre entreprise avant d’accepter un paiement. Terminez la configuration dans Paramètres › Encaisser les paiements.",
        "apiRefusals.paymentsPausedByStripe" to "Stripe a suspendu les paiements de votre compte. Ouvrez votre tableau de bord Stripe depuis Paramètres › Encaisser les paiements pour voir ce qu’il lui faut.",
        "apiRefusals.paymentsBeingChecked" to "Stripe vérifie encore vos renseignements. Les demandes de paiement seront activées dès que ce sera fait. Vous n’avez rien à faire.",
        "apiRefusals.conversationNumberCantText" to "Le numéro de cette conversation ne peut pas envoyer de textos en ce moment.",
        "apiRefusals.timeAlreadyPassed" to "Cette heure est déjà passée. Choisissez-en une à venir.",
        "apiRefusals.conversationWaitingLimit" to "Cette conversation a déjà {limit} messages en attente d’envoi.",
        "apiRefusals.workspaceWaitingLimit" to "Votre espace de travail a déjà {limit} messages en attente d’envoi.",
        "apiRefusals.conversationNumberNotReady" to "Le numéro de cette conversation n’est pas encore prêt.",
        "apiRefusals.conversationNumberInactive" to "Le numéro de cette conversation n’est pas actif, il ne peut donc pas envoyer de textos.",
        "apiRefusals.reviewOptOutFirst" to "Traitez la demande de désabonnement du client avant de renvoyer ce texto.",
        "apiRefusals.sendingTooQuickly" to "Vous envoyez trop vite. Réessayez dans un instant.",
        "apiRefusals.accountOwnsWorkspaces" to "Vous êtes propriétaire de : {names}. Confiez chaque espace à quelqu’un d’autre dans Paramètres › Équipe › Propriété, ou fermez-le. Vous pourrez ensuite supprimer votre compte.",
        "apiRefusals.accountOwnsWorkspace" to "Vous êtes propriétaire d’un espace de travail. Confiez-le à quelqu’un d’autre ou fermez-le. Vous pourrez ensuite supprimer votre compte.",
        "apiRefusals.apiKeyLimit" to "Un espace de travail peut avoir au plus {limit} clés API actives.",
        "apiRefusals.remindersSameTime" to "Deux rappels ne peuvent pas partir au même moment avant un rendez-vous. Le client recevrait deux fois le même texto.",
        "apiRefusals.areaCodeSearchEmpty" to "Cherchez une ville, une province, un État ou un indicatif régional.",
        "apiRefusals.tooManyNumberSearches" to "Trop de recherches de numéros. Attendez une minute et réessayez.",
        "apiRefusals.numberNotOnWorkspace" to "Ce numéro n’appartient pas à cet espace de travail.",
        "apiRefusals.phoneNumberIncomplete" to "Entrez un numéro de téléphone complet.",
        "apiRefusals.blockedLimit" to "Vous pouvez bloquer jusqu’à {limit} numéros. Débloquez-en un pour en ajouter un autre.",
        "apiRefusals.calendarReconnect" to "La connexion au calendrier a changé. Reconnectez-le et réessayez.",
        "apiRefusals.calendarNotConnected" to "Le calendrier n’a pas pu être connecté. Recommencez depuis vos paramètres.",
        "apiRefusals.calendarDisconnecting" to "Ce calendrier est déjà en cours de déconnexion.",
        "apiRefusals.numberInactiveNow" to "Ce numéro n’est pas actif en ce moment.",
        "apiRefusals.noNumberToCallFrom" to "Vous n’avez aucun numéro actif pour appeler.",
        "apiRefusals.chooseNumberToCallFrom" to "Choisissez le numéro à utiliser pour appeler.",
        "apiRefusals.conversationCantBeCalled" to "Cette conversation n’a pas de numéro que l’on peut appeler.",
        "apiRefusals.numberOnAnotherCall" to "Ce numéro est déjà sur un autre appel.",
        "apiRefusals.callingPausedByUs" to "Les appels sont suspendus pendant que nous réglons un problème. Les textos fonctionnent toujours.",
        "apiRefusals.workspaceLimit" to "Vous possédez déjà {limit} espaces de travail, le maximum par compte. Fermez d’abord celui que vous n’utilisez plus.",
        "apiRefusals.ownerOnlySpendingLimit" to "Seul le propriétaire peut changer le plafond de dépenses.",
        "apiRefusals.ownerOnlyResponseTimes" to "Seul le propriétaire peut activer ou désactiver les temps de réponse par personne.",
        "apiRefusals.ownerOnlyAfterLeaving" to "Seul le propriétaire peut choisir ce qui est dit aux clients après votre départ.",
        "apiRefusals.numberAlreadyOrdered" to "Votre numéro est déjà commandé. Son pays et son indicatif ne peuvent plus changer.",
        "apiRefusals.numberNotReadyToText" to "Ce numéro n’est pas encore prêt à envoyer des textos.",
        "apiRefusals.tooManyImports" to "Trop d’importations de suite. Attendez une minute et téléversez de nouveau le fichier. Une importation interrompue reprend où elle s’est arrêtée.",
        "apiRefusals.consentAfterOptOut" to "Ce client est désabonné des textos. Son consentement ne peut donc pas être enregistré. Rien n’a été enregistré.",
        "apiRefusals.consentAlreadyKept" to "Le consentement de ce client est déjà au dossier et reste valable. Le noter de nouveau remplacerait la vraie date par celle d’aujourd’hui. Rien n’a été enregistré.",
        "apiRefusals.legalHold" to "Cet espace de travail est soumis à une obligation de conservation. Rien ne peut être effacé pour le moment.",
        "apiRefusals.mergeSameContact" to "Choisissez un autre contact pour la fusion.",
        "apiRefusals.mergeAlreadyDone" to "L’un des deux est déjà fusionné. Ouvrez le contact qui reste et fusionnez à partir de là.",
        "apiRefusals.contactNotMerged" to "Ce contact n’a pas été fusionné.",
        "apiRefusals.tagLimit" to "Cet espace de travail a atteint sa limite de {limit} étiquettes. Fusionnez les doublons dans les Paramètres, sous Réponses enregistrées et étiquettes.",
        "apiRefusals.tagListIsSet" to "Votre espace de travail a une liste d’étiquettes fixe. Choisissez-en une, ou demandez à un propriétaire ou à un administrateur d’ajouter celle-ci.",
        "apiRefusals.notAPhoneNumber" to "Cela ne ressemble pas à un numéro de téléphone.",
        "apiRefusals.alreadyMainNumber" to "C’est déjà le numéro principal de ce client.",
        "apiRefusals.contactNumberLimit" to "Un contact peut avoir {limit} autres numéros.",
        "apiRefusals.contactAddressLimit" to "Un contact peut avoir {limit} adresses.",
        "apiRefusals.fieldNeedsChoices" to "{name} est une liste déroulante. Il lui faut des choix.",
        "apiRefusals.fieldCantHaveChoices" to "{name} n’est pas une liste déroulante et ne peut donc pas avoir de choix.",
        "apiRefusals.snoozeInTheFuture" to "Choisissez un moment à venir pour ce rappel.",
        "apiRefusals.snoozeLimit" to "Un rappel peut être prévu {days} jours d’avance au plus.",
        "apiRefusals.muteInTheFuture" to "Choisissez un moment à venir pour la fin de la sourdine.",
        "apiRefusals.muteLimit" to "La sourdine dure {days} jours au plus. Choisissez plutôt « Jusqu’à ce que je les réactive ».",
        "apiRefusals.optOutChanged" to "La demande de désabonnement a changé. Regardez le dernier message.",
        "apiRefusals.periodEndsBeforeStart" to "La fin de la période est avant son début.",
        "apiRefusals.leadSourceExists" to "Vous avez déjà une source nommée « {name} ».",
        "apiRefusals.leadSourceArchived" to "Cette source est archivée. Réactivez-la d’abord, ou choisissez-en une autre.",
        "apiRefusals.transferPickTeammate" to "Choisissez qui prend l’appel.",
        "apiRefusals.transferTeammateCant" to "Cette personne ne peut pas prendre d’appels sur ce numéro.",
        "apiRefusals.callJustEnded" to "L’appel vient de se terminer.",
        "apiRefusals.callNotLive" to "Cet appel n’est pas en cours.",
        "apiRefusals.transferLimit" to "Cet appel a atteint sa limite de transferts.",
        "apiRefusals.transferRunning" to "Un transfert ou une consultation est déjà en cours.",
        "apiRefusals.consultPickTeammate" to "Choisissez qui consulter.",
        "apiRefusals.consultFailed" to "Impossible de démarrer la consultation.",
        "apiRefusals.consultNotConnected" to "L’autre personne n’a pas encore répondu.",
        "apiRefusals.deviceCantTakeCalls" to "Votre appareil ne peut pas encore prendre d’appels.",
        "apiRefusals.emailReportedSpam" to "Cette adresse a signalé nos courriels comme pourriels. Nous ne pouvons plus lui écrire. Utilisez une autre adresse.",
        "apiRefusals.recoveryCodesNeedSecondStep" to "Configurez d’abord une clé d’accès ou une application d’authentification. Les codes de récupération servent à entrer quand vous ne l’avez plus.",
        "apiRefusals.tooManyWrongCodes" to "Trop de mauvais codes. Réessayez dans une heure.",
        "apiRefusals.codeNotValid" to "Ce code n’est pas valide.",
        "apiRefusals.ownerOnlySecondStep" to "Seul le propriétaire peut exiger la double authentification.",
        "apiRefusals.personNotInCrew" to "Cette personne ne fait pas partie de l’équipe.",
        "apiRefusals.personCannotAnswer" to "Cette personne ne peut pas répondre aux clients, alors elle ne peut pas être de garde.",
        "apiRefusals.shiftGone" to "Ce quart a déjà été retiré.",
        "apiRefusals.alertClosed" to "Cette alerte n’est plus ouverte.",
        "apiRefusals.ownerOnlyBackup" to "Seul le propriétaire peut nommer un propriétaire de relève.",
        "apiRefusals.personNotOnTeam" to "Choisissez quelqu’un qui fait encore partie de l’équipe.",
        "apiRefusals.backupIsYou" to "Vous ne pouvez pas être votre propre propriétaire de relève. Choisissez quelqu’un d’autre.",
        "apiRefusals.tooManyCodeRequests" to "Trop de demandes de code. Attendez une minute et réessayez.",
        "apiRefusals.ownerOnlyHandOver" to "Seul le propriétaire peut transférer la propriété.",
        "apiRefusals.alreadyOwner" to "Vous en êtes déjà propriétaire.",
        "apiRefusals.handoverRunning" to "Un transfert de propriété est déjà en cours. Annulez-le d’abord.",
        "apiRefusals.handoverInProgress" to "Un transfert de propriété est déjà en cours.",
        "apiRefusals.backupOnly" to "Seul le propriétaire de relève peut faire cela.",
        "apiRefusals.nothingToAccept" to "Il n’y a rien à accepter.",
        "apiRefusals.handoverNotYours" to "Ce transfert de propriété ne vous est pas destiné.",
        "apiRefusals.handoverExpired" to "Cette offre a expiré. Demandez au propriétaire de la refaire.",
        "apiRefusals.waitingPeriodRunning" to "Le délai d’attente n’est pas encore terminé.",
        "apiRefusals.paymentAlreadyPaid" to "Cette demande a déjà été payée et ne peut plus être annulée. Un remboursement se fait dans votre tableau de bord Stripe.",
        "apiRefusals.paymentCantBeCancelled" to "Cette demande ne peut plus être annulée.",
        "apiRefusals.tooManyPortChecks" to "Trop de vérifications de transfert. Attendez une minute et réessayez.",
        "apiRefusals.codeWrongOrOld" to "Ce code est incorrect ou a expiré. Demandez-en un nouveau et réessayez.",
        "apiRefusals.usTextingAlreadyOn" to "Les textos vers les États-Unis sont déjà activés.",
        "apiRefusals.usTextingPayFirst" to "Terminez le paiement initial avant d’activer les textos vers les États-Unis.",
        "apiRefusals.viewForCrewNotAllowed" to "Seul un propriétaire ou un administrateur peut enregistrer une vue pour toute l’équipe. Vous pouvez l’enregistrer pour vous.",
        "apiRefusals.viewLimit" to "Il y a déjà {limit} vues enregistrées, le maximum pour une liste. Supprimez celle que vous n’ouvrez plus.",
        "apiRefusals.viewNameTaken" to "Une vue porte déjà ce nom.",
        "apiRefusals.viewOfCrew" to "Cette vue appartient à toute l’équipe. Demandez à un propriétaire ou à un administrateur de la changer.",
        "apiRefusals.viewShareNotAllowed" to "Seul un propriétaire ou un administrateur peut partager une vue avec l’équipe.",
        "apiRefusals.viewOfCrewDelete" to "Cette vue appartient à toute l’équipe. Demandez à un propriétaire ou à un administrateur de la supprimer.",
        "apiRefusals.messageNotWaiting" to "Ce message n’est plus en attente d’envoi.",
        "apiRefusals.deviceIsThisOne" to "C’est l’appareil que vous utilisez. Déconnectez-vous plutôt depuis le menu.",
        "apiRefusals.ownerOnlyOwnDevices" to "Seul le propriétaire peut déconnecter les appareils du propriétaire.",
        "apiRefusals.mergeSameTag" to "Choisissez une autre étiquette pour la fusion.",
        "apiRefusals.commentAuthorOnlyEdit" to "Seule la personne qui a écrit un commentaire peut le modifier.",
        "apiRefusals.commentAuthorOnlyDelete" to "Seuls la personne qui a écrit le commentaire, un propriétaire ou un administrateur peuvent le supprimer.",
        "apiRefusals.taskHasParent" to "Cette tâche fait déjà partie d’une autre. Retirez d’abord ce lien.",
        "apiRefusals.taskLinkLimit" to "Une tâche peut avoir 50 liens au plus.",
        "apiRefusals.tooManyInvites" to "Trop d’invitations de suite. Attendez une minute et réessayez.",
        "apiRefusals.inviteOtherAddress" to "Cette invitation a été envoyée à une autre adresse courriel.",
        "apiRefusals.notInTrash" to "Cet élément n’est plus dans la corbeille.",
        "apiRefusals.conversationInTrashFirst" to "Sa conversation est dans la corbeille. Restaurez d’abord la conversation.",
        "apiRefusals.greetingTooLong" to "Ce message d’accueil dure plus de deux minutes. Une personne qui appelle raccrochera avant la fin.",
        "apiRefusals.greetingExists" to "Vous avez déjà un message d’accueil nommé « {name} ».",
        "apiRefusals.greetingCallPaused" to "Les appels sont suspendus pendant que nous réglons un problème. Vous pouvez quand même enregistrer un message dans l’application.",
        "apiRefusals.greetingNumberInvalid" to "Entrez un numéro valide au Canada ou aux États-Unis que nous pouvons appeler.",
        "apiRefusals.callCouldntStart" to "L’appel n’a pas pu commencer. Réessayez dans un instant.",
        "apiRefusals.numberCouldntRing" to "Nous n’avons pas pu faire sonner ce numéro. Vérifiez-le et réessayez.",
        "apiRefusals.webhookLimit" to "Un espace de travail peut avoir au plus {limit} connexions.",
        "apiRefusals.fileOnHold" to "Quelqu’un de votre équipe a signalé ce fichier. Il est bloqué. Un propriétaire ou un administrateur peut le débloquer.",
        "apiRefusals.dispatchStale" to "Le plan a changé. Rechargez l’horaire et vérifiez vos modifications.",
        "apiRefusals.dispatchLocked" to "Replanifiez explicitement le rendez-vous verrouillé avant de le déplacer.",
        "apiRefusals.dispatchOverlap" to "Cette personne a déjà du travail prévu à ce moment-là.",
        "apiRefusals.dispatchWindow" to "Le travail est en dehors des disponibilités du client.",
        "apiRefusals.dispatchTravel" to "Ce plan prévoit trop peu de temps de déplacement entre les visites.",
        "apiRefusals.taskSourceRequired" to "Choisissez un texto ou un appel comme source de la tâche.",
        "apiRefusals.dispatchAddress" to "Confirmez l’adresse de service avant de planifier la visite.",
        "apiRefusals.dispatchHours" to "Choisissez une heure dans la journée et les heures disponibles.",
        "apiRefusals.dispatchShift" to "Indiquez les heures de début et de fin du quart, puis des pauses sans chevauchement comprises dans ce quart.",
        "apiRefusals.dispatchDuration" to "Utilisez une durée de 5 minutes à 12 heures.",
        "apiRefusals.dispatchAssignee" to "Choisissez un collègue actif qui peut ouvrir cette tâche.",
        "apiRefusals.dispatchCrew" to "Une tâche peut avoir jusqu’à 10 personnes. Séparez-la en deux tâches pour en planifier plus.",
        "apiRefusals.bookingSourceCustomer" to "Une tâche créée à partir d’un texto ou d’un appel conserve son client.",
        "apiRefusals.bookingCustomerUnavailable" to "Choisissez un client ou une conversation disponible.",
        "apiRefusals.bookingConfirmationNeedsDate" to "Fixez une date pour cette tâche ouverte avant de la confirmer.",
        "apiRefusals.bookingDuePrecision" to "Indiquez une heure ou une date pour cette tâche.",
        "apiRefusals.remindersWorkspaceNotFound" to "Cet espace de travail est introuvable.",
        "apiRefusals.scheduledTextHorizon" to "Vous pouvez programmer un texto jusqu’à {days} jours à l’avance.",
        "apiRefusals.scheduledTextTooLong" to "Un texto programmé peut contenir jusqu’à {max} caractères.",
        "apiRefusals.scheduledTextQuietHours" to
            "Ce texto arrive vers {hour} h pendant les heures de silence du client. Confirmez pour le programmer quand même.",
        "apiRefusals.scheduledTextKeyUsed" to
            "Cet en-tête Idempotency-Key a déjà servi à programmer un autre texto.",
        "apiRefusals.taskCreateKeyUsed" to "Cet en-tête Idempotency-Key a déjà servi à créer une tâche.",
        "apiRefusals.registrationChanged" to
            "L’inscription a changé. Actualisez la page avant de la modifier.",
        "apiRefusals.registrationBusinessNumber" to
            "Entrez les 9 chiffres de votre numéro d’entreprise de l’ARC.",
        "apiRefusals.registrationEin" to
            "Entrez les 9 chiffres de votre EIN.",
        "apiRefusals.registrationPhone" to
            "Entrez un numéro de téléphone américain ou canadien à 10 chiffres.",
        "apiRefusals.registrationPostalCode" to
            "Entrez un code postal comme A1A 1A1.",
        "apiRefusals.registrationRegion" to
            "Entrez l’État ou la province par son nom ou ses deux lettres.",
        "apiRefusals.registrationZip" to
            "Entrez un code ZIP à 5 chiffres.",
        "apiRefusals.registrationCheckoutRequired" to
            "Terminez le paiement avant de fournir les renseignements pour l’inscription aux textos vers les États-Unis.",
        "apiRefusals.registrationSubmissionInProgress" to
            "La demande d’inscription est en cours d’envoi. Actualisez la page avant de la modifier.",
        "apiRefusals.textEnablementAlreadyPending" to
            "L’activation des textos est déjà en cours pour ce numéro.",
        "apiRefusals.textEnablementNumberInUse" to
            "Ce numéro est déjà en service sur Loonext. Vous ne pouvez pas y activer les textos de cette façon.",
        "apiRefusals.textEnablementWrongCode" to
            "Ce code ne correspond pas. Demandez un nouveau code, puis réessayez.",
        "apiRefusals.contactImportInvalidCustomFields" to
            "Les champs personnalisés doivent être dans un objet JSON contenant des valeurs textuelles.",
        "apiRefusals.contactImportTooManyOtherNumbers" to
            "La ligne {row} contient plus de {limit} autres numéros de téléphone.",
        "apiRefusals.noActiveSendingNumber" to
            "Il n’y a aucun numéro actif pour envoyer ce texto.",
        "apiRefusals.checklistLineGone" to "Quelqu’un a retiré cet élément de la liste.",
        "apiRefusals.checklistFull" to "Une liste peut avoir jusqu’à 50 éléments.",
        "apiErrors.unauthorized" to "Vous êtes déconnecté. Reconnectez-vous pour continuer.",
        "apiErrors.forbidden" to "Vous n'avez pas accès à cela.",
        "apiErrors.subscription_inactive" to "Votre abonnement n'est pas actif.",
        "apiErrors.sending_suspended" to
            "L'envoi est suspendu pour cet espace de travail. Écrivez-nous et nous réglerons cela.",
        "apiErrors.workspace_paused" to
            "Votre forfait est en pause. Reprenez-le dans la facturation pour continuer.",
        "apiErrors.usage_cap_reached" to
            "Vous avez atteint une limite de dépenses pour cette période.",
        "apiErrors.registration_pending" to "Votre inscription pour les textos est encore à l'étude.",
        "apiErrors.recipient_opted_out" to "Cette personne nous a demandé de ne plus la contacter.",
        "apiErrors.unsupported_service_code" to "Composez ce numéro sur votre téléphone.",
        "apiErrors.validation_failed" to
            "Quelque chose ne va pas dans cette demande. Vérifiez les détails et réessayez.",
        "apiErrors.not_found" to "Nous n'avons pas trouvé cela.",
        "apiErrors.conflict" to
            "Impossible dans l'état actuel. Actualisez et regardez de nouveau.",
        "apiErrors.quiet_hours_confirmation_required" to
            "C'est une heure de tranquillité chez cette personne. Confirmez pour envoyer quand même.",
        "apiErrors.mfa_required" to "La vérification en deux étapes est requise d'abord.",
        "apiErrors.mfa_challenge_required" to "Confirmez votre identité pour continuer.",
        "apiErrors.confirmation_code_required" to "Entrez le code de confirmation pour continuer.",
        "apiErrors.mfa_reprove_required" to "Confirmez de nouveau votre identité pour continuer.",
        "apiErrors.rate_limited" to "Trop de tentatives. Attendez une minute et réessayez.",
        "apiErrors.service_unavailable" to "C'est occupé en ce moment. Réessayez dans un instant.",
        "apiErrors.internal_error" to
            "Une erreur s'est produite de notre côté. Réessayez dans un instant.",
        "apiErrors.contactImportUndeclaredColumnsOne" to
            "La colonne {columns} du fichier n’a pas été déclarée. Cette importation ne devine jamais le sens d’une colonne, car traiter une colonne d’interdiction de textos comme vide pourrait envoyer un message à une personne désabonnée. Chaque colonne du fichier ({total} au total) doit être associée à un champ ou explicitement ignorée. Envoyez une valeur `{field}` par colonne au format `<index>:<field ou {ignore}>:<header>`. Aucune donnée n’a été importée.",
        "apiErrors.contactImportUndeclaredColumnsMany" to
            "Les colonnes {columns} du fichier n’ont pas été déclarées. Cette importation ne devine jamais le sens d’une colonne, car traiter une colonne d’interdiction de textos comme vide pourrait envoyer un message à une personne désabonnée. Chaque colonne du fichier ({total} au total) doit être associée à un champ ou explicitement ignorée. Envoyez une valeur `{field}` par colonne au format `<index>:<field ou {ignore}>:<header>`. Aucune donnée n’a été importée.",
        "apiErrors.contactImportUndeclaredPropertiesOne" to
            "{properties} est une propriété vCard que cette importation ne lit pas. CATEGORIES, NOTE et les paramètres de propriété peuvent contenir une consigne de ne pas envoyer de textos. Envoyez pour cette propriété une valeur `{field}` au format `<PROPERTY>:<{ignore} ou opted_out>`. Aucune donnée n’a été importée.",
        "apiErrors.contactImportUndeclaredPropertiesMany" to
            "{properties} sont des propriétés vCard que cette importation ne lit pas. CATEGORIES, NOTE et les paramètres de propriété peuvent contenir une consigne de ne pas envoyer de textos. Envoyez une valeur `{field}` par propriété au format `<PROPERTY>:<{ignore} ou opted_out>`. Aucune donnée n’a été importée.",
        "apiErrors.contactImportUndeclaredPropertiesCapped" to
            "{properties}, ainsi que {more} autres, sont des propriétés vCard que cette importation ne lit pas. CATEGORIES, NOTE et les paramètres de propriété peuvent contenir une consigne de ne pas envoyer de textos. Envoyez une valeur `{field}` par propriété au format `<PROPERTY>:<{ignore} ou opted_out>`. Aucune donnée n’a été importée.",
        "apiErrors.contactImportUnreadableFlag" to
            "La colonne d’interdiction de textos « {header} » contient des valeurs que cette importation ne peut pas interpréter comme oui ou non : {values}. Utilisez true/false (yes/no, 1/0 ou x sur les lignes à bloquer), puis recommencez l’importation. Aucune donnée n’a été importée.",
        "apiErrors.contactImportUnreadableFlagCapped" to
            "La colonne d’interdiction de textos « {header} » contient des valeurs que cette importation ne peut pas interpréter comme oui ou non : {values}, ainsi que {more} autres. Utilisez true/false (yes/no, 1/0 ou x sur les lignes à bloquer), puis recommencez l’importation. Aucune donnée n’a été importée.",
        "apiErrors.selfDowngradeAcknowledgementRequired" to
            "Confirmez que vous comprenez ce que vous perdrez avant de modifier votre propre rôle.",
        "apiErrors.withReference" to "{message} Référence {id}.",
    )
}

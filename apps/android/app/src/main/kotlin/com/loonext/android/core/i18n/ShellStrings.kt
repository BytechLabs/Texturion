package com.loonext.android.core.i18n

/**
 * #228 — the app's PLUMBING, in both languages: the shell around every screen,
 * the You sheet, the joining orientation and its notification ask, and the app
 * lock.
 *
 * These are the words nobody opens the app to read, which is exactly why they
 * matter: a French reader who meets an English tab bar, an English Sign out and
 * an English unlock screen has a French app in the middle and an English one
 * around the edges, and that reads as a translation somebody abandoned halfway.
 *
 * ## The register, and where it came from
 *
 * Quebec French, VOUVOIEMENT, accents spelled normally — the GSM-7 restriction
 * in `MessageLocale` governs the automated TEXTS, which are billed per segment,
 * and nothing on a screen is. Vocabulary held steady with web so the two clients
 * agree: texto · conversation · client · équipe · espace de travail · numéro ·
 * tâche · paramètres · boîte de réception.
 *
 * Where web has already translated the same sentence, its French is copied
 * character for character rather than written again — `apps/web/src/i18n/
 * sections/shell.ts` for the nav and the account sheet, and `.../onboarding.ts`
 * for the welcome. Two clients each having a go at "Sign out"
 * is how a product ends up with two names for one button.
 *
 * Product names (Loonext, Stripe, Telnyx, Lou), the platform's own name
 * (Android), and the carrier keywords are never translated: a carrier matches on
 * them, and a person looking for "Android" in a bug report needs to find it.
 */
object ShellStrings : AppStrings.Section {
    override val en = mapOf(
        // #228 — the notification channels. These are the app's only copy
        // that another app renders: Android shows them in system Settings →
        // Notifications, which is where somebody goes to turn one off.
        "push.channelMessagesName" to
            "Messages",
        "push.channelMessagesDesc" to
            "New texts from customers.",
        "push.channelMissedCallsName" to
            "Missed calls",
        "push.channelMissedCallsDesc" to
            "Calls to your business number that nobody picked up.",
        "push.channelTaskRemindersName" to
            "Task reminders",
        "push.channelTaskRemindersDesc" to
            "Tasks you are assigned, shortly before they are due.",
        "push.channelAssignmentsName" to
            "Assigned to you",
        "push.channelAssignmentsDesc" to
            "Conversations and tasks a teammate puts on your name.",
        "push.channelUrgentName" to
            "Urgent alerts",
        "push.channelUrgentDesc" to
            "Urgent customer texts and on-call alerts.",
        "push.channelPaymentsName" to
            "Payments and quotes",
        "push.channelPaymentsDesc" to
            "Payment updates and accepted quotes.",
        "push.channelIncomingCallsName" to
            "Incoming calls",
        "push.channelIncomingCallsDesc" to
            "Ringing calls to your business number.",
        // ── The nav pill, and what a screen reader calls it ───────────────────
        "shell.navForYou" to "For you",
        "shell.navInbox" to "Inbox",
        "shell.navLou" to "Lou",
        "shell.navMore" to "More",
        "shell.phoneLine" to "Phone line",
        "shell.allPhoneLines" to "All phone lines",
        "shell.louDescription" to "Lou writes drafts and notes for your crew. It never texts a customer by itself.",
        "shell.louLimitReached" to "This month’s limit is used up. It starts again on the 1st.",
        "shell.louNearLimit" to "{used} of {cap} used this month.",
        "shell.louBusinessLabel" to "What your business does",
        "shell.louBusinessHow" to "Lou uses this in replies. Without it, Lou never says what you offer.",
        "shell.louBusinessPlaceholder" to "For example: We paint houses in Calgary.",
        "shell.louOwnersOnly" to "Only owners and admins can change these.",
        "shell.louReplyName" to "Draft a reply",
        "shell.louReplyHow" to "In a conversation, press “{button}”. Change anything before you send.",
        "shell.louCatchUpName" to "Catch up on a long conversation",
        "shell.louCatchUpHow" to
            "Press “{button}” to see what was asked, what your crew said and what is still open. Internal notes are left out.",
        "shell.louTaskName" to "Fill in a task",
        "shell.louTaskHow" to "Make a task from a message. The address and due date it mentions are filled in for you to check.",
        "shell.louTranscriptName" to "Write out a voicemail",
        "shell.louTranscriptHow" to "Read what the caller said beside the recording, in Calls.",
        "shell.louIntakeName" to "Pick out what a caller needs",
        "shell.louIntakeHow" to "Shows the request and the address above the voicemail, so you know both before you call back.",
        "shell.louWrapupName" to "Write down your call notes",
        "shell.louWrapupHow" to
            "After a call, press the microphone in the note box and say what happened. It records only you, never the call.",
        "shell.navCalls" to "Calls",
        "shell.navTasks" to "Tasks",
        "shell.navContacts" to "Contacts",
        "shell.account" to "Account",
        "shell.accountUnread" to "Account, {count} unread notifications",

        // ── The You sheet ─────────────────────────────────────────────────────
        "shell.you" to "You",
        "shell.theme" to "Theme",
        "shell.themeSystem" to "System",
        "shell.themeLight" to "Light",
        "shell.themeDark" to "Dark",
        "shell.notifications" to "Notifications",
        "shell.settings" to "Settings",
        "shell.mfaSetupDeadline" to "Set up two-factor authentication by {when} to keep access to this workspace.",
        "shell.mfaSetupAction" to "Set up two-factor",
        "shell.signOut" to "Sign out",
        "shell.unreadNew" to "{count} new",
        "shell.workspaces" to "Workspaces",
        "shell.currentWorkspace" to "Current",
        "shell.copyNumber" to "Copy number",
        /** The clipboard's own label for what was just copied (Android 13+). */
        "shell.clipPhoneNumber" to "Phone number",
        "shell.footerVersion" to "v{version}",
        "shell.footerWorkspace" to "{name} workspace",
        /**
         * The bootstrap's own last resort, written where there is no
         * composition — see [com.loonext.android.features.shell.RootViewModel].
         * Every OTHER failure on that path renders the server's own sentence
         * verbatim, because those are the API's to word and to translate.
         */
        "shell.bootstrapFailed" to "Couldn't load your workspace.",

        // ── The app lock (#330) ───────────────────────────────────────────────
        // Never a fault, in either language: nothing has gone wrong, the person
        // turned this on, and the phone is theirs. `AppLockTest` pins that for
        // the English (it forbids "expired", "error", "failed", "invalid",
        // "denied"), so a French rewording must hold the same promise.
        "shell.lockHeadlineInbox" to "Unlock to see your inbox",
        "shell.lockHeadlineFinish" to "Unlock to finish turning this on",
        // Says whose data it is protecting, not whose fault this is.
        "shell.lockBody" to "Your customers' conversations are on this phone.",
        "shell.lockAction" to "Unlock",
        "shell.lockPromptTitle" to "Unlock Loonext",
        "shell.lockPromptSubtitle" to "Your customers' conversations are on this phone",

        /*
         * ── The joining member's orientation (#286/#521) ──────────────────────
         *
         * The website and the other phone say the same words, held together by
         * `packages/shared/src/member-orientation-copy.test.ts`.
         */
        "shell.orientationTitle" to "Welcome to {workspace}",
        "shell.orientationInbox" to "Your crew shares one inbox for every text and call.",
        "shell.orientationNumber" to "Customers see the business number, not yours.",
        "shell.orientationNotes" to "Notes are for the crew. Customers never see them.",
        "shell.orientationNotifications" to "We can notify you about the texts, calls and tasks meant for you.",
        "shell.orientationSays" to "{name} says",
        "shell.orientationTheySaid" to "They said",
        "shell.orientationStartWorking" to "Start working",

        // ── The notification ask, standalone and at the end of the flow ───────
        "shell.notificationsTurnOn" to "Turn on notifications",
        "shell.notificationsNotNow" to "Not now",
        "shell.primerTitle" to "Know when a customer texts or calls",
        "shell.primerBody" to
            "We can notify you about new texts, missed calls and tasks assigned to " +
            "you. You can change this in Settings.",

        // ── Settings › Profile: the language THIS person reads (#228) ─────────
        "shell.languageTitle" to "Your language",
        "shell.languageDescription" to
            "The language this app is drawn in for you. Everyone on the crew " +
            "picks their own, so changing it here changes nothing for anybody else.",
        "shell.languageSameAsPhone" to "Same as my phone",
        "shell.languageFollowingDevice" to "Right now that is {language}.",
        "shell.languageNotCustomers" to
            "This is not the language your customers are texted in. That one " +
            "belongs to the workspace, under Workspace.",
        "shell.languageSaved" to "Language updated.",

        // ── The FAB and the one route header that is ours ─────────────────────
        "shell.newConversation" to "New conversation",

        "shell.regBusinessDetailsNeeded" to "Enter your business details for US texting",
        "shell.regTextingDetailsNeeded" to "Finish your US texting setup",
        "shell.regFinishRegistration" to "Continue setup",
        "shell.needsYouRegistrationRejected" to "The carriers need a change before your US texts can go out",
        "shell.needsYouRegistrationSuspended" to "The carriers stopped your US texts. We're sorting it out",
        "shell.needsYouRegistrationCode" to "Enter the code we texted you to start texting the US",
        "shell.needsYouTransferRejected" to "{number} can't move yet. Your old provider needs a change",
        "shell.needsYouTransferDocuments" to "{number} can't move until you add two documents",
        "shell.needsYouTransferCampaign" to "{number} can't text yet. Your old provider still has its texting",
        "shell.needsYouTextingFailed" to "We couldn't turn on texting for {number}",
        "shell.needsYouFix" to "Fix it",
        "shell.needsYouEnterCode" to "Enter code",
        "shell.needsYouAddDocuments" to "Add them",
        "shell.needsYouSeeMore" to "See more",

        "shell.invitedTitle" to "You're invited",
        "shell.joinCompany" to "Join {company}",
        "shell.joining" to "Joining…",
        "shell.aLoonextWorkspace" to "a Loonext workspace",
        "shell.setUpOwnBusiness" to "Set up my own business",

        "shell.workspaceClosed" to "Closed",
        "shell.closedTitle" to "{name} is closed",
        "shell.closedForOwner" to
            "It will be erased on {date}. Until then you can reopen it and get everything " +
            "back, phone numbers included.",
        "shell.closedForCrew" to "The owner can reopen it until {date}. After that it is erased.",
        "shell.closedPlanRenews" to "Your plan picks up where it left off and renews on {date}.",
        "shell.reopenWorkspace" to "Reopen {name}",
        "shell.reopening" to "Reopening…",
        "shell.startNewWorkspace" to "Start a new workspace",

        /*
         * ── The update notice, and the floor (#339) ───────────────────────────
         *
         * Ported 1:1 in behaviour from web's `update-prompt.tsx`, and the French
         * is copied from `apps/web/src/i18n/sections/shell.ts` (`updateReadyTitle`,
         * `updateDismiss`, `updateBlockTitle`, `updateVersion`, `updateMinimum`).
         *
         * The one word that differs is deliberate and is not a translation
         * choice: a browser RELOADS and a phone UPDATES, so web says "Recharger"
         * where this says "Mettre à jour". A person with both devices is told
         * the same thing about the same release, in the verb their device
         * actually needs.
         */
        "shell.updateReadyTitle" to "A newer version of Loonext is ready",
        "shell.updateReadyBody" to "Update to pick up the latest fixes.",
        "shell.updateAction" to "Update",
        "shell.updateDismiss" to "Dismiss update notice",
        "shell.updateBlockTitle" to "Loonext needs an update",
        "shell.updateBlockBody" to
            "This version can no longer connect safely. Update to continue.",
        "shell.updateBlockAction" to "Update Loonext",
        // Support's first question is "what are you running", and the person
        // reading this cannot reach the settings screen that would say.
        "shell.updateVersion" to "You are on {version}",
        "shell.updateMinimum" to " · {version} or newer is required",

        /*
         * ── Handing the phone over (#330) ─────────────────────────────────────
         *
         * The English is the hand-port of `packages/shared/src/hand-over-phone.ts`
         * and `HandOverPhoneTest` holds it to that file WORD FOR WORD, so these
         * entries are a move rather than a rewrite: the English below is the
         * English that was in the Kotlin, to the character.
         *
         * The French says "quittera ce téléphone" where the English says "comes
         * off this phone" for the reason the sentence exists — the person is
         * deciding whether it is safe to hand the phone over, and the list is
         * the answer.
         */
        "shell.handOverAction" to "Hand this phone to someone else",
        "shell.handOverTitle" to "Hand this phone over?",
        "shell.handOverConfirm" to "Sign out and clear",
        "shell.handOverCancel" to "Stay signed in",
        "shell.handOverBody" to
            "You'll be signed out and everything from this workspace comes " +
            "off this phone: the conversations, your customers' details, and the " +
            "unread counts. The next person signs in as themselves.",
        // Two shapes rather than a count: "1 messages" is the shape that tells a
        // reader nobody proofread the warning they are being asked to act on.
        "shell.handOverUnsentOne" to
            "One message hasn't sent yet and will be discarded. If it matters, " +
            "stay signed in until you have signal.",
        "shell.handOverUnsentMany" to
            "{count} messages haven't sent yet and will be discarded. If they " +
            "matter, stay signed in until you have signal.",

        // ── The app lock, when the phone cannot hold one (#330) ───────────────
        "shell.lockCannotEnable" to
            "Set a screen lock, fingerprint or face unlock on this phone first.",

        /*
         * ── Full-size photos on metered data (#289) ───────────────────────────
         *
         * The hint is the one a person meets INSTEAD of a photo, so it says the
         * condition and the remedy in one line: a spinner that never resolves is
         * how a deliberate setting gets reported as a bug.
         *
         * "Wi-Fi" is the network's own name and is spelled the same in both.
         */
        "shell.meteredHint" to "You're on mobile data. Tap to load the full-size photo.",
        "shell.meteredLoad" to "Load",
        "shell.wifiOnlyLabel" to "Full-size photos on Wi-Fi only",
        "shell.offline" to "You’re offline.",
        "shell.offlineKept" to "You’re offline. What you did is saved and sends by itself.",
        "shell.serverUnreachable" to "Can’t reach Loonext right now. Trying again.",
        "shell.wifiOnlyDescription" to
            "Everything else still loads. On mobile data, tap a photo to see it full size.",
        // #721: why no phone rang, after a missed call or voicemail.
        "shell.callRoutingBlocked" to "Blocked number",
        "shell.callRoutingLineBusy" to "Number busy",
        "shell.callRoutingScreened" to "Screened as spam",
        "shell.callRoutingAfterHours" to "After hours, nobody on call",
        "shell.callRoutingPaused" to "Number paused",
        "shell.callRoutingOverCap" to "Calling limit reached",
        "shell.callRoutingNobodyReachable" to "Nobody could be rung",
        "shell.navTrash" to "Trash",
        "shell.callActionMessage" to "Message",
        "shell.copyTranscript" to "Copy transcript",
        "shell.transcriptCopied" to "Transcript copied.",
        "shell.callActionCallBack" to "Call back",
        "shell.callActionContact" to "Contact",
        "shell.callActionAddContact" to "Add contact",
        "shell.callActionTask" to "Task",
        "shell.callActionDetails" to "Details",
        "shell.callActionMessageFor" to "Message {name}",
        "shell.callActionCallBackFor" to "Call back {name}",
        "shell.howItEnded" to "How it ended",
        "shell.openConversation" to "Open the conversation",
        "shell.viewContact" to "View contact",
        "shell.allCalls" to "All calls",
        "shell.loadingCall" to "Loading call",
        "shell.voicemail" to "Voicemail",
        "shell.directionLabel" to "Direction",
        "shell.directionOutgoing" to "Outgoing",
        "shell.directionIncoming" to "Incoming",
        "shell.numberLabel" to "Number",
        "shell.placedBy" to "Placed by",
        "shell.answeredBy" to "Answered by",
        "shell.startedLabel" to "Started",
        "shell.endedLabel" to "Ended",
        "shell.callerVerified" to "Caller verified",
        "shell.callerVerifiedYes" to "Yes",
        "shell.callerVerifiedPartly" to "Partly ({attestation})",
        "shell.whyNoPhoneRang" to "Why no phone rang",
        "shell.outcomeInProgress" to "In progress",
        "shell.outcomeAnswered" to "Answered",
        "shell.outcomeNoAnswer" to "No answer",
        "shell.outcomeLeftVoicemail" to "Left a voicemail",
        "shell.outcomeMissed" to "Missed",
        "shell.callHistoryVoicemail" to "Voicemail",
        "shell.callHistoryYouCalled" to "You called",
        "shell.callHistoryPlacedBy" to "{name} called",
        "shell.callHistoryAnsweredBy" to "Answered by {name}",
        "shell.callHistoryCalling" to "Calling…",
        "shell.callDurationHours" to "{count}h",
        "shell.callDurationMinutes" to "{count}m",
        "shell.callDurationSeconds" to "{count}s",
        "shell.transcriptRecordingLost" to "They started leaving a voicemail, but the recording didn't save.",
        "shell.transcriptNoVoicemail" to "No voicemail was left on this call.",
        "shell.transcriptNoWords" to "We couldn't make out any words in this one. The recording still plays.",
        "shell.transcriptNotYet" to "This voicemail hasn't been written down yet. Playing it will do that.",
        // #725: how a call ended.
        "shell.callEndedCallerHungUp" to "The caller hung up",
        "shell.callEndedNoAnswerInTime" to "Nobody answered in time",
        "shell.callEndedDeclinedByEveryone" to "Everyone declined",
        "shell.callEndedNobodyReachable" to "Nobody could be rung",
        "shell.callEndedRejectedBlocked" to "Blocked number",
        "shell.callEndedRejectedOverLimit" to "Calling limit reached",
        "shell.callEndedLinePaused" to "Number paused",
        "shell.callEndedStuckCallCleanedUp" to "The call stopped responding and was ended",
        "shell.callEndedIntentExpired" to "The transfer timed out",
        "shell.callEndedVoicemailFailed" to "The voicemail could not record",
        "shell.callEndedCarrierRefused" to "The carrier refused the call",
        "shell.callEndedPlacerHungUp" to "Hung up on our side",
        "shell.callEndedCustomerHungUp" to "The customer hung up",
    )

    override val frCA = mapOf(
        // #228 — the notification channels. These are the app's only copy
        // that another app renders: Android shows them in system Settings →
        // Notifications, which is where somebody goes to turn one off.
        "push.channelMessagesName" to
            "Messages",
        "push.channelMessagesDesc" to
            "Nouveaux textos de vos clients.",
        "push.channelMissedCallsName" to
            "Appels manqués",
        "push.channelMissedCallsDesc" to
            "Appels à votre numéro d'affaires que personne n'a pris.",
        "push.channelTaskRemindersName" to
            "Rappels de tâches",
        "push.channelTaskRemindersDesc" to
            "Les tâches qui vous sont assignées, peu avant l'heure prévue.",
        "push.channelAssignmentsName" to
            "Assigné à vous",
        "push.channelAssignmentsDesc" to
            "Les conversations et les tâches qu'un collègue met à votre nom.",
        "push.channelUrgentName" to
            "Alertes urgentes",
        "push.channelUrgentDesc" to
            "Textos urgents des clients et alertes de garde.",
        "push.channelPaymentsName" to
            "Paiements et soumissions",
        "push.channelPaymentsDesc" to
            "Mises à jour sur les paiements et soumissions acceptées.",
        "push.channelIncomingCallsName" to
            "Appels entrants",
        "push.channelIncomingCallsDesc" to
            "Appels en sonnerie vers votre numéro d'affaires.",
        "shell.navForYou" to "Pour vous",
        "shell.navInbox" to "Boîte de réception",
        "shell.navLou" to "Lou",
        "shell.navMore" to "Plus",
        "shell.phoneLine" to "Ligne téléphonique",
        "shell.allPhoneLines" to "Toutes les lignes",
        "shell.louDescription" to "Lou rédige des brouillons et des notes pour votre équipe. Il n’écrit jamais à un client de lui-même.",
        "shell.louLimitReached" to "La limite de ce mois-ci est atteinte. Le compte repart le 1er.",
        "shell.louNearLimit" to "{used} sur {cap} utilisés ce mois-ci.",
        "shell.louBusinessLabel" to "Ce que fait votre entreprise",
        "shell.louBusinessHow" to
            "Lou s’en sert dans ses réponses. Sans cette phrase, il ne dit jamais ce que vous offrez.",
        "shell.louBusinessPlaceholder" to "Par exemple : Nous peignons des maisons à Calgary.",
        "shell.louOwnersOnly" to "Seuls les propriétaires et les administrateurs peuvent modifier ces réglages.",
        "shell.louReplyName" to "Rédiger une réponse",
        "shell.louReplyHow" to "Dans une conversation, appuyez sur « {button} ». Modifiez ce que vous voulez avant d’envoyer.",
        "shell.louCatchUpName" to "Résumer une longue conversation",
        "shell.louCatchUpHow" to
            "Appuyez sur « {button} » pour voir ce qui a été demandé, ce que votre équipe a répondu et ce qui reste à régler. Les notes internes sont laissées de côté.",
        "shell.louTaskName" to "Remplir une tâche",
        "shell.louTaskHow" to "Créez une tâche à partir d’un message. L’adresse et la date qu’il mentionne sont remplies, à vérifier.",
        "shell.louTranscriptName" to "Transcrire un message vocal",
        "shell.louTranscriptHow" to "Lisez ce que l’appelant a dit à côté de l’enregistrement, dans Appels.",
        "shell.louIntakeName" to "Dégager la demande d’un appelant",
        "shell.louIntakeHow" to "Affiche la demande et l’adresse au-dessus du message vocal, pour les connaître avant de rappeler.",
        "shell.louWrapupName" to "Noter votre appel",
        "shell.louWrapupHow" to
            "Après un appel, appuyez sur le micro dans la zone de note et dites ce qui s’est passé. Il n’enregistre que vous, jamais l’appel.",
        "shell.navCalls" to "Appels",
        "shell.navTasks" to "Tâches",
        "shell.navContacts" to "Contacts",
        "shell.account" to "Compte",
        "shell.accountUnread" to "Compte, {count} notifications non lues",

        "shell.you" to "Vous",
        "shell.theme" to "Thème",
        "shell.themeSystem" to "Système",
        "shell.themeLight" to "Clair",
        "shell.themeDark" to "Sombre",
        "shell.notifications" to "Notifications",
        "shell.settings" to "Paramètres",
        "shell.mfaSetupDeadline" to "Configurez l’authentification à deux facteurs avant le {when} pour garder accès à cet espace.",
        "shell.mfaSetupAction" to "Configurer l’authentification",
        "shell.signOut" to "Se déconnecter",
        "shell.unreadNew" to "{count} nouvelles",
        "shell.workspaces" to "Espaces de travail",
        "shell.currentWorkspace" to "Actuel",
        "shell.copyNumber" to "Copier le numéro",
        "shell.clipPhoneNumber" to "Numéro de téléphone",
        "shell.footerVersion" to "v{version}",
        "shell.footerWorkspace" to "espace de travail {name}",
        "shell.bootstrapFailed" to
            "Impossible de charger votre espace de travail.",

        "shell.lockHeadlineInbox" to
            "Déverrouillez pour voir votre boîte de réception",
        "shell.lockHeadlineFinish" to "Déverrouillez pour terminer l'activation",
        "shell.lockBody" to "Les conversations de vos clients sont sur ce téléphone.",
        "shell.lockAction" to "Déverrouiller",
        "shell.lockPromptTitle" to "Déverrouiller Loonext",
        "shell.lockPromptSubtitle" to
            "Les conversations de vos clients sont sur ce téléphone",

        "shell.orientationTitle" to "Bienvenue chez {workspace}",
        "shell.orientationInbox" to "Votre équipe partage une seule boîte de réception pour les textos et les appels.",
        "shell.orientationNumber" to "Les clients voient le numéro de l'entreprise, pas le vôtre.",
        "shell.orientationNotes" to "Les notes sont pour l'équipe. Les clients ne les voient jamais.",
        "shell.orientationNotifications" to
            "Nous pouvons vous aviser des textos, des appels et des tâches qui vous concernent.",
        "shell.orientationSays" to "{name} dit",
        "shell.orientationTheySaid" to "On a écrit",
        "shell.orientationStartWorking" to "Commencer à travailler",

        "shell.notificationsTurnOn" to "Activer les notifications",
        "shell.notificationsNotNow" to "Pas maintenant",
        "shell.primerTitle" to "Sachez quand un client vous écrit ou vous appelle",
        "shell.primerBody" to
            "Nous pouvons vous aviser des nouveaux textos, des appels manqués et des " +
            "tâches qui vous sont assignées. Vous pouvez changer cela dans les " +
            "paramètres.",

        "shell.languageTitle" to "Votre langue",
        "shell.languageDescription" to
            "La langue dans laquelle cette application vous est présentée. Chaque " +
            "membre de l'équipe choisit la sienne, alors la changer ici ne change " +
            "rien pour les autres.",
        "shell.languageSameAsPhone" to "Comme mon téléphone",
        "shell.languageFollowingDevice" to "En ce moment, c'est {language}.",
        "shell.languageNotCustomers" to
            "Ce n'est pas la langue des textos envoyés à vos clients. Celle-là " +
            "appartient à l'espace de travail, sous Espace de travail.",
        "shell.languageSaved" to "Langue mise à jour.",

        "shell.newConversation" to "Nouvelle conversation",

        "shell.regBusinessDetailsNeeded" to "Fournissez les renseignements sur votre entreprise pour les textos vers les États-Unis",
        "shell.regTextingDetailsNeeded" to "Terminez la configuration des textos vers les États-Unis",
        "shell.regFinishRegistration" to "Continuer la configuration",
        "shell.needsYouRegistrationRejected" to "Les fournisseurs demandent une correction avant vos textos vers les États-Unis",
        "shell.needsYouRegistrationSuspended" to "Les fournisseurs ont arrêté vos textos vers les États-Unis. Nous nous en occupons",
        "shell.needsYouRegistrationCode" to "Entrez le code reçu par texto pour texter aux États-Unis",
        "shell.needsYouTransferRejected" to "{number} est bloqué en route. Votre ancien fournisseur demande une correction",
        "shell.needsYouTransferDocuments" to "Il manque deux documents pour transférer {number}",
        "shell.needsYouTransferCampaign" to "{number} ne peut pas encore texter. Votre ancien fournisseur retient ses textos",
        "shell.needsYouTextingFailed" to "Les textos n'ont pas pu être activés pour {number}",
        "shell.needsYouFix" to "Corriger",
        "shell.needsYouEnterCode" to "Entrer le code",
        "shell.needsYouAddDocuments" to "Les ajouter",
        "shell.needsYouSeeMore" to "En savoir plus",

        "shell.invitedTitle" to "Vous êtes invité",
        "shell.joinCompany" to "Rejoindre {company}",
        "shell.joining" to "Adhésion…",
        "shell.aLoonextWorkspace" to "un espace de travail Loonext",
        "shell.setUpOwnBusiness" to "Configurer ma propre entreprise",

        "shell.workspaceClosed" to "Fermé",
        "shell.closedTitle" to "{name} est fermé",
        "shell.closedForOwner" to
            "Cet espace de travail sera effacé le {date}. D’ici là, vous pouvez le rouvrir " +
            "et tout retrouver, y compris vos numéros de téléphone.",
        "shell.closedForCrew" to
            "Le propriétaire peut le rouvrir jusqu’au {date}. Ensuite, il sera effacé.",
        "shell.closedPlanRenews" to "Votre forfait reprend là où il en était et se renouvelle le {date}.",
        "shell.reopenWorkspace" to "Rouvrir {name}",
        "shell.reopening" to "Réouverture…",
        "shell.startNewWorkspace" to "Créer un nouvel espace de travail",

        // ── The update notice, and the floor (#339) ───────────────────────────
        // Copied from web's `i18n/sections/shell.ts`, except the verb: web
        // reloads a tab, this updates an app.
        "shell.updateReadyTitle" to "Une nouvelle version de Loonext est prête",
        "shell.updateReadyBody" to
            "Mettez à jour pour obtenir les derniers correctifs.",
        "shell.updateAction" to "Mettre à jour",
        "shell.updateDismiss" to "Masquer l'avis de mise à jour",
        "shell.updateBlockTitle" to "Loonext a besoin d'une mise à jour",
        "shell.updateBlockBody" to
            "Cette version ne peut plus se connecter en toute sécurité. " +
            "Mettez à jour pour continuer.",
        "shell.updateBlockAction" to "Mettre à jour Loonext",
        "shell.updateVersion" to "Vous utilisez {version}",
        "shell.updateMinimum" to " · {version} ou plus récente est requise",

        // ── Handing the phone over (#330) ─────────────────────────────────────
        "shell.handOverAction" to "Confier ce téléphone à quelqu'un d'autre",
        "shell.handOverTitle" to "Confier ce téléphone ?",
        "shell.handOverConfirm" to "Se déconnecter et tout effacer",
        "shell.handOverCancel" to "Rester connecté",
        "shell.handOverBody" to
            "Vous serez déconnecté et tout ce qui vient de cet espace de travail " +
            "quittera ce téléphone : les conversations, les coordonnées de vos " +
            "clients et les compteurs de messages non lus. La prochaine personne " +
            "se connectera en son propre nom.",
        "shell.handOverUnsentOne" to
            "Un message n'est pas encore envoyé et sera supprimé. Si c'est " +
            "important, restez connecté jusqu'à ce que vous ayez du signal.",
        "shell.handOverUnsentMany" to
            "{count} messages ne sont pas encore envoyés et seront supprimés. " +
            "Si c'est important, restez connecté jusqu'à ce que vous ayez du signal.",

        // ── The app lock, when the phone cannot hold one (#330) ───────────────
        "shell.lockCannotEnable" to
            "Configurez d'abord un verrouillage d'écran, une empreinte digitale ou la " +
            "reconnaissance faciale sur ce téléphone.",

        // ── Full-size photos on metered data (#289) ───────────────────────────
        "shell.meteredHint" to
            "Vous êtes sur les données mobiles. Touchez pour charger la photo " +
            "en pleine résolution.",
        "shell.meteredLoad" to "Charger",
        "shell.wifiOnlyLabel" to "Photos en pleine résolution sur Wi-Fi seulement",
        "shell.offline" to "Vous êtes hors ligne.",
        "shell.offlineKept" to "Vous êtes hors ligne. Ce que vous avez fait est gardé et partira tout seul.",
        "shell.serverUnreachable" to "Impossible de joindre Loonext pour l’instant. Nouvel essai en cours.",
        "shell.wifiOnlyDescription" to
            "Tout le reste se charge. Sur les données mobiles, touchez une photo pour la " +
            "voir en pleine résolution.",
        "shell.callRoutingBlocked" to "Numéro bloqué",
        "shell.callRoutingLineBusy" to "Ligne occupée",
        "shell.callRoutingScreened" to "Filtré comme pourriel",
        "shell.callRoutingAfterHours" to "Hors des heures, personne de garde",
        "shell.callRoutingPaused" to "Ligne en pause",
        "shell.callRoutingOverCap" to "Limite d'appels atteinte",
        "shell.callRoutingNobodyReachable" to "Aucun téléphone n'a pu sonner",
        "shell.navTrash" to "Corbeille",
        "shell.callActionMessage" to "Texto",
        "shell.copyTranscript" to "Copier la transcription",
        "shell.transcriptCopied" to "Transcription copiée.",
        "shell.callActionCallBack" to "Rappeler",
        "shell.callActionContact" to "Contact",
        "shell.callActionAddContact" to "Ajouter le contact",
        "shell.callActionTask" to "Tâche",
        "shell.callActionDetails" to "Détails",
        "shell.callActionMessageFor" to "Envoyer un texto à {name}",
        "shell.callActionCallBackFor" to "Rappeler {name}",
        "shell.howItEnded" to "Comment il s'est terminé",
        "shell.openConversation" to "Ouvrir la conversation",
        "shell.viewContact" to "Voir le contact",
        "shell.allCalls" to "Tous les appels",
        "shell.loadingCall" to "Chargement de l'appel",
        "shell.voicemail" to "Message vocal",
        "shell.directionLabel" to "Sens",
        "shell.directionOutgoing" to "Sortant",
        "shell.directionIncoming" to "Entrant",
        "shell.numberLabel" to "Numéro",
        "shell.placedBy" to "Placé par",
        "shell.answeredBy" to "Répondu par",
        "shell.startedLabel" to "Début",
        "shell.endedLabel" to "Fin",
        "shell.callerVerified" to "Appelant vérifié",
        "shell.callerVerifiedYes" to "Oui",
        "shell.callerVerifiedPartly" to "Partiellement ({attestation})",
        "shell.whyNoPhoneRang" to "Pourquoi aucun téléphone n'a sonné",
        "shell.outcomeInProgress" to "En cours",
        "shell.outcomeAnswered" to "Répondu",
        "shell.outcomeNoAnswer" to "Sans réponse",
        "shell.outcomeLeftVoicemail" to "A laissé un message vocal",
        "shell.outcomeMissed" to "Manqué",
        "shell.callHistoryVoicemail" to "Message vocal",
        "shell.callHistoryYouCalled" to "Vous avez appelé",
        "shell.callHistoryPlacedBy" to "{name} a appelé",
        "shell.callHistoryAnsweredBy" to "Répondu par {name}",
        "shell.callHistoryCalling" to "Appel en cours…",
        "shell.callDurationHours" to "{count} h",
        "shell.callDurationMinutes" to "{count} min",
        "shell.callDurationSeconds" to "{count} s",
        "shell.transcriptRecordingLost" to "Le client a commencé à laisser un message vocal, mais l'enregistrement n'a pas été conservé.",
        "shell.transcriptNoVoicemail" to "Aucun message vocal n'a été laissé sur cet appel.",
        "shell.transcriptNoWords" to "Nous n'avons distingué aucun mot dans celui-ci. L'enregistrement se lit toujours.",
        "shell.transcriptNotYet" to "Ce message vocal n'a pas encore été transcrit. Le lire s'en chargera.",
        "shell.callEndedCallerHungUp" to "L'appelant a raccroché",
        "shell.callEndedNoAnswerInTime" to "Personne n'a répondu à temps",
        "shell.callEndedDeclinedByEveryone" to "Tout le monde a refusé",
        "shell.callEndedNobodyReachable" to "Aucun téléphone n'a pu sonner",
        "shell.callEndedRejectedBlocked" to "Numéro bloqué",
        "shell.callEndedRejectedOverLimit" to "Limite d'appels atteinte",
        "shell.callEndedLinePaused" to "Ligne en pause",
        "shell.callEndedStuckCallCleanedUp" to "L'appel ne répondait plus et a été terminé",
        "shell.callEndedIntentExpired" to "Le transfert a expiré",
        "shell.callEndedVoicemailFailed" to "Le message vocal n'a pas pu être enregistré",
        "shell.callEndedCarrierRefused" to "L'opérateur a refusé l'appel",
        "shell.callEndedPlacerHungUp" to "Raccroché de notre côté",
        "shell.callEndedCustomerHungUp" to "Le client a raccroché",
    )
}

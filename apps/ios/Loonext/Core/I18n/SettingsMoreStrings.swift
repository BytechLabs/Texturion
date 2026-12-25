import Foundation

/// #228 — the settings screens, N–Z: numbers, transfers, ownership, the US
/// registration, the account, notifications, on-call and referrals.
///
/// The twin of `SettingsMoreStrings.kt`, key for key. `SettingsStrings` holds
/// A–M; the split is the same one Android made, so a translator working a
/// screen finds its strings in the file with the same name.
///
/// The register is `CommonStrings`': Quebec French, VOUVOIEMENT, accents spelled
/// normally, a normal space before the high punctuation. Product names (Loonext,
/// Stripe, Telnyx, Lou) and the carrier keywords (STOP / HELP / START / URGENT)
/// are never translated.
///
/// ## Why this file exists as its own commit
///
/// The screens here were converted to `AppStrings.translate` before this
/// section was written, and `translate` resolves
/// `table(locale)[key] ?? en[key] ?? key` — so every one of these keys rendered
/// its own name, and the settings screens displayed the literal text
/// `settingsMore.signOut`. Nothing threw and no test failed: the hardcoded-string
/// ledger counts literals REMOVED, and a converted-but-undefined key is the
/// absence of a literal. `scripts/check-ios-catalogue-keys.mjs` checks that
/// each key used by a screen has a translation in both languages.
///
/// ## Why the maps are assembled from per-surface pieces
///
/// The same reason `SettingsStrings` gives: one dictionary literal of this many
/// pairs is a type-checking bill Swift sends at build time, and a merge conflict
/// for every agent working on a settings screen. Each surface is its own
/// `private let` with an explicit type, and the two public maps are their sum.

enum SettingsMoreStrings {
    static let section = AppStrings.Section(
        name: "SettingsMoreStrings",
        en: settingsMoreEnglish,
        frCA: settingsMoreFrench
    )
}

/// Fold the per-surface maps into one. Spelled out rather than chained, for the
/// reason `SettingsStrings` gives: this file cannot be compiled on the machine
/// it was written on, so nothing is left to inference.
private func settingsMoreFolded(_ parts: [[String: String]]) -> [String: String] {
    var out: [String: String] = [:]
    for part in parts {
        for (key, value) in part { out[key] = value }
    }
    return out
}

private let settingsMoreEnglish: [String: String] = settingsMoreFolded([
    settingsMoreNumbersEn,
    settingsMorePortEn,
    settingsMoreIdentityEn,
    settingsMoreHoursEn,
    settingsMorePickerEn,
    settingsMoreOwnershipEn,
    settingsMoreRegistrationEn,
    settingsMoreProfileEn,
    settingsMoreNotificationsEn,
    settingsMoreOncallEn,
    settingsMorePrepaidYearEn,
    settingsMoreReferralEn,
    settingsMoreIosOnlyEn,
    settingsMoreIosDocsEn,
    settingsMoreIosRejectionEn,
    settingsMoreIosEmergencyEn,
    settingsMoreIosRemindersEn,
    settingsMoreIosHelpEn,
    settingsMoreIosHomeEn,
    settingsMoreIosWhatsNewEn,
    settingsMoreIosTwoFactorEn,
    settingsMoreIosTeamEn,
    settingsMoreIosTagsEn,
    settingsMoreIosTemplatesEn,
    settingsMoreIosGreetingEn,
    settingsMoreIosTextEnableEn,
    settingsMoreIosRegistrationEn,
    settingsMoreIosPortEn,
    settingsMoreIosExportEn,
    settingsMoreIosNumbersEn,
])

private let settingsMoreFrench: [String: String] = settingsMoreFolded([
    settingsMoreNumbersFr,
    settingsMorePortFr,
    settingsMoreIdentityFr,
    settingsMoreHoursFr,
    settingsMorePickerFr,
    settingsMoreOwnershipFr,
    settingsMoreRegistrationFr,
    settingsMoreProfileFr,
    settingsMoreNotificationsFr,
    settingsMoreOncallFr,
    settingsMorePrepaidYearFr,
    settingsMoreReferralFr,
    settingsMoreIosOnlyFr,
    settingsMoreIosDocsFr,
    settingsMoreIosRejectionFr,
    settingsMoreIosEmergencyFr,
    settingsMoreIosRemindersFr,
    settingsMoreIosHelpFr,
    settingsMoreIosHomeFr,
    settingsMoreIosWhatsNewFr,
    settingsMoreIosTwoFactorFr,
    settingsMoreIosTeamFr,
    settingsMoreIosTagsFr,
    settingsMoreIosTemplatesFr,
    settingsMoreIosGreetingFr,
    settingsMoreIosTextEnableFr,
    settingsMoreIosRegistrationFr,
    settingsMoreIosPortFr,
    settingsMoreIosExportFr,
    settingsMoreIosNumbersFr,
])

// --------------------------------------------------------------------------
// Settings → the numbers list
// --------------------------------------------------------------------------

private let settingsMoreNumbersEn: [String: String] = [
    "settingsMore.aNumber": "A number",
    "settingsMore.accessUpdated": "Access to {number} updated.",
    "settingsMore.addNumber": "Add a number",
    "settingsMore.addNumberNew": "Get a new number",
    "settingsMore.addNumberNewIncluded": "Included in your plan.",
    "settingsMore.addNumberNewPrice": "{price} a month.",
    "settingsMore.addNumberPaidNote":
        "{price} a month, charged from today. All your numbers share your plan's messages.",
    "settingsMore.addNumberBringNote": "Free. It keeps working until the switch.",
    "settingsMore.addNumberLandline": "Add texting to a landline",
    "settingsMore.addNumberLandlineNote": "Calls stay with your current carrier.",
    "settingsMore.addNumberNeedsRoom":
        "To bring a number or add texting to a landline, you need a free number in your "
        + "plan. They're all in use.",
    "settingsMore.addNumberAllInUse": "Your plan's numbers are all in use. {reason}",
    "settingsMore.seePlans": "See plans",
    "settingsMore.adminsAlwaysUse": "Owners and admins can always use every number.",
    "settingsMore.areaCodeIs": "Area code {areaCode}",
    "settingsMore.chooseNumber": "Choose a number",
    "settingsMore.chooseNumberFinish": "Choose a number to finish setup",
    "settingsMore.codeSent": "Sent. Check your email.",
    "settingsMore.copyNumber": "Copy number",
    "settingsMore.keepNumber": "Keep the number",
    "settingsMore.noMembersToPick":
        "No active members to pick. Everyone else on the team is an owner or "
        + "admin.",
    "settingsMore.noNumberYet":
        "No number yet. It's created automatically when your subscription "
        + "starts.",
    "settingsMore.numberBeingSetUp": "Your number is being set up.",
    "settingsMore.numberCopied": "Number copied.",
    "settingsMore.numberReleased": "{number} released.",
    "settingsMore.numberUnreliable": "Messages from this number aren't arriving reliably",
    "settingsMore.pickAtLeastOne": "Pick at least one person, or choose Everyone.",
    "settingsMore.release": "Release",
    "settingsMore.releaseConfirm": "Release number",
    "settingsMore.releaseTitle": "Release {number}?",
    "settingsMore.setupRestarted": "Setup restarted. You won't be charged again.",
    "settingsMore.statusActionNeeded": "Action needed",
    "settingsMore.statusFailed": "Couldn't set up",
    "settingsMore.statusSettingUp": "Setting up",
    "settingsMore.statusOnHold": "On hold",
    "settingsMore.teammate": "Teammate",
    "settingsMore.thisNumber": "this number",
    "settingsMore.typeToConfirm": "Type {text} to confirm",
    "settingsMore.whatYouReach": "What you can reach",
    "settingsMore.whatYouReachDesc":
        "Some of this workspace's numbers are not shared with you. Here is "
        + "which, and what decided it.",
    "settingsMore.whoCanUse": "Who can use this number",
    "settingsMore.whoCanUseNumber": "Who can use {number}?",
    "settingsMore.yourNumber": "Your number",
]

private let settingsMoreNumbersFr: [String: String] = [
    "settingsMore.aNumber": "Un numéro",
    "settingsMore.accessUpdated": "L'accès à {number} a été mis à jour.",
    "settingsMore.addNumber": "Ajouter un numéro",
    "settingsMore.addNumberNew": "Obtenir un nouveau numéro",
    "settingsMore.addNumberNewIncluded": "Inclus dans votre forfait.",
    "settingsMore.addNumberNewPrice": "{price} par mois.",
    "settingsMore.addNumberPaidNote":
        "{price} par mois, facturé dès aujourd'hui. Tous vos numéros partagent les messages "
        + "de votre forfait.",
    "settingsMore.addNumberBringNote": "Gratuit. Il continue de fonctionner jusqu'au transfert.",
    "settingsMore.addNumberLandline": "Ajouter les textos à une ligne fixe",
    "settingsMore.addNumberLandlineNote": "Les appels restent chez votre fournisseur actuel.",
    "settingsMore.addNumberNeedsRoom":
        "Pour amener un numéro ou ajouter les textos à une ligne fixe, il vous faut un "
        + "numéro libre dans votre forfait. Ils sont tous utilisés.",
    "settingsMore.addNumberAllInUse": "Les numéros de votre forfait sont tous utilisés. {reason}",
    "settingsMore.seePlans": "Voir les forfaits",
    "settingsMore.adminsAlwaysUse":
        "Les propriétaires et les admins peuvent toujours utiliser chaque "
        + "numéro.",
    "settingsMore.areaCodeIs": "Indicatif {areaCode}",
    "settingsMore.chooseNumber": "Choisir un numéro",
    "settingsMore.chooseNumberFinish": "Choisir un numéro pour terminer la configuration",
    "settingsMore.codeSent": "Envoyé. Vérifiez vos courriels.",
    "settingsMore.copyNumber": "Copier le numéro",
    "settingsMore.keepNumber": "Garder le numéro",
    "settingsMore.noMembersToPick":
        "Aucun membre actif à choisir. Tous les autres membres de l'équipe "
        + "sont propriétaires ou admins.",
    "settingsMore.noNumberYet":
        "Aucun numéro pour l'instant. Il est créé automatiquement au début de "
        + "votre abonnement.",
    "settingsMore.numberBeingSetUp": "Votre numéro est en cours de configuration.",
    "settingsMore.numberCopied": "Numéro copié.",
    "settingsMore.numberReleased": "{number} libéré.",
    "settingsMore.numberUnreliable": "Les textos de ce numéro n'arrivent pas de façon fiable",
    "settingsMore.pickAtLeastOne":
        "Choisissez au moins une personne, ou sélectionnez Tout le monde.",
    "settingsMore.release": "Libérer",
    "settingsMore.releaseConfirm": "Libérer le numéro",
    "settingsMore.releaseTitle": "Libérer {number} ?",
    "settingsMore.setupRestarted":
        "Configuration relancée. Vous ne serez pas facturé de nouveau.",
    "settingsMore.statusActionNeeded": "Action requise",
    "settingsMore.statusFailed": "Configuration impossible",
    "settingsMore.statusSettingUp": "Configuration en cours",
    "settingsMore.statusOnHold": "En attente",
    "settingsMore.teammate": "Coéquipier",
    "settingsMore.thisNumber": "ce numéro",
    "settingsMore.typeToConfirm": "Tapez {text} pour confirmer",
    "settingsMore.whatYouReach": "Ce que vous pouvez joindre",
    "settingsMore.whatYouReachDesc":
        "Certains numéros de cet espace de travail ne sont pas partagés avec "
        + "vous. Voici lesquels, et ce qui l'a décidé.",
    "settingsMore.whoCanUse": "Qui peut utiliser ce numéro",
    "settingsMore.whoCanUseNumber": "Qui peut utiliser {number} ?",
    "settingsMore.yourNumber": "Votre numéro",
]

// --------------------------------------------------------------------------
// Settings → bringing a number in
// --------------------------------------------------------------------------

private let settingsMorePortEn: [String: String] = [
    "settingsMore.accountHolder": "Account holder",
    "settingsMore.accountNumber": "Account number",
    "settingsMore.authorizedPerson": "Authorized person",
    "settingsMore.beforeSwitch": "Before your number switches",
    "settingsMore.bridgeNumber": "Temporary number while you wait: {number}.",
    "settingsMore.bringNumber": "Bring your existing number",
    "settingsMore.portTransferring": "Transferring to Loonext",
    "settingsMore.portSwitchDateUnknown": "your switch-over date",
    "settingsMore.portStepSubmittedLabel": "Transfer requested",
    "settingsMore.portStepDateConfirmedLabel": "Switch-over date confirmed",
    "settingsMore.portStepNumberSwitchedLabel": "Number switched",
    "settingsMore.portStepTextingLiveLabel": "Texting live",
    "settingsMore.portStepDone": ", done",
    "settingsMore.portStepInProgress": ", in progress",
    "settingsMore.portStepUpcoming": ", upcoming",
    "settingsMore.portStateSubmitted":
        "Transfer in progress. We've sent the request to your current carrier. They usually "
        + "respond within a couple of business days. Your number still works on your old "
        + "carrier for now.",
    "settingsMore.portStateFocConfirmed":
        "Locked in. Your number switches to Loonext on {date}. Nothing works differently "
        + "until then. We'll email you when it switches.",
    "settingsMore.portStateNumberSwitched":
        "Your number moved to Loonext. We're turning on texting now, usually about 10 "
        + "minutes, occasionally a business day or two. We'll email you the moment it's ready.",
    "settingsMore.portStateMessagingException":
        "Your number moved over, but texting is taking a bit longer. Your old provider "
        + "hasn't released the texting routing yet. We're escalating with the carrier on your "
        + "behalf; this usually clears within a business day or two and there's nothing you "
        + "need to do.",
    "settingsMore.portStateAssignmentBlocked":
        "One more step: ask your previous texting provider to remove {number} from their "
        + "carrier campaign, then we'll finish connecting it. We'll retry automatically once "
        + "they do.",
    "settingsMore.portStateDocumentsPending":
        "Almost there. Upload your signed authorization (LOA) and a recent bill, then submit "
        + "the transfer to your carrier.",
    "settingsMore.portOwnerSubmits":
        "An owner or admin uploads the documents and submits the transfer.",
    "settingsMore.portAskOwnerToFix":
        "Ask an owner or admin to fix the flagged details and resubmit.",
    "settingsMore.canBeTransferred": "{number} can be transferred.",
    "settingsMore.cancelTransfer": "Cancel transfer",
    "settingsMore.cancelTransferBody":
        "Your number stays with your current carrier and nothing changes "
        + "there. You can start a new transfer any time.",
    "settingsMore.cancelTransferTitle": "Cancel this transfer?",
    "settingsMore.city": "City",
    "settingsMore.enterFullNanp": "Enter a full 10-digit US or Canadian number.",
    "settingsMore.fixResubmit": "Fix and resubmit",
    "settingsMore.keepItGoing": "Keep it going",
    "settingsMore.mayNotText":
        "Heads up: this number may not support texting after the transfer. "
        + "Calls will still work.",
    "settingsMore.notPortable": "That number can't be transferred automatically.",
    "settingsMore.numberToTransfer": "Number to transfer",
    "settingsMore.phoneSample": "(416) 555-0182",
    "settingsMore.portDocsNote": "PDF, PNG, or JPEG, up to 10 MB each.",
    "settingsMore.portDocCaTemplate": "Download the Canadian authorization template",
    "settingsMore.portFormIntro":
        "Enter these exactly as they appear on your current carrier's bill. "
        + "Mismatches are the top cause of rejections.",
    "settingsMore.portWirelessNote":
        "Get the transfer PIN for this mobile number from your current carrier.",
    "settingsMore.reenterSecrets":
        "The account number and PIN are never shown back for security. "
        + "Re-enter them.",
    "settingsMore.streetAddress": "Street address",
    "settingsMore.transferCancelled": "Transfer cancelled.",
    "settingsMore.transferCreated": "Transfer created. Upload the two documents to submit it.",
    "settingsMore.transferPin": "Transfer PIN",
    "settingsMore.transferResubmitted": "Transfer resubmitted.",
    "settingsMore.transferSubmitted": "Transfer submitted to the carriers.",
    "settingsMore.uploading": "Uploading…",
    "settingsMore.wantBridge": "Give me a temporary number while it transfers",
    "settingsMore.wantBridgeSupporting":
        "Optional. Texting starts right away on the temporary number; your "
        + "own number takes over when the transfer completes.",
    "settingsMore.wirelessRequires":
        "It's a mobile number, so a transfer PIN and ID check are required.",
]

private let settingsMorePortFr: [String: String] = [
    "settingsMore.accountHolder": "Titulaire du compte",
    "settingsMore.accountNumber": "Numéro de compte",
    "settingsMore.authorizedPerson": "Personne autorisée",
    "settingsMore.beforeSwitch": "Avant la bascule de votre numéro",
    "settingsMore.bridgeNumber": "Numéro temporaire pendant l'attente : {number}.",
    "settingsMore.bringNumber": "Amener votre numéro actuel",
    "settingsMore.portTransferring": "Transfert vers Loonext en cours",
    "settingsMore.portSwitchDateUnknown": "votre date de basculement",
    "settingsMore.portStepSubmittedLabel": "Transfert demandé",
    "settingsMore.portStepDateConfirmedLabel": "Date de basculement confirmée",
    "settingsMore.portStepNumberSwitchedLabel": "Numéro basculé",
    "settingsMore.portStepTextingLiveLabel": "Textos en service",
    "settingsMore.portStepDone": ", terminé",
    "settingsMore.portStepInProgress": ", en cours",
    "settingsMore.portStepUpcoming": ", à venir",
    "settingsMore.portStateSubmitted":
        "Transfert en cours. Nous avons envoyé la demande à votre fournisseur actuel. Il "
        + "répond habituellement en deux jours ouvrables. Votre numéro fonctionne encore chez "
        + "votre ancien fournisseur pour l'instant.",
    "settingsMore.portStateFocConfirmed":
        "C'est confirmé. Votre numéro passe à Loonext le {date}. Rien ne change d'ici là. "
        + "Nous vous écrirons au moment du basculement.",
    "settingsMore.portStateNumberSwitched":
        "Votre numéro est passé à Loonext. Nous activons les textos, généralement en une "
        + "dizaine de minutes, parfois en un ou deux jours ouvrables. Nous vous écrirons dès "
        + "que ce sera prêt.",
    "settingsMore.portStateMessagingException":
        "Votre numéro a été transféré, mais les textos prennent un peu plus de temps. Votre "
        + "ancien fournisseur n'a pas encore libéré l'acheminement des textos. Nous faisons le "
        + "suivi auprès du fournisseur pour vous ; cela se règle habituellement en un ou deux "
        + "jours ouvrables et vous n'avez rien à faire.",
    "settingsMore.portStateAssignmentBlocked":
        "Une dernière étape : demandez à votre ancien fournisseur de textos de retirer le "
        + "{number} de sa campagne, puis nous terminerons le raccordement. Nous réessaierons "
        + "automatiquement dès que ce sera fait.",
    "settingsMore.portStateDocumentsPending":
        "Presque terminé. Téléversez votre autorisation signée (LOA) et une facture récente, "
        + "puis envoyez le transfert à votre fournisseur.",
    "settingsMore.portOwnerSubmits":
        "Un propriétaire ou un administrateur téléverse les documents et envoie le transfert.",
    "settingsMore.portAskOwnerToFix":
        "Demandez à un propriétaire ou à un administrateur de corriger les renseignements "
        + "signalés et de renvoyer la demande.",
    "settingsMore.canBeTransferred": "{number} peut être transféré.",
    "settingsMore.cancelTransfer": "Annuler le transfert",
    "settingsMore.cancelTransferBody":
        "Votre numéro reste chez votre fournisseur actuel et rien n'y change. "
        + "Vous pouvez démarrer un nouveau transfert à tout moment.",
    "settingsMore.cancelTransferTitle": "Annuler ce transfert ?",
    "settingsMore.city": "Ville",
    "settingsMore.enterFullNanp":
        "Entrez un numéro américain ou canadien complet à 10 chiffres.",
    "settingsMore.fixResubmit": "Corriger et soumettre de nouveau",
    "settingsMore.keepItGoing": "Poursuivre",
    "settingsMore.mayNotText":
        "À noter : ce numéro pourrait ne pas prendre les textos après le "
        + "transfert. Les appels fonctionneront quand même.",
    "settingsMore.notPortable": "Ce numéro ne peut pas être transféré automatiquement.",
    "settingsMore.numberToTransfer": "Numéro à transférer",
    "settingsMore.phoneSample": "(416) 555-0182",
    "settingsMore.portDocsNote": "PDF, PNG ou JPEG, 10 Mo au maximum chacun.",
    "settingsMore.portDocCaTemplate": "Télécharger le modèle d'autorisation canadien",
    "settingsMore.portFormIntro":
        "Entrez ces renseignements exactement comme ils apparaissent sur la "
        + "facture de votre fournisseur actuel. Les écarts sont la première "
        + "cause de refus.",
    "settingsMore.portWirelessNote":
        "Demandez à votre fournisseur actuel le NIP de transfert de ce numéro de cellulaire.",
    "settingsMore.reenterSecrets":
        "Le numéro de compte et le NIP ne sont jamais réaffichés, par "
        + "sécurité. Entrez-les de nouveau.",
    "settingsMore.streetAddress": "Adresse",
    "settingsMore.transferCancelled": "Transfert annulé.",
    "settingsMore.transferCreated":
        "Transfert créé. Téléversez les deux documents pour le soumettre.",
    "settingsMore.transferPin": "NIP de transfert",
    "settingsMore.transferResubmitted": "Transfert soumis de nouveau.",
    "settingsMore.transferSubmitted": "Transfert soumis aux fournisseurs.",
    "settingsMore.uploading": "Téléversement…",
    "settingsMore.wantBridge": "Donnez-moi un numéro temporaire pendant le transfert",
    "settingsMore.wantBridgeSupporting":
        "Facultatif. Les textos démarrent tout de suite sur le numéro "
        + "temporaire ; votre propre numéro prend le relais à la fin du "
        + "transfert.",
    "settingsMore.wirelessRequires":
        "C'est un numéro mobile : un NIP de transfert et une vérification "
        + "d'identité sont requis.",
]

// --------------------------------------------------------------------------
// Settings → what a caller reaches
// --------------------------------------------------------------------------

private let settingsMoreIdentityEn: [String: String] = [
    "settingsMore.afterHoursCalls": "After-hours calls",
    "settingsMore.afterHoursHint":
        "Outside this number's hours. If nobody is on call, “Ring only whoever's "
        + "on call” rings everyone.",
    "settingsMore.afterHoursOnCallOnly": "Ring only whoever's on call",
    "settingsMore.afterHoursReplyHint":
        "The text sent when somebody messages this number outside your hours.",
    "settingsMore.afterHoursReplyTitle": "After-hours reply",
    "settingsMore.afterHoursRingEveryone": "Ring everyone",
    "settingsMore.afterHoursVoicemail": "Send to voicemail",
    "settingsMore.lineNameHint":
        "Used in the greeting, on missed-call texts, and wherever this number "
        + "introduces itself.",
    "settingsMore.lineNameTitle": "Name for this number",
    "settingsMore.missedCallBackHint": "Sent from this number when a call goes unanswered.",
    "settingsMore.missedCallBackTitle": "Text back a missed caller",
    "settingsMore.missedCallTextHint":
        "What a caller gets when nobody picks up and they hang up.",
    "settingsMore.missedCallTextTitle": "Missed-call text",
    "settingsMore.numberIdentityIntro":
        "Anything you leave alone follows your workspace. Change one here and "
        + "it only affects this number.",
    "settingsMore.numberIdentityTitle": "How this number answers",
    "settingsMore.recordingFallbackHint":
        "A recording that will not play falls back to the words below, so a "
        + "caller never hears silence.",
    "settingsMore.ringAll": "All at once",
    "settingsMore.ringCeilingLine":
        "{targets} people can answer this number, but each call rings only {limit} of "
        + "them. They take turns.",
    "settingsMore.ringHow": "How the phones ring",
    "settingsMore.ringHowLong": "How long they ring",
    "settingsMore.ringInTurn": "One at a time",
    "settingsMore.ringSeconds": "{seconds} seconds",
    "settingsMore.voicemailGreetingHint": "What a caller hears when nobody picks up.",
    "settingsMore.voicemailGreetingTitle": "Voicemail greeting",
    "settingsMore.voicemailVoice": "Voicemail voice",
    "settingsMore.writtenGreeting": "The written greeting, read aloud",
]

private let settingsMoreIdentityFr: [String: String] = [
    "settingsMore.afterHoursCalls": "Appels hors des heures",
    "settingsMore.afterHoursHint":
        "En dehors des heures de cette ligne. Si personne n'est de garde, « Faire "
        + "sonner seulement la personne de garde » fait sonner tout le monde.",
    "settingsMore.afterHoursOnCallOnly": "Faire sonner seulement la personne de garde",
    "settingsMore.afterHoursReplyHint":
        "Le texto envoyé quand quelqu'un écrit à cette ligne en dehors de vos "
        + "heures.",
    "settingsMore.afterHoursReplyTitle": "Réponse hors des heures",
    "settingsMore.afterHoursRingEveryone": "Faire sonner tout le monde",
    "settingsMore.afterHoursVoicemail": "Envoyer à la messagerie vocale",
    "settingsMore.lineNameHint":
        "Utilisé dans le message d'accueil, dans les textos d'appel manqué et "
        + "partout où cette ligne se présente.",
    "settingsMore.lineNameTitle": "Nom de cette ligne",
    "settingsMore.missedCallBackHint":
        "Envoyé depuis cette ligne quand un appel reste sans réponse.",
    "settingsMore.missedCallBackTitle": "Renvoyer un texto à un appelant manqué",
    "settingsMore.missedCallTextHint":
        "Ce qu'un appelant reçoit quand personne ne répond et qu'il "
        + "raccroche.",
    "settingsMore.missedCallTextTitle": "Texto d'appel manqué",
    "settingsMore.numberIdentityIntro":
        "Tout ce que vous ne touchez pas suit votre espace de travail. Un "
        + "changement ici ne vise que ce numéro.",
    "settingsMore.numberIdentityTitle": "Comment cette ligne répond",
    "settingsMore.recordingFallbackHint":
        "Un enregistrement qui ne joue pas est remplacé par les mots "
        + "ci-dessous : un appelant n'entend jamais le silence.",
    "settingsMore.ringAll": "Tous en même temps",
    "settingsMore.ringCeilingLine":
        "{targets} personnes peuvent répondre à ce numéro, mais chaque appel n'en fait "
        + "sonner que {limit}. Elles se relaient.",
    "settingsMore.ringHow": "Comment les téléphones sonnent",
    "settingsMore.ringHowLong": "Combien de temps ils sonnent",
    "settingsMore.ringInTurn": "Un à la fois",
    "settingsMore.ringSeconds": "{seconds} secondes",
    "settingsMore.voicemailGreetingHint": "Ce qu'un appelant entend quand personne ne répond.",
    "settingsMore.voicemailGreetingTitle": "Message de la boîte vocale",
    "settingsMore.voicemailVoice": "Voix de la boîte vocale",
    "settingsMore.writtenGreeting": "Le message écrit, lu à voix haute",
]

// --------------------------------------------------------------------------
// Settings → when a line is open
// --------------------------------------------------------------------------

private let settingsMoreHoursEn: [String: String] = [
    "settingsMore.chooseTimezone": "Choose a timezone",
    "settingsMore.roleLabel": "Role",
    "settingsMore.inheritSame": "Same as your workspace",
    "settingsMore.inheritSameNamed": "Same as your workspace ({value})",
    "settingsMore.inheritUse": "Use the workspace's",
    "settingsMore.numberHoursIntro":
        "The after-hours reply on this number follows this clock. Leave it "
        + "alone and it follows your workspace.",
    "settingsMore.numberHoursTitle": "When this number is open",
    "settingsMore.openHours": "Open hours",
    "settingsMore.timezone": "Timezone",
]

private let settingsMoreHoursFr: [String: String] = [
    "settingsMore.chooseTimezone": "Choisir un fuseau horaire",
    "settingsMore.roleLabel": "Rôle",
    "settingsMore.inheritSame": "Comme votre espace de travail",
    "settingsMore.inheritSameNamed": "Comme votre espace de travail ({value})",
    "settingsMore.inheritUse": "Utiliser celui de l'espace de travail",
    "settingsMore.numberHoursIntro":
        "La réponse hors des heures sur ce numéro suit cet horaire. "
        + "Laissez-le tel quel et il suit votre espace de travail.",
    "settingsMore.numberHoursTitle": "Heures d'ouverture de cette ligne",
    "settingsMore.openHours": "Heures d'ouverture",
    "settingsMore.timezone": "Fuseau horaire",
]

// --------------------------------------------------------------------------
// Settings → choosing a new number
// --------------------------------------------------------------------------

private let settingsMorePickerEn: [String: String] = [
    "numberPicker.areaCode": "City or area code",
    "numberPicker.exampleUs": "Denver or 720",
    "numberPicker.exampleCa": "Toronto or 416",
    "numberPicker.noMatch": "No US or Canadian area code matches that.",
    "numberPicker.assigned": "You'll get a ({code}) number",
    "numberPicker.assignedNearby": "No ({code}) numbers right now, so you'll get one nearby",
    "numberPicker.assignedNote":
        "Canadian carriers show the exact number once it's yours. If ({code}) "
        + "runs out, you'll get one nearby.",
    "numberPicker.nearby": "No ({code}) numbers right now. These are nearby.",
    "numberPicker.none": "No numbers here right now. Try another city or area code.",
    "numberPicker.noneWithDigits": "No numbers with {digits} right now. Try fewer digits.",
    "numberPicker.more": "Show more",
    "numberPicker.byDigits": "Search by digits",
    "numberPicker.digits": "Digits you'd like",
    "numberPicker.order": "Get this number",
    "numberPicker.ordering": "Ordering…",
]

private let settingsMorePickerFr: [String: String] = [
    "numberPicker.areaCode": "Ville ou indicatif régional",
    "numberPicker.exampleUs": "Denver ou 720",
    "numberPicker.exampleCa": "Toronto ou 416",
    "numberPicker.noMatch": "Aucun indicatif régional américain ou canadien ne correspond.",
    "numberPicker.assigned": "Vous aurez un numéro en ({code})",
    "numberPicker.assignedNearby": "Aucun numéro en ({code}) en ce moment, vous en aurez donc un tout près",
    "numberPicker.assignedNote":
        "Les opérateurs canadiens montrent le numéro exact une fois qu'il est à vous. "
        + "S'il n'y en a plus en ({code}), vous en aurez un tout près.",
    "numberPicker.nearby": "Aucun numéro en ({code}) en ce moment. En voici à proximité.",
    "numberPicker.none": "Aucun numéro ici en ce moment. Essayez une autre ville ou un autre indicatif régional.",
    "numberPicker.noneWithDigits": "Aucun numéro avec {digits} en ce moment. Essayez moins de chiffres.",
    "numberPicker.more": "En voir plus",
    "numberPicker.byDigits": "Chercher par chiffres",
    "numberPicker.digits": "Chiffres souhaités",
    "numberPicker.order": "Obtenir ce numéro",
    "numberPicker.ordering": "Commande en cours…",
]

// --------------------------------------------------------------------------
// Settings → who owns the workspace
// --------------------------------------------------------------------------

private let settingsMoreOwnershipEn: [String: String] = [
    "settingsMore.aTeammate": "a teammate",
    "settingsMore.aTeammateCapital": "A teammate",
    "settingsMore.acceptOwnership": "Accept ownership",
    "settingsMore.askTakeOver": "Ask to take over",
    "settingsMore.backupCleared": "Backup owner cleared.",
    "settingsMore.backupOwner": "Backup owner",
    "settingsMore.backupOwnerExplain":
        "If you ever can't get in — you lose your email, or worse — this is "
        + "the one person who can ask to take over. They wait a week, you can "
        + "stop it with one click, and everyone gets told. Nothing changes "
        + "today.",
    "settingsMore.backupSet": "{name} is your backup owner.",
    "settingsMore.chooseTeammate": "Choose a teammate",
    "settingsMore.claimAsked": "Asked. The owner has 7 days to stop it.",
    "settingsMore.claimBody":
        "The owner will be emailed straight away and can stop this with one "
        + "click for the next 7 days. Everyone on the team is told too. If "
        + "nobody stops it, you can complete the takeover after 7 days. Only do "
        + "this if the owner genuinely cannot act.",
    "settingsMore.claimExplain":
        "If the owner can't act, you can ask to take over. They get a week to "
        + "stop it, and everyone on the team is told straight away.",
    "settingsMore.claimTitle": "Ask to take over this workspace?",
    "settingsMore.completeTakeover": "Complete the takeover",
    "settingsMore.handItOver": "Hand it over",
    "settingsMore.handOverBody":
        "Nothing changes until they accept. When they do, they control "
        + "billing, the spending cap, and your numbers — and you stay on the team "
        + "as an admin. You can cancel any time before they accept, and everyone "
        + "will be told either way.",
    "settingsMore.handOverNote": "They have to accept. You stay on the team as an admin.",
    "settingsMore.handOverTitle": "Hand the workspace over",
    "settingsMore.handToTitle": "Hand this workspace to {name}?",
    "settingsMore.handoverStopped": "Stopped. Nothing changed hands.",
    "settingsMore.inviteBackupFirst": "Invite someone first — a backup has to be on the team.",
    "settingsMore.nobody": "Nobody",
    "settingsMore.nobodyNamed": "Nobody named",
    "settingsMore.nowOwn": "You now own this workspace.",
    "settingsMore.offerIt": "Offer it",
    "settingsMore.offeredTo": "Offered to {name}. They have 7 days to accept.",
    "settingsMore.owner": "Owner",
    "settingsMore.ownershipDesc":
        "The owner controls billing, the spending cap, and your numbers. Only "
        + "they can hand that on.",
    "settingsMore.ownershipTitle": "Ownership",
    "settingsMore.them": "them",
    "settingsMore.you": "You",
    "settingsMore.youAreBackup": "You are the backup owner",
]

private let settingsMoreOwnershipFr: [String: String] = [
    "settingsMore.aTeammate": "un coéquipier",
    "settingsMore.aTeammateCapital": "Un coéquipier",
    "settingsMore.acceptOwnership": "Accepter la propriété",
    "settingsMore.askTakeOver": "Demander à reprendre",
    "settingsMore.backupCleared": "Propriétaire suppléant retiré.",
    "settingsMore.backupOwner": "Propriétaire suppléant",
    "settingsMore.backupOwnerExplain":
        "Si un jour vous ne pouvez plus entrer — vous perdez votre courriel, "
        + "ou pire — voici la seule personne qui peut demander à reprendre "
        + "l'espace de travail. Elle attend une semaine, vous pouvez l'arrêter "
        + "d'un seul clic, et tout le monde en est informé. Rien ne change "
        + "aujourd'hui.",
    "settingsMore.backupSet": "{name} est votre propriétaire suppléant.",
    "settingsMore.chooseTeammate": "Choisir un coéquipier",
    "settingsMore.claimAsked": "Demande envoyée. Le propriétaire a 7 jours pour l'arrêter.",
    "settingsMore.claimBody":
        "Le propriétaire recevra un courriel sur-le-champ et pourra arrêter "
        + "cette demande d'un seul clic pendant les 7 prochains jours. Toute "
        + "l'équipe en est informée aussi. Si personne ne l'arrête, vous "
        + "pourrez conclure la reprise après 7 jours. Ne faites cela que si le "
        + "propriétaire est vraiment incapable d'agir.",
    "settingsMore.claimExplain":
        "Si le propriétaire ne peut pas agir, vous pouvez demander à "
        + "reprendre l'espace de travail. Il a une semaine pour l'arrêter, et "
        + "toute l'équipe en est informée sur-le-champ.",
    "settingsMore.claimTitle": "Demander à reprendre cet espace de travail ?",
    "settingsMore.completeTakeover": "Conclure la reprise",
    "settingsMore.handItOver": "Céder",
    "settingsMore.handOverBody":
        "Rien ne change tant que la personne n'a pas accepté. Une fois acceptée, "
        + "elle contrôle la facturation, le plafond de dépenses et vos numéros — "
        + "et vous restez dans l'équipe comme admin. Vous pouvez annuler à tout "
        + "moment avant son acceptation, et tout le monde sera informé dans les "
        + "deux cas.",
    "settingsMore.handOverNote":
        "La personne doit accepter. Vous restez dans l'équipe comme admin.",
    "settingsMore.handOverTitle": "Céder l'espace de travail",
    "settingsMore.handToTitle": "Céder cet espace de travail à {name} ?",
    "settingsMore.handoverStopped": "Arrêté. Rien n'a changé de mains.",
    "settingsMore.inviteBackupFirst":
        "Invitez d'abord quelqu'un — un suppléant doit faire partie de "
        + "l'équipe.",
    "settingsMore.nobody": "Personne",
    "settingsMore.nobodyNamed": "Personne de désigné",
    "settingsMore.nowOwn": "Vous êtes maintenant propriétaire de cet espace de travail.",
    "settingsMore.offerIt": "Proposer",
    "settingsMore.offeredTo": "Proposé à {name}. La personne a 7 jours pour accepter.",
    "settingsMore.owner": "Propriétaire",
    "settingsMore.ownershipDesc":
        "Le propriétaire contrôle la facturation, le plafond de dépenses et "
        + "vos numéros. Lui seul peut céder ce rôle.",
    "settingsMore.ownershipTitle": "Propriété",
    "settingsMore.them": "cette personne",
    "settingsMore.you": "Vous",
    "settingsMore.youAreBackup": "Vous êtes le propriétaire suppléant",
]

// --------------------------------------------------------------------------
// Settings → US texting registration
// --------------------------------------------------------------------------

private let settingsMoreRegistrationEn: [String: String] = [
    "settingsMore.agoSuffix": " {ago}",
    "settingsMore.businessIdentity": "Your business",
    "settingsMore.messagingCampaign": "Your texts",
    "settingsMore.newPinSent": "A new code is on its way.",
    "settingsMore.notNow": "Not now",
    "settingsMore.onlyAdminsRegistration": "Only owners and admins can change registration.",
    "settingsMore.otpVerified": "Verified. Carriers are reviewing your registration.",
    "settingsMore.regApproved": "Approved",
    "settingsMore.regDraftLine": "Not sent yet",
    "settingsMore.regWaitsForBusiness": "Carriers read these once your business is approved",
    "settingsMore.regInReview": "In review",
    "settingsMore.regApprovedOn": "Approved {date}. You can text US customers.",
    "settingsMore.regLive": "US texting is live.",
    "settingsMore.regDeactivated":
        "US texting is paused while your subscription is inactive. Resubscribing restarts "
        + "carrier approval automatically.",
    "settingsMore.regNotStarted": "Not started",
    "settingsMore.regRejected": "Rejected",
    "settingsMore.registrationResubmitted": "Registration resubmitted.",
    "settingsMore.resendPin": "Send a new code",
    "settingsMore.resubmitNoChanges": "Resubmit without changes",
    "settingsMore.resubmitRegistration": "Resubmit registration",
    "settingsMore.sixDigitPin": "6-digit code",
    "settingsMore.solePropPin":
        "We texted a 6-digit code to your mobile. Enter it to finish registering.",
    "settingsMore.submitRegistration": "Submit registration",
    "settingsMore.submittedSuffix": ", sent {ago}",
    "settingsMore.textingRegistration": "Texting registration",
    "settingsMore.textingRegistrationDesc":
        "US carriers must approve your business before you can text US numbers. "
        + "It usually takes a few days.",
    "settingsMore.usTexting": "US texting",
]

private let settingsMoreRegistrationFr: [String: String] = [
    "settingsMore.agoSuffix": " {ago}",
    "settingsMore.businessIdentity": "Votre entreprise",
    "settingsMore.messagingCampaign": "Vos textos",
    "settingsMore.newPinSent": "Un nouveau code est en route.",
    "settingsMore.notNow": "Pas maintenant",
    "settingsMore.onlyAdminsRegistration":
        "Seuls les propriétaires et les admins peuvent modifier "
        + "l'inscription.",
    "settingsMore.otpVerified": "Vérifié. Les fournisseurs examinent votre inscription.",
    "settingsMore.regApproved": "Approuvé",
    "settingsMore.regDraftLine": "Pas encore envoyé",
    "settingsMore.regWaitsForBusiness":
        "Les opérateurs les lisent une fois votre entreprise approuvée",
    "settingsMore.regInReview": "En révision",
    "settingsMore.regApprovedOn": "Approuvée le {date}. Vous pouvez texter vos clients américains.",
    "settingsMore.regLive": "Les textos américains sont en service.",
    "settingsMore.regDeactivated":
        "Les textos américains sont en pause pendant que votre abonnement est inactif. Vous "
        + "réabonner relance automatiquement l'approbation des fournisseurs.",
    "settingsMore.regNotStarted": "Pas commencé",
    "settingsMore.regRejected": "Refusé",
    "settingsMore.registrationResubmitted": "Inscription soumise de nouveau.",
    "settingsMore.resendPin": "Envoyer un nouveau code",
    "settingsMore.resubmitNoChanges": "Soumettre de nouveau sans changement",
    "settingsMore.resubmitRegistration": "Soumettre l'inscription de nouveau",
    "settingsMore.sixDigitPin": "Code à 6 chiffres",
    "settingsMore.solePropPin":
        "Nous avons envoyé un code à 6 chiffres à votre mobile. Entrez-le pour "
        + "terminer l'inscription.",
    "settingsMore.submitRegistration": "Soumettre l'inscription",
    "settingsMore.submittedSuffix": ", envoyé {ago}",
    "settingsMore.textingRegistration": "Inscription pour les textos",
    "settingsMore.textingRegistrationDesc":
        "Les fournisseurs américains doivent approuver votre entreprise avant "
        + "que vous puissiez texter des numéros américains. Cela prend "
        + "généralement quelques jours.",
    "settingsMore.usTexting": "Textos vers les États-Unis",
]

// --------------------------------------------------------------------------
// Settings → the account itself
// --------------------------------------------------------------------------

private let settingsMoreProfileEn: [String: String] = [
    "settingsMore.account": "Account",
    "settingsMore.atLeast8": "At least 8 characters.",
    "settingsMore.changeEmail": "Change email",
    "settingsMore.codeFromEmail": "Code from the email",
    "settingsMore.emailConfirmSent":
        "Check both inboxes. Confirmation links went to your old and new "
        + "address. Nothing changes until you confirm.",
    "settingsMore.enterNewEmail": "Enter your new email address.",
    "settingsMore.nameLength": "1 to 80 characters.",
    "settingsMore.nameSaved": "Name saved.",
    "settingsMore.newEmail": "New email",
    "settingsMore.newPassword": "New password",
    "settingsMore.passwordTooShort": "Use at least 8 characters.",
    "settingsMore.passwordUpdated": "Password updated.",
    "settingsMore.reauthCodeNote":
        "To confirm it's you, we emailed you a one-time code. Enter it here "
        + "and save again.",
    "settingsMore.savePassword": "Save password",
    "settingsMore.sendConfirmLinks": "Send confirmation links",
    "settingsMore.sending": "Sending…",
    "settingsMore.signOut": "Sign out",
    "settingsMore.signOutThisDevice": "Sign out on this device",
    "settingsMore.signedInAs": "Signed in as {email}.",
    "settingsMore.theme": "Theme",
    "settingsMore.yourName": "Your name",
    "settingsMore.yourNameDesc":
        "Shown to teammates on messages, notes, tasks, and the members list.",
]

private let settingsMoreProfileFr: [String: String] = [
    "settingsMore.account": "Compte",
    "settingsMore.atLeast8": "Au moins 8 caractères.",
    "settingsMore.changeEmail": "Changer le courriel",
    "settingsMore.codeFromEmail": "Code reçu par courriel",
    "settingsMore.emailConfirmSent":
        "Vérifiez les deux boîtes de réception. Des liens de confirmation ont "
        + "été envoyés à votre ancienne et à votre nouvelle adresse. Rien ne "
        + "change tant que vous n'avez pas confirmé.",
    "settingsMore.enterNewEmail": "Entrez votre nouvelle adresse courriel.",
    "settingsMore.nameLength": "De 1 à 80 caractères.",
    "settingsMore.nameSaved": "Nom enregistré.",
    "settingsMore.newEmail": "Nouveau courriel",
    "settingsMore.newPassword": "Nouveau mot de passe",
    "settingsMore.passwordTooShort": "Utilisez au moins 8 caractères.",
    "settingsMore.passwordUpdated": "Mot de passe mis à jour.",
    "settingsMore.reauthCodeNote":
        "Pour confirmer que c'est bien vous, nous vous avons envoyé un code à "
        + "usage unique par courriel. Entrez-le ici et enregistrez de nouveau.",
    "settingsMore.savePassword": "Enregistrer le mot de passe",
    "settingsMore.sendConfirmLinks": "Envoyer les liens de confirmation",
    "settingsMore.sending": "Envoi…",
    "settingsMore.signOut": "Déconnexion",
    "settingsMore.signOutThisDevice": "Se déconnecter sur cet appareil",
    "settingsMore.signedInAs": "Connecté en tant que {email}.",
    "settingsMore.theme": "Thème",
    "settingsMore.yourName": "Votre nom",
    "settingsMore.yourNameDesc":
        "Affiché à vos coéquipiers sur les messages, les notes, les tâches et "
        + "la liste des membres.",
]

// --------------------------------------------------------------------------
// Settings → what buzzes a phone
// --------------------------------------------------------------------------

private let settingsMoreNotificationsEn: [String: String] = [
    "settingsMore.emailBouncingBody":
        "Emails to this address are bouncing, so we've stopped sending them. "
        + "Push notifications still work. If the address was mistyped, fix it "
        + "in your account first, then tell us to try again.",
    "settingsMore.emailComplainedBody":
        "This address reported our email as spam, so we've stopped sending to "
        + "it for good. Push notifications still work. To get email again, "
        + "change your account to a different address.",
    "settingsMore.emailRetryAction": "Try this address again",
    "settingsMore.emailRetryQueued": "We'll try that address again on your next notification.",
    "settingsMore.emailRetrying": "Trying…",
    "settingsMore.emailUnreachableTitle": "We can't email you at {email}",
    "settingsMore.leadChaseLabel": "Tell the whole crew after {minutes} minutes",
    "settingsMore.leadChaseSupporting":
        "When the person a conversation is assigned to hasn't replied. During business hours "
        + "only.",
    "settingsMore.pushContentLabel": "Show message text on lock screens",
    "settingsMore.pushContentSupporting":
        "When off, notifications show who wrote but not the message.",
    "settingsMore.notifTeamTitle": "For everyone on your team",
    // The two ways the sentence above finishes, so the long half is written once.
]

private let settingsMoreNotificationsFr: [String: String] = [
    "settingsMore.emailBouncingBody":
        "Les courriels envoyés à cette adresse rebondissent, alors nous avons "
        + "cessé d'en envoyer. Les notifications poussées fonctionnent "
        + "toujours. Si l'adresse comporte une faute, corrigez-la d'abord dans "
        + "votre compte, puis demandez-nous de réessayer.",
    "settingsMore.emailComplainedBody":
        "Cette adresse a signalé nos courriels comme indésirables, alors nous "
        + "avons cessé définitivement d'y écrire. Les notifications poussées "
        + "fonctionnent toujours. Pour recevoir des courriels de nouveau, "
        + "changez l'adresse de votre compte.",
    "settingsMore.emailRetryAction": "Réessayer cette adresse",
    "settingsMore.emailRetryQueued":
        "Nous réessaierons cette adresse à votre prochaine notification.",
    "settingsMore.emailRetrying": "Envoi en cours…",
    "settingsMore.emailUnreachableTitle": "Impossible de vous écrire à {email}",
    "settingsMore.leadChaseLabel": "Avertir toute l'équipe après {minutes} minutes",
    "settingsMore.leadChaseSupporting":
        "Quand la personne à qui une conversation est assignée n'a pas répondu. Pendant les "
        + "heures d'ouverture seulement.",
    "settingsMore.pushContentLabel": "Afficher le texte des messages sur l'écran verrouillé",
    "settingsMore.pushContentSupporting":
        "Si désactivé, les notifications montrent qui a écrit, mais pas le message.",
    "settingsMore.notifTeamTitle": "Pour toute votre équipe",
]

// --------------------------------------------------------------------------
// Settings → who is on call
// --------------------------------------------------------------------------

private let settingsMoreOncallEn: [String: String] = [
    "settingsMore.onCallChecking": "Checking the rota…",
    "settingsMore.onCallEndShift": "End shift",
    "settingsMore.onCallNowOn": "{name} is on call",
    "settingsMore.onCallPut": "Put somebody on call",
    "settingsMore.onCallAlone": "It's only you here, so every call comes to you.",
    "settingsMore.onCallUpcoming": "{name}, {start} to {end}",
    "settingsMore.onCallTitle": "On call",
    "settingsMore.remove": "Remove",
    "settingsMore.someone": "Someone",
]

private let settingsMoreOncallFr: [String: String] = [
    "settingsMore.onCallChecking": "Vérification du tour de garde…",
    "settingsMore.onCallEndShift": "Terminer le quart",
    "settingsMore.onCallNowOn": "{name} est de garde",
    "settingsMore.onCallPut": "Mettre quelqu'un de garde",
    "settingsMore.onCallAlone":
        "Il n'y a que vous ici, alors tous les appels vous parviennent.",
    "settingsMore.onCallUpcoming": "{name}, de {start} à {end}",
    "settingsMore.onCallTitle": "De garde",
    "settingsMore.remove": "Retirer",
    "settingsMore.someone": "Quelqu'un",
]

// --------------------------------------------------------------------------
// Settings → paying for a year
// --------------------------------------------------------------------------

private let settingsMorePrepaidYearEn: [String: String] = [
    "settingsMore.prepaidYearOpenTitle": "Your plan is paid until {date}",
    "settingsMore.prepaidYearTitle": "Pay for a year",
    "settingsMore.prepaidYearOffer":
        "Pay {price} now instead of {monthly} over {months} months. That's about "
        + "{perDay} a day, and you save {saving}.",
    "settingsMore.prepaidYearExtras":
        "Extra texts, extra numbers and add-ons are still billed each month.",
    "settingsMore.prepaidYearPayAction": "Pay {price}",
]

private let settingsMorePrepaidYearFr: [String: String] = [
    "settingsMore.prepaidYearOpenTitle": "Votre forfait est payé jusqu'au {date}",
    "settingsMore.prepaidYearTitle": "Payer pour un an",
    "settingsMore.prepaidYearOffer":
        "Payez {price} maintenant au lieu de {monthly} sur {months} mois. Cela "
        + "revient à environ {perDay} par jour, et vous économisez {saving}.",
    "settingsMore.prepaidYearExtras":
        "Les textos et numéros supplémentaires et les modules complémentaires "
        + "restent facturés chaque mois.",
    "settingsMore.prepaidYearPayAction": "Payer {price}",
]

// --------------------------------------------------------------------------
// Settings → referrals
// --------------------------------------------------------------------------

private let settingsMoreReferralEn: [String: String] = [
    "settingsMore.freeMonthEarned": "1 free month earned so far.",
    "settingsMore.freeMonthsEarned": "{count} free months earned so far.",
]

private let settingsMoreReferralFr: [String: String] = [
    "settingsMore.freeMonthEarned": "1 mois gratuit obtenu jusqu'ici.",
    "settingsMore.freeMonthsEarned": "{count} mois gratuits obtenus jusqu'ici.",
]

// ---------------------------------------------------------------------------
// Settings -> what iOS says and Android does not
// ---------------------------------------------------------------------------

/// Words with no twin in `SettingsMoreStrings.kt`, because the two apps reached
/// the same fact by a different route.
///
/// `onCallWho` labels a SwiftUI `Picker`, a control Android's sheet does not
/// have. `enableUs`, `enableUsConfirmTitle` and `usTextingDesc` belong to the
/// Canadian turn-on-US-texting card, whose iOS copy was written against #328's
/// rule that a CA workspace is billed in CAD and must never be quoted a US price.
private let settingsMoreIosOnlyEn: [String: String] = [
    "settingsMore.enableUs": "Turn on US texting",
    "settingsMore.enableUsConfirmTitle": "Enable US texting?",
    "settingsMore.onCallWho": "Who",
    "settingsMore.usTextingDesc":
        "Texting Canadian numbers already works. Texting US numbers needs a "
        + "one-time carrier registration.",
]

private let settingsMoreIosOnlyFr: [String: String] = [
    "settingsMore.enableUs": "Activer les textos vers les États-Unis",
    "settingsMore.enableUsConfirmTitle": "Activer la messagerie américaine ?",
    "settingsMore.onCallWho": "Qui",
    "settingsMore.usTextingDesc":
        "L'envoi de textos vers des numéros canadiens fonctionne déjà. Les "
        + "numéros américains exigent une inscription unique auprès des "
        + "opérateurs.",
]

// ==========================================================================
// #228 — the settings CARDS, in both languages.
//
// Every key below is asked for by one of the twenty-two files this pass
// converted: the team list, the two-factor card, the voice greeting, the
// transfer checklist, the emergency words, the away reply, the help page,
// the tags and templates, the US registration form, text-enablement, the
// usage export, the What's new list and the settings index itself.
//
// ## Where the words came from, and why almost none of them were written here
//
// Android shipped first, and its catalogue already holds a reviewed French
// for nearly all of these. So the rule for this pass was: find the sentence
// in `apps/android/.../core/i18n/`, reuse its KEY exactly, and copy its
// French character for character. Three hundred and eighty-seven of the four
// hundred and six below are that — not laziness, the parity guarantee. The
// same sentence has to reach the same key on both phones, or the two clients
// drift and the cross-client comparisons stop meaning anything.
//
// Nineteen had no Android twin and are written here, in the register the rest
// of this file keeps: Quebec French, VOUVOIEMENT, accents spelled normally, a
// normal space before the high punctuation. They are the iOS-only shapes — a
// navigation title where Android has a dialog, the export card's own status
// vocabulary (pinned in English by `UsageExportCardTests`, so the English
// could not move), the invite note's character countdown, and the two mailto
// subjects, whose French is web's own `rejectionMailSubject*`.
//
// ## Four keys deliberately DISAGREE with Android's value
//
// Each is a platform fact rather than a rewording, and the shared key is the
// point — a value comparison should show these two and nothing else:
//
//   - `settingsMore.micRefused` says "iOS Settings", and its French says
//     `Réglages`, which is what iOS calls that app in French. Android's says
//     `Paramètres`, which on this platform is the name of a screen inside
//     THIS app.
//   - `settingsMore.tfaFactorName` is "Loonext on iPhone". It is read inside
//     somebody's authenticator app, beside the entry from their other devices.
//   - `settings.supportBodyApp` / `…AppNoVersion` say `ios`. That line is a
//     diagnostic we read off a support email.
//
// ## Why `settings.*` keys live in this file
//
// Thirty-six of them do, and they belong to `SettingsStrings` by name. They
// are here because the screens that ask for them — the document picker, the
// emergency card, the help page — were converted in this pass, and a key
// defined nowhere renders its own name (which is the defect the header of
// this file records). The merged table is keyed by name, not by section, so
// the reader sees the sentence either way; the section is where a translator
// looks, and a translator looking for the help page's words now finds them
// beside the rest of the help page.
// ==========================================================================

private let settingsMoreIosDocsEn: [String: String] = [
    "settings.docUnreadable": "Couldn't read that file. Try another one.",
    "settings.docWrongKind": "Use a PDF, PNG, or JPEG up to 10 MB.",
    "settings.docNotPdf": "Use a PDF under 5 MB.",
]

private let settingsMoreIosDocsFr: [String: String] = [
    "settings.docUnreadable": "Impossible de lire ce fichier. Essayez-en un autre.",
    "settings.docWrongKind": "Utilisez un PDF, un PNG ou un JPEG de 10 Mo au maximum.",
    "settings.docNotPdf": "Utilisez un PDF de moins de 5 Mo.",
]

private let settingsMoreIosRejectionEn: [String: String] = [
    "settingsMore.carrierSaid": "The carrier said: {reason}",
    "settingsMore.getHelp": "Get help from us",
    "settingsMore.rejectionMailSubjectPort": "My number transfer keeps getting rejected",
    "settingsMore.rejectionMailSubjectRegistration": "My registration keeps getting rejected",
    "settingsMore.rejectionUnknownFix":
        "Check the details below against your official registration "
        + "paperwork, and reply to us if nothing looks wrong.",
    "settingsMore.rejectionUnknownWhat":
        "The carrier turned down this {subject} and did not say why in a "
        + "way we can translate.",
    "settingsMore.subjectRegistration": "registration",
    "settingsMore.subjectTransfer": "transfer",
    "settingsMore.takeMeToIt": "Take me to it",
]

private let settingsMoreIosRejectionFr: [String: String] = [
    "settingsMore.carrierSaid": "Le fournisseur a dit : {reason}",
    "settingsMore.getHelp": "Obtenir de l'aide",
    "settingsMore.rejectionMailSubjectPort": "Mon transfert de numéro est refusé chaque fois",
    "settingsMore.rejectionMailSubjectRegistration": "Mon inscription est refusée chaque fois",
    "settingsMore.rejectionUnknownFix":
        "Comparez les renseignements ci-dessous avec vos documents "
        + "officiels d'entreprise, et répondez-nous si tout semble correct.",
    "settingsMore.rejectionUnknownWhat":
        "Le fournisseur a refusé ce {subject} sans en donner la raison "
        + "d'une façon que nous pouvons traduire.",
    "settingsMore.subjectRegistration": "inscription",
    "settingsMore.subjectTransfer": "transfert",
    "settingsMore.takeMeToIt": "M'y amener",
]

private let settingsMoreIosEmergencyEn: [String: String] = [
    "settings.emergencySafetyLine": "If anyone is in danger, call 911.",
]

private let settingsMoreIosEmergencyFr: [String: String] = [
    "settings.emergencySafetyLine": "Si quelqu'un est en danger, composez le 911.",
]

private let settingsMoreIosRemindersEn: [String: String] = [
    "settingsMore.discard": "Discard",
    "settingsMore.loading": "Loading…",
    "settingsMore.remindersAddAnother": "Add another",
    "settingsMore.remindersOffsetLabel": "How long before the appointment",
    "settingsMore.remindersBodyLabel": "What it says",
    "settingsMore.remindersDesc": "A text to the customer before each appointment.",
    "settingsMore.remindersNowOff": "Reminders are off. Nothing will go out automatically.",
    "settingsMore.remindersOffBody": "Reminders are off.",
    "settingsMore.remindersSave": "Save reminders",
    "settingsMore.remindersSaved": "Saved. New tasks will carry these reminders.",
    "settingsMore.remindersUpdatingOne": "Saved. Reminders for one booked task are being updated.",
    "settingsMore.remindersUpdatingMany": "Saved. Reminders for {count} booked tasks are being updated.",
    "settingsMore.remindersRemovedUnsaved": "You removed every reminder. They still go out until you save.",
    "settingsMore.remindersSetUp": "Set up reminders",
    "settingsMore.remindersTitle": "Appointment reminders",
]

private let settingsMoreIosRemindersFr: [String: String] = [
    "settingsMore.discard": "Abandonner",
    "settingsMore.loading": "Chargement…",
    "settingsMore.remindersAddAnother": "Ajouter un autre rappel",
    "settingsMore.remindersOffsetLabel": "Combien de temps avant le rendez-vous",
    "settingsMore.remindersBodyLabel": "Ce que dit le rappel",
    "settingsMore.remindersDesc": "Un texto au client avant chaque rendez-vous.",
    "settingsMore.remindersNowOff":
        "Les rappels sont désactivés. Rien ne partira automatiquement.",
    "settingsMore.remindersOffBody": "Les rappels sont désactivés.",
    "settingsMore.remindersSave": "Enregistrer les rappels",
    "settingsMore.remindersSaved": "Enregistré. Les nouvelles tâches porteront ces rappels.",
    "settingsMore.remindersUpdatingOne": "Enregistré. Les rappels d'une tâche planifiée sont en cours de mise à jour.",
    "settingsMore.remindersUpdatingMany": "Enregistré. Les rappels de {count} tâches planifiées sont en cours de mise à jour.",
    "settingsMore.remindersRemovedUnsaved": "Vous avez retiré tous les rappels. Ils partent encore tant que vous n'enregistrez pas.",
    "settingsMore.remindersSetUp": "Configurer les rappels",
    "settingsMore.remindersTitle": "Rappels de rendez-vous",
]

private let settingsMoreIosHelpEn: [String: String] = [
    "settings.helpFaqNotGotA":
        "Check whether they ever texted STOP: a carrier opt-out blocks us "
        + "and only the customer can lift it, by texting START. If that is "
        + "not it, email us the customer's number and roughly when you sent "
        + "it, and we can trace the message with the carrier.",
    "settings.helpFaqNotGotQ": "A customer says they never got my text. What now?",
    "settings.helpFaqPendingA":
        "We have submitted your business to the carriers and they have not "
        + "answered yet. It is a queue, not a review of anything you did. You "
        + "will get an email the moment it clears.",
    "settings.helpFaqPendingQ": "What does “registration pending” actually mean?",
    "settings.portTransferWindow":
        "Your number keeps working with your current carrier during the transfer, "
        + "which usually takes a few business days to about two weeks in the US "
        + "and is often faster in Canada.",
    "settings.helpFaqPortQ": "How long does moving my existing number take?",
    "settings.helpFaqStoppedA":
        "Two things do that. A carrier can suspend an approved "
        + "registration, which we are told about and act on without you doing "
        + "anything. Or your workspace has hit the spending cap the owner "
        + "set, which is protection rather than a quota and an owner can "
        + "raise it in Settings.",
    "settings.helpFaqStoppedQ": "Why did my number stop sending after it was working?",
    "settings.helpFaqUsSendA":
        "US carriers require every business number to be registered before "
        + "it can text US phones. Approval usually takes 3 to 7 business "
        + "days, and there is nothing to do while it runs. Calls to US "
        + "numbers work the whole time, and Canadian texts are unaffected.",
    "settings.helpFaqUsSendQ": "Why won't my text to a US number send?",
    "settings.helpFixPromise":
        "If you tell us something's broken, we write back when it's fixed, "
        + "not just when we've read it.",
    "settings.helpReplyPromise":
        "We reply {time}. We're a small team, so this is email rather than "
        + "a chat window, and we read everything that comes in. If your texts "
        + "have stopped arriving, say so in the subject line and we'll start "
        + "there.",
    "settings.helpResponseTime": "within two business days, usually sooner",
    "settings.supportBodyApp": "App: ios {version}",
    "settings.supportBodyAppNoVersion": "App: ios",
    "settings.supportBodyErrors": "Recent errors on this device (newest first):",
    "settings.supportBodyLeadIn":
        "The details below help us look this up. Please leave them in.",
    "settings.supportBodyPlan": "Plan: {plan}",
    "settings.supportBodyScreen": "Screen: {situation}",
    "settings.supportBodyUnnamed": "(unnamed)",
    "settings.supportBodyWorkspace": "Workspace: {name} ({id})",
    "settings.supportSituationNumberAccess": "I do not have texting access to this number",
    "settings.supportSituationOptOutHint": "an opt-out was detected in the conversation",
    "settings.supportSituationOptedOut": "this customer is opted out",
    "settings.supportSituationReadOnly": "I have view-only access",
    "settings.supportSituationRegistrationPending": "US registration is pending approval",
    "settings.supportSituationRegistrationSuspended":
        "the carrier suspended our US registration",
    "settings.supportSituationSubscription": "the subscription is not active",
    "settings.supportSituationUsTextingOff": "US texting is off for this workspace",
    "settings.supportSituationUsageCap": "sending is paused at the spending cap",
    "settings.supportSubjectDefault": "Help with my Loonext workspace",
    "settings.supportSubjectIdea": "Idea for Loonext",
    "settings.supportSubjectProblem": "Problem: {situation}",
]

private let settingsMoreIosHelpFr: [String: String] = [
    "settings.helpFaqNotGotA":
        "Vérifiez s'il a déjà envoyé STOP : un désabonnement chez le "
        + "fournisseur nous bloque et seul le client peut le lever, en "
        + "textant START. Si ce n'est pas cela, écrivez-nous le numéro du "
        + "client et le moment approximatif de l'envoi, et nous pourrons "
        + "retracer le message avec le fournisseur.",
    "settings.helpFaqNotGotQ": "Un client dit qu'il n'a jamais reçu mon texto. Que faire ?",
    "settings.helpFaqPendingA":
        "Nous avons soumis votre entreprise aux fournisseurs et ils n'ont "
        + "pas encore répondu. C'est une file d'attente, pas un examen de "
        + "quoi que ce soit que vous auriez fait. Vous recevrez un courriel "
        + "dès que ce sera réglé.",
    "settings.helpFaqPendingQ": "Que veut dire « inscription en attente », au juste ?",
    "settings.portTransferWindow":
        "Votre numéro continue de fonctionner chez votre fournisseur actuel pendant le transfert, "
        + "qui prend généralement de quelques jours ouvrables à environ deux semaines aux États-Unis "
        + "et se fait souvent plus rapidement au Canada.",
    "settings.helpFaqPortQ": "Combien de temps prend le transfert de mon numéro actuel ?",
    "settings.helpFaqStoppedA":
        "Deux choses causent cela. Un fournisseur peut suspendre une "
        + "inscription approuvée ; on nous en avise et nous agissons sans que "
        + "vous ayez rien à faire. Ou votre espace de travail a atteint le "
        + "plafond de dépenses fixé par le propriétaire, qui est une "
        + "protection plutôt qu'un quota et qu'un propriétaire peut relever "
        + "dans les paramètres.",
    "settings.helpFaqStoppedQ":
        "Pourquoi mon numéro a-t-il cessé d'envoyer après avoir fonctionné "
        + "?",
    "settings.helpFaqUsSendA":
        "Les fournisseurs américains exigent que chaque numéro d'entreprise "
        + "soit inscrit avant de pouvoir texter des téléphones américains. "
        + "L'approbation prend habituellement de 3 à 7 jours ouvrables, et il "
        + "n'y a rien à faire pendant ce temps. Les appels vers les numéros "
        + "américains fonctionnent tout du long, et les textos canadiens ne "
        + "sont pas touchés.",
    "settings.helpFaqUsSendQ": "Pourquoi mon texto vers un numéro américain ne part-il pas ?",
    "settings.helpFixPromise":
        "Si vous nous signalez un problème, nous vous réécrivons quand il "
        + "est corrigé, pas seulement quand nous l'avons lu.",
    "settings.helpReplyPromise":
        "Nous répondons {time}. Nous sommes une petite équipe, alors c'est "
        + "le courriel plutôt qu'une fenêtre de clavardage, et nous lisons "
        + "tout ce qui arrive. Si vos textos ont cessé d'arriver, dites-le "
        + "dans l'objet et nous commencerons par là.",
    "settings.helpResponseTime": "dans les deux jours ouvrables, généralement plus tôt",
    "settings.supportBodyApp": "Application : ios {version}",
    "settings.supportBodyAppNoVersion": "Application : ios",
    "settings.supportBodyErrors":
        "Erreurs récentes sur cet appareil (les plus récentes d'abord) :",
    "settings.supportBodyLeadIn":
        "Les renseignements ci-dessous nous aident à retrouver votre "
        + "dossier. Laissez-les dans le message.",
    "settings.supportBodyPlan": "Forfait : {plan}",
    "settings.supportBodyScreen": "Écran : {situation}",
    "settings.supportBodyUnnamed": "(sans nom)",
    "settings.supportBodyWorkspace": "Espace de travail : {name} ({id})",
    "settings.supportSituationNumberAccess": "je n'ai pas accès aux textos de ce numéro",
    "settings.supportSituationOptOutHint":
        "un désabonnement a été détecté dans la conversation",
    "settings.supportSituationOptedOut": "ce client s'est désabonné",
    "settings.supportSituationReadOnly": "j'ai un accès en lecture seule",
    "settings.supportSituationRegistrationPending":
        "l'inscription américaine est en attente d'approbation",
    "settings.supportSituationRegistrationSuspended":
        "le fournisseur a suspendu notre inscription américaine",
    "settings.supportSituationSubscription": "l'abonnement n'est pas actif",
    "settings.supportSituationUsTextingOff":
        "les textos américains sont désactivés pour cet espace de travail",
    "settings.supportSituationUsageCap": "l'envoi est suspendu au plafond de dépenses",
    "settings.supportSubjectDefault": "Aide avec mon espace de travail Loonext",
    "settings.supportSubjectIdea": "Idée pour Loonext",
    "settings.supportSubjectProblem": "Problème : {situation}",
]

private let settingsMoreIosHomeEn: [String: String] = [
    "settingsMore.sectionAi": "Lou",
    "settingsMore.sectionAiBlurb":
        "Loonext's assistant: drafts replies and fills in task details",
    "settingsMore.sectionBilling": "Billing",
    "settingsMore.sectionBillingBlurb": "Plan, payment, and invoices",
    "settingsMore.sectionCalling": "Calling",
    "settingsMore.sectionCallingBlurb":
        "Missed-call text-back, voicemail, screening, caller ID",
    "settingsMore.sectionDevices": "Signed-in devices",
    "settingsMore.sectionDevicesBlurb": "Every browser and phone with access right now",
    "settingsMore.sectionHelp": "Help",
    "settingsMore.sectionHelpBlurb": "Get in touch when something isn't right",
    "settingsMore.sectionHours": "Business hours & away reply",
    "settingsMore.sectionHoursBlurb": "When you're open, and what after-hours texters hear",
    "settingsMore.sectionNotifications": "Notifications",
    "settingsMore.sectionNotificationsBlurb": "Email and push for new conversations",
    "settingsMore.sectionNumbers": "Numbers",
    "settingsMore.sectionNumbersBlurb": "Your numbers, ports, text-enablement, registration",
    "settingsMore.sectionBlockedNumbers": "Blocked numbers",
    "settingsMore.sectionBlockedNumbersBlurb": "Their texts and calls go straight to spam",
    "settingsMore.blockedNumbersIntro": "Texts and calls from these numbers go straight to spam.",
    "settingsMore.blockedNumbersEmpty": "No blocked numbers",
    "settingsMore.blockedNumbersEmptyBody":
        "Texts and calls from a number you block go straight to spam. Block one "
        + "from its conversation or contact page.",
    "settingsMore.blockedNumbersBy": "Blocked by {name}, {date}",
    "settingsMore.blockedNumbersOn": "Blocked {date}",
    "settingsMore.blockedNumbersReason": "Reason: {reason}",
    "settingsMore.blockedNumbersUnblock": "Unblock",
    "settingsMore.blockedNumbersBlock": "Block",
    "settingsMore.sectionAuditLog": "Audit log",
    "settingsMore.sectionAuditLogBlurb": "Who changed what in the last 12 months",
    "settingsMore.auditPerson": "Person",
    "settingsMore.auditChange": "Change",
    "settingsMore.auditAllChanges": "All changes",
    "settingsMore.auditWhen": "When",
    "settingsMore.auditAnyTime": "Any time",
    "settingsMore.auditLastWeek": "Last 7 days",
    "settingsMore.auditKindTeam": "Team",
    "settingsMore.auditKindCustomers": "Customers",
    "settingsMore.auditKindDeletions": "Deletions and exports",
    "settingsMore.auditKindNumbers": "Phone numbers",
    "settingsMore.auditKindSettings": "Settings",
    "settingsMore.auditKindBilling": "Billing and account",
    "settingsMore.auditShowOlder": "Show older",
    "settingsMore.auditEmpty": "No changes yet",
    "settingsMore.auditEmptyBody":
        "Changes to your team, numbers and settings show up here.",
    "settingsMore.auditNoMatch": "No changes match",
    "settingsMore.auditExported": "Audit log saved",
    "settingsMore.sectionPayments": "Getting paid",
    "settingsMore.sectionPaymentsBlurb":
        "Take a deposit or a final payment straight from a conversation",
    "settingsMore.sectionProfile": "Profile & account",
    "settingsMore.sectionProfileBlurb": "Your name, theme, email, and password",
    "settingsMore.sectionTeam": "Team",
    "settingsMore.sectionTeamBlurb": "Who can see and answer your customers' texts",
    "settingsMore.sectionTemplates": "Templates & tags",
    "settingsMore.sectionTemplatesBlurb":
        "Saved replies, and the tags you file conversations under",
    "settingsMore.sectionUsage": "Usage",
    "settingsMore.sectionUsageBlurb": "Fair use, your spending cap, and the numbers",
    "settingsMore.searchPlaceholder": "Search settings",
    "settingsMore.searchClear": "Clear search",
    "settingsMore.searchEmpty": "No setting matches \"{query}\".",
    "settingsMore.searchPath": "{group} › {section}",
    "settingsMore.groupWorkspace": "Business",
    "settingsMore.groupMessages": "Messages",
    "settingsMore.groupPhone": "Calls and numbers",
    "settingsMore.callEffectOne": "This touched {count} call in the last {days} days.",
    "settingsMore.callEffectOther": "This touched {count} calls in the last {days} days.",
    "settingsMore.callEffectView": "See them",
    "settingsMore.choiceChosenBy": "{name} chose this on {date}. The default is {default}.",
    "settingsMore.choiceChangedFromDefault": "Changed from the default, which is {default}.",
    "settingsMore.choiceOn": "on",
    "settingsMore.choiceOff": "off",
    "settingsMore.groupBilling": "Billing and payments",
    "settingsMore.groupYou": "You",
    "settingsMore.groupDevelopers": "Developers",
    "settingsMore.groupSupport": "Help and what's new",
    "settingsMore.sectionWhatsNew": "What's new",
    "settingsMore.sectionWhatsNewBlurb": "What shipped recently, and where to find it",
    "settingsMore.sectionWorkspace": "Workspace",
    "settingsMore.sectionWorkspaceBlurb": "Name, business identification, timezone",
]

private let settingsMoreIosHomeFr: [String: String] = [
    "settingsMore.sectionAi": "Lou",
    "settingsMore.sectionAiBlurb":
        "L'assistant de Loonext : rédige des réponses et remplit les "
        + "détails des tâches",
    "settingsMore.sectionBilling": "Facturation",
    "settingsMore.sectionBillingBlurb": "Forfait, paiement et factures",
    "settingsMore.sectionCalling": "Appels",
    "settingsMore.sectionCallingBlurb":
        "Texto d'appel manqué, boîte vocale, filtrage, afficheur",
    "settingsMore.sectionDevices": "Appareils connectés",
    "settingsMore.sectionDevicesBlurb":
        "Chaque navigateur et téléphone qui a accès en ce moment",
    "settingsMore.sectionHelp": "Aide",
    "settingsMore.sectionHelpBlurb": "Écrivez-nous quand quelque chose ne va pas",
    "settingsMore.sectionHours": "Heures d'ouverture et réponse d'absence",
    "settingsMore.sectionHoursBlurb":
        "Quand vous êtes ouvert, et ce qu'entendent ceux qui écrivent hors "
        + "des heures",
    "settingsMore.sectionNotifications": "Notifications",
    "settingsMore.sectionNotificationsBlurb":
        "Courriel et notifications poussées pour les nouvelles "
        + "conversations",
    "settingsMore.sectionNumbers": "Numéros",
    "settingsMore.sectionNumbersBlurb":
        "Vos numéros, transferts, activation des textos, inscription",
    "settingsMore.sectionBlockedNumbers": "Numéros bloqués",
    "settingsMore.sectionBlockedNumbersBlurb": "Leurs textos et appels vont aux pourriels",
    "settingsMore.blockedNumbersIntro":
        "Les textos et appels de ces numéros vont directement aux pourriels.",
    "settingsMore.blockedNumbersEmpty": "Aucun numéro bloqué",
    "settingsMore.blockedNumbersEmptyBody":
        "Les textos et appels d’un numéro bloqué vont directement aux pourriels. "
        + "Bloquez-en un depuis sa conversation ou sa fiche client.",
    "settingsMore.blockedNumbersBy": "Bloqué par {name}, {date}",
    "settingsMore.blockedNumbersOn": "Bloqué le {date}",
    "settingsMore.blockedNumbersReason": "Raison : {reason}",
    "settingsMore.blockedNumbersUnblock": "Débloquer",
    "settingsMore.blockedNumbersBlock": "Bloquer",
    "settingsMore.sectionAuditLog": "Journal d'audit",
    "settingsMore.sectionAuditLogBlurb": "Qui a changé quoi depuis 12 mois",
    "settingsMore.auditPerson": "Personne",
    "settingsMore.auditChange": "Changement",
    "settingsMore.auditAllChanges": "Tous les changements",
    "settingsMore.auditWhen": "Quand",
    "settingsMore.auditAnyTime": "N'importe quand",
    "settingsMore.auditLastWeek": "7 derniers jours",
    "settingsMore.auditKindTeam": "Équipe",
    "settingsMore.auditKindCustomers": "Clients",
    "settingsMore.auditKindDeletions": "Suppressions et exportations",
    "settingsMore.auditKindNumbers": "Numéros de téléphone",
    "settingsMore.auditKindSettings": "Paramètres",
    "settingsMore.auditKindBilling": "Facturation et compte",
    "settingsMore.auditShowOlder": "Afficher plus ancien",
    "settingsMore.auditEmpty": "Aucun changement pour l'instant",
    "settingsMore.auditEmptyBody":
        "Les changements à votre équipe, à vos numéros et à vos paramètres "
        + "apparaissent ici.",
    "settingsMore.auditNoMatch": "Aucun changement ne correspond",
    "settingsMore.auditExported": "Journal d'audit enregistré",
    "settingsMore.sectionPayments": "Encaisser les paiements",
    "settingsMore.sectionPaymentsBlurb":
        "Prenez un acompte ou un paiement final directement depuis une "
        + "conversation",
    "settingsMore.sectionProfile": "Profil et compte",
    "settingsMore.sectionProfileBlurb": "Votre nom, le thème, le courriel et le mot de passe",
    "settingsMore.sectionTeam": "Équipe",
    "settingsMore.sectionTeamBlurb": "Qui peut voir et répondre aux textos de vos clients",
    "settingsMore.sectionTemplates": "Modèles et étiquettes",
    "settingsMore.sectionTemplatesBlurb":
        "Réponses enregistrées, et les étiquettes qui classent vos "
        + "conversations",
    "settingsMore.sectionUsage": "Utilisation",
    "settingsMore.sectionUsageBlurb":
        "Usage raisonnable, votre plafond de dépenses et les chiffres",
    "settingsMore.searchPlaceholder": "Rechercher dans les paramètres",
    "settingsMore.searchClear": "Effacer la recherche",
    "settingsMore.searchEmpty": "Aucun paramètre ne correspond à « {query} ».",
    "settingsMore.searchPath": "{group} › {section}",
    "settingsMore.groupWorkspace": "Entreprise",
    "settingsMore.groupMessages": "Messages",
    "settingsMore.groupPhone": "Appels et numéros",
    "settingsMore.callEffectOne": "Ce réglage a touché {count} appel ces {days} derniers jours.",
    "settingsMore.callEffectOther": "Ce réglage a touché {count} appels ces {days} derniers jours.",
    "settingsMore.callEffectView": "Les voir",
    "settingsMore.choiceChosenBy": "{name} a fait ce choix le {date}. Par défaut : {default}.",
    "settingsMore.choiceChangedFromDefault": "Différent du réglage par défaut : {default}.",
    "settingsMore.choiceOn": "activé",
    "settingsMore.choiceOff": "désactivé",
    "settingsMore.groupBilling": "Facturation et paiements",
    "settingsMore.groupYou": "Vous",
    "settingsMore.groupDevelopers": "Développeurs",
    "settingsMore.groupSupport": "Aide et nouveautés",
    "settingsMore.sectionWhatsNew": "Nouveautés",
    "settingsMore.sectionWhatsNewBlurb": "Ce qui a été livré récemment, et où le trouver",
    "settingsMore.sectionWorkspace": "Espace de travail",
    "settingsMore.sectionWorkspaceBlurb": "Nom, identification de l'entreprise, fuseau horaire",
]

private let settingsMoreIosWhatsNewEn: [String: String] = [
    "settingsMore.whatsNewBadge": "New",
    "settingsMore.whatsNewFooter":
        "Smaller repairs ship most days and are not listed. If you reported "
        + "something and want to know where it got to, ask us on the Help "
        + "page.",
    "settingsMore.whatsNewIntro":
        "Everything here has already shipped and is in the product now.",
]

private let settingsMoreIosWhatsNewFr: [String: String] = [
    "settingsMore.whatsNewBadge": "Nouveau",
    "settingsMore.whatsNewFooter":
        "De petites corrections sortent presque tous les jours et ne sont "
        + "pas listées. Si vous avez signalé quelque chose et voulez savoir "
        + "où ça en est, écrivez-nous depuis la page Aide.",
    "settingsMore.whatsNewIntro":
        "Tout ce qui est ici est déjà livré et se trouve dans le produit.",
]

private let settingsMoreIosTwoFactorEn: [String: String] = [
    "settingsMore.addToAuthenticator": "Add Loonext to your authenticator",
    "settingsMore.addToAuthenticatorBody":
        "Tap below to hand it to your authenticator app, or copy the key in "
        + "by hand. Then enter the six-digit code it shows.",
    // #473 — the summary names WHICH kinds are on, because two can be.
    // These four are the shared rule's return values (mfa-factors.ts); a
    // catalogue whose names differ from those renders the key itself.
    "settingsMore.tfaAuthenticatorOn": "Authenticator app is on",
    "settingsMore.tfaPasskeyOn": "Passkey is on",
    "settingsMore.tfaBothOn": "Passkey and authenticator app are on",
    "settingsMore.tfaOn": "Two-factor authentication is on",
    // Offered from inside the already-on state, and only for the kind that is
    // missing: an option that does not apply is absent, not greyed out.
    "settingsMore.tfaAddPasskey": "Add a passkey",
    "settingsMore.tfaAddAuthenticator": "Add an authenticator app",
    "settingsMore.tfaUsePasskey": "Use a passkey",
    "settingsMore.tfaPasskeyPitch":
        "Use Face ID, Touch ID or your passcode as the second step. Nothing " +
        "to type and nothing to lose - it stays on this iPhone. We will give " +
        "you backup codes for the day the iPhone doesn't.",
    "settingsMore.tfaPasskeyFactorName": "Passkey on iPhone",
    "settingsMore.tfaPasskeyFailed":
        "Couldn't add a passkey. Try again, or use an authenticator app.",
    "settingsMore.cantReachSignIn": "Can't reach the sign-in service. Check your connection.",
    "settingsMore.codeDidNotMatch":
        "That code didn't match. Check your app and try the next one.",
    "settingsMore.copied": "Copied",
    "settingsMore.copyAllCodes": "Copy all codes",
    "settingsMore.copyKey": "Copy key",
    "settingsMore.newRecoveryCodes": "New recovery codes",
    "settingsMore.noRecoveryCodesLeft": "No recovery codes left",
    "settingsMore.oneRecoveryCodeLeft": "1 recovery code left.",
    "settingsMore.openAuthenticator": "Open my authenticator app",
    "settingsMore.orEnterKey": "Or enter this key by hand:",
    "settingsMore.recoveryCodesLeft": "{count} recovery codes left.",
    "settingsMore.saveRecoveryCodes": "Save your recovery codes",
    "settingsMore.saveRecoveryCodesBody":
        "This is the only time you will see these. If you lose your phone, "
        + "one of these codes is how you get back in — without them, getting "
        + "back into your business number takes us weeks.",
    "settingsMore.savedThem": "I've saved them",
    "settingsMore.setUpTwoFactor": "Set up two-factor",
    "settingsMore.sixDigitCode": "Six-digit code",
    "settingsMore.somethingWentWrongStatus": "Something went wrong ({status}).",
    "settingsMore.tfaCodeCheckFailed": "Couldn't check that code. Try again.",
    "settingsMore.tfaFactorName": "Loonext on iPhone",
    "settingsMore.tfaSetupDidNotStart": "Setup didn't start. Try again.",
    "settingsMore.turnItOff": "Turn it off",
    "settingsMore.turnItOn": "Turn it on",
    "settingsMore.turnOff": "Turn off",
    "settingsMore.turnOffTwoFactorBody":
        "Your account goes back to a password alone. If this workspace "
        + "requires two-factor, you will be asked to set it up again the next "
        + "time you open the app.",
    "settingsMore.turnOffTwoFactorTitle": "Turn off two-factor authentication?",
    "settingsMore.twoFactorDesc":
        "A code from an app, on top of your password. It is what stops a "
        + "stolen password becoming somebody texting your customers as you.",
    "settingsMore.twoFactorHow":
        "You will add Loonext to an authenticator app — Google "
        + "Authenticator, 1Password, whatever you already use — and enter the "
        + "six-digit code it shows. We will give you backup codes for the day "
        + "you lose the phone.",
    "settingsMore.twoFactorOff": "Two-factor authentication is off.",
    "settingsMore.graceDays": "{count} days",
    "settingsMore.graceLabel": "Time to set it up",
    "settingsMore.graceNone": "None, starts now",
    "settingsMore.graceNoneWarning":
        "Anyone without it is locked out until they set it up.",
    "settingsMore.graceNoneYou": "You don't have it yet.",
    "settingsMore.requireTwoFactor": "Require two-factor for everyone",
    "settingsMore.requireTwoFactorBody":
        "We email everyone the deadline and how to set it up. After that, nobody "
        + "gets in without it.",
    "settingsMore.requireTwoFactorConfirm": "Require two-factor",
    "settingsMore.requireTwoFactorOff":
        "Without it, a stolen password is enough to text your customers as you.",
    "settingsMore.requireTwoFactorTitle": "Require two-factor for everyone?",
    "settingsMore.securityTitle": "Security",
    "settingsMore.twoFactorInForce": "Nobody gets in without it.",
    "settingsMore.twoFactorRequiredFrom": "Required from {when}.",
    "settingsMore.twoFactorTeamReady": "{enrolled} of {total} people have set it up.",
    "settingsMore.twoFactorOn": "Two-factor authentication is on.",
    "settingsMore.twoFactorTitle": "Two-factor authentication",
]

private let settingsMoreIosTwoFactorFr: [String: String] = [
    "settingsMore.addToAuthenticator": "Ajouter Loonext à votre application d'authentification",
    "settingsMore.addToAuthenticatorBody":
        "Touchez ci-dessous pour la transmettre à votre application "
        + "d'authentification, ou copiez la clé à la main. Entrez ensuite le "
        + "code à six chiffres qu'elle affiche.",
    "settingsMore.tfaAuthenticatorOn": "L'application d'authentification est active",
    "settingsMore.tfaPasskeyOn": "La clé d'accès est activée",
    "settingsMore.tfaBothOn":
        "La clé d'accès et l'application d'authentification sont activées",
    "settingsMore.tfaOn": "La double authentification est activée",
    "settingsMore.tfaAddPasskey": "Ajouter une clé d'accès",
    "settingsMore.tfaAddAuthenticator": "Ajouter une application d'authentification",
    "settingsMore.tfaUsePasskey": "Utiliser une clé d'accès",
    "settingsMore.tfaPasskeyPitch":
        "Utilisez Face ID, Touch ID ou votre code comme deuxième étape. Rien " +
        "à taper et rien à perdre - cela reste sur cet iPhone. Nous vous " +
        "donnerons des codes de secours pour le jour où l'iPhone vous fera " +
        "défaut.",
    "settingsMore.tfaPasskeyFactorName": "Clé d'accès sur iPhone",
    "settingsMore.tfaPasskeyFailed":
        "Impossible d'ajouter une clé d'accès. Réessayez, ou utilisez une " +
        "application d'authentification.",
    "settingsMore.cantReachSignIn":
        "Impossible de joindre le service de connexion. Vérifiez votre "
        + "connexion.",
    "settingsMore.codeDidNotMatch":
        "Ce code ne correspond pas. Vérifiez votre application et essayez "
        + "le suivant.",
    "settingsMore.copied": "Copié",
    "settingsMore.copyAllCodes": "Copier tous les codes",
    "settingsMore.copyKey": "Copier la clé",
    "settingsMore.newRecoveryCodes": "Nouveaux codes de récupération",
    "settingsMore.noRecoveryCodesLeft": "Aucun code de récupération restant",
    "settingsMore.oneRecoveryCodeLeft": "1 code de récupération restant.",
    "settingsMore.openAuthenticator": "Ouvrir mon application d'authentification",
    "settingsMore.orEnterKey": "Ou entrez cette clé à la main :",
    "settingsMore.recoveryCodesLeft": "{count} codes de récupération restants.",
    "settingsMore.saveRecoveryCodes": "Enregistrez vos codes de récupération",
    "settingsMore.saveRecoveryCodesBody":
        "C'est la seule fois où vous les verrez. Si vous perdez votre "
        + "téléphone, l'un de ces codes est votre moyen de revenir — sans "
        + "eux, récupérer l'accès à votre ligne d'affaires nous prend des "
        + "semaines.",
    "settingsMore.savedThem": "Je les ai enregistrés",
    "settingsMore.setUpTwoFactor": "Configurer la double authentification",
    "settingsMore.sixDigitCode": "Code à six chiffres",
    "settingsMore.somethingWentWrongStatus": "Une erreur s'est produite ({status}).",
    "settingsMore.tfaCodeCheckFailed": "Impossible de vérifier ce code. Réessayez.",
    "settingsMore.tfaFactorName": "Loonext sur iPhone",
    "settingsMore.tfaSetupDidNotStart": "La configuration n'a pas démarré. Réessayez.",
    "settingsMore.turnItOff": "Désactiver",
    "settingsMore.turnItOn": "Activer",
    "settingsMore.turnOff": "Désactiver",
    "settingsMore.turnOffTwoFactorBody":
        "Votre compte revient au mot de passe seul. Si cet espace de "
        + "travail exige la double authentification, on vous demandera de la "
        + "configurer de nouveau à votre prochaine ouverture de "
        + "l'application.",
    "settingsMore.turnOffTwoFactorTitle": "Désactiver l'authentification à deux facteurs ?",
    "settingsMore.twoFactorDesc":
        "Un code venant d'une application, en plus de votre mot de passe. "
        + "C'est ce qui empêche un mot de passe volé de devenir quelqu'un qui "
        + "texte vos clients en votre nom.",
    "settingsMore.twoFactorHow":
        "Vous ajouterez Loonext à une application d'authentification — "
        + "Google Authenticator, 1Password, celle que vous utilisez déjà — et "
        + "vous entrerez le code à six chiffres qu'elle affiche. Nous vous "
        + "donnerons des codes de secours pour le jour où vous perdrez le "
        + "téléphone.",
    "settingsMore.twoFactorOff": "L'authentification à deux facteurs est désactivée.",
    "settingsMore.graceDays": "{count} jours",
    "settingsMore.graceLabel": "Délai pour la configurer",
    "settingsMore.graceNone": "Aucun, dès maintenant",
    "settingsMore.graceNoneWarning":
        "Toute personne qui ne l'a pas est bloquée jusqu'à ce qu'elle la configure.",
    "settingsMore.graceNoneYou": "Vous ne l'avez pas encore.",
    "settingsMore.requireTwoFactor": "Exiger la double authentification pour tout le monde",
    "settingsMore.requireTwoFactorBody":
        "Nous envoyons à tout le monde la date limite et la marche à suivre par "
        + "courriel. Ensuite, personne n'entre sans elle.",
    "settingsMore.requireTwoFactorConfirm": "Exiger",
    "settingsMore.requireTwoFactorOff":
        "Sans elle, un mot de passe volé suffit pour texter vos clients en votre nom.",
    "settingsMore.requireTwoFactorTitle": "Exiger la double authentification pour tout le monde ?",
    "settingsMore.securityTitle": "Sécurité",
    "settingsMore.twoFactorInForce": "Personne n'entre sans elle.",
    "settingsMore.twoFactorRequiredFrom": "Exigée à partir du {when}.",
    "settingsMore.twoFactorTeamReady": "{enrolled} personnes sur {total} l'ont configurée.",
    "settingsMore.twoFactorOn": "L'authentification à deux facteurs est active.",
    "settingsMore.twoFactorTitle": "Authentification à deux facteurs",
]

private let settingsMoreIosTeamEn: [String: String] = [
    "settingsMore.charactersLeft": "{count} characters left",
    "settingsMore.checking": "Checking…",
    "settingsMore.copyLink": "Copy link",
    "settingsMore.memberRemoved": "{name} removed.",
    "settingsMore.nobodyYet": "Nobody yet",
    "settingsMore.removeBody": "They lose access now. Their messages stay.",
    "settingsMore.removeTitle": "Remove {name}?",
    "settingsMore.removedAgo": "Removed {ago}",
    "settingsMore.removedHeading": "Removed",
    "settingsMore.takesOver": "Who takes over {work}?",
    "settingsMore.taskMany": "{count} tasks",
    "settingsMore.taskOne": "1 task",
    "settingsMore.done": "Done",
    "settingsMore.email": "Email",
    "settingsMore.enterTeammateEmail": "Enter the teammate's email address.",
    "settingsMore.giveUpAccessTitle": "Give up your own access?",
    "settingsMore.invite": "Invite",
    "settingsMore.inviteEmailFailed":
        "We couldn't email that invite. Use Copy link below and share it "
        + "yourself.",
    "settingsMore.inviteExpired": "Expired, doesn't hold a seat",
    "settingsMore.inviteExpires": "Expires {date}",
    "settingsMore.inviteLinkCopied": "Invite link copied.",
    "settingsMore.inviteNoteLabel": "What to tell them (optional)",
    "settingsMore.inviteNoteOneShot":
        "They see this once, when they join. You cannot change it after the "
        + "invite goes out.",
    "settingsMore.invitePending": "{role} · {when}",
    "settingsMore.inviteRevoked": "Invite revoked.",
    "settingsMore.resendInvite": "Resend",
    "settingsMore.inviteResent": "Invite resent.",
    "settingsMore.inviteSentTo": "Invite sent to {email}.",
    "settingsMore.inviteTeammate": "Invite a teammate",
    "settingsMore.invites": "Invites",
    "settingsMore.inviting": "Inviting…",
    "settingsMore.joinedAgo": "Joined {ago}",
    "settingsMore.makeMeRole": "Make me {role}",
    "settingsMore.memberAccessFailed": "Couldn't load their access. Try again.",
    "settingsMore.memberNumbersDesc":
        "What they can do on each number, and the rule that decided it.",
    "settingsMore.memberNumbersTitle": "Numbers {name} can reach",
    "settingsMore.members": "Members",
    "settingsMore.membersDesc": "Who can see and answer your customers' texts.",
    "settingsMore.nameYou": "{name} (you)",
    "settingsMore.noNumbersInWorkspace": "This workspace has no numbers yet.",
    "settingsMore.numbersLink": "Numbers",
    "settingsMore.oneCharacterLeft": "1 character left",
    "settingsMore.onlyAdminsInvite":
        "Only owners and admins can invite or remove teammates.",
    "settingsMore.pendingInvites": "Pending invites",
    "settingsMore.revoke": "Revoke",
    "settingsMore.revoking": "Revoking…",
    "settingsMore.roleAdmin": "Admin",
    "settingsMore.roleAdminBlurb":
        "Everything except transferring ownership and closing the workspace",
    "settingsMore.roleBookkeeper": "Bookkeeper",
    "settingsMore.roleBookkeeperBlurb": "Billing and invoices only; no access to conversations",
    "settingsMore.roleChanged": "{name} is now {role}.",
    "settingsMore.roleMember": "Member",
    "settingsMore.roleMemberBlurb": "Read and answer customers; no billing, team or settings",
    "settingsMore.roleOwner": "Owner",
    "settingsMore.roleReadOnly": "View only",
    "settingsMore.roleReadOnlyBlurb": "Can see conversations, cannot reply or change anything",
    "settingsMore.seatsFull":
        "All seats are taken. Remove a teammate or revoke a pending "
        + "invite first.",
    "settingsMore.seatsUsed": "{used} of {limit} seats",
    "settingsMore.seatsUsedWithUpgrade": "{used} of {limit} seats. Upgrade for more",
]

private let settingsMoreIosTeamFr: [String: String] = [
    "settingsMore.charactersLeft": "Il reste {count} caractères",
    "settingsMore.checking": "Vérification…",
    "settingsMore.copyLink": "Copier le lien",
    "settingsMore.memberRemoved": "{name} ne fait plus partie de l'équipe.",
    "settingsMore.nobodyYet": "Personne pour le moment",
    "settingsMore.removeBody": "Cette personne perd l'accès. Ses messages restent.",
    "settingsMore.removeTitle": "Retirer {name} ?",
    "settingsMore.removedAgo": "Retiré {ago}",
    "settingsMore.removedHeading": "Retirés",
    "settingsMore.takesOver": "Qui prend le relais pour {work} ?",
    "settingsMore.taskMany": "{count} tâches",
    "settingsMore.taskOne": "1 tâche",
    "settingsMore.done": "Terminé",
    "settingsMore.email": "Courriel",
    "settingsMore.enterTeammateEmail": "Entrez l'adresse courriel du coéquipier.",
    "settingsMore.giveUpAccessTitle": "Renoncer à votre propre accès ?",
    "settingsMore.invite": "Inviter",
    "settingsMore.inviteEmailFailed":
        "Nous n'avons pas pu envoyer cette invitation par courriel. "
        + "Utilisez Copier le lien ci-dessous et partagez-le vous-même.",
    "settingsMore.inviteExpired": "Expirée, n'occupe pas de place",
    "settingsMore.inviteExpires": "Expire le {date}",
    "settingsMore.inviteLinkCopied": "Lien d'invitation copié.",
    "settingsMore.inviteNoteLabel": "Ce qu'il faut lui dire (facultatif)",
    "settingsMore.inviteNoteOneShot":
        "La personne le voit une seule fois, à son arrivée. Vous ne pouvez "
        + "plus le changer une fois l'invitation partie.",
    "settingsMore.invitePending": "{role} · {when}",
    "settingsMore.inviteRevoked": "Invitation révoquée.",
    "settingsMore.resendInvite": "Renvoyer",
    "settingsMore.inviteResent": "Invitation renvoyée.",
    "settingsMore.inviteSentTo": "Invitation envoyée à {email}.",
    "settingsMore.inviteTeammate": "Inviter un coéquipier",
    "settingsMore.invites": "Invitations",
    "settingsMore.inviting": "Invitation…",
    "settingsMore.joinedAgo": "Arrivé {ago}",
    "settingsMore.makeMeRole": "Faites de moi un {role}",
    "settingsMore.memberAccessFailed": "Impossible de charger son accès. Réessayez.",
    "settingsMore.memberNumbersDesc":
        "Ce que cette personne peut faire sur chaque numéro, et la règle "
        + "qui l'a décidé.",
    "settingsMore.memberNumbersTitle": "Numéros que {name} peut joindre",
    "settingsMore.members": "Membres",
    "settingsMore.membersDesc": "Qui peut voir et répondre aux textos de vos clients.",
    "settingsMore.nameYou": "{name} (vous)",
    "settingsMore.noNumbersInWorkspace": "Cet espace de travail n'a encore aucun numéro.",
    "settingsMore.numbersLink": "Numéros",
    "settingsMore.oneCharacterLeft": "Il reste 1 caractère",
    "settingsMore.onlyAdminsInvite":
        "Seuls les propriétaires et les administrateurs peuvent inviter ou "
        + "retirer des collègues.",
    "settingsMore.pendingInvites": "Invitations en attente",
    "settingsMore.revoke": "Révoquer",
    "settingsMore.revoking": "Révocation…",
    "settingsMore.roleAdmin": "Admin",
    "settingsMore.roleAdminBlurb":
        "Tout, sauf céder la propriété et fermer l'espace de travail",
    "settingsMore.roleBookkeeper": "Comptable",
    "settingsMore.roleBookkeeperBlurb":
        "Facturation et factures seulement ; aucun accès aux conversations",
    "settingsMore.roleChanged": "{name} est maintenant {role}.",
    "settingsMore.roleMember": "Membre",
    "settingsMore.roleMemberBlurb":
        "Lit et répond aux clients ; ni facturation, ni équipe, ni "
        + "paramètres",
    "settingsMore.roleOwner": "Propriétaire",
    "settingsMore.roleReadOnly": "Consultation seulement",
    "settingsMore.roleReadOnlyBlurb":
        "Peut voir les conversations, sans répondre ni rien changer",
    "settingsMore.seatsFull":
        "Toutes les places sont prises. Retirez un collègue ou "
        + "révoquez une invitation en attente d'abord.",
    "settingsMore.seatsUsed": "{used} sur {limit} places",
    "settingsMore.seatsUsedWithUpgrade":
        "{used} sur {limit} places. Passez au forfait supérieur pour en ajouter.",
]

private let settingsMoreIosTagsEn: [String: String] = [
    "settingsMore.describe": "Describe",
    "settingsMore.edit": "Edit",
    "settingsMore.merge": "Merge",
    "settingsMore.mergeBody":
        "Every conversation tagged \"{tag}\" keeps its place under the tag "
        + "you pick, and this one goes away. Nothing is untagged.",
    "settingsMore.mergeDirection": "{uses} moves to \"{target}\". \"{tag}\" stops existing.",
    "settingsMore.mergeKeepWhich": "Keep which tag?",
    "settingsMore.mergeTitle": "Merge \"{tag}\" into another tag",
    "settingsMore.mergedInto": "Merged into \"{target}\".",
    "settingsMore.merging": "Merging…",
    "settingsMore.tagDescribePlaceholder": "What does this one mean?",
    "settingsMore.tagLastUsed": " · last {ago}",
    "settingsMore.tagLockDesc":
        "Anyone on the crew can add a tag by default. Lock it once your "
        + "list is the list.",
    "settingsMore.tagLockLabel": "Only owners and admins can create tags",
    "settingsMore.tagLockSupporting":
        "Everyone can still use every tag you already have. This only stops "
        + "new ones being invented mid-job.",
    "settingsMore.tagLockTitle": "Who can create tags",
    "settingsMore.tagLockedNote":
        "A tech who needs a category you do not have will leave the conversation "
        + "untagged rather than ask. Check the list below now and then.",
    "settingsMore.tagNeverUsed": "never used",
    "settingsMore.tagOneThread": "1 conversation",
    "settingsMore.tagThreads": "{count} conversations",
    "settingsMore.tagsDesc":
        "What the crew has been tagging, and how often. The quiet ones at "
        + "the bottom are usually duplicates of something above.",
    "settingsMore.tagsTitle": "Tags",
]

private let settingsMoreIosTagsFr: [String: String] = [
    "settingsMore.describe": "Décrire",
    "settingsMore.edit": "Modifier",
    "settingsMore.merge": "Fusionner",
    "settingsMore.mergeBody":
        "Chaque conversation étiquetée « {tag} » garde sa place sous "
        + "l'étiquette que vous choisissez, et celle-ci disparaît. Rien n'est "
        + "laissé sans étiquette.",
    "settingsMore.mergeDirection": "{uses} passe à « {target} ». « {tag} » cesse d'exister.",
    "settingsMore.mergeKeepWhich": "Quelle étiquette garder ?",
    "settingsMore.mergeTitle": "Fusionner « {tag} » avec une autre étiquette",
    "settingsMore.mergedInto": "Fusionnée avec « {target} ».",
    "settingsMore.merging": "Fusion…",
    "settingsMore.tagDescribePlaceholder": "Qu'est-ce que celle-ci veut dire ?",
    "settingsMore.tagLastUsed": " · dernière fois {ago}",
    "settingsMore.tagLockDesc":
        "Par défaut, toute l'équipe peut ajouter une étiquette. Verrouillez "
        + "une fois que votre liste est la bonne.",
    "settingsMore.tagLockLabel":
        "Seuls les propriétaires et les admins peuvent créer des étiquettes",
    "settingsMore.tagLockSupporting":
        "Tout le monde peut encore utiliser les étiquettes existantes. Cela "
        + "empêche seulement d'en inventer de nouvelles en plein travail.",
    "settingsMore.tagLockTitle": "Qui peut créer des étiquettes",
    "settingsMore.tagLockedNote":
        "Un technicien qui a besoin d'une catégorie que vous n'avez pas "
        + "laissera la conversation sans étiquette plutôt que de demander. "
        + "Revoyez la liste ci-dessous de temps en temps.",
    "settingsMore.tagNeverUsed": "jamais utilisée",
    "settingsMore.tagOneThread": "1 conversation",
    "settingsMore.tagThreads": "{count} conversations",
    "settingsMore.tagsDesc":
        "Ce que l'équipe étiquette, et à quelle fréquence. Celles qui "
        + "traînent en bas sont souvent des doublons de quelque chose plus "
        + "haut.",
    "settingsMore.tagsTitle": "Étiquettes",
]

private let settingsMoreIosTemplatesEn: [String: String] = [
    "settingsMore.createFirstTemplate": "Create your first template",
    "settingsMore.createTemplate": "Create template",
    "settingsMore.deleteTemplateBody":
        "It disappears from the composer's Templates picker for the whole "
        + "crew. This can't be undone.",
    "settingsMore.deleteTemplateTitle": "Delete \"{name}\"?",
    "settingsMore.editTemplate": "Edit template",
    "settingsMore.keepIt": "Keep it",
    "settingsMore.newTemplate": "New template",
    "settingsMore.noTemplatesYet":
        "No templates yet. Save a reply you send often, then insert it from "
        + "Templates in the composer.",
    "settingsMore.oneSegmentPerSend": "1 segment per send",
    "settingsMore.previewFor": "Preview for {name}",
    "settingsMore.savedReplies": "Saved replies",
    "settingsMore.savedReply": "Saved reply",
    "settingsMore.segmentsPerSend": "{count} segments per send",
    "settingsMore.templateCategory": "Category (optional)",
    "settingsMore.templateCategorySample": "Quoting",
    "settingsMore.templateCounter": "{used}/{max} · ",
    "settingsMore.templateCreated": "Template created.",
    "settingsMore.templateDeleted": "Template deleted.",
    "settingsMore.templateMessage": "Message",
    "settingsMore.templateMessageSample": "On our way. See you in about 20 minutes.",
    "settingsMore.templateName": "Name",
    "settingsMore.templateNameSample": "On my way",
    "settingsMore.templateSaved": "Template saved.",
    "settingsMore.templateVariables": "Variables",
    "settingsMore.templateVariablesHint":
        "Tap to insert. Each one fills in per contact when the message "
        + "sends.",
    "settingsMore.templatesIntro":
        "Replies you type all the time, saved once. Tap Templates in the "
        + "composer to insert one. Anyone on the crew can add or change them.",
    "settingsMore.updatedAgo": "Updated {ago}",
    "settingsMore.updatedBy": "{line} by {editor}",
    "settingsMore.updatedJustNow": "Updated just now",
    "settingsMore.updatedOn": "Updated {when}",
]

private let settingsMoreIosTemplatesFr: [String: String] = [
    "settingsMore.createFirstTemplate": "Créer votre premier modèle",
    "settingsMore.createTemplate": "Créer le modèle",
    "settingsMore.deleteTemplateBody":
        "Il disparaît du sélecteur Modèles du composeur pour toute "
        + "l'équipe. Cette action est irréversible.",
    "settingsMore.deleteTemplateTitle": "Supprimer « {name} » ?",
    "settingsMore.editTemplate": "Modifier le modèle",
    "settingsMore.keepIt": "Le garder",
    "settingsMore.newTemplate": "Nouveau modèle",
    "settingsMore.noTemplatesYet":
        "Aucun modèle pour l'instant. Enregistrez une réponse que vous "
        + "envoyez souvent, puis insérez-la depuis Modèles dans le composeur.",
    "settingsMore.oneSegmentPerSend": "1 segment par envoi",
    "settingsMore.previewFor": "Aperçu pour {name}",
    "settingsMore.savedReplies": "Réponses enregistrées",
    "settingsMore.savedReply": "Réponse enregistrée",
    "settingsMore.segmentsPerSend": "{count} segments par envoi",
    "settingsMore.templateCategory": "Catégorie (facultatif)",
    "settingsMore.templateCategorySample": "Soumissions",
    "settingsMore.templateCounter": "{used}/{max} · ",
    "settingsMore.templateCreated": "Modèle créé.",
    "settingsMore.templateDeleted": "Modèle supprimé.",
    "settingsMore.templateMessage": "Message",
    "settingsMore.templateMessageSample":
        "Nous sommes en route. On arrive dans une vingtaine de minutes.",
    "settingsMore.templateName": "Nom",
    "settingsMore.templateNameSample": "En route",
    "settingsMore.templateSaved": "Modèle enregistré.",
    "settingsMore.templateVariables": "Variables",
    "settingsMore.templateVariablesHint":
        "Touchez pour insérer. Chacune se remplit selon le client au moment "
        + "de l'envoi.",
    "settingsMore.templatesIntro":
        "Les réponses que vous tapez tout le temps, enregistrées une fois. "
        + "Touchez Modèles dans le composeur pour en insérer une. Toute "
        + "l'équipe peut en ajouter ou les modifier.",
    "settingsMore.updatedAgo": "Mis à jour {ago}",
    "settingsMore.updatedBy": "{line} par {editor}",
    "settingsMore.updatedJustNow": "Mis à jour à l'instant",
    "settingsMore.updatedOn": "Mis à jour le {when}",
]

private let settingsMoreIosGreetingEn: [String: String] = [
    "settingsMore.callMe": "Call me",
    "settingsMore.calling": "Calling…",
    "settingsMore.callingNow": "Calling {number} now",
    "settingsMore.captureSteps":
        "Answer, speak after the beep, then hang up. You can close this window.",
    "settingsMore.deleteGreeting": "Delete {name}",
    "settingsMore.deleteGreetingBody":
        "Any number using it goes back to the written words, read aloud. "
        + "Callers hear the change on the next call.",
    "settingsMore.deleteGreetingTitle": "Delete \"{name}\"?",
    "settingsMore.greetingDefaultName": "Voicemail greeting",
    "settingsMore.greetingDefaultNameAfterHours": "After-hours greeting",
    "settingsMore.greetingDeleted": "Deleted.",
    "settingsMore.greetingOnACall": "You are on a call. End it and try again.",
    "settingsMore.greetingSaved": "Callers now hear your recording.",
    "settingsMore.greetingSavedAfterHours": "Callers now hear your recording after hours.",
    "settingsMore.hearItBack": "Play",
    "settingsMore.micRefused":
        "Allow the microphone in iOS Settings and try again, or record by phone.",
    "settingsMore.micUnavailable":
        "The microphone is not available. Close any call and try again.",
    "settingsMore.nameIt": "Name",
    "settingsMore.nothingRecorded": "Nothing was recorded. Try holding the phone closer.",
    "settingsMore.record": "Record your own voice",
    "settingsMore.recordAfterHours": "Record an after-hours greeting",
    "settingsMore.recordAgain": "Record again",
    "settingsMore.recordAnother": "Record another",
    "settingsMore.recordOnPhone": "Record by phone",
    "settingsMore.recordOnPhoneBody": "We'll call you. Speak after the beep, then hang up.",
    "settingsMore.recordedLength": "Your recording ({length})",
    "settingsMore.recordingNow": "Recording. Speak now, up to two minutes.",
    "settingsMore.saveGreeting": "Use this recording",
    "settingsMore.stop": "Stop",
    "settingsMore.takeWontPlay": "That recording would not play back. Record it again.",
]

private let settingsMoreIosGreetingFr: [String: String] = [
    "settingsMore.callMe": "Appelez-moi",
    "settingsMore.calling": "Appel en cours…",
    "settingsMore.callingNow": "Appel en cours au {number}",
    "settingsMore.captureSteps":
        "Répondez, parlez après le bip, puis raccrochez. Vous pouvez fermer cette fenêtre.",
    "settingsMore.deleteGreeting": "Supprimer {name}",
    "settingsMore.deleteGreetingBody":
        "Tout numéro qui l'utilise revient aux mots écrits, lus à voix "
        + "haute. Les appelants entendent le changement au prochain appel.",
    "settingsMore.deleteGreetingTitle": "Supprimer « {name} » ?",
    "settingsMore.greetingDefaultName": "Message d'accueil",
    "settingsMore.greetingDefaultNameAfterHours": "Message d'accueil hors des heures",
    "settingsMore.greetingDeleted": "Supprimé.",
    "settingsMore.greetingOnACall": "Vous êtes en appel. Terminez-le et réessayez.",
    "settingsMore.greetingSaved": "Vos appelants entendent maintenant votre enregistrement.",
    "settingsMore.greetingSavedAfterHours":
        "Vos appelants entendent maintenant votre enregistrement en dehors des heures.",
    "settingsMore.hearItBack": "Écouter",
    "settingsMore.micRefused":
        "Autorisez le microphone dans les Réglages et réessayez, ou enregistrez par téléphone.",
    "settingsMore.micUnavailable":
        "Le microphone n'est pas disponible. Terminez tout appel et "
        + "réessayez.",
    "settingsMore.nameIt": "Nom",
    "settingsMore.nothingRecorded":
        "Rien n'a été enregistré. Essayez de tenir le téléphone plus près.",
    "settingsMore.record": "Enregistrer votre voix",
    "settingsMore.recordAfterHours": "Enregistrer un message hors des heures",
    "settingsMore.recordAgain": "Enregistrer de nouveau",
    "settingsMore.recordAnother": "Enregistrer un autre message",
    "settingsMore.recordOnPhone": "Enregistrer par téléphone",
    "settingsMore.recordOnPhoneBody": "Nous vous appelons. Parlez après le bip, puis raccrochez.",
    "settingsMore.recordedLength": "Votre enregistrement ({length})",
    "settingsMore.recordingNow": "Enregistrement en cours. Parlez, jusqu'à deux minutes.",
    "settingsMore.saveGreeting": "Utiliser cet enregistrement",
    "settingsMore.stop": "Arrêter",
    "settingsMore.takeWontPlay":
        "Cet enregistrement ne peut pas être joué. Enregistrez-le de "
        + "nouveau.",
]

private let settingsMoreIosTextEnableEn: [String: String] = [
    "settingsMore.callMeInstead": "Call me instead",
    "settingsMore.codeComingByCall": "You'll get a call at your number with the code.",
    "settingsMore.codeSentBySms": "Code sent by text to your number.",
    "settingsMore.fullStop": ".",
    "settingsMore.landlineNumberLabel": "Your landline or VoIP number",
    "settingsMore.textEnableDialogBody":
        "Calls stay with your current carrier. It reviews the request, usually within a few "
        + "business days, and then texting starts.",
    "settingsMore.textEnableStartAction": "Add texting",
    "settingsMore.textEnableStarted":
        "We're adding texting. Upload your signed authorization and a recent bill next.",
    "settingsMore.hostedAdding": "Adding texting",
    "settingsMore.hostedStatePending":
        "Waiting on carrier review, typically a few business days. Calls keep working with "
        + "your current carrier the whole time.",
    "settingsMore.hostedStateActionRequired":
        "The carrier needs your signed authorization (LOA) and a recent bill before it can "
        + "continue.",
    "settingsMore.hostedStateInProgress":
        "Your documents are with the carrier for review. Nothing to do; texting turns on "
        + "here the moment it completes.",
    "settingsMore.hostedStateFailedFallback":
        "The carrier couldn't complete this. Check your documents and resubmit.",
    "settingsMore.hostedOwnerUploads": "An owner or admin uploads the authorization and bill.",
    "settingsMore.hostedAskOwnerToFix": "Ask an owner or admin to fix the documents and resubmit.",
    "settingsMore.hostedDocsNote": "PDF only, under 5 MB each.",
    "settingsMore.hostedVerifyBody":
        "If the carrier asks for proof, get a one-time code at {number} (by text, or an "
        + "automated call if it can't receive texts) and enter it below.",
    "settingsMore.hostedResubmitted": "Resubmitted. We'll run it past the carrier again.",
    "settingsMore.hostedRemoveTitle": "Remove texting from {number}?",
    "settingsMore.hostedRemoveBody":
        "This releases the number from Loonext: texting stops and its plan slot frees up. "
        + "Calls aren't affected; the number itself stays with your current carrier. Adding "
        + "texting again later means a fresh carrier review.",
    "settingsMore.hostedKeepTexting": "Keep texting",
    "settingsMore.hostedRemoveTexting": "Remove texting",
    "settingsMore.hostedTextingRemoved": "Texting removed from {number}.",
    "settingsMore.hostedCancelAction": "Stop adding texting",
    "settingsMore.hostedCancelTitle": "Stop adding texting to {number}?",
    "settingsMore.hostedCancelBody":
        "Your number is untouched; calls and service stay with your current carrier. You can "
        + "start again any time.",
    "settingsMore.hostedKeepGoing": "Keep going",
    "settingsMore.hostedCancelled": "We stopped adding texting.",
    "settingsMore.loaUploaded": "Signed authorization uploaded.",
    "settingsMore.numberVerified": "Number verified.",
    "settingsMore.plainBillUploaded": "Bill uploaded.",
    "settingsMore.replaceBill": "Replace bill",
    "settingsMore.replaceLoa": "Replace authorization",
    "settingsMore.resubmit": "Resubmit",
    "settingsMore.resubmitting": "Resubmitting…",
    "settingsMore.textMeTheCode": "Text me the code",
    "settingsMore.uploadBill": "Upload bill",
    "settingsMore.uploadLoa": "Upload authorization",
    "settingsMore.verificationCode": "Verification code",
    "settingsMore.verify": "Verify",
]

private let settingsMoreIosTextEnableFr: [String: String] = [
    "settingsMore.callMeInstead": "Appelez-moi plutôt",
    "settingsMore.codeComingByCall": "Vous recevrez un appel à votre numéro avec le code.",
    "settingsMore.codeSentBySms": "Code envoyé par texto à votre numéro.",
    "settingsMore.fullStop": ".",
    "settingsMore.landlineNumberLabel": "Votre ligne fixe ou numéro VoIP",
    "settingsMore.textEnableDialogBody":
        "Les appels restent chez votre fournisseur actuel. Il examine la demande, "
        + "habituellement en quelques jours ouvrables, puis les textos commencent.",
    "settingsMore.textEnableStartAction": "Ajouter les textos",
    "settingsMore.textEnableStarted":
        "Nous ajoutons les textos. Téléversez ensuite votre autorisation signée et une "
        + "facture récente.",
    "settingsMore.hostedAdding": "Ajout des textos en cours",
    "settingsMore.hostedStatePending":
        "En attente de l'examen du fournisseur, habituellement quelques jours ouvrables. Les "
        + "appels continuent de fonctionner avec votre fournisseur actuel pendant tout ce "
        + "temps.",
    "settingsMore.hostedStateActionRequired":
        "Le fournisseur a besoin de votre autorisation signée (LOA) et d'une facture récente "
        + "avant de pouvoir continuer.",
    "settingsMore.hostedStateInProgress":
        "Vos documents sont chez le fournisseur pour examen. Rien à faire ; les textos "
        + "s'activent ici dès que c'est terminé.",
    "settingsMore.hostedStateFailedFallback":
        "Le fournisseur n'a pas pu compléter la demande. Vérifiez vos documents et "
        + "renvoyez-la.",
    "settingsMore.hostedOwnerUploads":
        "Un propriétaire ou un administrateur téléverse l'autorisation et la facture.",
    "settingsMore.hostedAskOwnerToFix":
        "Demandez à un propriétaire ou à un administrateur de corriger les documents et de "
        + "renvoyer la demande.",
    "settingsMore.hostedDocsNote": "PDF seulement, moins de 5 Mo chacun.",
    "settingsMore.hostedVerifyBody":
        "Si le fournisseur demande une preuve, obtenez un code à usage unique au {number} "
        + "(par texto, ou par appel automatisé si la ligne ne reçoit pas de textos) et "
        + "entrez-le ci-dessous.",
    "settingsMore.hostedResubmitted":
        "Demande renvoyée. Nous la soumettrons de nouveau au fournisseur.",
    "settingsMore.hostedRemoveTitle": "Retirer les textos du {number} ?",
    "settingsMore.hostedRemoveBody":
        "Cela libère le numéro de Loonext : les textos s'arrêtent et sa place dans le "
        + "forfait se libère. Les appels ne sont pas touchés ; le numéro lui-même reste chez "
        + "votre fournisseur actuel. Y réactiver les textos plus tard exige un nouvel examen "
        + "du fournisseur.",
    "settingsMore.hostedKeepTexting": "Garder les textos",
    "settingsMore.hostedRemoveTexting": "Retirer les textos",
    "settingsMore.hostedTextingRemoved": "Textos retirés du {number}.",
    "settingsMore.hostedCancelAction": "Arrêter l'ajout des textos",
    "settingsMore.hostedCancelTitle": "Arrêter l'ajout des textos au {number} ?",
    "settingsMore.hostedCancelBody":
        "Votre numéro reste intact ; les appels et le service restent chez votre fournisseur "
        + "actuel. Vous pouvez recommencer à tout moment.",
    "settingsMore.hostedKeepGoing": "Continuer",
    "settingsMore.hostedCancelled": "L'ajout des textos est arrêté.",
    "settingsMore.loaUploaded": "Autorisation signée téléversée.",
    "settingsMore.numberVerified": "Numéro vérifié.",
    "settingsMore.plainBillUploaded": "Facture téléversée.",
    "settingsMore.replaceBill": "Remplacer la facture",
    "settingsMore.replaceLoa": "Remplacer l'autorisation",
    "settingsMore.resubmit": "Soumettre de nouveau",
    "settingsMore.resubmitting": "Nouvelle soumission…",
    "settingsMore.textMeTheCode": "Envoyez-moi le code par texto",
    "settingsMore.uploadBill": "Téléverser la facture",
    "settingsMore.uploadLoa": "Téléverser l'autorisation",
    "settingsMore.verificationCode": "Code de vérification",
    "settingsMore.verify": "Vérifier",
]

private let settingsMoreIosRegistrationEn: [String: String] = [
    "settingsMore.businessNumberLabel": "Business number",
    "settingsMore.campaignIntro": "What carriers read about your texts",
    "settingsMore.contactEmail": "Contact email",
    "settingsMore.contactPhone": "Contact phone",
    "settingsMore.editDetails": "Edit your details",
    "settingsMore.enterDetails": "Enter your details",
    "settingsMore.editTexts": "Edit your texts",
    "settingsMore.hasEin": "Do you have an EIN?",
    "settingsMore.hasBusinessNumber": "Do you have a business number?",
    "settingsMore.hasIdYes": "Yes",
    "settingsMore.hasIdNo": "No",
    "settingsMore.oneNumberLimit": "Without one, carriers allow you a single phone number.",
    "settingsMore.einLabel": "EIN",
    "settingsMore.enterContactEmail": "Enter a contact email address.",
    "settingsMore.enterContactPhone": "Enter a contact phone number.",
    "settingsMore.enterCra": "Enter your CRA business number.",
    "settingsMore.enterEin": "Enter your 9-digit EIN (numbers only, dashes ok).",
    "settingsMore.enterField": "Enter {field}.",
    "settingsMore.enterMobileForCode":
        "Enter a US or Canadian mobile number; it gets the verification "
        + "text.",
    "settingsMore.enterWebsite":
        "Enter a web address (e.g. mikesplumbing.com) or leave it blank.",
    "settingsMore.fieldCity": "the city",
    "settingsMore.fieldFirstName": "your first name",
    "settingsMore.fieldKnownName": "the business name customers know",
    "settingsMore.fieldLastName": "your last name",
    "settingsMore.fieldLegalName": "your legal business name",
    "settingsMore.fieldPostal": "the postal code",
    "settingsMore.fieldProvince": "the province",
    "settingsMore.fieldState": "the state",
    "settingsMore.fieldStreet": "the street address",
    "settingsMore.fieldTooLong": "Keep {field} under {max} characters.",
    "settingsMore.fieldZip": "the ZIP code",
    "settingsMore.firstName": "Legal first name",
    "settingsMore.howCustomersOptIn": "How customers agree to texts",
    "settingsMore.industry": "Kind of work",
    "settingsMore.verticalProfessional": "Professional & home services",
    "settingsMore.verticalConstruction": "Construction & trades",
    "settingsMore.verticalAgriculture": "Agriculture & landscaping",
    "settingsMore.verticalRetail": "Retail",
    "settingsMore.verticalHospitality": "Hospitality, food & travel",
    "settingsMore.verticalRealEstate": "Real estate & property",
    "settingsMore.verticalHealthcare": "Healthcare & wellness",
    "settingsMore.verticalTransportation": "Transportation & moving",
    "settingsMore.verticalEducation": "Education",
    "settingsMore.verticalFinancial": "Financial services",
    "settingsMore.verticalInsurance": "Insurance",
    "settingsMore.verticalLegal": "Legal",
    "settingsMore.verticalTechnology": "Technology",
    "settingsMore.verticalManufacturing": "Manufacturing",
    "settingsMore.verticalEnergy": "Energy & utilities",
    "settingsMore.verticalCommunication": "Communications & media",
    "settingsMore.verticalEntertainment": "Entertainment & events",
    "settingsMore.verticalHumanResources": "Staffing & HR",
    "settingsMore.verticalPostal": "Postal & delivery",
    "settingsMore.verticalNgo": "Nonprofit",
    "settingsMore.verticalGovernment": "Government",
    "settingsMore.verticalPolitical": "Political",
    "settingsMore.verticalGambling": "Gambling",
    "settingsMore.knownBusinessName": "Business name customers know",
    "settingsMore.lastName": "Legal last name",
    "settingsMore.legalBusinessName": "Legal business name",
    "settingsMore.mobileForCode": "Mobile for the verification text",
    "settingsMore.optInTooLong": "Keep the opt-in description under 2,048 characters.",
    "settingsMore.optInTooShort":
        "Carriers need at least 40 characters here: describe how customers "
        + "ask you to text them.",
    "settingsMore.postalLabel": "Postal code",
    "settingsMore.provinceLabel": "Province",
    "settingsMore.registrationSubmitted":
        "Submitted. We'll email you when carriers approve it.",
    "settingsMore.sampleText1": "A text you'd send",
    "settingsMore.sampleText2": "Another text you'd send",
    "settingsMore.changeCarrierTexts": "Change",
    "settingsMore.defaultOptIn":
        "Customers text or call our business, ask us to text them in person or "
        + "by phone, or request a text on our website. We never send marketing "
        + "blasts.",
    "settingsMore.defaultSample1":
        "Hi, it's {name}. We can fit you in tomorrow between 9 and 11am. Does "
        + "that still work for you?",
    "settingsMore.defaultSample2":
        "{name} here. Your quote is ready. Reply YES to book it, or text us with "
        + "any questions.",
    "settingsMore.sampleTooLong": "Keep each sample under 1,024 characters.",
    "settingsMore.sampleTooShort":
        "Each sample needs at least 20 characters: a real text you'd send.",
    "settingsMore.stateLabel": "State",
    "settingsMore.submitting": "Submitting…",
    "settingsMore.websiteOptional": "Website (optional)",
    "settingsMore.zipLabel": "ZIP code",
]

private let settingsMoreIosRegistrationFr: [String: String] = [
    "settingsMore.businessNumberLabel": "Numéro d'entreprise",
    "settingsMore.campaignIntro": "Ce que les fournisseurs lisent sur vos textos",
    "settingsMore.contactEmail": "Courriel de contact",
    "settingsMore.contactPhone": "Téléphone de contact",
    "settingsMore.editDetails": "Modifier vos renseignements",
    "settingsMore.enterDetails": "Entrer vos renseignements",
    "settingsMore.editTexts": "Modifier vos textos",
    "settingsMore.hasEin": "Avez-vous un EIN ?",
    "settingsMore.hasBusinessNumber": "Avez-vous un numéro d'entreprise ?",
    "settingsMore.hasIdYes": "Oui",
    "settingsMore.hasIdNo": "Non",
    "settingsMore.oneNumberLimit":
        "Sans cela, les fournisseurs vous permettent un seul numéro de téléphone.",
    "settingsMore.einLabel": "EIN",
    "settingsMore.enterContactEmail": "Entrez une adresse courriel de contact.",
    "settingsMore.enterContactPhone": "Entrez un numéro de téléphone de contact.",
    "settingsMore.enterCra": "Entrez votre numéro d'entreprise de l'ARC.",
    "settingsMore.enterEin":
        "Entrez votre EIN à 9 chiffres (chiffres seulement, tirets "
        + "acceptés).",
    "settingsMore.enterField": "Entrez {field}.",
    "settingsMore.enterMobileForCode":
        "Entrez un numéro mobile américain ou canadien ; c'est lui qui "
        + "recevra le texto de vérification.",
    "settingsMore.enterWebsite":
        "Entrez une adresse Web (p. ex. mikesplumbing.com) ou laissez le "
        + "champ vide.",
    "settingsMore.fieldCity": "la ville",
    "settingsMore.fieldFirstName": "votre prénom",
    "settingsMore.fieldKnownName": "le nom d'entreprise que les clients connaissent",
    "settingsMore.fieldLastName": "votre nom de famille",
    "settingsMore.fieldLegalName": "votre dénomination sociale",
    "settingsMore.fieldPostal": "le code postal",
    "settingsMore.fieldProvince": "la province",
    "settingsMore.fieldState": "l'État",
    "settingsMore.fieldStreet": "l'adresse",
    "settingsMore.fieldTooLong": "Limitez {field} à {max} caractères.",
    "settingsMore.fieldZip": "le code ZIP",
    "settingsMore.firstName": "Prénom légal",
    "settingsMore.howCustomersOptIn": "Comment vos clients acceptent les textos",
    "settingsMore.industry": "Type de travail",
    "settingsMore.verticalProfessional": "Services professionnels et à domicile",
    "settingsMore.verticalConstruction": "Construction et métiers",
    "settingsMore.verticalAgriculture": "Agriculture et aménagement paysager",
    "settingsMore.verticalRetail": "Commerce de détail",
    "settingsMore.verticalHospitality": "Hôtellerie, restauration et voyage",
    "settingsMore.verticalRealEstate": "Immobilier et gestion immobilière",
    "settingsMore.verticalHealthcare": "Santé et mieux-être",
    "settingsMore.verticalTransportation": "Transport et déménagement",
    "settingsMore.verticalEducation": "Éducation",
    "settingsMore.verticalFinancial": "Services financiers",
    "settingsMore.verticalInsurance": "Assurance",
    "settingsMore.verticalLegal": "Droit",
    "settingsMore.verticalTechnology": "Technologie",
    "settingsMore.verticalManufacturing": "Fabrication",
    "settingsMore.verticalEnergy": "Énergie et services publics",
    "settingsMore.verticalCommunication": "Communications et médias",
    "settingsMore.verticalEntertainment": "Divertissement et événements",
    "settingsMore.verticalHumanResources": "Dotation et ressources humaines",
    "settingsMore.verticalPostal": "Services postaux et livraison",
    "settingsMore.verticalNgo": "Organisme sans but lucratif",
    "settingsMore.verticalGovernment": "Gouvernement",
    "settingsMore.verticalPolitical": "Politique",
    "settingsMore.verticalGambling": "Jeux d'argent",
    "settingsMore.knownBusinessName": "Nom d'entreprise que les clients connaissent",
    "settingsMore.lastName": "Nom de famille légal",
    "settingsMore.legalBusinessName": "Dénomination sociale",
    "settingsMore.mobileForCode": "Mobile pour le texto de vérification",
    "settingsMore.optInTooLong": "Limitez la description du consentement à 2 048 caractères.",
    "settingsMore.optInTooShort":
        "Les fournisseurs exigent au moins 40 caractères ici : décrivez "
        + "comment vos clients vous demandent de leur écrire.",
    "settingsMore.postalLabel": "Code postal",
    "settingsMore.provinceLabel": "Province",
    "settingsMore.registrationSubmitted":
        "Soumis. Nous vous écrirons quand les fournisseurs l'approuveront.",
    "settingsMore.sampleText1": "Un texto que vous enverriez",
    "settingsMore.sampleText2": "Un autre texto que vous enverriez",
    "settingsMore.changeCarrierTexts": "Modifier",
    "settingsMore.defaultOptIn":
        "Customers text or call our business, ask us to text them in person or "
        + "by phone, or request a text on our website. We never send marketing "
        + "blasts.",
    "settingsMore.defaultSample1":
        "Hi, it's {name}. We can fit you in tomorrow between 9 and 11am. Does "
        + "that still work for you?",
    "settingsMore.defaultSample2":
        "{name} here. Your quote is ready. Reply YES to book it, or text us with "
        + "any questions.",
    "settingsMore.sampleTooLong": "Limitez chaque exemple à 1 024 caractères.",
    "settingsMore.sampleTooShort":
        "Chaque exemple doit compter au moins 20 caractères : un vrai texto "
        + "que vous enverriez.",
    "settingsMore.stateLabel": "État",
    "settingsMore.submitting": "Envoi en cours…",
    "settingsMore.websiteOptional": "Site Web (facultatif)",
    "settingsMore.zipLabel": "Code ZIP",
]

private let settingsMoreIosPortEn: [String: String] = [
    "settingsMore.billUploaded": "Carrier bill uploaded.",
    "settingsMore.checkNumber": "Check the number",
    "settingsMore.createTransfer": "Create the transfer",
    "settingsMore.creating": "Creating…",
    "settingsMore.cutoverExport": "Export your message history.",
    "settingsMore.cutoverExportDetail": "The number moves, your old conversations do not.",
    "settingsMore.cutoverKeepOld": "Keep your old service active.",
    "settingsMore.cutoverKeepOldDetail":
        "Cancelling before the transfer finishes can release the number "
        + "back to the carrier, and that is the one way to genuinely lose it.",
    "settingsMore.cutoverTellCrew": "Tell the crew the switch date.",
    "settingsMore.cutoverTellCrewDetail":
        "From that morning, calls and texts arrive in this inbox instead of "
        + "the old one.",
    "settingsMore.cutoverTextsTrail": "Expect texting to trail calls.",
    "settingsMore.cutoverTextsTrailDetail":
        "Voice and texting can finish on different clocks, so texts may "
        + "take an extra day. We will tell you when both are live.",
    "settingsMore.submitTransfer": "Submit transfer",
]

private let settingsMoreIosPortFr: [String: String] = [
    "settingsMore.billUploaded": "Facture du fournisseur téléversée.",
    "settingsMore.checkNumber": "Vérifier le numéro",
    "settingsMore.createTransfer": "Créer le transfert",
    "settingsMore.creating": "Création…",
    "settingsMore.cutoverExport": "Exportez votre historique de messages.",
    "settingsMore.cutoverExportDetail":
        "Le numéro change de main, pas vos anciennes conversations.",
    "settingsMore.cutoverKeepOld": "Gardez votre ancien service actif.",
    "settingsMore.cutoverKeepOldDetail":
        "Annuler avant la fin du transfert peut rendre le numéro au "
        + "fournisseur, et c'est la seule façon de le perdre pour de bon.",
    "settingsMore.cutoverTellCrew": "Dites la date de bascule à l'équipe.",
    "settingsMore.cutoverTellCrewDetail":
        "À partir de ce matin-là, les appels et les textos arrivent dans "
        + "cette boîte de réception plutôt que dans l'ancienne.",
    "settingsMore.cutoverTextsTrail": "Les textos peuvent suivre les appels avec du retard.",
    "settingsMore.cutoverTextsTrailDetail":
        "La voix et les textos peuvent se terminer à des moments différents "
        + ": les textos peuvent prendre une journée de plus. Nous vous dirons "
        + "quand les deux seront actifs.",
    "settingsMore.submitTransfer": "Soumettre le transfert",
]

private let settingsMoreIosExportEn: [String: String] = [
    "settingsMore.usageExportTitle": "Usage export",
    "settingsMore.exportAlreadyBuilding":
        "Another one is still being put together. Ask again once it's ready.",
    "settingsMore.exportCheckAgain": "Check again",
    "settingsMore.exportDataTitle": "Export your data",
    "settingsMore.exportDataDescription":
        "One zip file with your contacts, texts, calls and tasks as spreadsheets, and every "
        + "photo, file and voicemail in a folder for each contact.",
    "settingsMore.exportDataAction": "Export my data",
    "settingsMore.exportDataBuilding": "Putting it together. We'll email you when it's ready.",
    "settingsMore.exportDataFailed": "The last export didn't finish. Try again.",
    "settingsMore.exportDataDownload": "Download",
    "settingsMore.exportDataDownloadSize": "Download ({size})",
    "settingsMore.exportDataDownloadPart": "Download {number} of {total} ({size})",
    "settingsMore.exportDataKept": "Made on {made}. We delete it on {deleted}.",
    "settingsMore.exportDataAgain": "Make a new one",
    "settingsMore.exportDidNotFinish": "It didn't finish. Ask for another one.",
    "settingsMore.exportFrom": "From",
    "settingsMore.exportLinksExpired":
        "The links have expired and the copy has been deleted. Ask for a "
        + "fresh one above.",
    "settingsMore.exportStatusBuilding": "Being put together",
    "settingsMore.exportStatusFailed": "Didn't finish",
    "settingsMore.exportStatusReady": "Ready",
    "settingsMore.exportStoppedWatching":
        "Still building. We stopped checking to save your data.",
    "settingsMore.exportTo": "To",
    "settingsMore.exportUsageAction": "Export usage",
    "settingsMore.exportUsageBlurb":
        "Your texts, calls and storage for a period, as a file for whoever "
        + "does your books.",
    "settingsMore.exportUsageNote":
        "It counts what we measured. It has no prices and is not a copy of your Stripe invoice.",
    "settingsMore.startIt": "Start it",
    "settingsMore.starting": "Starting…",
]

private let settingsMoreIosExportFr: [String: String] = [
    "settingsMore.usageExportTitle": "Exportation de l'utilisation",
    "settingsMore.exportAlreadyBuilding":
        "Une autre est encore en préparation. Redemandez une fois qu'elle sera prête.",
    "settingsMore.exportCheckAgain": "Vérifier de nouveau",
    "settingsMore.exportDataTitle": "Exporter vos données",
    "settingsMore.exportDataDescription":
        "Un fichier zip avec vos clients, textos, appels et tâches en feuilles de calcul, et "
        + "chaque photo, fichier et message vocal dans un dossier par client.",
    "settingsMore.exportDataAction": "Exporter mes données",
    "settingsMore.exportDataBuilding": "En préparation. Nous vous écrirons quand ce sera prêt.",
    "settingsMore.exportDataFailed":
        "La dernière exportation ne s'est pas terminée. Réessayez.",
    "settingsMore.exportDataDownload": "Télécharger",
    "settingsMore.exportDataDownloadSize": "Télécharger ({size})",
    "settingsMore.exportDataDownloadPart": "Télécharger {number} sur {total} ({size})",
    "settingsMore.exportDataKept": "Créée le {made}. Nous la supprimons le {deleted}.",
    "settingsMore.exportDataAgain": "En créer une nouvelle",
    "settingsMore.exportDidNotFinish": "Elle n'a pas abouti. Demandez-en une autre.",
    "settingsMore.exportFrom": "Du",
    "settingsMore.exportLinksExpired":
        "Les liens ont expiré et la copie a été supprimée. Demandez-en une "
        + "nouvelle ci-dessus.",
    "settingsMore.exportStatusBuilding": "En préparation",
    "settingsMore.exportStatusFailed": "N'a pas abouti",
    "settingsMore.exportStatusReady": "Prête",
    "settingsMore.exportStoppedWatching":
        "Toujours en préparation. Nous avons cessé de vérifier pour "
        + "économiser vos données.",
    "settingsMore.exportTo": "Au",
    "settingsMore.exportUsageAction": "Exporter l'utilisation",
    "settingsMore.exportUsageBlurb":
        "Vos textos, vos appels et votre stockage pour une période, sous "
        + "forme de fichier pour la personne qui tient vos livres.",
    "settingsMore.exportUsageNote":
        "Le fichier compte ce que nous avons mesuré. Il ne contient aucun prix et n'est pas "
        + "une copie de votre facture Stripe.",
    "settingsMore.startIt": "Lancer",
    "settingsMore.starting": "Démarrage…",
]

private let settingsMoreIosNumbersEn: [String: String] = [
    "settingsMore.accessAdmins": "Admins only",
    "settingsMore.accessAdminsDetail": "Members can't see this number at all.",
    "settingsMore.accessEveryone": "Everyone",
    "settingsMore.accessEveryoneDetail": "The whole team can text, like today.",
    "settingsMore.accessMembersView": "Members: view & notes only",
    "settingsMore.accessMembersViewDetail":
        "Members can read and add notes, but not text. Admins still text.",
    "settingsMore.accessUsers": "Specific people",
    "settingsMore.accessUsersDetail": "Only the people you pick. Admins still text.",
    "settingsMore.cantReachLoonext": "Can't reach Loonext. Check your connection.",
    "settingsMore.levelNote": "View & notes only",
    "settingsMore.levelText": "Can text",
    "settingsMore.numberHealthCause":
        "Carriers sometimes start filtering a number — often one that was "
        + "reused from a previous business. We've been alerted and we're on "
        + "it; you don't need to do anything yet.",
    "settingsMore.numberHealthNoRate": "Fewer of your texts are getting through than usual.",
    "settingsMore.numberHealthRate":
        "About {percent}% of your recent texts were delivered, which is "
        + "below normal for this number.",
    "settingsMore.signedOut": "You're signed out.",
]

private let settingsMoreIosNumbersFr: [String: String] = [
    "settingsMore.accessAdmins": "Admins seulement",
    "settingsMore.accessAdminsDetail": "Les membres ne voient pas ce numéro du tout.",
    "settingsMore.accessEveryone": "Tout le monde",
    "settingsMore.accessEveryoneDetail": "Toute l'équipe peut texter, comme aujourd'hui.",
    "settingsMore.accessMembersView": "Membres : consultation et notes seulement",
    "settingsMore.accessMembersViewDetail":
        "Les membres peuvent lire et ajouter des notes, mais pas texter. "
        + "Les admins textent toujours.",
    "settingsMore.accessUsers": "Personnes précises",
    "settingsMore.accessUsersDetail":
        "Seulement les personnes que vous choisissez. Les admins textent "
        + "toujours.",
    "settingsMore.cantReachLoonext": "Impossible de joindre Loonext. Vérifiez votre connexion.",
    "settingsMore.levelNote": "Consultation et notes seulement",
    "settingsMore.levelText": "Peut texter",
    "settingsMore.numberHealthCause":
        "Les fournisseurs se mettent parfois à filtrer un numéro — souvent "
        + "un numéro réutilisé d'une entreprise précédente. Nous avons été "
        + "avertis et nous nous en occupons ; vous n'avez rien à faire pour "
        + "le moment.",
    "settingsMore.numberHealthNoRate":
        "Moins de vos textos se rendent à destination qu'à l'habitude.",
    "settingsMore.numberHealthRate":
        "Environ {percent} % de vos textos récents ont été livrés, ce qui "
        + "est sous la normale pour ce numéro.",
    "settingsMore.signedOut": "Vous êtes déconnecté.",
]

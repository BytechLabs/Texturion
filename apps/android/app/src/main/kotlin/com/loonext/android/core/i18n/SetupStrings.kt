package com.loonext.android.core.i18n

/** Setting up a business before the app itself opens. The wording follows the website's. */
object SetupStrings : AppStrings.Section {
    override val en = mapOf(
        "setup.continue" to "Continue",
        "setup.saving" to "Saving…",

        // -- The business and its number ---------------------------------------
        "setup.nameTitle" to "What's your company called?",
        "setup.name" to "Business name",
        "setup.nameMissing" to "Enter your business name.",
        "setup.numberTitle" to "Pick your business number",
        "setup.numberMissing" to "Pick a number to continue.",
        "setup.ownNumberTitle" to "Which number do you want to bring?",
        "setup.ownNumber" to "Your business number",
        "setup.ownNumberNote" to "It's free to bring over, and it keeps working while it moves.",
        "setup.ownNumberInvalid" to "Enter your 10-digit US or Canadian number.",
        "setup.ownNumberTollFree" to
            "Only US and Canadian local numbers can move here, not toll-free ones.",
        "setup.joiningTeam" to "Joining a team? Sign in with the email your invite was sent to.",

        // -- Moving a number from another carrier ------------------------------
        "setup.moveTitle" to "Move {number}",
        "setup.moveNote" to "After you pay, we'll ask for a signed form and a recent bill.",

        // -- The plan and payment ----------------------------------------------
        "setup.planTitle" to "Pick your plan",
        "setup.planFitsOneNumber" to "Up to {seats} people, {numbers} phone number",
        "setup.planFits" to "Up to {seats} people, {numbers} phone numbers",
        "setup.perMonth" to "{price}/month",
        "setup.fairUse" to "What's included",
        "setup.yourNumber" to "Your business number",
        "setup.numberInAreaCode" to "A ({code}) number",
        "setup.change" to "Change",
        "setup.usTexting" to "Text customers with US numbers",
        "setup.usTextingNote" to "Adds a one-time {fee} fee. You can turn it on later.",
        "setup.registrationFee" to "US registration, one time",
        "setup.dueToday" to "Due today, before tax",
        "setup.usTextingStarts" to
            "Texts to US numbers start once carriers approve you, usually in 3 to 7 business days.",
        "setup.startsWhenMoved" to
            "Your number keeps working with your current carrier until it moves, usually in a few business days to about two weeks.",
        "setup.pay" to "Continue to payment",
        "setup.moneyBack" to
            "Not for you? Tell us within 30 days and get your whole first payment back.",
        "setup.paid" to "Opening your workspace",
    )

    override val frCA = mapOf(
        "setup.continue" to "Continuer",
        "setup.saving" to "Enregistrement…",

        "setup.nameTitle" to "Quel est le nom de votre entreprise ?",
        "setup.name" to "Nom de l'entreprise",
        "setup.nameMissing" to "Entrez le nom de votre entreprise.",
        "setup.numberTitle" to "Choisissez votre numéro d'affaires",
        "setup.numberMissing" to "Choisissez un numéro pour continuer.",
        "setup.ownNumberTitle" to "Quel numéro voulez-vous transférer ?",
        "setup.ownNumber" to "Votre numéro d'affaires",
        "setup.ownNumberNote" to
            "Le transfert est gratuit, et votre numéro continue de fonctionner entre-temps.",
        "setup.ownNumberInvalid" to "Entrez votre numéro américain ou canadien à 10 chiffres.",
        "setup.ownNumberTollFree" to
            "Seuls les numéros locaux américains et canadiens peuvent être transférés ici, " +
            "pas les numéros sans frais.",
        "setup.joiningTeam" to
            "Vous rejoignez une équipe ? Connectez-vous avec le courriel qui a reçu l'invitation.",

        "setup.moveTitle" to "Transférer le {number}",
        "setup.moveNote" to
            "Après le paiement, nous vous demanderons un formulaire signé et une facture récente.",

        "setup.planTitle" to "Choisissez votre forfait",
        "setup.planFitsOneNumber" to "Jusqu'à {seats} personnes, {numbers} numéro de téléphone",
        "setup.planFits" to "Jusqu'à {seats} personnes, {numbers} numéros de téléphone",
        "setup.perMonth" to "{price}/mois",
        "setup.fairUse" to "Ce qui est compris",
        "setup.yourNumber" to "Votre numéro d'affaires",
        "setup.numberInAreaCode" to "Un numéro en ({code})",
        "setup.change" to "Changer",
        "setup.usTexting" to "Texter des clients avec des numéros américains",
        "setup.usTextingNote" to "Ajoute des frais uniques de {fee}. Vous pourrez l'activer plus tard.",
        "setup.registrationFee" to "Inscription aux États-Unis, une seule fois",
        "setup.dueToday" to "À payer aujourd'hui, avant taxes",
        "setup.usTextingStarts" to
            "Les textos vers les numéros américains commencent dès que les opérateurs vous approuvent, généralement en 3 à 7 jours ouvrables.",
        "setup.startsWhenMoved" to
            "Votre numéro continue de fonctionner chez votre fournisseur actuel jusqu'au transfert, généralement de quelques jours ouvrables à environ deux semaines.",
        "setup.pay" to "Continuer vers le paiement",
        "setup.moneyBack" to
            "Ça ne vous convient pas ? Dites-le-nous dans les 30 jours et récupérez la totalité " +
            "de votre premier paiement.",
        "setup.paid" to "Ouverture de votre espace de travail",
    )
}

import Foundation

/// Setting up a business before the app itself opens. The wording follows the website's.
enum SetupStrings {
    static let section = AppStrings.Section(
        name: "SetupStrings",
        en: [
            "setup.continue": "Continue",
            "setup.saving": "Saving…",
            "setup.nameTitle": "What's your business called?",
            "setup.name": "Business name",
            "setup.nameMissing": "Enter your business name.",
            "setup.numberTitle": "Pick your business number",
            "setup.numberMissing": "Pick a number to continue.",
            "setup.ownNumberTitle": "Which number do you want to bring?",
            "setup.ownNumber": "Your business number",
            "setup.ownNumberNote": "It's free to bring over, and it keeps working while it moves.",
            "setup.ownNumberInvalid": "Enter your 10-digit US or Canadian number.",
            "setup.ownNumberTollFree": "Only US and Canadian local numbers can move here, not toll-free ones.",
            "setup.newNumberInstead": "Get a new number instead",
            "setup.emergencyCalls": "Loonext can't place emergency calls. Use your phone to dial 911.",
            "setup.joiningTeam": "Joining a team? Sign in with the email your invite was sent to.",
            "setup.moveCarrierTitle": "Your current carrier account",
            "setup.moveBillingPhone": "Billing phone number (if different)",
            "setup.moveCarrierMissing": "Fill in the account holder, authorized person, and account number.",
            "setup.movePinMissing": "Enter the transfer PIN from your current carrier.",
            "setup.moveAddressTitle": "Service address on file",
            "setup.moveAddressNote":
                "The address your carrier has for this number. Copy it from your latest bill.",
            "setup.moveSuite": "Suite / unit (optional)",
            "setup.moveAddressMissing": "Fill in the street, city, {region}, and {postal}.",
            "setup.moveTimingTitle": "When should the switch happen?",
            "setup.moveTimingNote": "Without a date, it moves as soon as your carrier confirms.",
            "setup.moveDate": "Preferred switch-over date (optional)",
            "setup.moveNote": "After you pay, we'll ask for a signed form and a recent bill.",
            "setup.planTitle": "Pick your plan",
            "setup.needHelp": "Need help? Write to",
            "setup.planFitsOneNumber": "Up to {seats} people, {numbers} phone number",
            "setup.planFits": "Up to {seats} people, {numbers} phone numbers",
            "setup.perMonth": "{price}/month",
            "setup.fairUse": "What's included",
            "setup.yourNumber": "Your business number",
            "setup.numberInAreaCode": "A ({code}) number",
            "setup.change": "Change",
            "setup.usTexting": "Text customers with US numbers",
            "setup.usTextingNote": "Adds a one-time {fee} fee. You can turn it on later.",
            "setup.registrationFee": "US registration, one time",
            "setup.dueToday": "Due today, before tax",
            "setup.usTextingStarts":
                "Texts to US numbers start once carriers approve you, usually in 3 to 7 business days.",
            "setup.startsWhenMoved":
                "Your number keeps working with your current carrier until it moves, usually in a few business days to about two weeks.",
            "setup.pay": "Continue to payment",
            "setup.moneyBack": "Not for you? Tell us within 30 days and get your whole first payment back.",
            "setup.paid": "Opening your workspace",
        ],
        frCA: [
            "setup.continue": "Continuer",
            "setup.saving": "Enregistrement…",
            "setup.nameTitle": "Quel est le nom de votre entreprise ?",
            "setup.name": "Nom de l'entreprise",
            "setup.nameMissing": "Entrez le nom de votre entreprise.",
            "setup.numberTitle": "Choisissez votre numéro d'affaires",
            "setup.numberMissing": "Choisissez un numéro pour continuer.",
            "setup.ownNumberTitle": "Quel numéro voulez-vous transférer ?",
            "setup.ownNumber": "Votre numéro d'affaires",
            "setup.ownNumberNote": "Le transfert est gratuit, et votre numéro continue de fonctionner entre-temps.",
            "setup.ownNumberInvalid": "Entrez votre numéro américain ou canadien à 10 chiffres.",
            "setup.ownNumberTollFree":
                "Seuls les numéros locaux américains et canadiens peuvent être transférés ici, "
                + "pas les numéros sans frais.",
            "setup.newNumberInstead": "Obtenir un nouveau numéro à la place",
            "setup.emergencyCalls":
                "Loonext ne peut pas passer d’appels d’urgence. Composez le 911 sur votre téléphone.",
            "setup.joiningTeam":
                "Vous rejoignez une équipe ? Connectez-vous avec le courriel qui a reçu l'invitation.",
            "setup.moveCarrierTitle": "Votre compte chez l'opérateur actuel",
            "setup.moveBillingPhone": "Numéro de téléphone de facturation (s'il est différent)",
            "setup.moveCarrierMissing":
                "Remplissez le titulaire du compte, la personne autorisée et le numéro de compte.",
            "setup.movePinMissing": "Entrez le NIP de transfert fourni par votre opérateur actuel.",
            "setup.moveAddressTitle": "Adresse de service au dossier",
            "setup.moveAddressNote":
                "L'adresse que votre opérateur a pour ce numéro. Copiez-la de votre dernière facture.",
            "setup.moveSuite": "Bureau / unité (facultatif)",
            "setup.moveAddressMissing": "Remplissez ces champs : rue, ville, {region} et {postal}.",
            "setup.moveTimingTitle": "Quand le transfert doit-il avoir lieu ?",
            "setup.moveTimingNote": "Sans date, le transfert se fait dès que votre opérateur confirme.",
            "setup.moveDate": "Date de transfert souhaitée (facultatif)",
            "setup.moveNote": "Après le paiement, nous vous demanderons un formulaire signé et une facture récente.",
            "setup.planTitle": "Choisissez votre forfait",
            "setup.needHelp": "Besoin d'aide ? Écrivez à",
            "setup.planFitsOneNumber": "Jusqu'à {seats} personnes, {numbers} numéro de téléphone",
            "setup.planFits": "Jusqu'à {seats} personnes, {numbers} numéros de téléphone",
            "setup.perMonth": "{price}/mois",
            "setup.fairUse": "Ce qui est compris",
            "setup.yourNumber": "Votre numéro d'affaires",
            "setup.numberInAreaCode": "Un numéro en ({code})",
            "setup.change": "Changer",
            "setup.usTexting": "Texter des clients avec des numéros américains",
            "setup.usTextingNote": "Ajoute des frais uniques de {fee}. Vous pourrez l'activer plus tard.",
            "setup.registrationFee": "Inscription aux États-Unis, une seule fois",
            "setup.dueToday": "À payer aujourd'hui, avant taxes",
            "setup.usTextingStarts":
                "Les textos vers les numéros américains commencent dès que les opérateurs vous approuvent, généralement en 3 à 7 jours ouvrables.",
            "setup.startsWhenMoved":
                "Votre numéro continue de fonctionner chez votre fournisseur actuel jusqu'au transfert, généralement de quelques jours ouvrables à environ deux semaines.",
            "setup.pay": "Continuer vers le paiement",
            "setup.moneyBack":
                "Ça ne vous convient pas ? Dites-le-nous dans les 30 jours et récupérez la totalité "
                + "de votre premier paiement.",
            "setup.paid": "Ouverture de votre espace de travail",
        ]
    )
}

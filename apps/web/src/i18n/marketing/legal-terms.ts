import type { Translated } from "../translated";

import type { MarketingLocale } from "./footer";

export const legalTermsEn = {
  metaTitle: "Terms of service",
  metaDescription:
    "The Loonext terms of service: a month-to-month subscription, no annual contract, plain-language cancellation with a 30-day number hold, and when we refund a payment.",
  title: "Terms of service",
  breadcrumbLabel: "Terms of service",
  lastUpdated: "December 28, 2026",
  summary:
    "Loonext is a month-to-month subscription with no annual contract: cancel any time from your billing settings, and we hold your number for 30 days in case you come back. Payments aren't refunded, with the few exceptions in section 7. Text only people who have agreed to hear from you. That is most of what follows.",

  sectionAgreement: "The agreement",
  sectionEligibility: "Who can sign up",
  sectionSubscription: "Subscription and billing",
  sectionNumbers: "Your phone number",
  emergencyCallingTitle: "Emergency calls",
  emergencyCalling:
    "Loonext does not provide 911 or E911. To reach emergency services, dial 911 from a mobile phone or landline. Make sure everyone who uses your workspace knows how to call 911 from another phone.",
  sectionAcceptableUse: "Acceptable use",
  sectionCancellation: "Cancellation and number hold",
  sectionRefunds: "Refunds",
  sectionAvailability: "Availability and changes",
  sectionLiability: "Liability",
  sectionLanguage: "Language",
  sectionContact: "Contact",

  aupLink: "acceptable use policy",
  refundsLink: "refunds page",
  statusLink: "status page",
  contactLink: "contact page",

  agreement:
    "By creating a Loonext account or using the service, you agree to these terms on behalf of your business. If you don't agree, don't use Loonext. \"Loonext,\" \"we,\" and \"us\" mean the company that operates Loonext; \"you\" means the business that holds the account and the people it authorizes to use it.",
  operator: "Loonext is operated by **{entity}**.",
  eligibility:
    "Loonext is built for businesses in the United States and Canada that text their own customers. You must be able to enter into a contract, run a real business, and give accurate business information when you register your number with the phone companies. You must have the consent of the people you text, see our {aup}.",
  subscriptionOne:
    "Loonext is a paid, month-to-month subscription. There is no annual contract and nothing auto-converts from a trial, there is no trial that provisions a number. You pick Starter ({starter}/mo) or Pro ({pro}/mo), pay through Stripe, and your number is created only after your payment succeeds.",
  subscriptionTwo:
    "US businesses (and Canadian businesses that turn on US texting) also pay a one-time {fee} fee to register with the phone companies. It is charged once, ever, cancel and come back later and you won't pay it again.",
  subscriptionThree:
    "Prices are in US dollars for new subscriptions in the United States and Canada. Stripe Tax calculates applicable sales tax at checkout. If you send more than your plan's included texts, extra texts are billed at your plan's overage rate up to a spending cap you control. We email you at 80% and 100% of your included texts. Your subscription renews automatically each month until you cancel.",
  numbersOne:
    "The local number Loonext provisions belongs to your business account while your subscription is active. You can send to Canadian numbers as soon as the number is live; sending to US numbers turns on after the phone companies approve your registration (typically 3 to 7 business days). Receiving texts works right away.",
  numbersTwo:
    "You can bring your existing US or Canadian number to Loonext instead of getting a new one, the transfer is free. Your number keeps working on your current carrier the whole time and switches to Loonext on the scheduled transfer date. Texting through Loonext turns on once the transfer completes. We show you where the transfer is at every step.",
  acceptableUse:
    "Your use of Loonext is subject to our {aup}. In short: text only people who have agreed to hear from you, no purchased or harvested lists, no SHAFT content (sex, hate, alcohol, firearms, tobacco), and honor every opt-out immediately. We may suspend or terminate accounts that break these rules or put message delivery at risk for everyone on the network.",
  cancellationOne:
    "You can cancel any time from your billing settings, no phone call, no retention chat. Cancellation stops the next renewal; you keep access through the period you've already paid for. We do not add cancellation friction and there are no early-termination fees.",
  cancellationTwo:
    "After you cancel, we hold your number for 30 days. If you resubscribe within that window, you keep the same number. After 30 days the number is released back to the phone company and can be reassigned to another business, so anyone who still has it saved will eventually reach someone else. We cannot get it back for you. If you want to keep the number, port it out to another carrier before the 30 days are up.",
  refundsOne:
    "Payments, including the one-time registration fee, aren't refunded. When you cancel, you keep access through the period you've already paid for. We do refund a charge we made by mistake, the months you haven't used of a year you paid for ahead, and anything the law requires. Our {refunds} says how to ask.",
  refundsTwo:
    "If you signed up while we offered a 30-day money-back guarantee, you still have it: email us within 30 days of signing up and we'll refund your first invoice in full, the subscription and the one-time registration fee included.",
  availability:
    "We work to keep Loonext available, but we don't guarantee uninterrupted service, text delivery depends on the phone companies and carriers, which we don't control. Current service status is on our {status}. We may update the product and these terms; when we make a material change to these terms, we'll update the date above and, where appropriate, let account owners know.",
  liability:
    "Loonext is provided \"as is.\" To the extent the law allows, we're not liable for indirect or consequential losses, and our total liability for any claim is limited to the amount you paid us in the three months before the claim. Nothing here limits liability that can't be limited by law.",
  languageOne:
    "These terms, and the acceptable use policy, privacy policy and data processing agreement published with them, are available in English and in French. If you are in Quebec, the French version is presented to you first and it governs your agreement with us.",
  languageTwo:
    "You are bound by the English version instead only if that is your express wish, made after you have seen the French version. Everywhere else, the English version governs and the French version is a translation provided for your convenience.",
  contact:
    "Questions about these terms? Email {supportEmail} or use our {contactPage}. A real person answers.",
} as const;

export const legalTermsFr: Translated<typeof legalTermsEn> = {
  metaTitle: "Conditions d'utilisation",
  metaDescription:
    "Les conditions d'utilisation de Loonext : un abonnement mensuel sans engagement annuel, une annulation en langage clair avec une retenue du numéro de 30 jours, et les cas où nous remboursons un paiement.",
  title: "Conditions d'utilisation",
  breadcrumbLabel: "Conditions d'utilisation",
  lastUpdated: "28 décembre 2026",
  summary:
    "Loonext est un abonnement mensuel sans engagement annuel : annulez en tout temps dans les paramètres de facturation, et nous gardons votre numéro pendant 30 jours au cas où vous reviendriez. Les paiements ne sont pas remboursés, sauf dans les quelques cas prévus à la section 7. N'envoyez des textos qu'aux personnes qui ont accepté d'en recevoir. C'est l'essentiel de ce qui suit.",

  sectionAgreement: "L'entente",
  sectionEligibility: "Qui peut s'inscrire",
  sectionSubscription: "Abonnement et facturation",
  sectionNumbers: "Votre numéro de téléphone",
  emergencyCallingTitle: "Appels d’urgence",
  emergencyCalling:
    "Loonext ne fournit pas de service 911 ou E911. Pour joindre les services d’urgence, composez le 911 à partir d’un téléphone mobile ou fixe. Assurez-vous que chaque membre de votre espace de travail sait comment composer le 911 sur un autre téléphone.",
  sectionAcceptableUse: "Utilisation acceptable",
  sectionCancellation: "Annulation et retenue du numéro",
  sectionRefunds: "Remboursements",
  sectionAvailability: "Disponibilité et modifications",
  sectionLiability: "Responsabilité",
  sectionLanguage: "Langue",
  sectionContact: "Nous joindre",

  aupLink: "politique d'utilisation acceptable",
  refundsLink: "page sur les remboursements",
  statusLink: "page sur l'état du service",
  contactLink: "page de contact",

  agreement:
    "En créant un compte Loonext ou en utilisant le service, vous acceptez les présentes conditions au nom de votre entreprise. Si vous êtes en désaccord, n'utilisez pas Loonext. « Loonext », « nous » et « notre » désignent l'entreprise qui exploite Loonext; « vous » désigne l'entreprise titulaire du compte et les personnes qu'elle autorise à l'utiliser.",
  operator: "**{entity}** exploite Loonext.",
  eligibility:
    "Loonext est conçu pour les entreprises des États-Unis et du Canada qui envoient des textos à leurs propres clients. Vous devez avoir la capacité de conclure un contrat, exploiter une véritable entreprise et fournir des renseignements exacts sur votre entreprise lorsque vous enregistrez votre numéro auprès des compagnies de téléphone. Vous devez avoir le consentement des personnes à qui vous envoyez des textos; consultez notre {aup}.",
  subscriptionOne:
    "Loonext est un abonnement payant, mois par mois. Il n'y a aucun engagement annuel et rien ne se convertit automatiquement à partir d'un essai : il n'existe aucun essai qui attribue un numéro. Vous choisissez Starter ({starter}/mois) ou Pro ({pro}/mois), vous payez par Stripe, et votre numéro n'est créé qu'une fois votre paiement réussi.",
  subscriptionTwo:
    "Les entreprises américaines (et les entreprises canadiennes qui activent les textos vers les États-Unis) paient aussi des frais uniques de {fee} pour l'enregistrement auprès des compagnies de téléphone. Ils sont facturés une seule fois, pour toujours : si vous annulez et revenez plus tard, vous ne les payez pas de nouveau.",
  subscriptionThree:
    "Les prix des nouveaux abonnements sont en dollars américains aux États-Unis et au Canada. Stripe Tax calcule les taxes de vente applicables au moment du paiement. Si vous envoyez plus de textos que ceux inclus dans votre forfait, les textos supplémentaires sont facturés au tarif de dépassement de votre forfait, jusqu'à un plafond de dépenses que vous contrôlez. Nous vous écrivons par courriel lorsque vous atteignez 80 % et 100 % des textos inclus. Votre abonnement se renouvelle automatiquement chaque mois jusqu'à ce que vous l'annuliez.",
  numbersOne:
    "Le numéro local que Loonext attribue appartient au compte de votre entreprise tant que votre abonnement est actif. Vous pouvez envoyer des textos à des numéros canadiens dès que le numéro est en service; l'envoi vers des numéros américains est activé après l'approbation de votre enregistrement par les compagnies de téléphone (habituellement de 3 à 7 jours ouvrables). La réception de textos fonctionne tout de suite.",
  numbersTwo:
    "Vous pouvez apporter votre numéro américain ou canadien existant chez Loonext au lieu d'en obtenir un nouveau; le transfert est gratuit. Votre numéro continue de fonctionner chez votre fournisseur actuel pendant tout ce temps et passe à Loonext à la date de transfert prévue. L'envoi de textos par Loonext est activé une fois le transfert terminé. Nous vous indiquons où en est le transfert à chaque étape.",
  acceptableUse:
    "Votre utilisation de Loonext est assujettie à notre {aup}. En bref : n'envoyez des textos qu'aux personnes qui ont accepté d'en recevoir, aucune liste achetée ou récoltée, aucun contenu SHAFT (sexe, haine, alcool, armes à feu, tabac), et respectez immédiatement chaque retrait. Nous pouvons suspendre ou résilier les comptes qui enfreignent ces règles ou qui compromettent la livraison des messages pour tous les utilisateurs du réseau.",
  cancellationOne:
    "Vous pouvez annuler en tout temps dans vos paramètres de facturation, sans appel téléphonique ni conversation de rétention. L'annulation met fin au prochain renouvellement; vous conservez l'accès pour la période que vous avez déjà payée. Nous n'ajoutons aucun obstacle à l'annulation et il n'y a aucuns frais de résiliation anticipée.",
  cancellationTwo:
    "Après votre annulation, nous gardons votre numéro pendant 30 jours. Si vous vous réabonnez dans ce délai, vous conservez le même numéro. Après 30 jours, le numéro est remis à la compagnie de téléphone et peut être attribué à une autre entreprise; quiconque l'a encore enregistré finira donc par joindre quelqu'un d'autre. Nous ne pouvons pas le récupérer pour vous. Si vous voulez garder le numéro, transférez-le chez un autre fournisseur avant la fin des 30 jours.",
  refundsOne:
    "Les paiements, y compris les frais uniques d'enregistrement, ne sont pas remboursés. Lorsque vous annulez, vous conservez l'accès pour la période que vous avez déjà payée. Nous remboursons toutefois un montant facturé par erreur, les mois que vous n'avez pas utilisés d'une année payée d'avance et tout ce que la loi exige. Notre {refunds} explique comment en faire la demande.",
  refundsTwo:
    "Si vous vous êtes inscrit pendant que nous offrions une garantie de remboursement de 30 jours, vous l'avez toujours : écrivez-nous dans les 30 jours suivant votre inscription et nous rembourserons votre première facture au complet, abonnement et frais uniques d'enregistrement compris.",
  availability:
    "Nous nous efforçons de garder Loonext disponible, mais nous ne garantissons pas un service ininterrompu : la livraison des textos dépend des compagnies de téléphone et des fournisseurs, que nous ne contrôlons pas. L'état actuel du service se trouve sur notre {status}. Nous pouvons modifier le produit et les présentes conditions; lorsque nous y apportons un changement important, nous mettons à jour la date ci-dessus et, s'il y a lieu, nous en informons les propriétaires de comptes.",
  liability:
    "Loonext est fourni « tel quel ». Dans la mesure où la loi le permet, nous ne sommes pas responsables des pertes indirectes ou consécutives, et notre responsabilité totale à l'égard de toute réclamation est limitée au montant que vous nous avez payé au cours des trois mois précédant la réclamation. Rien dans les présentes ne limite une responsabilité qui ne peut pas être limitée par la loi.",
  languageOne:
    "Les présentes conditions, ainsi que la politique d'utilisation acceptable, la politique de confidentialité et l'entente de traitement des données publiées avec elles, sont offertes en anglais et en français. Si vous êtes au Québec, la version française vous est présentée en premier et elle régit votre entente avec nous.",
  languageTwo:
    "Vous n'êtes lié par la version anglaise que si tel est votre souhait exprès, formulé après avoir pris connaissance de la version française. Partout ailleurs, la version anglaise prévaut et la version française est une traduction fournie pour votre commodité.",
  contact:
    "Des questions sur ces conditions? Écrivez à {supportEmail} ou utilisez notre {contactPage}. Une vraie personne vous répond.",
};

const COPY = { en: legalTermsEn, "fr-CA": legalTermsFr } as const;

export function legalTermsCopy(locale: MarketingLocale = "en") {
  return COPY[locale] ?? legalTermsEn;
}

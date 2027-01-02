import type { Translated } from "../translated";

import type { MarketingLocale } from "./footer";

export const homeEn = {
  metaTitle: "Loonext | Shared business number for calls and texts",
  metaDescription:
    "One business number for your service team. Answer calls and texts in a shared inbox on the phones you already have.",
  ogTitle: "One line. Every phone.",
  shareAlt: "Loonext. One business number for calls and texts on every phone in your team.",
  ogDescription:
    "Your team can take calls, share texts and pick up where a teammate left off, all from one business number.",
  metaPrice: "a month for up to {seats} people.",
  titleStart: "One",
  titleEnd: "line.",
  intro: "Keep your business number or pick a new one. Share calls and texts in one inbox on your team’s phones.",
  explore: "See it work",
  callStart: "Every",
  callEnd: "phone.",
  callIntro: "When a customer calls your business, every teammate’s phone rings. Whoever’s free picks up.",
  inside: "Follow Robin’s call",
  answer: "Answer",
  pickedUp: "Alex answered",
  incoming: "Loonext call",
  callPicture: "Answer a sample call that rings on three teammates’ phones.",
  from: "From",
  monthly: "/month for up to {seats} people",
  fee: "one-time US registration",

  dealTitle: "One bill.",
  dealSub:
    "Both plans include calls, texts, photos, a shared inbox and Lou, your AI agent. See our fair use policy for call and text limits and extra charges.",
  planSeats: "Up to {seats} people",
  planOneNumber: "{count} local number",
  planTwoNumbers: "{count} local numbers",
  planStarterCta: "Choose Starter",
  planProCta: "Choose Pro",
  dealMonthly: "/month",
  dealFirstMonth: "First month",
  feeStart: "The first month includes a one-time",
  feeEnd: "US registration fee.",
  activationUs:
    "Take calls and receive texts right away. US carriers usually approve outgoing texts in 3 to 7 business days.",
  activationCa:
    "With a new number, you can call and text Canadian customers the day you sign up. All prices are billed in US dollars.",
  dealSeePricing: "See full pricing",

  faqTitle: "Before you switch",
  faqNumberQ: "Can we keep our current number?",
  faqNumberA:
    "Yes. During setup, choose “Use the number I already have”. You can also start a free transfer later in Settings. Your number stays with your current carrier until the scheduled switch.",
  faqNumberLandline:
    "With an eligible landline, you can add texting and keep calls with your current carrier.",
  faqCallsQ: "Do we need new phones?",
  faqCallsA:
    "No. Invite each teammate to Loonext on their own phone. You can take calls together on one business line. Loonext doesn’t include phone menus, call queues or desk phones.",
  faqLouQ: "Is Lou included?",
  faqLouA:
    "Yes. Starter and Pro both include Lou. Each AI feature has a monthly allowance. If you reach it, that feature pauses until the first of the next month at no extra charge.",
  faqCountQ: "How are texts counted?",
  faqCountA:
    "A plain text of up to 160 characters usually counts as one. Longer texts or emoji can count as more. You see the count before sending. Incoming texts and photos are free.",
  faqUsQ: "Can we also text US customers?",
  faqUsA:
    "Yes. Enable US texting in Settings when you need it. There’s a one-time {registration} registration fee. US carriers usually approve it in 3 to 7 business days. Neither applies to texting within Canada.",
  faqOverageQ: "What if we go over our included texts?",
  faqOverageA:
    "We email you at 80% and 100% of your allowance. You set a spending cap for extra texts. See the rates in our fair use policy.",
  faqCancelQ: "Can I cancel anytime?",
  faqCancelA:
    "Yes. Cancel in Billing. We hold your number for 30 days after cancellation in case you decide to come back.",
  rulesLinkUs: "How registration and opt-outs work",
  rulesLinkCa: "How Loonext works in Canada",
  contact: "Talk to us",
  ctaTitle: "Keep your number. Or pick a new one.",
  ctaSub: "Choose a plan, set up your line and invite your crew.",

  timelineDay0: "Day one",
  timelineDay0Title: "Your number goes live.",
  timelineDay0Body: "Customers can text and call it right away.",
  timelineReviewLabel: "3 to 7 business days",
  timelineReviewTitle: "US carriers review your registration.",
  timelineReviewBody: "We file the paperwork when you sign up and resubmit it for free if needed.",
  timelineApprovedLabel: "After approval",
  timelineApprovedTitle: "You can text US customers.",
  timelineApprovedBody: "We email you as soon as you’re approved.",

  mathTitle: "What could missed calls and texts be worth?",
  mathMissed: "Calls or texts you miss in a week",
  mathBooked: "Share that might become jobs",
  mathJobValue: "Average job value",
  mathThatsAbout: "Estimated job value",
  mathPerMonth: "a month",
  mathWeeks: "4.33 weeks",
  mathNote: "Try your own numbers. Actual bookings depend on your business.",
  mathLost: "if those customers booked.",
  sliderCrew: "People on your crew",
  sliderLoonext: "Loonext Pro",
  sliderFlat: ", flat",
  sliderRivalBefore: "Per-person plan at",
  sliderRivalAfter: "/user/mo",
  sliderClimbing: ", and climbing",
  sliderAtBefore: "At",
  sliderAtMiddle: "people, that’s",
  sliderLessAMonth: "less a month",
  sliderWithLoonext: "with Loonext,",
  sliderFlatInsteadOf: "flat instead of",
} as const;

export const homeFr: Translated<typeof homeEn> = {
  metaTitle: "Loonext | Numéro partagé pour les appels et les textos",
  metaDescription:
    "Un numéro pour toute l’équipe. Partagez appels et textos dans une seule boîte sur vos téléphones.",
  ogTitle: "Une ligne. Toute l’équipe.",
  shareAlt: "Loonext. Un numéro d’entreprise pour les appels et les textos de toute l’équipe.",
  ogDescription:
    "Votre équipe peut prendre les appels, partager les textos et reprendre une conversation à partir du même numéro d’entreprise.",
  metaPrice: "par mois pour un maximum de {seats} personnes.",
  titleStart: "Une",
  titleEnd: "ligne.",
  intro:
    "Gardez votre numéro d’entreprise ou choisissez-en un. Partagez appels et textos dans la même boîte sur vos téléphones.",
  explore: "Découvrir",
  callStart: "Toute",
  callEnd: "l’équipe.",
  callIntro:
    "Quand un client appelle, le téléphone de chaque collègue sonne. La première personne libre répond.",
  inside: "Suivre l’appel de Robin",
  answer: "Répondre",
  pickedUp: "Alex a répondu",
  incoming: "Appel Loonext",
  callPicture: "Répondre à un exemple d’appel qui sonne chez trois collègues.",
  from: "Dès",
  monthly: "/mois, jusqu’à {seats} personnes",
  fee: "d’inscription aux États-Unis, une seule fois",

  dealTitle: "Prix fixe.",
  dealSub:
    "Les deux forfaits incluent les appels, les textos, les photos, la boîte partagée et Lou, votre agent IA. Notre politique d'utilisation équitable précise les limites d’appels et de textos et les frais de dépassement.",
  planSeats: "Jusqu’à {seats} personnes",
  planOneNumber: "{count} numéro local",
  planTwoNumbers: "{count} numéros locaux",
  planStarterCta: "Choisir Starter",
  planProCta: "Choisir Pro",
  dealMonthly: "/mois",
  dealFirstMonth: "Premier mois",
  feeStart: "Le premier mois comprend des frais d’inscription uniques de",
  feeEnd: "aux États-Unis.",
  activationUs:
    "Recevez des appels et des textos dès le départ. L’approbation des fournisseurs américains pour l’envoi de textos prend généralement de 3 à 7 jours ouvrables.",
  activationCa:
    "Avec un nouveau numéro, vous pouvez appeler vos clients canadiens et leur envoyer des textos dès le premier jour. Les prix sont en dollars américains.",
  dealSeePricing: "Voir tous les tarifs",

  faqTitle: "Avant de changer",
  faqNumberQ: "Peut-on garder notre numéro actuel?",
  faqNumberA:
    "Oui. Pendant la configuration, choisissez « Utiliser le numéro que j'ai déjà ». Vous pouvez aussi demander un transfert gratuit plus tard dans les paramètres. Votre numéro reste actif chez votre fournisseur jusqu’à la date convenue.",
  faqNumberLandline:
    "Avec une ligne fixe admissible, vous pouvez aussi ajouter les textos et garder vos appels chez votre fournisseur.",
  faqCallsQ: "Faut-il acheter de nouveaux téléphones?",
  faqCallsA:
    "Non. Invitez chaque membre de l’équipe à utiliser Loonext sur son téléphone. Vous partagez une ligne d’entreprise. Loonext n’inclut ni menus téléphoniques, ni files d’attente, ni téléphones de bureau.",
  faqLouQ: "Lou est-il inclus?",
  faqLouA:
    "Oui. Les forfaits Starter et Pro incluent Lou. Chaque fonction d’IA a une limite mensuelle. Une fois la limite atteinte, la fonction est suspendue jusqu’au premier du mois suivant, sans frais supplémentaires.",
  faqCountQ: "Comment comptez-vous les textos?",
  faqCountA:
    "Un texto simple de 160 caractères ou moins compte généralement pour un. Les messages plus longs ou avec des émojis peuvent compter pour plusieurs. Vous voyez le total avant l’envoi. Recevoir des textos et des photos est gratuit.",
  faqUsQ: "Peut-on aussi écrire à des clients aux États-Unis?",
  faqUsA:
    "Oui. Activez les textos vers les États-Unis dans les paramètres. Les frais d’inscription uniques sont de {registration}. L’approbation prend généralement de 3 à 7 jours ouvrables. Ces frais et ce délai ne s’appliquent pas aux textos au Canada.",
  faqOverageQ: "Que se passe-t-il si on dépasse les textos inclus?",
  faqOverageA:
    "On vous envoie un courriel à 80 % et à 100 % de votre limite. Chaque texto supplémentaire est facturé jusqu’au plafond que vous fixez. Les tarifs figurent dans notre politique d'utilisation équitable.",
  faqCancelQ: "Puis-je annuler en tout temps?",
  faqCancelA:
    "Oui, dans les paramètres de facturation. On garde votre numéro pendant 30 jours après l’annulation au cas où vous reviendriez.",
  rulesLinkUs: "L’inscription et les désabonnements",
  rulesLinkCa: "Loonext au Canada",
  contact: "Nous joindre",
  ctaTitle: "Gardez votre numéro ou choisissez-en un nouveau.",
  ctaSub: "Choisissez un forfait, configurez votre ligne et invitez votre équipe.",

  timelineDay0: "Premier jour",
  timelineDay0Title: "Votre numéro entre en service.",
  timelineDay0Body: "Vos clients peuvent appeler et envoyer des textos tout de suite.",
  timelineReviewLabel: "De 3 à 7 jours ouvrables",
  timelineReviewTitle: "Les fournisseurs américains vérifient votre inscription.",
  timelineReviewBody:
    "Nous déposons votre dossier à l’inscription et le soumettons à nouveau sans frais au besoin.",
  timelineApprovedLabel: "Après l’approbation",
  timelineApprovedTitle: "Vous pouvez écrire à vos clients américains.",
  timelineApprovedBody: "On vous envoie un courriel dès que c’est approuvé.",

  mathTitle: "Quelle est la valeur des appels et textos manqués?",
  mathMissed: "Appels ou textos manqués par semaine",
  mathBooked: "Part qui pourrait mener à un contrat",
  mathJobValue: "Valeur moyenne d’un contrat",
  mathThatsAbout: "Valeur estimée des contrats",
  mathPerMonth: "par mois",
  mathWeeks: "4,33 semaines",
  mathNote: "Essayez vos propres chiffres. Les résultats réels dépendent de votre entreprise.",
  mathLost: "si ces clients vous engageaient.",
  sliderCrew: "Personnes dans votre équipe",
  sliderLoonext: "Loonext Pro",
  sliderFlat: ", prix fixe",
  sliderRivalBefore: "Forfait par personne à",
  sliderRivalAfter: "/personne/mois",
  sliderClimbing: ", et ça grimpe",
  sliderAtBefore: "À",
  sliderAtMiddle: "personnes, ça fait",
  sliderLessAMonth: "de moins par mois",
  sliderWithLoonext: "avec Loonext,",
  sliderFlatInsteadOf: "prix fixe au lieu de",
};

export { fill } from "./fill";
export type HomeCopy = Translated<typeof homeEn>;

export function homeCopy(locale: MarketingLocale = "en"): HomeCopy {
  return locale === "fr-CA" ? homeFr : homeEn;
}

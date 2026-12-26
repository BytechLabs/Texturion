import type { Translated } from "../translated";

import type { MarketingLocale } from "./footer";

/**
 * D138 — /pricing, in both languages.
 *
 * ## The honesty ledger had a trap in it
 *
 * `LEDGER_CA` was built by taking the US ledger and swapping two rows, matched
 * like this:
 *
 *     if (entry.term === "Register with the phone companies") { ... }
 *
 * That is English string equality deciding which rows a Canadian reader sees.
 * The moment `term` came from a catalogue the comparison stopped matching, and
 * the failure is silent: the Canadian ledger keeps every row, so a Canadian
 * business reads a US registration fee it never pays, on the page where the
 * whole promise is that there are no surprises. Rows carry a stable `id` now
 * and the branch reads that; the term is only ever a label.
 *
 * ## The competitor table stays in US dollars
 *
 * Not an oversight and not a translation question. Heymarket and Quo publish
 * in USD, so the arithmetic only means anything if all three columns are the
 * same money — converting our column alone would flatter us by the exchange
 * rate. The footnote says which currency the table is in, in both languages.
 */
export const pricingEn = {
  builderPlanTitle: "Pick your plan",
  builderPlanAria: "Plan",
  builderAddonsTitle: "Add only what you need",
  builderAddonsNote:
    "Every add-on is off by default and none is required to text. Turn them on here or later in settings, and off the same way.",
  builderChangePlans:
    "Month to month. Upgrades apply right away, downgrades at the end of your billing period.",
  builderFlatMonthly: "/mo, flat",
  builderEveryMonth: "Every month",
  builderRegLine: "One-time US registration, first month only",
  builderFirstMonth: "First month, US shops",
  builderTax: "In US dollars, before sales tax.",
  builderGuarantee: "30-day money-back guarantee.",
  builderCtaAria: "{cta}: start with {plan} at {price} a month",

  toggleTitle: "Where are your customers?",
  toggleAria: "Where you text: United States or Canada",

  addonPerMo: "/mo",
  addonRegionsCaLabel: "Canada numbers",
  addonRegionsCaBlurb:
    "Get and text Canadian numbers alongside your US number.",

  counterHint:
    "Type your usual message. We count it with the same code that does our billing.",
  counterSample:
    "Hi Karen, it's Dale from Reyes Plumbing. I can come by tomorrow between 9 and 11 to look at the water heater. Does that work?",
  counterZero: "0 texts",
  counterOne: "text",
  counterMany: "texts",
  counterPlain: "plain",
  counterSpecial: "special characters or emoji",
  counterSplit: ", splits into {parts} parts behind the scenes",
  counterChars: "({chars} characters, {kind}{split})",
  counterUnicodeNote:
    "Emoji and some special characters (like a curly quote) switch the message to a format that fits fewer characters per part, so it can count as more than one.",
  counterPlainNote:
    "A plain text fits up to 160 characters in one; you've used {used}.",
  metaTitle: "Pricing, {starter}/mo flat for up to 3 people",
  metaDescription:
    "Build your plan and see the total before you pay: Starter {starter}/mo for up to 3 people, Pro {pro}/mo for up to 15. Texting, pictures, and calling included under automated fair use, storage free. One-time {fee} US registration fee. No per-user fees, no quote calls.",
  ogTitle: "Pricing: {starter}/mo flat for up to 3 people",
  ogDescription:
    "Starter {starter}/mo for up to 3 people, Pro {pro}/mo for up to 15. Texting, pictures, and calling included under automated fair use, storage free. No per-user fees, no quote calls.",

  breadcrumbHome: "Home",
  breadcrumbSelf: "Pricing",

  h1: "One price for the whole crew. Nothing hidden.",
  heroSub: "Two plans, and a buy button instead of a sales call.",

  buildTitle: "Build your plan. The total updates as you go.",
  fairUseLink: "See our fair use policy.",

  enterpriseTitle: "More than 15 on your crew?",
  enterpriseBody:
    "Enterprise has unlimited seats at a flat price sized to your team. Tell us who you are and we'll sort out the rest.",
  enterpriseCta: "Talk to us",

  sliderTitle: "Flat beats per-user. Slide to see by how much.",
  compareLink: "Compare Loonext with Heymarket and Quo",

  ledgerTitle: "Every other cost.",

  segmentTitle: 'What\'s a "text," exactly?',
  segmentBody:
    "A plain text up to 160 characters counts as one. Longer texts, or texts with emoji, count as more than one. You see the count before you send.",
  segmentAria:
    "A message to Karen from Reyes Plumbing being counted: one text, 122 characters, plain",

  guaranteeTitle: "Try it for a month, on us if it's not for you.",
  featureGuaranteeUs: "30-day money-back guarantee. Full refund, including the registration fee. No fine print.",
  featureGuaranteeCa: "30-day money-back guarantee. Full refund, no fine print.",
  guaranteeBefore:
    "If Loonext isn't right for your crew, email us within 30 days of signing up and we'll refund your first invoice in full,",
  guaranteeUs: "subscription and registration fee included",
  guaranteeCa: "the whole subscription included",
  guaranteeAfter: ". Credits you used aren't taken off.",
  refundLink: "Read the whole policy. It's three paragraphs.",

  leaveTitle: "And if you leave later",
  leaveCancel:
    "Cancel yourself, from billing settings. No phone call, no retention chat, no email to a support queue.",
  leaveNoCharge:
    "Nothing is charged after that. You keep working through the period you already paid for.",
  leaveNumber:
    "Your number is held for 30 days in case you come back. After that it goes back to the phone company and can be given to another business, so people who saved it will eventually reach someone else. Port it out first if you want to keep it.",
  leavePerson:
    "A real person is reachable from inside the app, including on the way out.",
  termsLink: "The cancellation terms, in full.",

  faqTitle: "Pricing questions, straight answers.",

  ctaTitle: "Pick a plan and get your number.",
  ledgerRegisterTerm: "Register with the phone companies",
  ledgerRegisterFigure: "{fee}, one time, ever",
  ledgerRegisterDetail:
    "The phone companies charge a fee to review and approve every business that texts, and we pay it on your behalf. Cancel and come back next year: you won't pay it again.",
  ledgerNoRegisterTerm: "No registration, no setup fee",
  ledgerNoRegisterFigure: "{zero}, ever",
  ledgerNoRegisterDetail:
    "A Canadian business texting Canadian customers registers nothing, and can text the same day.",
  ledgerExtraTerm: "Extra texts",
  ledgerExtraFigure: "Capped by you",
  ledgerExtraDetail:
    "If you go past your included texting, each extra text is billed at the rate in our fair use policy. We email you at 80% and 100% first, and at the spending cap you control, sending pauses until you raise it.",
  ledgerStorageTerm: "Storage",
  ledgerStorageFigure: "$0",
  ledgerStorageDetail:
    "Files you attach and photos customers send are stored free, on every plan. The limits are generous, and our fair use policy lists them.",
  ledgerExtraNumbersTerm: "Extra business numbers",
  ledgerExtraNumbersFigure: "Starter {starter}/mo · Pro {pro}/mo",
  ledgerExtraNumbersDetail:
    "This is the monthly price for each number beyond the ones your plan includes. Add a number in Settings when your workspace meets the carrier and plan requirements.",
  ledgerTaxTerm: "Tax",
  ledgerTaxDetailUs: "Added at checkout where it applies.",
  ledgerTaxDetailCa:
    "Added at checkout where it applies. Your card issuer may convert the charge to Canadian dollars.",
  ledgerWholeListTerm: "That's the whole list.",
  ledgerWholeListDetail:
    'No setup fees, no per-user fees, no monthly "compliance" or "carrier" line items, no fee for canceling.',

  planStarterTagline: "For crews of one to three.",
  planProTagline: "For crews up to fifteen, and a second number.",
  planProBadge: "For bigger crews",
  planSeats: "{seats} teammates included",
  planOneNumber:
    "{numbers} local business number (US or Canada, your area code)",
  planTwoNumbers:
    "{numbers} local business numbers (two locations, or office and field)",
  planTexts: "Texts, pictures and calls*",
  planStarterCta: "Start with Starter",
  planProCta: "Start with Pro",
  planFairUseNote:
    "* Under fair use, not a hard wall: almost every crew stays well inside it.",

  datelineUs: "{firstMonth} FIRST MONTH (US) · {starter} AFTER",
  datelineCa: "{starter}/MO · NO REGISTRATION FEE",

  elsewhereLoonext: "Loonext Starter",
  elsewhereSoftware: "Monthly software",
  elsewhereWorkload: "500 texts a month, the workload",
  elsewhereIncluded: "Included",
  elsewhereQuoTexting: "Included, unlimited under fair use",
  elsewhereCarrier: "Monthly carrier line item",
  elsewhereTotal: "Monthly total",
  elsewhereFlat: "{starter} flat",
  elsewhereQuoTotal: "~$59 + extra numbers at $5 ea.",
  elsewhereFootnote:
    "Competitor prices are from their public pricing pages as of November 2026. Each figure is sourced on the matching comparison page. Every figure in this table is in US dollars. Loonext bills in US dollars in the US and Canada. Heymarket's texting total assumes 500 single-segment texts at their published 3¢/segment plus their $10/mo per-campaign carrier fee. Quo's total is $57 in seats plus their published $1.50 to $3 monthly carrier maintenance. Quo includes US and Canada texting under its fair usage policy and meters only automated texts (1¢/segment), and extra numbers are $5 each. The totals exclude one-time registration fees. Ours is {fee}, Quo discloses $19.50, and others don't say. If any number changes, tell us and we'll fix it.",

  faqTrialQ: "Is there a free trial?",
  faqTrialA:
    'No, and here\'s why. A texting number can\'t really be "free": the moment we give you one, the phone companies charge for it, and free numbers attract spammers, which wrecks message delivery for everyone. So Loonext is paid from day one, with a 30-day full money-back guarantee instead.',
  faqInboundQ: "Do texts customers send me count against my plan?",
  faqInboundA:
    "No. Receiving texts and photos is free and unlimited on every plan. Only what you send counts.",
  faqPortQ: "Can I keep my current business number?",
  faqPortA:
    "Yes. Choose “Bring my number” at signup to start a free transfer of your US or Canadian number. Follow the transfer in Loonext as it progresses.",
  faqNotGettingQ: "What am I not getting at these prices?",
  faqNotGettingA:
    "A call center or a marketing platform: no mass text blasts, no review management, no phone menus, no queues, no desk phones. If you need those, a bigger platform might fit better, and our comparison pages say so honestly.",
} as const;

export const pricingFr: Translated<typeof pricingEn> = {
  builderPlanTitle: "Choisissez votre forfait",
  builderPlanAria: "Forfait",
  builderAddonsTitle: "Ajoutez seulement ce dont vous avez besoin",
  builderAddonsNote:
    "Chaque supplément est désactivé par défaut et aucun n'est requis pour envoyer des textos. Activez-les ici ou plus tard dans les réglages, et désactivez-les de la même façon.",
  builderChangePlans:
    "Au mois. Les mises à niveau s'appliquent tout de suite, les rétrogradations à la fin de votre période de facturation.",
  builderFlatMonthly: "/mois, prix fixe",
  builderEveryMonth: "Chaque mois",
  builderRegLine:
    "Enregistrement américain unique, premier mois seulement",
  builderFirstMonth: "Premier mois, commerces américains",
  builderTax: "En dollars américains, avant les taxes de vente.",
  builderGuarantee: "Garantie de remboursement de 30 jours.",
  builderCtaAria: "{cta} : commencer avec {plan} à {price} par mois",

  toggleTitle: "Où sont vos clients ?",
  toggleAria: "Où vous écrivez : États-Unis ou Canada",

  addonPerMo: "/mois",
  addonRegionsCaLabel: "Numéros canadiens",
  addonRegionsCaBlurb:
    "Obtenez des numéros canadiens et écrivez avec, à côté de votre numéro américain.",

  counterHint:
    "Tapez votre message habituel. On le compte avec le même code que celui de notre facturation.",
  counterSample:
    "Bonjour Karen, ici Dale de Reyes Plumbing. Je peux passer demain entre 9 h et 11 h pour regarder le chauffe-eau. Est-ce que ça vous convient ?",
  counterZero: "0 texto",
  counterOne: "texto",
  counterMany: "textos",
  counterPlain: "simple",
  counterSpecial: "caractères spéciaux ou émojis",
  counterSplit: ", se découpe en {parts} parties en coulisses",
  counterChars: "({chars} caractères, {kind}{split})",
  counterUnicodeNote:
    "Les émojis et certains caractères spéciaux (comme une apostrophe courbe) font basculer le message vers un format qui contient moins de caractères par partie, alors il peut compter pour plus d'un.",
  counterPlainNote:
    "Un texto simple entre jusqu'à 160 caractères dans un seul ; vous en avez utilisé {used}.",
  metaTitle: "Tarifs, {starter}/mois prix fixe jusqu'à 3 personnes",
  metaDescription:
    "Bâtissez votre forfait et voyez le total avant de payer : Starter {starter}/mois pour un maximum de 3 personnes, Pro {pro}/mois pour un maximum de 15. Textos, photos et appels inclus sous l'utilisation équitable automatisée, stockage gratuit. Frais uniques d'enregistrement américain de {fee}. Aucuns frais par personne, aucun appel pour une soumission.",
  ogTitle: "Tarifs : {starter}/mois prix fixe jusqu'à 3 personnes",
  ogDescription:
    "Starter {starter}/mois pour un maximum de 3 personnes, Pro {pro}/mois pour un maximum de 15. Textos, photos et appels inclus sous l'utilisation équitable automatisée, stockage gratuit. Aucuns frais par personne, aucun appel pour une soumission.",

  breadcrumbHome: "Accueil",
  breadcrumbSelf: "Tarifs",

  h1: "Un seul prix pour toute l'équipe. Rien de caché.",
  heroSub: "Deux forfaits, et un bouton d'achat au lieu d'un appel de vente.",

  buildTitle: "Bâtissez votre forfait. Le total se met à jour au fur et à mesure.",
  fairUseLink: "Voyez notre politique d'utilisation équitable.",

  enterpriseTitle: "Plus de 15 personnes dans votre équipe ?",
  enterpriseBody:
    "Enterprise offre un nombre illimité de sièges à un prix fixe taillé pour votre équipe. Dites-nous qui vous êtes et on s'occupe du reste.",
  enterpriseCta: "Parlez-nous",

  sliderTitle: "Le prix fixe bat le prix par personne. Glissez pour voir de combien.",
  compareLink: "Comparer Loonext à Heymarket et à Quo",

  ledgerTitle: "Tous les autres coûts.",

  segmentTitle: "C'est quoi un «\u00A0texto\u00A0», exactement ?",
  segmentBody:
    "Un texto simple jusqu'à 160 caractères en vaut un. Les textos plus longs, ou avec des émojis, en valent plus d'un. Vous voyez le compte avant l'envoi.",
  segmentAria:
    "Un message à Karen de Reyes Plumbing en train d'être compté : un texto, 122 caractères, simple",

  guaranteeTitle: "Essayez-le un mois, à nos frais si ça ne vous convient pas.",
  featureGuaranteeUs: "Garantie de remboursement de 30 jours. Remboursement intégral, frais d’enregistrement compris.",
  featureGuaranteeCa: "Garantie de remboursement intégral de 30 jours.",
  guaranteeBefore:
    "Si Loonext ne convient pas à votre équipe, écrivez-nous dans les 30 jours suivant votre inscription et on rembourse votre première facture au complet,",
  guaranteeUs: "abonnement et frais d'enregistrement compris",
  guaranteeCa: "tout l'abonnement compris",
  guaranteeAfter: ". Les crédits utilisés ne sont pas déduits.",
  refundLink: "Lisez toute la politique. Elle fait trois paragraphes.",

  leaveTitle: "Et si vous partez plus tard",
  leaveCancel:
    "Annulez vous-même, depuis les réglages de facturation. Aucun appel téléphonique, aucun clavardage de rétention, aucun courriel à une file de soutien.",
  leaveNoCharge:
    "Rien n'est facturé après ça. Vous continuez de travailler pendant la période que vous avez déjà payée.",
  leaveNumber:
    "Votre numéro est gardé 30 jours au cas où vous reviendriez. Après ça, il retourne à la compagnie de téléphone et peut être donné à une autre entreprise, alors les gens qui l'avaient enregistré finiront par joindre quelqu'un d'autre. Transférez-le d'abord si vous voulez le garder.",
  leavePerson:
    "Une vraie personne est joignable depuis l'intérieur de l'application, y compris sur le chemin de la sortie.",
  termsLink: "Les conditions d'annulation, au complet.",

  faqTitle: "Questions sur les tarifs, réponses directes.",

  ctaTitle: "Choisissez un forfait et obtenez votre numéro.",
  ledgerRegisterTerm: "S'enregistrer auprès des compagnies de téléphone",
  ledgerRegisterFigure: "{fee}, une seule fois, à vie",
  ledgerRegisterDetail:
    "Les compagnies de téléphone facturent des frais pour examiner et approuver chaque entreprise qui envoie des textos, et nous les payons en votre nom. Annulez et revenez l'an prochain : vous ne les paierez pas de nouveau.",
  ledgerNoRegisterTerm: "Aucun enregistrement, aucuns frais d'installation",
  ledgerNoRegisterFigure: "{zero}, à vie",
  ledgerNoRegisterDetail:
    "Une entreprise canadienne qui écrit à des clients canadiens n'enregistre rien, et peut écrire le jour même.",
  ledgerExtraTerm: "Textos supplémentaires",
  ledgerExtraFigure: "Plafonnés par vous",
  ledgerExtraDetail:
    "Si vous dépassez vos textos inclus, chaque texto supplémentaire est facturé au tarif de notre politique d'utilisation équitable. On vous écrit d'abord à 80 % puis à 100 %, et au plafond de dépenses que vous contrôlez, l'envoi s'arrête jusqu'à ce que vous le releviez.",
  ledgerStorageTerm: "Stockage",
  ledgerStorageFigure: "0 $",
  ledgerStorageDetail:
    "Les fichiers que vous joignez et les photos que les clients envoient sont stockés gratuitement, sur tous les forfaits. Les limites sont généreuses, et notre politique d'utilisation équitable les énumère.",
  ledgerExtraNumbersTerm: "Numéros d’entreprise supplémentaires",
  ledgerExtraNumbersFigure: "Starter {starter}/mois · Pro {pro}/mois",
  ledgerExtraNumbersDetail:
    "Ce tarif mensuel s’applique à chaque numéro au-delà de ceux compris dans le forfait. Ajoutez un numéro dans les paramètres lorsque votre espace de travail répond aux exigences du forfait et des fournisseurs.",
  ledgerTaxTerm: "Taxes",
  ledgerTaxDetailUs: "Ajoutées au paiement là où elles s'appliquent.",
  ledgerTaxDetailCa:
    "Ajoutées au paiement là où elles s'appliquent. L’émetteur de votre carte peut convertir le montant en dollars canadiens.",
  ledgerWholeListTerm: "C'est toute la liste.",
  ledgerWholeListDetail:
    "Aucuns frais d’installation, aucuns frais par personne, aucune ligne mensuelle de « conformité » ou d’« opérateur », aucuns frais d’annulation.",

  planStarterTagline: "Pour les équipes de une à trois personnes.",
  planProTagline:
    "Pour les équipes jusqu'à quinze personnes, et un deuxième numéro.",
  planProBadge: "Pour les plus grandes équipes",
  planSeats: "{seats} coéquipiers inclus",
  planOneNumber:
    "{numbers} numéro d'entreprise local (É.-U. ou Canada, votre indicatif régional)",
  planTwoNumbers:
    "{numbers} numéros d'entreprise locaux (deux emplacements, ou bureau et terrain)",
  planTexts: "Textos, photos et appels*",
  planStarterCta: "Commencer avec Starter",
  planProCta: "Commencer avec Pro",
  planFairUseNote:
    "* Selon l'utilisation équitable, pas un mur rigide : presque toutes les équipes restent bien à l'intérieur.",

  datelineUs: "{firstMonth} PREMIER MOIS (É.-U.) · {starter} ENSUITE",
  datelineCa: "{starter}/MOIS · AUCUNS FRAIS D'ENREGISTREMENT",

  elsewhereLoonext: "Loonext Starter",
  elsewhereSoftware: "Logiciel mensuel",
  elsewhereWorkload: "500 textos par mois, la charge de travail",
  elsewhereIncluded: "Inclus",
  elsewhereQuoTexting: "Inclus, illimité sous utilisation équitable",
  elsewhereCarrier: "Ligne mensuelle d'opérateur",
  elsewhereTotal: "Total mensuel",
  elsewhereFlat: "{starter} prix fixe",
  elsewhereQuoTotal: "~59 $ + numéros supplémentaires à 5 $ ch.",
  elsewhereFootnote:
    "Prix des concurrents tirés de leurs pages publiques en novembre 2026. Chaque chiffre est sourcé sur la page de comparaison correspondante. Tous les montants du tableau sont en dollars américains. Loonext facture en dollars américains aux États-Unis et au Canada. Le total de textos de Heymarket suppose 500 textos d'un seul segment à leur tarif publié de 3 ¢/segment plus leurs frais d'opérateur de 10 $/mois par campagne. Le total de Quo est de 57 $ en sièges plus leur entretien d'opérateur publié de 1,50 $ à 3 $ par mois. Quo inclut les textos aux États-Unis et au Canada sous sa politique d'utilisation équitable et ne facture à l'unité que les textos automatisés (1 ¢/segment), et les numéros supplémentaires sont à 5 $ chacun. Les totaux excluent les frais d'enregistrement uniques. Les nôtres sont de {fee}, Quo déclare 19,50 $ et les autres ne précisent pas de montant. Si un chiffre change, dites-le-nous et on le corrigera.",

  faqTrialQ: "Y a-t-il un essai gratuit ?",
  faqTrialA:
    "Non, et voici pourquoi. Un numéro pour texter ne peut pas vraiment être « gratuit » : dès qu'on vous en donne un, les compagnies de téléphone le facturent, et les numéros gratuits attirent les pollueurs, ce qui ruine la livraison des messages pour tout le monde. Alors Loonext est payant dès le premier jour, avec une garantie de remboursement complet de 30 jours à la place.",
  faqInboundQ:
    "Est-ce que les textos que les clients m'envoient comptent dans mon forfait ?",
  faqInboundA:
    "Non. La réception des textos et des photos est gratuite et illimitée sur tous les forfaits. Seul ce que vous envoyez compte.",
  faqPortQ: "Puis-je garder mon numéro d'entreprise actuel ?",
  faqPortA:
    "Oui. À l'inscription, choisissez « Amener mon numéro » pour amorcer le transfert gratuit de votre numéro américain ou canadien. Vous pouvez suivre le transfert dans Loonext.",
  faqNotGettingQ: "Qu'est-ce que je n'ai pas à ces prix ?",
  faqNotGettingA:
    "Un centre d'appels ou une plateforme de marketing : aucun envoi de textos en masse, aucune gestion d'avis, aucun menu téléphonique, aucune file d'attente, aucun téléphone de bureau. Si vous en avez besoin, une plus grosse plateforme conviendra peut-être mieux, et nos pages de comparaison le disent honnêtement.",
};

const PRICING_COPY = {
  en: pricingEn,
  "fr-CA": pricingFr,
} as const;

export type PricingCopy = typeof pricingEn | typeof pricingFr;

export function pricingCopy(locale: MarketingLocale = "en"): PricingCopy {
  return PRICING_COPY[locale] ?? pricingEn;
}

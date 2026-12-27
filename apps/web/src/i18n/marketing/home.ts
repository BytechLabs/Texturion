import type { Translated } from "../translated";

import type { MarketingLocale } from "./footer";
import { priceCopy } from "./price-copy";

/**
 * D138 — the home page, in both languages.
 *
 * ## Why this one is a single catalogue and not eleven
 *
 * The home page is eleven sections in twelve files, and every one of them is
 * a separate component the route composes. Eleven catalogues would mean
 * eleven imports to keep in step and eleven places to look when a sentence is
 * wrong. One file per PAGE is the rule the feature pages already follow; the
 * home page is one page.
 *
 * ## The country branch is not the language branch
 *
 * Several sections already render differently for a US and a Canadian reader
 * (`CountryOnly` / `CountryText`), because the registration wait is real in
 * one country and absent in the other. That branch is orthogonal to language:
 * a French page still has to say the right thing to a Canadian, and the
 * `...Us` / `...Ca` key pairs below carry both. A French reader is
 * overwhelmingly Canadian, but "overwhelmingly" is not "always", and the
 * page already knows how to ask.
 *
 * ## What is deliberately NOT here
 *
 * Person names in the demo inbox (Karen M, Theo B, Morgan W, Priya) are
 * people, not words to translate — the rule the bilingual guard states when
 * it leaves `name` out of its data-copy list. The water-heater thread script
 * has its own catalogue: it is a conversation, it is 263 lines, and it is
 * shared with surfaces beyond this page.
 */
export const homeEn = {
  metaTitle: "Loonext: the shared inbox for service crews",
  metaDescription:
    "One business number for texts and calls, in an inbox the whole crew works from any phone. Reply, answer, assign, turn it into a job, close it.",

  ogTitle: "Somebody texted your business at 9:04 last night.",
  ogDescription:
    "Loonext gives your business a local number and one shared inbox for the texts and calls that reach it, answered by whoever on the crew is free.",
  metaPrice: "a month flat for up to 3 people, not per user.",
  heroDateline: "9:04 PM · TUESDAY",
  heroPauseAnimation: "Pause animation",
  heroResumeAnimation: "Resume animation",
  heroH1: "Somebody texted your business at 9:04 last night. Did anybody see it?",
  heroSub:
    "Loonext gives your business a local number and one shared inbox for everything that reaches it. Texts and calls both land where the whole crew can see them, so the next 9 PM message gets answered by whoever is free instead of dying on somebody's personal cell.",
  heroPriceAfter: "a month, flat, for up to 3 people.",
  heroActivationUs:
    "Your number is live and receiving texts the day you sign up. Texting US customers turns on in about a week, once the phone companies approve you.",
  heroActivationCa:
    "Your number is live the day you sign up, and you can text Canadian customers the same day.",
  heroInboxAria: "Customer conversations waiting in the Loonext inbox",
  heroInboxHeading: "Inbox",
  heroInboxYou: "You: ",
  arrivalWaterHeater: "Water heater leaking, error E110",
  arrivalNoHeat: "No heat this morning, thermostat blank",
  arrivalBackBeds: "Can you add the back beds this week?",
  arrivalTextBack:
    "Sorry we missed your call. Text us right here and someone will get back to you.",
  arrivalComingToday: "Is he coming today?",

  patternTitle:
    "Your business runs on a phone number. That number runs on one phone.",
  patternSub:
    "Customers call the number on the truck, or they text it. Either way it reaches one pocket, and that works until it doesn't.",
  patternBuriedArtifact: "DELIVERED 9:04 PM · NO REPLY",
  patternBuriedTitle: "Buried on one phone.",
  patternBuriedBody:
    'Quotes, bookings, and "is he coming today?" all land on the owner\'s personal cell, in between the family group chat. Whoever has the phone has the business.',
  patternOwnerArtifact: "2 REPLIES · 0 OWNERS",
  patternOwnerTitle: "Nobody knows who answered.",
  patternOwnerBody:
    "Did anyone get back to the Hendersons about Thursday? You can't tell without asking around. Two people reply, or nobody does.",
  patternSimArtifact: "SIM REMOVED",
  patternSimTitle: "The number leaves with the phone.",
  patternSimBody:
    "When a tech moves on, their conversations, their contacts, and sometimes their customers go with them. The business should own its own number.",

  stepsTitle: "From signup to answering customers, in three steps.",
  stepsNumberTitle: "Pick your number.",
  stepsNumberBody:
    "Type your city or area code and we'll find you a local number. It's usually live in a minute or two, and it belongs to your business, not to anyone's phone.",
  stepsCrewTitle: "Invite the crew.",
  stepsCrewBody:
    "Send your team a link. They open it on whatever phone they already have.",
  stepsAnswerTitle: "Answer customers.",
  stepsAnswerBody:
    'Put "call or text" on your trucks, your site, and your invoices. Every text and every call lands in the shared inbox, where anyone can pick it up.',

  timelineDay0: "DAY 0",
  timelineDay0Title: "Your number goes live.",
  timelineDay0Body: "Customers can text and call it right away.",
  timelineReviewLabel: "DAYS 1 TO 7",
  timelineReviewTitle: "The phone companies review your business.",
  timelineReviewBody:
    "US carriers require every business that texts to register. We file it the minute you pay, file it again free if it bounces, and approval usually takes 3 to 7 business days.",
  timelineApprovedLabel: "APPROVED",
  timelineApprovedTitle: "US texting turns on.",
  timelineApprovedBody: "We email you the moment it does.",

  bentoTitle: "Everything a crew needs. Nothing a sales team invented.",
  bentoTruckTitle: "Built for the truck, not the desk.",
  bentoTruckAria: "A 6am no-hot-water conversation, answered from a phone",
  bentoTemplatesTitle: "Saved replies.",
  bentoTemplatesAria: "The saved-reply picker above the composer",
  bentoPushTitle: "Loonext",
  bentoPushBody: "New text from Marcus T",
  bentoAssignTitle: "Assign and track.",
  bentoAssignBody:
    "Every conversation has one owner and one status: new, open, waiting, or closed. At a glance, you know what's handled and what's not.",
  bentoAssignAria: "Conversations with one owner and one status each",
  bentoTemplatesBody:
    'Type "/" and send your on-my-way, quote-follow-up, or booking text in two taps. Write them once, stop retyping them forever.',
  bentoSearchTitle: "Search everything.",
  bentoSearchBody:
    'Every message and contact, searchable. "What did we quote the Nguyens in March?" takes five seconds, not a phone poll.',
  bentoCallsTitle: "Calls ring the whole crew.",
  bentoCallsBody:
    "A customer calls your business number and every teammate's app rings at once, so whoever is free answers.",
  bentoJobTitle: "Turn it into a job.",
  bentoJobBody:
    "A text or a call becomes a task with an owner, an address and a due date, linked back to what the customer actually said.",
  bentoPhoneBody:
    "No download, no app store. Open the link, add it to your home screen, and get a push notification when a customer texts or calls.",

  embedTomorrow: "Tomorrow between 9 and 11 works",
  embedComingToday: "Is he coming today?",
  embedAllDone: "All done, invoice when ready",
  embedTemplateOnMyWay: "On my way",
  embedTemplateOnMyWayBody:
    "On my way. Should be with you in about 20 minutes.",
  embedTemplateFollowUp: "Quote follow-up",
  embedTemplateFollowUpBefore: "Hi",
  embedTemplateFollowUpAfter: ", checking in on the quote we sent over.",
  embedTemplatePlaceholder: "Type / for saved replies",
  embedTemplateBooking: "Booking confirmation",
  embedTemplateBookingBody:
    "You're booked. We'll text you when we're on the way.",

  mathEyebrow: "Do the math",
  mathTitle: "What's a missed conversation worth?",
  mathClose:
    "A missed call and an unanswered text cost the same job. Loonext puts both where whoever's free can answer, for",
  mathCloseAfter: "a month.",

  planStarterAudience: "For crews of one to three.",
  planProAudience: "For crews up to fifteen, and a second number.",
  planProBadge: "For bigger crews",
  planTeammates: " teammates included",
  planOneNumber: " local business number",
  planTwoNumbers: " local business numbers (two locations, or office and field)",
  planTexts: "Texts, pictures and calls, under fair use",
  planStarterCta: "Start with Starter",
  planProCta: "Start with Pro",
  mathMissed: "Calls or texts you miss in a week",
  mathBooked: "How many of those would've booked",
  mathJobValue: "Average job value",
  mathThatsAbout: "That's about",
  mathPerMonth: "a month",
  mathWeeks: "4.33 weeks",
  mathNote: "Change any of the numbers.",
  mathLost: "in work that went somewhere else.",
  dealTitle: "One flat price for the whole crew.",
  dealSub: "No per-user fees. No quote calls. No annual contracts.",
  dealGuaranteeUs: priceCopy.en.guaranteeUs,
  dealGuaranteeCa: priceCopy.en.guaranteeCa,
  dealFeeUs:
    "A one-time {registration} registers you with the US phone companies, so your first month is {firstMonth}. You never pay it again, even if you cancel and come back.",
  dealMonthly: "/mo",
  sliderCrew: "People on your crew",
  sliderLoonext: "Loonext Pro",
  sliderFlat: ", flat",
  sliderRivalBefore: "Typical per-user tool at",
  sliderRivalAfter: "/user/mo",
  sliderClimbing: ", and climbing",
  sliderAtBefore: "At",
  sliderAtMiddle: "people, that's",
  sliderLessAMonth: "less a month",
  sliderWithLoonext: "with Loonext,",
  sliderFlatInsteadOf: "flat instead of",
  dealSeePricing: "See full pricing",

  rulesLinkUs: "How Loonext handles the rules",
  rulesLinkCa: "How Loonext works in Canada",
  rulesCardHeading: "Texting rules are real. We deal with them so you don't have to.",
  rulesStopTitle: "STOP means stop, instantly.",
  rulesStopBody:
    "When a customer texts STOP, they're opted out on the spot, and Loonext blocks any future send to that number until they opt back in.",
  rulesConsentTitle: "Consent, on the record.",
  rulesConsentBodyUs:
    "Every conversation you start is recorded with who started it and when, so your opt-in trail is real if a carrier ever asks.",
  rulesConsentBodyCa:
    "Every conversation you start is recorded with who started it and when, so your CASL consent trail is a real name and date, not a memory.",
  rulesOptOutTitle: "Opt-outs honored, however they're said.",
  rulesOptOutBody:
    'When a customer asks in other words, like "please stop texting me", one click marks them opted out too.',
  rulesNoRegTitle: "No registration to file.",
  rulesNoRegBody:
    "Texting Canadian customers doesn't go through the US phone-company registration.",

  faqTitle: "Fair questions, straight answers.",
  faqNumberQ:
    "Can I keep the number that's on my trucks and my Google listing?",
  faqNumberA:
    'Yes. Porting is free and self-serve: choose "Bring my number" at signup or start it later from settings, answer a few questions, and we handle the carrier paperwork and show you where the transfer is the whole way. Your number keeps working on your old carrier while it moves, then switches to Loonext on a scheduled date.',
  faqNumberLandline:
    "If you have an eligible landline, you can also add texting from Settings and keep your calls with your current carrier.",
  faqCallsQ: "Is it a full phone system?",
  faqCallsA:
    "No. There are no phone menus, no queues and no desk phones. When you call a customer, they see your business number, never anyone's cell.",
  faqCountQ: "What counts as a text I send?",
  faqCountA:
    "A plain text up to 160 characters is one; longer texts, or texts with emoji, count as more than one, and you see the count before you send. Receiving texts and photos is free and unlimited.",
  faqUsQ: "Can we also text US customers?",
  faqUsA:
    "Yes, when you're ready. You can turn on US texting anytime from settings. That's the point where the one-time {registration} US registration and the roughly one-week carrier approval apply, because US phone companies require every business to register. Until you turn it on, texting Canadian customers stays free of both.",
  faqOverageQ: "What happens if we go over our included texting?",
  faqOverageA:
    "Nothing surprising. We email you at 80% and again at 100% of your included texting, and past it extra texts bill at a small per-text rate, up to a spending cap you control that stops things before they run away. The exact rates live in our fair use policy.",
  faqCancelQ: "What happens if I cancel?",
  faqCancelA:
    "Cancel anytime from your billing settings, no phone call required. We hold your number for 30 days after cancellation, so if you come back within a month, you keep it.",

  ctaTitle: "One inbox for the whole crew. No strings attached.",
  ctaSub: "Pick a number and start answering customers today.",
  ctaEmail: "Email us anytime",
  ctaFounderBefore:
    "We built Loonext because we watched small shops run the whole business off one person's cell. No sales team, no investors leaning on us to upsell you.",
  ctaFounderAfter: "; we answer.",
  ctaSecurityBefore:
    "Your data is encrypted in transit and at rest, we keep message content out of our analytics and error logs, and our database is in the United States. The details are on our",
  ctaSecurity: "security page",
} as const;

export const homeFr: Translated<typeof homeEn> = {
  metaTitle: "Loonext : la ligne partagée des équipes de service",
  metaDescription:
    "Un seul numéro d'entreprise pour les textos et les appels, dans une boîte que toute l'équipe utilise depuis n'importe quel téléphone. Répondez, prenez l'appel, assignez, transformez en job, fermez.",

  ogTitle: "Quelqu'un a écrit à votre entreprise à 21 h 04 hier soir.",
  ogDescription:
    "Loonext donne à votre entreprise un numéro local et une seule boîte partagée pour les textos et les appels qui y arrivent, pris par qui est libre dans l'équipe.",
  metaPrice: "par mois, prix fixe, pour un maximum de 3 personnes.",
  heroDateline: "21 H 04 · MARDI",
  heroPauseAnimation: "Mettre l’animation en pause",
  heroResumeAnimation: "Reprendre l’animation",
  heroH1:
    "Quelqu'un a écrit à votre entreprise à 21 h 04 hier soir. Est-ce que quelqu'un l'a vu ?",
  heroSub:
    "Loonext donne à votre entreprise un numéro local et une seule boîte partagée pour tout ce qui y arrive. Les textos et les appels atterrissent là où toute l'équipe les voit, alors le prochain message de 21 h est pris par qui est libre au lieu de mourir dans le cellulaire personnel de quelqu'un.",
  heroPriceAfter: "par mois, prix fixe, pour un maximum de 3 personnes.",
  heroActivationUs:
    "Votre numéro est en service et reçoit des textos le jour de votre inscription. L'envoi aux clients américains s'active en environ une semaine, une fois que les compagnies de téléphone vous approuvent.",
  heroActivationCa:
    "Votre numéro est en service le jour de votre inscription, et vous pouvez écrire à des clients canadiens le jour même.",
  heroInboxAria: "Des conversations clients en attente dans la boîte Loonext",
  heroInboxHeading: "Boîte de réception",
  heroInboxYou: "Vous : ",
  arrivalWaterHeater: "Chauffe-eau qui coule, erreur E110",
  arrivalNoHeat: "Pas de chauffage ce matin, thermostat éteint",
  arrivalBackBeds:
    "Pouvez-vous ajouter les plates-bandes en arrière cette semaine ?",
  arrivalTextBack:
    "Désolés d'avoir manqué votre appel. Écrivez-nous ici même et quelqu'un vous reviendra.",
  arrivalComingToday: "Est-ce qu'il vient aujourd'hui ?",

  patternTitle:
    "Votre entreprise roule sur un numéro de téléphone. Ce numéro roule sur un seul téléphone.",
  patternSub:
    "Les clients appellent le numéro sur le camion, ou ils y écrivent. Dans les deux cas, ça aboutit dans une seule poche, et ça marche jusqu'au jour où ça ne marche plus.",
  patternBuriedArtifact: "LIVRÉ À 21 H 04 · AUCUNE RÉPONSE",
  patternBuriedTitle: "Enterré dans un seul téléphone.",
  patternBuriedBody:
    "Les soumissions, les rendez-vous et les « est-ce qu'il vient aujourd'hui ? » atterrissent tous dans le cellulaire personnel du patron, entre deux messages du groupe familial. Celui qui a le téléphone a l'entreprise.",
  patternOwnerArtifact: "2 RÉPONSES · 0 RESPONSABLE",
  patternOwnerTitle: "Personne ne sait qui a répondu.",
  patternOwnerBody:
    "Est-ce que quelqu'un a rappelé les Henderson pour jeudi ? Impossible de le savoir sans demander autour. Deux personnes répondent, ou personne.",
  patternSimArtifact: "CARTE SIM RETIRÉE",
  patternSimTitle: "Le numéro part avec le téléphone.",
  patternSimBody:
    "Quand un technicien s'en va, ses conversations, ses contacts et parfois ses clients partent avec lui. L'entreprise devrait posséder son propre numéro.",

  stepsTitle: "De l'inscription aux réponses aux clients, en trois étapes.",
  stepsNumberTitle: "Choisissez votre numéro.",
  stepsNumberBody:
    "Tapez votre ville ou votre indicatif régional et on vous trouve un numéro local. Il est habituellement en service en une minute ou deux, et il appartient à votre entreprise, pas au téléphone de quelqu'un.",
  stepsCrewTitle: "Invitez l'équipe.",
  stepsCrewBody:
    "Envoyez un lien à votre monde. Ils l'ouvrent sur le téléphone qu'ils ont déjà.",
  stepsAnswerTitle: "Répondez aux clients.",
  stepsAnswerBody:
    "Mettez « appelez ou écrivez » sur vos camions, votre site et vos factures. Chaque texto et chaque appel atterrit dans la boîte partagée, où n'importe qui peut le prendre.",

  timelineDay0: "JOUR 0",
  timelineDay0Title: "Votre numéro entre en service.",
  timelineDay0Body: "Les clients peuvent y écrire et y appeler tout de suite.",
  timelineReviewLabel: "JOURS 1 À 7",
  timelineReviewTitle:
    "Les compagnies de téléphone examinent votre entreprise.",
  timelineReviewBody:
    "Les opérateurs américains exigent que chaque entreprise qui envoie des textos s'enregistre. On dépose la demande dès que vous payez, on la redépose sans frais si elle est refusée, et l'approbation prend habituellement de 3 à 7 jours ouvrables.",
  timelineApprovedLabel: "APPROUVÉ",
  timelineApprovedTitle: "L'envoi vers les États-Unis s'active.",
  timelineApprovedBody: "Nous vous écrivons dès que c'est fait.",

  bentoTitle:
    "Tout ce dont une équipe a besoin. Rien d'inventé par une équipe de vente.",
  bentoTruckTitle: "Bâti pour le camion, pas pour le bureau.",
  bentoTruckAria:
    "Une conversation « plus d'eau chaude » à 6 h, répondue depuis un téléphone",
  bentoTemplatesTitle: "Réponses enregistrées.",
  bentoTemplatesAria:
    "Le sélecteur de réponses enregistrées au-dessus du champ de saisie",
  bentoPushTitle: "Loonext",
  bentoPushBody: "Nouveau texto de Marcus T",
  bentoAssignTitle: "Assignez et suivez.",
  bentoAssignBody:
    "Chaque conversation a un seul responsable et un seul état : nouveau, ouvert, en attente ou fermé. D'un coup d'œil, vous savez ce qui est réglé et ce qui ne l'est pas.",
  bentoAssignAria: "Des conversations avec un responsable et un état chacune",
  bentoTemplatesBody:
    "Tapez « / » et envoyez votre texto « en route », votre relance de soumission ou votre confirmation en deux touches. Écrivez-les une fois, arrêtez de les retaper pour toujours.",
  bentoSearchTitle: "Cherchez dans tout.",
  bentoSearchBody:
    "Chaque message et chaque contact, cherchables. « Combien a-t-on soumissionné aux Nguyen en mars ? » prend cinq secondes, pas un sondage téléphonique.",
  bentoCallsTitle: "Les appels font sonner toute l'équipe.",
  bentoCallsBody:
    "Un client appelle votre numéro d'entreprise et l'application de chaque coéquipier sonne en même temps, alors celui qui est libre répond.",
  bentoJobTitle: "Transformez-le en job.",
  bentoJobBody:
    "Un texto ou un appel devient une tâche avec un responsable, une adresse et une échéance, reliée à ce que le client a réellement dit.",
  bentoPhoneBody:
    "Aucun téléchargement, aucune boutique d'applications. Ouvrez le lien, ajoutez-le à votre écran d'accueil, et recevez une notification quand un client écrit ou appelle.",

  embedTomorrow: "Demain entre 9 h et 11 h, ça marche",
  embedComingToday: "Est-ce qu'il vient aujourd'hui ?",
  embedAllDone: "Tout est fait, facturez quand vous voulez",
  embedTemplateOnMyWay: "En route",
  embedTemplateOnMyWayBody:
    "En route. On devrait être chez vous dans une vingtaine de minutes.",
  embedTemplateFollowUp: "Relance de soumission",
  embedTemplateFollowUpBefore: "Bonjour",
  embedTemplateFollowUpAfter:
    ", je fais un suivi sur la soumission qu'on vous a envoyée.",
  embedTemplatePlaceholder: "Tapez / pour les réponses enregistrées",
  embedTemplateBooking: "Confirmation de rendez-vous",
  embedTemplateBookingBody:
    "C'est réservé. On vous écrit quand on est en route.",

  mathEyebrow: "Faisons le calcul",
  mathTitle: "Combien vaut une conversation manquée ?",
  mathClose:
    "Un appel manqué et un texto sans réponse coûtent la même job. Loonext place les deux là où celui qui est libre peut répondre, pour",
  mathCloseAfter: "par mois.",

  planStarterAudience: "Pour les équipes de une à trois personnes.",
  planProAudience:
    "Pour les équipes jusqu'à quinze personnes, et un deuxième numéro.",
  planProBadge: "Pour les plus grandes équipes",
  planTeammates: " coéquipiers inclus",
  planOneNumber: " numéro d'entreprise local",
  planTwoNumbers:
    " numéros d'entreprise locaux (deux emplacements, ou bureau et terrain)",
  planTexts: "Textos, photos et appels, selon l'utilisation équitable",
  planStarterCta: "Commencer avec Starter",
  planProCta: "Commencer avec Pro",
  mathMissed: "Appels ou textos que vous manquez en une semaine",
  mathBooked: "Combien de ceux-là auraient donné un contrat",
  mathJobValue: "Valeur moyenne d'une job",
  mathThatsAbout: "Ça fait environ",
  mathPerMonth: "par mois",
  mathWeeks: "4,33 semaines",
  mathNote: "Changez n'importe quel chiffre.",
  mathLost: "en travail qui est allé ailleurs.",
  dealTitle: "Un seul prix fixe pour toute l'équipe.",
  dealSub:
    "Aucuns frais par personne. Aucun appel pour une soumission. Aucun contrat annuel.",
  dealGuaranteeUs: priceCopy["fr-CA"].guaranteeUs,
  dealGuaranteeCa: priceCopy["fr-CA"].guaranteeCa,
  dealFeeUs:
    "Des frais uniques de {registration} vous enregistrent auprès des compagnies de téléphone américaines, alors votre premier mois est de {firstMonth}. Vous ne les payez plus jamais, même si vous annulez et revenez.",
  dealMonthly: "/mois",
  sliderCrew: "Personnes dans votre équipe",
  sliderLoonext: "Loonext Pro",
  sliderFlat: ", prix fixe",
  sliderRivalBefore: "Outil typique facturé par personne à",
  sliderRivalAfter: "/personne/mois",
  sliderClimbing: ", et ça grimpe",
  sliderAtBefore: "À",
  sliderAtMiddle: "personnes, ça fait",
  sliderLessAMonth: "de moins par mois",
  sliderWithLoonext: "avec Loonext,",
  sliderFlatInsteadOf: "prix fixe au lieu de",
  dealSeePricing: "Voir tous les prix",

  rulesLinkUs: "Comment Loonext gère les règles",
  rulesLinkCa: "Comment Loonext fonctionne au Canada",
  rulesCardHeading:
    "Les règles du texto sont réelles. On s'en occupe pour que vous n'ayez pas à le faire.",
  rulesStopTitle: "ARRÊT veut dire arrêt, instantanément.",
  rulesStopBody:
    "Quand un client écrit ARRÊT, il est retiré sur-le-champ, et Loonext bloque tout envoi futur vers ce numéro jusqu'à ce qu'il revienne.",
  rulesConsentTitle: "Le consentement, au dossier.",
  rulesConsentBodyUs:
    "Chaque conversation que vous démarrez est consignée avec qui l'a démarrée et quand, alors votre trace d'adhésion est réelle si un opérateur la demande un jour.",
  rulesConsentBodyCa:
    "Chaque conversation que vous démarrez est consignée avec qui l'a démarrée et quand, alors votre trace de consentement LCAP est un vrai nom et une vraie date, pas un souvenir.",
  rulesOptOutTitle: "Les retraits honorés, peu importe les mots.",
  rulesOptOutBody:
    "Quand un client le demande autrement, comme « arrêtez de m'écrire », un clic le marque comme retiré aussi.",
  rulesNoRegTitle: "Aucun enregistrement à déposer.",
  rulesNoRegBody:
    "Écrire à des clients canadiens ne passe pas par l'enregistrement auprès des compagnies de téléphone américaines.",

  faqTitle: "Questions légitimes, réponses directes.",
  faqNumberQ:
    "Puis-je garder le numéro qui est sur mes camions et ma fiche Google ?",
  faqNumberA:
    "Oui. Le transfert est gratuit et libre-service : choisissez « Amener mon numéro » à l'inscription ou lancez-le plus tard depuis les réglages, répondez à quelques questions, et on s'occupe de la paperasse des opérateurs en vous montrant où en est le transfert tout du long. Votre numéro continue de fonctionner chez votre ancien fournisseur pendant le transfert, puis il bascule sur Loonext à une date prévue.",
  faqNumberLandline:
    "Si votre ligne fixe est admissible, vous pouvez aussi y ajouter les textos dans les paramètres et garder vos appels chez votre fournisseur actuel.",
  faqCallsQ: "Est-ce un système téléphonique complet ?",
  faqCallsA:
    "Non. Il n'y a aucun menu téléphonique, aucune file d'attente et aucun téléphone de bureau. Quand vous appelez un client, il voit votre numéro d'entreprise, jamais le cellulaire de quelqu'un.",
  faqCountQ: "Qu'est-ce qui compte comme un texto envoyé ?",
  faqCountA:
    "Un texto simple jusqu'à 160 caractères en vaut un ; les textos plus longs, ou avec des émojis, en valent plus d'un, et vous voyez le compte avant l'envoi. La réception des textos et des photos est gratuite et illimitée.",
  faqUsQ: "Pouvons-nous aussi écrire à des clients américains ?",
  faqUsA:
    "Oui, quand vous serez prêt. Vous pouvez activer l'envoi vers les États-Unis n'importe quand depuis les réglages. C'est à ce moment-là que les frais uniques de {registration} pour l'enregistrement américain et l'approbation d'environ une semaine par les opérateurs s'appliquent, parce que les compagnies de téléphone américaines exigent que chaque entreprise s'enregistre. Tant que vous ne l'activez pas, écrire à des clients canadiens reste libre des deux.",
  faqOverageQ: "Que se passe-t-il si on dépasse les textos inclus ?",
  faqOverageA:
    "Rien de surprenant. On vous écrit à 80 % puis à 100 % de vos textos inclus, et au-delà les textos supplémentaires sont facturés à un petit tarif à l'unité, jusqu'à un plafond de dépenses que vous contrôlez et qui arrête les choses avant qu'elles s'emballent. Les tarifs exacts vivent dans notre politique d'utilisation équitable.",
  faqCancelQ: "Que se passe-t-il si j'annule ?",
  faqCancelA:
    "Annulez quand vous voulez depuis vos réglages de facturation, sans appel téléphonique. On garde votre numéro 30 jours après l'annulation, alors si vous revenez dans le mois, vous le gardez.",

  ctaTitle: "Une seule boîte pour toute l'équipe. Sans conditions.",
  ctaSub:
    "Choisissez un numéro et commencez à répondre à vos clients aujourd'hui.",
  ctaEmail: "Écrivez-nous n'importe quand",
  ctaFounderBefore:
    "On a bâti Loonext parce qu'on a vu des petits commerces faire rouler toute l'entreprise sur le cellulaire d'une seule personne. Aucune équipe de vente, aucun investisseur qui nous pousse à vous vendre plus.",
  ctaFounderAfter: "; on répond.",
  ctaSecurityBefore:
    "Vos données sont chiffrées en transit et au repos, nous gardons le contenu des messages hors de nos analyses et de nos journaux d'erreurs, et notre base de données est aux États-Unis. Les détails sont sur notre",
  ctaSecurity: "page sécurité",
};

export { fill } from "./fill";

const HOME_COPY = {
  en: homeEn,
  "fr-CA": homeFr,
} as const;

export type HomeCopy = typeof homeEn | typeof homeFr;

export function homeCopy(locale: MarketingLocale = "en"): HomeCopy {
  return HOME_COPY[locale] ?? homeEn;
}

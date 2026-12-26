import type { Translated } from "../translated";

import type { MarketingLocale } from "./footer";

/**
 * D138 — /features/calls, in both languages.
 *
 * ## The refusals are the argument
 *
 * This page is unusual: most of what it promises is what the product will NOT
 * do. No forwarding, no desk phones, no menus, no queues, no agent scoring, no
 * call recording. The French keeps every one of them as a flat negative rather
 * than a softened one — *aucun renvoi*, *aucun menu*, *les appels ne sont pas
 * enregistrés* — because each is a limit a buyer is being asked to accept on
 * purpose, and a limit stated vaguely reads as a limit being hidden.
 *
 * The recording answer is the sharpest: we do not ship it rather than ship it
 * against consent rules that vary by province. That sentence has to survive
 * translation intact.
 *
 * ## Minutes, again with the separator
 *
 * 2,500 and 6,000 become `2 500` and `6 000`. A comma is a decimal point to a
 * French reader, and these are the numbers a buyer compares against their bill.
 */
export const callsEn = {
  metaTitle: "Calls and voicemail on your business number",
  metaDescription:
    "Incoming calls ring your whole crew in the app, so whoever is free answers. Missed callers leave a voicemail you can read and get a text back. Included on every plan, at one flat price for the team.",

  breadcrumbHome: "Home",
  breadcrumbSelf: "Calls and voicemail",

  dateline: "WHOEVER IS FREE PICKS UP",
  h1: "Your number rings the whole crew.",
  heroSub:
    "A customer calls the number on your van. Every teammate's Loonext rings at once and whoever is free takes it. If you're all under a sink, the caller leaves a voicemail and gets a text back before they call the next business. Calling is included on every plan.",
  visualCaption:
    "Karen calls the shop number at 4:40, and the 8:52 voicemail nobody could take.",
  visualAria:
    "An incoming call in Loonext ringing three teammates, above a voicemail with its transcript",

  coreEyebrow: "The core idea",
  coreTitle: "The app is the phone.",
  coreBodyOne:
    "The call arrives inside Loonext on every phone and computer the crew is signed in on. The first person to press Answer gets it, and the rest stop ringing.",
  coreBodyTwo:
    "When you call a customer back, it goes out from your business number, never from the phone in your hand. They see the same number they called, they can call it again, and no tech ever hands out a personal mobile to get a job done.",
  coreBodyThree:
    "A call is a first-class part of the conversation, not a separate log. It sits in the customer's conversation beside their texts, so the person who picks up next reads what was said last time instead of starting over.",

  useEyebrow: "Use it like this",
  useTitle: "Three calls a week that used to go somewhere else.",
  useMissedTitle: "The one nobody could take",
  useMissedBody:
    "Four of you are on jobs at 8:52 pm. Loonext writes the voicemail down, so you read it at a red light instead of finding somewhere quiet to listen. The text back is in your own words, and the job is still yours in the morning.",
  useOfficeTitle: "The one the office should take",
  useOfficeBody:
    "Screening tells you who is calling before you commit to the conversation, and caller ID name goes out with your calls as well as arriving with theirs. If it turns out to be a job for someone else, transfer it to them mid-call rather than asking the customer to hang up and dial again.",
  useTaskTitle: "The one that becomes work",
  useTaskBody:
    'The customer describes a job on the phone. Turn that call into a task with an owner, an address and a due date, linked back to the call it came from, so "book the Hendersons for Tuesday" stops living in the head of whoever answered.',

  notEyebrow: "What it is not",
  notTitle: "A shared inbox, not a call center.",
  notBodyOne:
    "There are no phone menus, no press-one-for-service, no hold queues, and no agent scoring. A caller does not meet a robot; they meet whoever on your crew is free. That is a deliberate limit, and it is the right one for a business where the person who answers is often the person who does the work.",
  notBodyTwo:
    "There is no desk phone and no SIP handset to configure, and calls do not forward to a cell. Loonext needs microphone permission on the device you answer from, and a phone with the app closed is reached by a push notification rather than a ring, so the calls that matter most are the ones you have notifications turned on for.",
  notBodyThree:
    "Calls are not recorded, because consent rules vary by state and province. Voicemails are, because the caller chose to leave one, and the recording plus its transcript live in the conversation like any other message.",

  factsEyebrow: "The plain facts",
  factsMinutes:
    "Incoming and outgoing calls share the same included minutes, listed in our fair use policy. A minute counts only when somebody actually talked; ringing never does.",
  factsTranscripts:
    "Voicemail transcripts are written by Lou, our assistant, and are capped at 500 a month per workspace. Past the cap the recording still arrives, just without the write-up.",

  pricingBefore: "Calling costs nothing extra. Pro covers up to 15 people for",
  pricingProAfter:
    "/mo. If you ever go past the included minutes, you set the spending limit, and we email you at 80% and again at 100% before a single paid minute is billed.",

  relatedEyebrow: "The rest of your number",
  relatedTitle:
    "Calls are one half of what arrives on your business number. Here is the other half, and where the flat price stands next to the per-user tools.",
  relatedInboxTitle: "Shared inbox",
  relatedInboxBody: "Every customer text in one inbox the whole crew can see.",
  relatedNumberTitle: "Your business number",
  relatedNumberBody: "A local number that belongs to the business, ported in free.",
  relatedMissedTitle: "Missed calls, lost jobs",
  relatedMissedBody: "What a good text-back actually says, with lines to steal.",
  relatedCompareTitle: "Loonext vs Quo",
  relatedCompareBody: "Where a full phone system genuinely beats a shared inbox.",


  ctaTitle: "Stop losing the calls nobody could take.",

  visualVoicemailTime: "8:52 pm",
  visualVoicemailLength: "0:31",
  visualVoicemailTranscript:
    "“Hi, it’s Ray over on Bishop Street. My hot water’s gone completely and I’ve got family in Friday. Any chance somebody could come out Thursday? Same number back, thanks.”",
  visualCallerName: "Karen Mullins",
  visualIncoming: "Incoming call",
  visualRinging: "Ringing all three · whoever answers first takes it",
  visualShopLine: "to your shop line",
  visualAnswer: "Answer",
  visualDecline: "Decline",
  visualVoicemailFrom: "Voicemail from Ray Delgado",
  visualVoicemailNote:
    "Written down automatically · texted back: “Sorry we missed you, we’ll call first thing.”",
  ctaSubBefore:
    "Calls and texts on one business number, answered by whoever is free,",
} as const;

export const callsFr: Translated<typeof callsEn> = {
  metaTitle: "Appels et messagerie vocale sur votre numéro d'entreprise",
  metaDescription:
    "Les appels entrants sonnent chez toute votre équipe dans l'application, alors la personne libre répond. Ceux que vous manquez laissent un message vocal que vous pouvez lire et reçoivent un texto de retour. Inclus dans tous les forfaits, à un seul prix fixe pour l'équipe.",

  breadcrumbHome: "Accueil",
  breadcrumbSelf: "Appels et messagerie vocale",

  dateline: "LA PERSONNE LIBRE RÉPOND",
  h1: "Votre numéro sonne chez toute l'équipe.",
  heroSub:
    "Un client appelle le numéro sur votre camionnette. Le Loonext de chaque membre de l'équipe sonne en même temps et la personne libre le prend. Si vous êtes tous sous un évier, le client laisse un message vocal et reçoit un texto de retour avant d'appeler l'entreprise suivante. Les appels sont inclus dans tous les forfaits.",
  visualCaption:
    "Karen appelle la ligne de l'atelier à 16 h 40, et le message vocal de 20 h 52 que personne n'a pu prendre.",
  visualAria:
    "Un appel entrant dans Loonext qui sonne chez trois membres de l'équipe, au-dessus d'un message vocal avec sa transcription",

  coreEyebrow: "L'idée de départ",
  coreTitle: "L'application est le téléphone.",
  coreBodyOne:
    "L'appel arrive dans Loonext sur chaque téléphone et chaque ordinateur où l'équipe est connectée. La première personne à appuyer sur Répondre l'obtient, et les autres cessent de sonner.",
  coreBodyTwo:
    "Quand vous rappelez un client, l'appel part de votre numéro d'entreprise, jamais du téléphone que vous avez en main. Le client voit le même numéro qu'il a appelé, il peut le rappeler, et aucun technicien ne donne jamais son cellulaire personnel pour faire une job.",
  coreBodyThree:
    "Un appel fait pleinement partie de la conversation, ce n'est pas un journal à part. Il se trouve dans le fil du client à côté de ses textos, alors la personne qui répond la prochaine fois lit ce qui a été dit la dernière fois au lieu de repartir de zéro.",

  useEyebrow: "Voici comment s'en servir",
  useTitle: "Trois appels par semaine qui allaient ailleurs avant.",
  useMissedTitle: "Celui que personne ne pouvait prendre",
  useMissedBody:
    "Vous êtes quatre sur des chantiers à 20 h 52. Loonext met le message vocal par écrit, alors vous le lisez à un feu rouge au lieu de chercher un endroit calme pour l'écouter. Le texto de retour est dans vos propres mots, et la job est encore à vous le lendemain matin.",
  useOfficeTitle: "Celui que le bureau devrait prendre",
  useOfficeBody:
    "Le filtrage vous dit qui appelle avant que vous vous engagiez dans la conversation, et votre nom d'afficheur part avec vos appels autant qu'il arrive avec les leurs. Si c'est finalement une job pour quelqu'un d'autre, transférez-la-lui en cours d'appel plutôt que de demander au client de raccrocher et de recomposer.",
  useTaskTitle: "Celui qui devient du travail",
  useTaskBody:
    "Le client décrit une job au téléphone. Transformez cet appel en tâche avec un responsable, une adresse et une échéance, reliée à l'appel d'où elle vient, pour que « réserver les Henderson pour mardi » cesse de vivre dans la tête de celui qui a répondu.",

  notEyebrow: "Ce que ce n'est pas",
  notTitle: "Une ligne partagée, pas un centre d'appels.",
  notBodyOne:
    "Il n'y a aucun menu téléphonique, aucun « faites le 1 pour le service », aucune file d'attente et aucune évaluation d'agents. Une personne qui appelle ne tombe pas sur un robot ; elle tombe sur celui de votre équipe qui est libre. C'est une limite délibérée, et c'est la bonne pour une entreprise où celui qui répond est souvent celui qui fait le travail.",
  notBodyTwo:
    "Il n'y a aucun téléphone de bureau ni combiné SIP à configurer, et les appels ne sont pas renvoyés vers un cellulaire. Loonext a besoin de la permission du micro sur l'appareil d'où vous répondez, et un téléphone dont l'application est fermée est joint par une notification poussée plutôt que par une sonnerie : les appels qui comptent le plus sont donc ceux pour lesquels vous avez activé les notifications.",
  notBodyThree:
    "Les appels ne sont pas enregistrés, parce que les règles de consentement varient d'un État et d'une province à l'autre. Les messages vocaux le sont, parce que la personne a choisi d'en laisser un, et l'enregistrement ainsi que sa transcription vivent dans la conversation comme n'importe quel autre message.",

  factsEyebrow: "Les faits, simplement",
  factsMinutes:
    "Les appels entrants et sortants partagent les mêmes minutes incluses, indiquées dans notre politique d'utilisation équitable. Une minute ne compte que si quelqu'un a vraiment parlé ; la sonnerie ne compte jamais.",
  factsTranscripts:
    "Les transcriptions de messages vocaux sont écrites par Lou, notre adjoint, et sont plafonnées à 500 par mois par espace de travail. Passé le plafond, l'enregistrement arrive quand même, simplement sans la mise par écrit.",

  pricingBefore:
    "Les appels ne coûtent rien de plus. Pro couvre un maximum de 15 personnes pour",
  pricingProAfter:
    "/mois. Si vous dépassez les minutes incluses, vous fixez la limite de dépenses et recevez un courriel à 80 % puis à 100 % avant la facturation de la première minute payante.",

  relatedEyebrow: "Le reste de la ligne",
  relatedTitle:
    "Les appels sont une moitié de ce qui arrive sur votre numéro d'entreprise. Voici l'autre moitié, et où se situe le prix fixe à côté des outils facturés par personne.",
  relatedInboxTitle: "Boîte de réception partagée",
  relatedInboxBody:
    "Chaque texto de client dans une seule boîte que toute l'équipe voit.",
  relatedNumberTitle: "Votre numéro d'entreprise",
  relatedNumberBody:
    "Un numéro local qui appartient à l'entreprise, transféré gratuitement.",
  relatedMissedTitle: "Appels manqués, jobs perdues",
  relatedMissedBody:
    "Ce que dit vraiment un bon texto de retour, avec des formules à reprendre.",
  relatedCompareTitle: "Loonext vs Quo",
  relatedCompareBody:
    "Là où un vrai système téléphonique bat réellement une ligne partagée.",


  ctaTitle: "Cessez de perdre les appels que personne ne pouvait prendre.",

  visualVoicemailTime: "20 h 52",
  visualVoicemailLength: "0:31",
  visualVoicemailTranscript:
    "« Bonjour, c'est Ray, sur la rue Bishop. Je n'ai plus d'eau chaude du tout et j'ai de la visite vendredi. Est-ce que quelqu'un pourrait passer jeudi ? Rappelez à ce numéro, merci. »",
  visualCallerName: "Karen Mullins",
  visualIncoming: "Appel entrant",
  visualRinging: "Sonne chez les trois · la première personne à répondre le prend",
  visualShopLine: "vers votre ligne d’entreprise",
  visualAnswer: "Répondre",
  visualDecline: "Refuser",
  visualVoicemailFrom: "Message vocal de Ray Delgado",
  visualVoicemailNote:
    "Écrit automatiquement · texto de retour : « Désolé de vous avoir manqué, on vous rappelle à la première heure. »",
  ctaSubBefore:
    "Les appels et les textos sur un seul numéro d'entreprise, pris par qui est libre,",
};

const CALLS_COPY = {
  en: callsEn,
  "fr-CA": callsFr,
} as const;

export type CallsCopy = typeof callsEn | typeof callsFr;

export function callsCopy(locale: MarketingLocale = "en"): CallsCopy {
  return CALLS_COPY[locale] ?? callsEn;
}

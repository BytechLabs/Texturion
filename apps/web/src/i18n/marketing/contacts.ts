import type { Translated } from "../translated";

import type { MarketingLocale } from "./footer";
import type { PageWords } from "./public-page";

export const contactsEn = {
  metaTitle: "One history for every customer",
  metaDescription:
    "Every text, call, voicemail and photo you have exchanged with a customer, on one timeline, with their address and your private notes. Import your list with a CSV. One flat price for the crew.",
} as const;

export const contactsFr: Translated<typeof contactsEn> = {
  metaTitle: "Un seul historique par client",
  metaDescription:
    "Chaque texto, appel, message vocal et photo échangés avec un client, sur une seule ligne du temps, avec son adresse et vos notes privées. Importez votre liste par CSV. Un seul prix fixe pour toute l'équipe.",
};

export const CONTACTS_WORDS: Record<MarketingLocale, PageWords> = {
  en: {
    title: "One page for each customer.",
    line: "Their texts, calls, voicemails and past jobs, with the address and your notes. Read it in the van before you knock.",
    shows: "Maria Alvarez’s contact page includes two addresses, a gate code and a note to text before arriving.",
    parts: [],
    points: [
      {
        title: "Notes only your crew sees",
        body: "Gate code, dog, where to park. Write it down once, and whoever goes next has it.",
      },
      {
        title: "New customers add themselves",
        body: "Anyone who texts or calls your number gets a page. Add the name when you know it.",
      },
      {
        title: "Bring the list you have",
        body: "Import a spreadsheet or your phone's contacts. Importing texts nobody, and a number you already have isn't added twice.",
      },
      {
        title: "One customer, two numbers",
        body: "Add a second number or address. If the same person has two pages, merge them into one.",
      },
    ],
    questions: [
      {
        q: "What about a customer who writes once a year?",
        a: "Same page every time. When they text next fall, last fall's visit and calls are right there.",
      },
      {
        q: "Can I take my customer list with me?",
        a: "Yes. Export the whole list as a spreadsheet file whenever you want.",
      },
    ],
  },
  "fr-CA": {
    title: "Une page pour chaque client.",
    line: "Ses textos, ses appels, ses messages vocaux et les travaux déjà faits, avec l'adresse et vos notes. Lisez-la dans le camion avant de cogner.",
    shows: "La fiche de Maria Alvarez comprend deux adresses, le code du portail et une note pour écrire avant d’arriver.",
    parts: [],
    points: [
      {
        title: "Des notes pour votre équipe seulement",
        body: "Code de la barrière, chien, stationnement. Écrivez-le une fois, et la prochaine personne qui y va l'a sous les yeux.",
      },
      {
        title: "Les nouveaux clients s'ajoutent seuls",
        body: "Toute personne qui écrit ou appelle à votre numéro a sa page. Ajoutez le nom quand vous le connaissez.",
      },
      {
        title: "Apportez la liste que vous avez",
        body: "Importez un fichier Excel enregistré en CSV ou les contacts de votre téléphone. Personne ne reçoit de texto, et un numéro déjà là n'est pas ajouté deux fois.",
      },
      {
        title: "Un client, deux numéros",
        body: "Ajoutez un deuxième numéro ou une autre adresse. Si la même personne a deux pages, fusionnez-les.",
      },
    ],
    questions: [
      {
        q: "Et un client qui écrit une fois par année ?",
        a: "C'est toujours la même page. Quand il écrit l'automne prochain, la visite et les appels de l'automne dernier sont là.",
      },
      {
        q: "Puis-je repartir avec ma liste de clients ?",
        a: "Oui. Exportez toute la liste dans un fichier CSV, qui s'ouvre dans Excel, quand vous voulez.",
      },
    ],
  },
};

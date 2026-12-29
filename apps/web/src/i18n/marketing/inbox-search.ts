import type { MarketingLocale } from "./footer";
import { sharedInboxCopy } from "./shared-inbox";

export type SearchExample = {
  label: string;
  clear: string;
  term: string;
  none: string;
  messages: readonly { name: string; date: string; text: string }[];
};

export function sampleSearch(locale: MarketingLocale): SearchExample {
  const copy = sharedInboxCopy(locale);
  if (locale === "fr-CA") {
    return {
      label: "Chercher dans les textos d’exemple",
      clear: "Effacer la recherche",
      term: "valve",
      none: "Aucun de ces trois textos ne correspond à votre recherche.",
      messages: [
        {
          name: copy.listHenderson,
          date: "12 mars",
          text: "On peut remplacer la valve extérieure pour 85 $, pièces comprises.",
        },
        {
          name: copy.listNguyen,
          date: "8 mars",
          text: "J’ai reçu la soumission pour le chauffe-eau. Pouvez-vous venir vendredi?",
        },
        { name: "Marcus T", date: "4 mars", text: copy.listDrainSnippet },
      ],
    };
  }
  return {
    label: "Search sample texts",
    clear: "Clear search",
    term: "valve",
    none: "No match in these three sample texts.",
    messages: [
      {
        name: copy.listHenderson,
        date: "March 12",
        text: "We can replace the outside valve for $85, including parts.",
      },
      {
        name: copy.listNguyen,
        date: "March 8",
        text: "I got the quote for the water heater. Could you come Friday?",
      },
      { name: "Marcus T", date: "March 4", text: copy.listDrainSnippet },
    ],
  };
}

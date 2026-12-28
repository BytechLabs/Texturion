import type { Translated } from "../translated";

import type { MarketingLocale } from "./footer";

/** D310: /legal/refunds. A payment isn't refunded, and these are the exceptions. */
export const legalRefundsEn = {
  metaTitle: "Refunds",
  metaDescription:
    "Loonext is paid by the month and you can cancel any time. Payments aren't refunded, except a charge made by mistake, the unused months of a year paid ahead, and what the law requires.",
  title: "Refunds",
  breadcrumbLabel: "Refunds",
  summary:
    "Loonext is paid by the month, and you can cancel any time. After that nothing more is charged, and you keep working until the end of the period you paid for. What you already paid isn't refunded, except in the cases below.",

  sectionExceptions: "When we do refund",
  sectionBefore: "If you signed up with the 30-day guarantee",
  sectionRequest: "How to ask",

  mistake: "We charged you by mistake.",
  year: "You paid for a year ahead. We refund the months you haven't used, at the price you paid for them. You keep the discount.",
  law: "The law where you are requires it.",

  beforeOne:
    "If you signed up while we offered a 30-day money-back guarantee, you still have it. Tell us within 30 days of signing up and we refund your first invoice in full, the registration fee included. If you paid for a year ahead, we refund the whole year.",
  beforeTwo: "Nothing is taken off for texts you sent, and we don't ask for a reason.",

  request:
    "Email {supportEmail} from the address on your account. We refund the card you paid with, usually within one business day. Your bank can take 5 to 10 business days to show it.",
} as const;

export const legalRefundsFr: Translated<typeof legalRefundsEn> = {
  metaTitle: "Remboursements",
  metaDescription:
    "Loonext se paie au mois et vous pouvez annuler quand vous voulez. Les paiements ne sont pas remboursés, sauf un montant facturé par erreur, les mois non utilisés d'une année payée d'avance et ce que la loi exige.",
  title: "Remboursements",
  breadcrumbLabel: "Remboursements",
  summary:
    "Loonext se paie au mois, et vous pouvez annuler quand vous voulez. Rien n'est facturé après, et vous continuez de travailler jusqu'à la fin de la période payée. Ce que vous avez déjà payé n'est pas remboursé, sauf dans les cas ci-dessous.",

  sectionExceptions: "Quand nous remboursons",
  sectionBefore: "Si vous vous êtes inscrit avec la garantie de 30 jours",
  sectionRequest: "Comment faire la demande",

  mistake: "Nous vous avons facturé par erreur.",
  year: "Vous avez payé une année d'avance. Nous remboursons les mois que vous n'avez pas utilisés, au prix que vous avez payé. Vous gardez le rabais.",
  law: "La loi l'exige là où vous êtes.",

  beforeOne:
    "Si vous vous êtes inscrit pendant que nous offrions une garantie de remboursement de 30 jours, vous l'avez toujours. Dites-le-nous dans les 30 jours suivant votre inscription et nous remboursons votre première facture au complet, frais d'enregistrement compris. Si vous avez payé une année d'avance, nous remboursons l'année entière.",
  beforeTwo: "Rien n'est déduit pour les textos envoyés, et nous ne demandons aucune raison.",

  request:
    "Écrivez à {supportEmail} depuis l'adresse courriel de votre compte. Nous remboursons la carte utilisée pour payer, habituellement dans un jour ouvrable. Votre banque peut prendre de 5 à 10 jours ouvrables pour l'afficher.",
};

const LEGAL_REFUNDS_COPY = { en: legalRefundsEn, "fr-CA": legalRefundsFr } as const;

export type LegalRefundsCopy = typeof legalRefundsEn | typeof legalRefundsFr;

export function legalRefundsCopy(locale: MarketingLocale = "en"): LegalRefundsCopy {
  return LEGAL_REFUNDS_COPY[locale] ?? legalRefundsEn;
}

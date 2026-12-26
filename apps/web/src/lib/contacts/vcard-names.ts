import type { MessageKey, Translate } from "@/i18n/provider";

/** What vCard calls a thing, and what a person does. */
const NAMES: Record<string, MessageKey> = {
  ADR: "contacts.answerAddress",
  ANNIVERSARY: "contacts.vcardAnniversary",
  BDAY: "contacts.vcardBirthday",
  CATEGORIES: "contacts.vcardCategory",
  EMAIL: "contacts.answerEmail",
  GENDER: "contacts.vcardGender",
  GEO: "contacts.vcardLocation",
  IMPP: "contacts.vcardChat",
  LANG: "contacts.vcardLanguage",
  LOGO: "contacts.vcardLogo",
  NICKNAME: "contacts.vcardNickname",
  NOTE: "contacts.vcardNote",
  ORG: "contacts.answerBusinessName",
  PHOTO: "contacts.vcardPhoto",
  PRODID: "contacts.vcardMadeBy",
  RELATED: "contacts.vcardRelated",
  REV: "contacts.vcardLastChanged",
  ROLE: "contacts.vcardRole",
  TEL: "contacts.answerPhone",
  TITLE: "contacts.vcardPosition",
  TZ: "contacts.vcardTimeZone",
  UID: "contacts.vcardCardId",
  URL: "contacts.vcardWebsite",
  "X-ABLABEL": "contacts.vcardHeading",
  "X-ABRELATEDNAMES": "contacts.vcardRelated",
  "X-SOCIALPROFILE": "contacts.vcardSocial",
};

/**
 * A vCard property in words. `TEL;TYPE` is what the phone wrote beside a number. A
 * name only one app uses is shown as the file has it.
 */
export function vcardPropertyName(property: string, t: Translate): string {
  const [base, part] = property.split(";");
  const key = NAMES[base];
  if (!key) return property;
  const name = t(key);
  if (!part) return name;
  if (part === "TYPE") return t("contacts.vcardTypeOf", { name });
  return t("contacts.vcardPartOf", { name, part: part in NAMES ? t(NAMES[part]) : part });
}

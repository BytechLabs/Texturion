import type { Translate } from "@/i18n/provider";
import type { AlsoTo, Message } from "@/lib/api/types";
import { formatPhone } from "@/lib/format/phone";

/**
 * The texts that say who else got them (D339): the last of a run that went to
 * the same people, so it is said once, nearest to where the answer is typed.
 */
export function lastToSameOthers(messages: readonly Message[]): ReadonlySet<string> {
  const last = new Set<string>();
  let after = "";
  for (const message of messages.toReversed()) {
    if (message.direction !== "inbound") continue;
    const others = (message.also_to ?? []).map((person) => person.phone_e164).toSorted().join(",");
    if (others && others !== after) last.add(message.id);
    after = others;
  }
  return last;
}

/** More than this many are folded behind "6 others". */
const NAMED = 2;

/**
 * "Dana Sample and (415) 555-0103", or "Dana Sample and 6 others", piece by
 * piece, each with the words before it. A piece without a person is the folded rest.
 */
export function othersInWords(others: readonly AlsoTo[], t: Translate, all = false): { before: string; name: string; person?: AlsoTo }[] {
  const folds = !all && others.length > NAMED;
  const shown: { name: string; person?: AlsoTo }[] = (folds ? others.slice(0, 1) : others)
    .map((person) => ({ name: person.name ?? formatPhone(person.phone_e164), person }));
  if (folds) shown.push({ name: t("thread.othersFolded", { count: others.length - 1 }) });
  const parts = new Intl.ListFormat(t.locale, { style: "long", type: "conjunction" }).formatToParts(shown.map((piece) => piece.name));
  const words = parts.filter((part) => part.type === "literal").map((part) => part.value);
  return shown.map((piece, at) => ({ before: at === 0 ? "" : words[at - 1], ...piece }));
}

/**
 * A short name for a task that is made from what a customer wrote (D332).
 *
 *   "Hi, our furnace stopped blowing warm air. Can you come look this week?"
 *
 * becomes "Furnace stopped blowing warm air". The whole text stays on the task,
 * and the name stands in its field, so whoever makes the task sees it and can
 * change it.
 *
 * ## The rules, in the order they bind
 *
 * 1. The text is cut into sentences, at line ends too. "St." and "Dr." end none.
 * 2. "Hi Sam," goes from the front of each, and so does "This is Rita Moreau,".
 * 3. The first sentence that says something is taken. Manners ("Thanks!"), who
 *    it is ("Rita here") and when it suits ("Are you free this week?") are
 *    passed over while there is another.
 * 4. The way of asking goes: "Can you please", "I need", "we have a", "our".
 * 5. What is longer than 80 characters stops at a comma, before "and the other one" or at a word.
 *
 * What is left too short to say anything goes back a step. English and French
 * are read at once. Hand ported to Kotlin and Swift; the vectors in
 * `packages/shared/vectors/task-name.json` are run by all three.
 */

const NAME_MAX = 80;
/** Cutting at a comma before this leaves too little. */
const CLAUSE_MIN = 24;

/** After these a full stop ends no sentence. */
const SHORT_WORDS = new Set([
  "st", "ste", "ave", "av", "rd", "dr", "blvd", "boul", "ln", "ct", "cres", "hwy", "apt", "no", "mr", "mrs", "ms", "mme", "mlle", "m",
  "ext", "approx", "env", "etc", "vs", "ch",
]);

const NAME = String.raw`\p{Lu}[\p{L}'’-]*`;
/** The end of a word. `\b` knows no accents. */
const END = String.raw`(?![\p{L}\p{N}'’-])`;

const HELLO = String.raw`(?:hi|hey|hello|hiya|howdy|yo|good (?:morning|afternoon|evening|day)|morning|afternoon|evening|bonjour|bonsoir|salut|all[oô]|coucou)${END}`;
const HELLO_TO = String.raw`(?: (?:there|again|guys|all|everyone|folks|team|sir|madam|encore|[àa] tous|[àa] vous))?`;
/** With these a name in front is somebody who is spoken to: "Hi Sam our sink leaks". */
const NEXT_WORDS = String.raw`(?:i|i'm|i’m|we|we're|we’re|our|my|the|a|this|it|it's|it’s|its|is|are|do|does|can|could|would|will|just|please|need|looking|wondering|any|when|what|how|je|j'|j’|on|nous|notre|nos|mon|ma|mes|le|la|les|il|c'est|c’est|est-ce|pouvez|pourriez|avez|quand|combien)`;

const GREETING = new RegExp(String.raw`^${HELLO}${HELLO_TO}[ ,.!:;–-]*`, "iu");
const SPOKEN_TO = [
  new RegExp(String.raw`^${NAME}(?: ${NAME})? ?[,!:–-] ?`, "u"),
  new RegExp(String.raw`^${NAME} (?=${NEXT_WORDS}${END})`, "u"),
];
/** "hi sam, our sink": in small letters it is only a name right after the greeting. */
const GREETING_BY_NAME = new RegExp(String.raw`^${HELLO} \p{L}{2,15}, ?`, "iu");

/** Who writes, with what they want after it: "this is Rita from Elm St, our sink leaks". */
const WHO_THEN = new RegExp(
  String.raw`^(?:[Tt]his is|[Ii]t['’]?s|[Ii]['’]?m|[Mm]y name(?: is|['’]s)|[Ii]ci|[Cc]['’]est|[Jj]e m['’]appelle|[Jj]e suis|[Mm]on nom est) ${NAME}(?: ${NAME})?(?: (?:from|at|over at|on|with|de|du|d['’]|à|au|chez) ?[^,.;]{1,40})? ?(?:[,;:–-]|and|et) +`,
  "u",
);
const HERE_THEN = new RegExp(String.raw`^${NAME}(?: ${NAME})? (?:here|ici) ?[,;:–-] ?`, "u");

const SMALL_TALK =
  /^(?:just |i was |we were |i'm |i’m )*(?:wondering|checking|curious)(?: to see)? (?:if|whether) |^(?:sorry to bother(?: you)?|(?:i |we )?hope (?:you|all|this|everything)[^,.;]*|j'espère que[^,.;]*|j’espère que[^,.;]*|désolée? de (?:vous |te )?déranger) ?[,;:–-] ?|^(?:so|ok|okay|and|also|but|well|thanks|thank you|et|aussi|donc|alors|merci)[ ,!:–-]+(?=[^ ])/iu;

/** Says nothing about the work. */
const MANNERS = [
  /^(?:thank|thanks|thx|ty|cheers|merci|many thanks|appreciate|much appreciated|sorry|désolée?|how are you|how's it going|how’s it going|hope |i hope|we hope|j'espère|j’espère|comment (?:allez|vas|ça)|happy |merry |have a |bonne |bon |joyeu)/iu,
  new RegExp(String.raw`^(?:yes|yep|yeah|no|nope|ok|okay|sure|perfect|great|sounds good|got it|oui|non|parfait|super|d'accord|d’accord)${END}[ !,.]*$`, "iu"),
];
const WHO = [
  new RegExp(String.raw`^(?:[Tt]his is|[Ii]t['’]?s|[Ii]['’]?m|[Mm]y name(?: is|['’]s)|[Ii]ci|[Cc]['’]est|[Jj]e m['’]appelle|[Jj]e suis|[Mm]on nom est) ${NAME}(?: ${NAME})?(?: (?:from|at|over at|on|with|de|du|d['’]|à|au|chez) ?.{1,40})?$`, "u"),
  new RegExp(String.raw`^${NAME}(?: ${NAME})?(?: (?:here|ici))?$`, "u"),
];
/** When it suits, how urgent it is, how they found us: a name for the task only when there is nothing else. */
const BESIDE_THE_POINT = new RegExp(
  String.raw`^(?:are you (?:guys )?(?:available|free|around|open|busy|working)|do you (?:guys )?have (?:any |some )?(?:time|availability|openings?)(?! to )|(?:this is|it's|it’s|it is) (?:urgent|an emergency|important)|(?:urgent|emergency|urgence)${END}|c['’]est (?:urgent|une urgence)|(?:i|we) (?:got|found) your (?:number|name|info)|you (?:guys )?(?:did|were|came|helped|fixed|installed|built|painted)${END}|(?:just )?following up$|(?:when|what (?:day|time)|how soon) |let me know|let us know|(?:please |can you |could you |pls )*(?:call|text|phone|ring|message) (?:me|us)|(?:please |can you |could you |pls )*(?:give|get back)|i'm (?:home|free|available)|i’m (?:home|free|available)|we're (?:home|free|available)|we’re (?:home|free|available)|we're at|we’re at|i'm at|i’m at|(?:my|our|the) address|is (?:today|tomorrow|this)|any (?:time|day)|êtes-vous (?:disponible|libre|ouvert)|es-tu (?:disponible|libre)|avez-vous (?:du temps|des disponibilités|de la place)|quand |quel jour|à quelle heure|dites-moi|laissez-moi savoir|(?:pouvez-vous |pourriez-vous )?(?:m'|m’|me |nous )(?:appeler|rappeler|texter|écrire)|(?:appelez|rappelez|textez|écrivez)-(?:moi|nous)|je suis (?:à la maison|disponible|libre)|nous sommes (?:à la maison|disponibles|libres|au )|on est (?:à la maison|disponibles?|libres?|au ))`,
  "iu",
);

/** The way of asking. Each is tried in turn, and the list is gone through twice. */
const ASKING = [
  String.raw`(?:please|pls|plz|s'il vous plaît|s’il vous plaît|s'il te plaît|s’il te plaît|svp|stp),? `,
  String.raw`(?:is it possible|would it be possible) (?:for (?:you|someone|somebody) )?to `,
  String.raw`(?:would|are|will) you (?:guys )?be able to |are you (?:guys )?able to |would you (?:guys )?mind `,
  String.raw`(?:can|could|would|will) (?:you|you guys|someone|somebody|anyone|one of you) (?:please |maybe |possibly |also )?(?:come (?:over |out |by |back )?(?:and |to )|stop by (?:and |to )|swing by (?:and |to )|send (?:someone|somebody) (?:over |out |by )?to )?`,
  String.raw`(?:i|we)(?: am| are|'m|’m|'re|’re) (?:looking|hoping|trying) (?:for (?:you|someone|somebody) )?to `,
  String.raw`(?:i|we)(?: am| are|'m|’m|'re|’re)? ?looking for (?:(?:a|an|some|someone to|somebody to) )?`,
  String.raw`looking (?:for (?:someone to |somebody to |a |an |some )?|to )`,
  String.raw`do you (?:guys )?have (?:any |some )?time to |any chance (?:that )?(?:you|someone|somebody) (?:can|could|would be able to) `,
  String.raw`(?:i|we)(?: need| want|(?:'d|’d| would) (?:need|like|love)) (?:you|someone|somebody) to (?:come (?:over |out |by |back )?(?:and |to ))?`,
  String.raw`(?:i|we)(?: need| want|(?:'d|’d| would) (?:need|like|love)) (?:to (?:get |have )?)?(?:(?:a|an|some) )?`,
  String.raw`(?:i|we)(?: have|'ve got|’ve got| have got| got) (?:(?:a|an|some|this) |(?=no ))`,
  String.raw`there(?:'s|’s| is| are) (?:a |an |some )?`,
  String.raw`(?:est-ce que |est-ce qu'|est-ce qu’)?(?:vous |tu |on |quelqu'un |quelqu’un )?(?:pouvez|pourriez|peux|pourrais|pourrait|peut)(?:-vous|-tu|-on)? (?:s'il vous plaît |s’il vous plaît |svp )?(?:venir |passer )?(?=(?:(?:me|nous) )?\p{L}+(?:er|ir|re|oir)(?:$|[ ,.]))`,
  String.raw`est-(?:ce|il) possible (?:de |d'|d’)`,
  String.raw`(?:j'|j’|je |on |nous )(?:aimerais|aimerait|aimerions|voudrais|voudrait|voudrions|veux|veut|voulons) (?:avoir |obtenir )?(?:une? |des )?`,
  String.raw`(?:j'ai|j’ai|j'aurais|j’aurais|on a|on aurait|nous avons|nous aurions) besoin (?:d'une? |d’une? |de |d'|d’)`,
  String.raw`(?:j'ai|j’ai|on a|nous avons) (?:(?:une? |des )|(?=plus ))`,
  String.raw`il y a (?:une? |des |de l'|de l’|de la )`,
  String.raw`(?:give|get|send) (?:me|us) (?:an? )?(?=(?:price|quote|estimate)${END})`,
  String.raw`(?:me |nous )?(?:donner|faire|envoyer|préparer) (?:une? )?(?=(?:prix|soumission|devis|estimation)${END})`,
].map((opener) => new RegExp(`^(?:${opener})`, "iu"));

/** "Our furnace" is "Furnace" on a list. Somebody's husband stays theirs. */
const OURS = new RegExp(
  String.raw`^(?:our|my|notre|nos|mon|ma|mes) (?!(?:husband|wife|spouse|partner|mom|mum|mother|dad|father|parents|son|daughter|kids?|brother|sister|tenants?|neighbou?rs?|landlord|boss|name|address|mari|femme|conjointe?|mère|père|fils|fille|enfants?|frère|sœur|soeur|locataires?|voisine?s?|propriétaire|nom|adresse)${END})(?=\p{L})`,
  "iu",
);

const PLEASE_LAST = /[ ,](?:please|pls|plz|thanks|thank you|thx|merci|svp|stp|s['’]il vous plaît|s['’]il te plaît)$/iu;
/** A name cut short doesn't end on one of these. */
const LOOSE_END = / (?:and|or|the|a|an|to|of|for|in|on|at|with|my|our|et|ou|le|la|les|un|une|des|de|du|à|au|pour|avec|mon|ma|mes|notre|nos)$/iu;

/** Where a long sentence goes on to the next thing: "and the other one", "because it". */
const NEXT_THING = new RegExp(
  String.raw` (?:(?:but|because|mais|parce que?)|(?:and|so|et|donc) (?:i|i['’]m|we|we['’]re|it|it['’]s|they|there|there['’]s|he|she|the|this|that|my|our|now|then|je|j['’]\p{L}+|on|nous|il|ils|elle|elles|ça|c['’]est|le|la|les|mon|ma|mes|notre|nos))${END}`,
  "giu",
);

const words = (text: string) => text.split(" ").filter((word) => /[\p{L}\p{N}]/u.test(word));
const saysSomething = (text: string) => words(text).length >= 2 && text.length >= 6;

/** Without these marks at its end. A loop, because a customer can send a thousand of them. */
function trimmed(text: string, marks: string): string {
  let end = text.length;
  while (end > 0 && marks.includes(text.charAt(end - 1))) end -= 1;
  return text.slice(0, end);
}

function sentences(text: string): string[] {
  const found: string[] = [];
  const lines: string[][] = [];
  for (const typed of text.split(/[\n\r]+/u)) {
    const line = typed.split(/\s+/u).filter(Boolean);
    // A line that goes on in small letters is one sentence, however it was typed.
    const above = /^\p{Ll}/u.test(line[0] ?? "") ? lines.at(-1) : undefined;
    if (above) for (const word of line) above.push(word);
    else if (line.length > 0) lines.push(line);
  }
  for (const line of lines) {
    let current = "";
    for (const word of line) {
      current += current ? ` ${word}` : word;
      const closed = trimmed(word, "\"”’')");
      const stem = trimmed(closed, ".!?…");
      if (stem === closed) continue;
      const bare = stem.toLowerCase().replaceAll(/[^\p{L}\p{N}]/gu, "");
      if (closed === `${stem}.` && (SHORT_WORDS.has(bare) || /^\p{L}$/u.test(bare))) continue;
      found.push(current);
      current = "";
    }
    if (current) found.push(current);
  }
  return found;
}

function without(text: string, patterns: readonly RegExp[]): string {
  return patterns.reduce((left, pattern) => left.replace(pattern, ""), text);
}

const withoutEnd = (sentence: string) => trimmed(sentence, " .,!?");

/** Without a "please" or "thanks" at its end. */
function withoutPlease(text: string): string {
  const said = trimmed(text, " !.?");
  const left = said.replace(PLEASE_LAST, "");
  return left === said ? text : trimmed(left, " ,");
}

/** Without a greeting, and a name that is spoken to. */
function ungreeted(sentence: string): string {
  const left = sentence.replace(/^[ "“”'’«»*\u2022\u00B7–-]+/u, "");
  const greeted = without(left, [GREETING_BY_NAME, GREETING]);
  return greeted === left ? left : without(greeted, SPOKEN_TO);
}

/** Without who writes and small talk in front, too. */
function plain(sentence: string): string {
  let left = ungreeted(sentence);
  for (let pass = 0; pass < 2; pass += 1) left = without(left, [WHO_THEN, HERE_THEN, SMALL_TALK]);
  return left.trim();
}

function asked(sentence: string): string {
  let left = sentence;
  for (let pass = 0; pass < 2; pass += 1) {
    for (const opener of ASKING) {
      const next = left.replace(opener, "");
      if (next !== left && saysSomething(next)) left = next;
    }
  }
  const ours = left.replace(OURS, "");
  return saysSomething(ours) ? ours : left;
}

function shortened(text: string): string {
  if (text.length <= NAME_MAX) return text;
  const start = text.slice(0, NAME_MAX);
  const comma = Math.max(start.lastIndexOf(", "), start.lastIndexOf("; "), start.lastIndexOf(" - "));
  if (comma >= CLAUSE_MIN) return start.slice(0, comma);
  const next = [...start.matchAll(NEXT_THING)].at(-1)?.index ?? 0;
  if (next >= CLAUSE_MIN) return start.slice(0, next);
  const space = text.slice(0, NAME_MAX - 1).lastIndexOf(" ");
  const cut = space > 0 ? space : NAME_MAX - 1;
  // Never through the middle of an emoji.
  const half = /[\uD800-\uDBFF]$/.test(text.slice(0, cut)) ? cut - 1 : cut;
  return `${trimmed(text.slice(0, half).replace(LOOSE_END, "").replace(LOOSE_END, ""), " ,;:–-")}…`;
}

function finished(text: string, wasAsked: boolean): string {
  const polite = withoutPlease(text);
  const bare = trimmed(saysSomething(polite) ? polite : text, wasAsked ? " .,!?;:…–\"”»-" : " .,!;:–\"”»-");
  const short = shortened(bare);
  if (/^\S+:\/\//u.test(short)) return short;
  return short.charAt(0).toUpperCase() + short.slice(1);
}

/** The short name, or "" when there are no words to make one from. */
export function taskNameFromText(text: string): string {
  const whole = text.replaceAll(/\s+/gu, " ").trim();
  if (!whole) return "";
  const said = sentences(text).map(plain).filter((sentence) => withoutEnd(sentence));
  const isAbout = (sentence: string) => {
    const bare = withoutEnd(sentence);
    return saysSomething(bare) && ![...MANNERS, ...WHO].some((pattern) => pattern.test(bare));
  };
  const about = said.filter(isAbout);
  const picked = about.find((sentence) => !BESIDE_THE_POINT.test(withoutEnd(sentence))) ?? about[0] ?? said[0] ?? whole;
  const name = asked(picked);
  return finished(name, name !== picked);
}

/** More words than this in front of a name are no longer a greeting and "can you". */
const MANNERS_MAX = 5;

const plainWords = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/**
 * Whether a customer's text says more than the task's name does, and is worth showing under it.
 * "Hi, we have no hot water" says no more than "No hot water". A second sentence and who
 * writes always do, and so does a name somebody chose themselves.
 */
export function textSaysMore(text: string, name: string): boolean {
  if (text.trim() === name.trim()) return false;
  if (name !== taskNameFromText(text)) return true;
  const [said = "", ...others] = sentences(text).filter((sentence) => withoutEnd(plain(sentence)));
  if (others.length > 0 || [WHO_THEN, HERE_THEN].some((who) => who.test(ungreeted(said)))) return true;
  const written = plainWords(withoutPlease(text));
  const named = plainWords(name);
  const inFront = written.length - named.length;
  return inFront > MANNERS_MAX || written.slice(-named.length).join(" ") !== named.join(" ");
}

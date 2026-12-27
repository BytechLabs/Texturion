/**
 * Reading Lou's own words before a person sees them (D264).
 *
 * A fact in an answer comes from a lookup, by reference, and the server writes
 * it. What is left is the model's own wording around the facts. This file says
 * what that wording may hold, by the voice it is in:
 *
 *   - Lou's plain words, around the references. They may not hold a number, a
 *     count in words, a quotation, a link, a day or a time, or a name that was
 *     not read. They may not say that there is none of something, that
 *     something holds for all, or that something is not so: those are the
 *     server's to say, from a lookup. And with nothing looked up they may not
 *     say how things stand in the workspace.
 *   - Lou's own knowledge and working, which the person sees marked as such. It
 *     may not speak about the workspace at all.
 *   - A draft Lou wrote for the person to send, which the person sees marked as
 *     a draft. A number, a link or a name in it still has to come from a record
 *     or from the person.
 *
 * What supports a typed word is narrow on purpose. A number, a quotation, a
 * link and a day are supported only by what the person themself typed. A name
 * is supported by the person's words and by the records read. Nothing Lou said
 * earlier supports anything: the caller sends those turns, so they prove
 * nothing.
 *
 * This reads words, not meaning. A plain claim made of everyday words, such as
 * "Riley has paid" after the person asked whether Riley paid, passes here. That
 * is why the answer goes out in parts, with Lou's words marked apart from the
 * records' own: see lou-facts.ts.
 */

/** What may be typed back without having been read. */
export interface LouHeard {
  /** What the person themself typed in this conversation. */
  readonly person: readonly string[];
  /** Names the server gave: the person's own and the workspace's. */
  readonly names: readonly string[];
}

/** What was read from records in this request. */
export interface LouRead {
  /** Every piece of text read: a name, a title, the words of a text. Never a time or an id. */
  readonly texts: readonly string[];
  /** Every number read, an amount also in units as it is shown. */
  readonly numbers?: readonly number[];
  /** How many lookups were made. */
  readonly lookups: number;
}

export type LouVoice = "lou" | "own" | "draft";

const list = (words: string): ReadonlySet<string> => new Set(words.split(/\s+/).filter((word) => word.length > 0));

/** Words with a capital that are no fact about a workspace. */
const NOT_A_NAME = list(
  "loonext lou trash inbox planner settings team tasks calls customers for you send save undo confirm cancel search " +
    "i i'm i've i'll i'd ok english french français anglais sms",
);

/**
 * Words a sentence commonly opens with. A word with a capital that opens a sentence is
 * read as a name unless it is one of these, or was read or typed by the person.
 */
const OPENERS = list(
  `a an the this that these those here there it its it's i you your you're you've you'll we we're we've our they their them
   he she his her yes yep sure okay hi hello hey thanks thank sorry please welcome well so and but or also then next first
   second third last finally however though although while when where what which who whose why how if since because as at by
   for from in into of on to with within about after before during until per according based some other another more less
   least here's there's that's what's let let's can could would should will may might must shall do does did is are was were
   be been being has have had got get getting find found looking look looks seems appears shows show showing see seen note
   noted keep remember try want need needs use using open opening done due still already currently now right just one
   task customer call caller voicemail voicemails text texts message messages notes conversation conversations payment
   payments request requests quote quotes crew member members schedule total amount status reason answer question summary
   list result results details detail draft reply name names number numbers address phone time date day week month priority
   title description comment comments record records item items thing things person people something someone good great
   happy glad certainly unfortunately apparently overall altogether together specifically separately additionally otherwise
   instead meanwhile afterwards later soon once again above below listed shown given taken assuming depending regarding
   concerning counting adding checking reading searching going working waiting calling sending making taking giving telling
   asking saying writing listing sorting pending outstanding unpaid paid assigned unassigned urgent high low normal new old
   upcoming past recent latest earliest oldest newest biggest largest smallest longest shortest best worst same different
   similar related relevant important possible likely unlikely maybe perhaps probably hopefully actually basically generally
   usually typically normally often sometimes rarely their there'd who's how's could you would you shall tell ask say press
   go change add make send write check read pick choose type enter select owed overdue missed totals opened closed sent
   received delivered answered replied called texted booked scheduled confirmed cancelled canceled finished completed created
   added updated changed moved removed deleted marked set sounds feels means says said reads written wrote asked told gave
   took makes made doing goes went came comes leaves left stays remains needed wants wanted ready available missing extra
   free busy early late long short quick quickly slowly carefully simply mostly partly fully nearly almost around roughly
   exactly precisely especially mainly largely notably importantly sadly luckily thankfully clearly obviously naturally
   indeed absolutely definitely surely possibly potentially eventually previously originally initially lastly firstly
   secondly thirdly alternatively similarly likewise conversely nevertheless nonetheless moreover furthermore besides anyway
   regardless despite except unless whether whenever wherever whatever whoever whichever such much little enough too very
   quite rather pretty fairly really truly highly nice fine cool perfect excellent wonderful understood alright correct true
   false wrong unsure unclear unknown hmm oh ah wait hold stop start begin end continue proceed back forward up down out off
   over under through across between among along beside behind beyond near far inside outside theirs mine yours ours
   it'd it'll they're they've they'll we'd we'll you'd i'd she's he's s m ve ll re t
   le la les l un une des du de d ce cet cette ces voici voilà il elle ils elles on je j tu vous nous votre vos notre nos
   son sa ses leur leurs oui bien bonjour salut merci désolé désolée pardon alors et mais ou donc aussi puis ensuite enfin
   cependant pourtant quand où quel quelle quels quelles qui que quoi pourquoi comment si comme car parce depuis pour par
   avec sans dans sur sous vers chez avant après pendant selon entre voulez pouvez pourriez devez faut est sont était
   étaient sera a ont avait eu y c ça cela ceci en au aux dès tâche tâches client clients cliente appel appels messagerie
   texto textos message messages note notes conversation conversations paiement paiements demande demandes devis équipe
   membre membres total montant statut raison réponse question résumé liste résultat résultats détail détails brouillon nom
   noms numéro numéros adresse téléphone heure date jour semaine mois priorité titre description commentaire commentaires
   élément éléments personne personnes quelque quelqu chose malheureusement apparemment actuellement maintenant déjà encore
   peut-être probablement généralement souvent parfois autre autres même mêmes nouveau nouvelle prochain prochaine dernier
   dernière premier première urgent urgente normal normale toutefois néanmoins abord autrement sinon également ainsi
   lorsque puisque tandis durant malgré sauf concernant quant environ exactement vraiment très assez plutôt sûr certainement
   absolument parfait excellent accord entendu compris noté attention remarque ensemble ouvert ouverte ouverts ouvertes
   fermé envoyé reçu répondu appelé manqué prévu planifié confirmé annulé terminé créé ajouté modifié supprimé prêt prête
   disponible manquant libre occupé tôt tard bientôt certains certaines ceux celles celui celle lequel laquelle dont qu n ne
   non peux dites indiquez précisez appuyez ouvrez allez choisissez souhaitez m s t`,
);

/** How many, in words. Typed back only when the person typed the word. */
const COUNT_WORDS = list(
  `one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen
   nineteen twenty thirty forty fifty sixty seventy eighty ninety hundred hundreds thousand thousands million dozen dozens
   couple both half twice double triple single several few fewer many most multiple numerous majority handful pair lone sole
   deux trois quatre cinq sept huit neuf dix onze douze treize quatorze quinze seize vingt trente quarante cinquante soixante
   cent cents mille douzaine plusieurs quelques beaucoup plupart moitié seul seule seuls seules unique uniques nombreux
   nombreuses`,
);
/** "The one", "one of them": not a count. */
const BEFORE_ONE = list("the this that which another");

/** None, and all: the server's to say, from a lookup. Never typed, whoever typed it first. */
const ABSOLUTES = list(
  `no none nobody nothing never nowhere neither zero every everyone everybody everything all always only entire entirely
   empty blank vide vides
   aucun aucune aucuns aucunes rien jamais nul nulle zéro tous toutes chaque chacun chacune toujours seulement uniquement
   personne`,
);
/** "The person", "this person": French for a person, not for nobody. */
const BEFORE_PERSONNE = list("la une cette chaque quelle par");

/** Saying no to a request, which is Lou's own to say. Every other "not" is a claim. */
const MAY_NOT = list("can't cannot won't shouldn't wouldn't mustn't can’t won’t shouldn’t wouldn’t mustn’t");
const BEFORE_NOT = list("can will should would must may might");
const I_AM = list("i i'm i’m i've i’ve");
/** "I did not act on it" is Lou's own. "I did not find it" is a claim about the records. */
const FINDING = list("find found see seen locate located spot spotted notice noticed trouvé trouvée vu vue repéré");
const FRENCH_MAY = list("peux peut pouvez pouvons peuvent pourrai pourra pourrez devez devrait devriez faut");

/** How something stands. With nothing looked up, Lou cannot know. */
const STATE = list(
  `paid unpaid owes owed owing overdue late due done finished completed assigned unassigned cancelled canceled missed
   texted replied answered delivered waiting booked scheduled confirmed outstanding pending
   payé payée payés payées impayé impayée dû due retard terminé terminée terminés terminées fini finie ouvert ouverte
   ouverts ouvertes fermé fermée assigné assignée attribué attribuée annulé annulée manqué manquée appelé répondu envoyé
   envoyée reçu reçue attente attend attendent réservé réservée planifié planifiée confirmé confirmée`,
);
/** Telling the person what they have, with nothing looked up. */
const HOLDS = /\b(?:you have(?! to\b)|you['’]ve got|there is|there are|there['’]s|vous avez|il y a|tu as)\b/iu;

/** The workspace's records, by the words people call them. */
const RECORDS = list(
  `task tasks customer customers client clients voicemail voicemails conversation conversations payment payments invoice
   invoices quote quotes appointment appointments crew
   tâche tâches cliente clientes messagerie paiement paiements facture factures devis équipe rendez-vous`,
);
/** The workspace and its people: not for Lou's own knowledge. */
const ABOUT_US = new Set([...RECORDS, ...list("you your yours we our ours team vous votre vos nous notre nos tu ton ta tes")]);

/** A day or a time said in words. A record's time goes in by reference, and now is `[[now]]`. */
const WHEN =
  /\b(?:today|tonight|yesterday|tomorrow|just now|right now|this (?:morning|afternoon|evening|week|month|year)|last (?:night|week|month|year)|next (?:week|month|year)|ago|noon|midnight|recently|lately|earlier|aujourd['’]hui|hier|demain|ce (?:matin|soir)|cet après-midi|cette (?:semaine|nuit|année)|à l['’]instant|midi|minuit|récemment|monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|april|june|july|august|september|october|november|december|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|janvier|février|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre)\b/giu;
/** Months that are also everyday words: read as a month only with a capital, away from the start of a sentence. */
const WHEN_CAPITAL = /(?<![.!?:\n]\s*)(?<!^\s*)\b(?:May|March|Mars)\b/gu;

/** A phone number as people write one: digits with spaces, brackets and hyphens, on one line. */
const PHONE = /\+?\d[\d ()-]{6,}\d/g;
/** Any other number: digits, joined by one mark as in 2:30, 45.50, 1,200 and 2026-12-27. */
const NUMBER = /\d+(?:[.,:/-]\d+)*/g;
/** A number that is not written with the digits 0 to 9: another script's digits, a fraction, a Roman numeral sign. */
const OTHER_NUMBER = /[^\P{N}0-9]/u;
const QUOTED = /"[^"\n]{2,300}"|“[^”\n]{2,300}”|«[^»\n]{2,300}»|‘[^’\n]{2,300}’|(?<![\p{L}\p{N}])'[^'\n]{2,300}'(?![\p{L}\p{N}])/gu;
/** A web address, an email address, or anything with a scheme. */
const LINK = /[a-z][a-z0-9+.-]*:\/\/\S+|\S*@\S+|(?:[\p{L}\p{N}_-]+\.)+\p{L}{2,}(?:[/?#]\S*)?/giu;
const TOKEN = /[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*/gu;
const POSSESSIVE = /['’]s$/;
/** A word with a capital, or a run of them: `Avery`, `Morgan Hale`, `MARKER`. */
const CAPITAL = /\p{Lu}[\p{L}\p{M}'’]*(?:[ \t-]+\p{Lu}[\p{L}\p{M}'’]*)*/gu;
/** A letter of a script that has no capitals, where a name cannot be told by one. */
const NO_CAPITALS = /\p{Lo}/u;

function squeezed(text: string): string {
  return text.toLowerCase().replaceAll(/\s+/g, " ");
}

function digits(text: string): string {
  return text.replaceAll(/\D/g, "");
}

function tokens(text: string): string[] {
  return text.toLowerCase().normalize("NFC").match(TOKEN) ?? [];
}

/** Every word of a text, and each side of an apostrophe in it: `avery's` gives `avery`. */
function wordsOf(texts: readonly string[], into: Set<string>): void {
  for (const text of texts) {
    for (const token of tokens(text)) {
      into.add(token);
      for (const piece of token.split(/['’]/)) into.add(piece);
    }
  }
}

interface Support {
  /** Words read or typed by the person: what a name may be. */
  readonly words: ReadonlySet<string>;
  /** Words the person typed. */
  readonly personWords: ReadonlySet<string>;
  readonly personText: string;
  readonly personNumbers: ReadonlySet<string>;
  readonly lookups: number;
}

function support(read: LouRead, heard: LouHeard): Support {
  const words = new Set<string>();
  wordsOf(read.texts, words);
  wordsOf(heard.person, words);
  wordsOf(heard.names, words);
  const personWords = new Set<string>();
  wordsOf(heard.person, personWords);
  const personNumbers = new Set<string>();
  for (const text of [...heard.person, ...heard.names]) {
    for (const found of [...(text.match(PHONE) ?? []), ...(text.match(NUMBER) ?? [])]) personNumbers.add(digits(found));
    for (const run of text.match(/\d+/g) ?? []) personNumbers.add(run);
  }
  return { words, personWords, personText: ` ${squeezed(heard.person.join(" \n "))} `, personNumbers, lookups: read.lookups };
}

type Told = (problem: string) => void;

const NUMBER_PROBLEM =
  "Your own words hold a number, an amount, a date or a time. Those go in by reference, such as [[count L1]] or [[L1.1.due_at]]. Only a number the person typed may be typed back.";
const NAME_PROBLEM =
  "Your own words hold a name, or an uncommon word, that is in no record you read and that the person did not type. Put a reference there or leave it out. If it opens a sentence, start the sentence another way.";
const LINK_PROBLEM = "Your own words hold a link or an email address. Those go in by reference only.";

function numbers(text: string, known: Support, tell: Told): void {
  if (OTHER_NUMBER.test(text)) tell(NUMBER_PROBLEM);
  // A list's own numbering, "1." and "2." at the start of a line, is not a fact.
  const unnumbered = text.replaceAll(/(^|\n)[ \t>]*\d{1,2}[.)](?=\s)/g, "$1");
  const long = [...known.personNumbers].filter((number) => number.length >= 7);
  for (const found of [...(unnumbered.match(PHONE) ?? []), ...(unnumbered.replaceAll(PHONE, " ").match(NUMBER) ?? [])]) {
    const number = digits(found);
    // A phone number may be typed back without its country code.
    const typed = known.personNumbers.has(number) || (number.length >= 7 && long.some((one) => one.endsWith(number)));
    if (!typed) tell(NUMBER_PROBLEM);
  }
}

function links(text: string, known: Support, tell: Told): void {
  for (const found of text.match(LINK) ?? []) {
    if (!known.personText.includes(squeezed(found).replace(/[.,;:!?)]+$/, ""))) tell(LINK_PROBLEM);
  }
}

/** A word a sentence commonly opens with, also when it is two joined by an apostrophe: `that's`, `l'équipe`. */
function common(word: string): boolean {
  return OPENERS.has(word) || word.split(/['’]/).every((piece) => OPENERS.has(piece));
}

/**
 * A draft is prose of its own, and any word may open one of its sentences. Lou's plain
 * words are few, so there a word that opens a sentence is read too.
 */
function names(text: string, known: Support, tell: Told, everyOpening: boolean): void {
  for (const match of text.matchAll(CAPITAL)) {
    const opens = /(?:^|[.!?:\n]|^[-*•>]|\n[-*•>])\s*$/.test(text.slice(0, match.index));
    const run = match[0].split(/[ \t-]+/).map((word) => word.toLowerCase().normalize("NFC").replace(POSSESSIVE, ""));
    const [first = "", ...rest] = run;
    const checked = opens && (!everyOpening || common(first)) ? rest : run;
    for (const word of checked) {
      if (NOT_A_NAME.has(word)) continue;
      // A word that stands alone and has a rule of its own is told about by that rule.
      if (run.length === 1 && (ABSOLUTES.has(word) || COUNT_WORDS.has(word) || STATE.has(word))) continue;
      if (!word.split(/['’]/).every((piece) => known.words.has(piece) || known.words.has(word))) tell(NAME_PROBLEM);
    }
  }
  for (const token of tokens(text)) {
    if (NO_CAPITALS.test(token) && !known.words.has(token)) tell(NAME_PROBLEM);
  }
}

/** Is this "not" Lou declining, or speaking of itself, and not a claim about the records? */
function ownNot(all: readonly string[], at: number): boolean {
  const token = all[at] ?? "";
  if (MAY_NOT.has(token)) return true;
  const before = all.slice(Math.max(at - 3, 0), at);
  if (token === "not" && BEFORE_NOT.has(before.at(-1) ?? "")) return true;
  const after = all.slice(at + 1, at + 3);
  if (after.some((word) => FINDING.has(word))) return false;
  if (token === "pas") {
    return before.some((word) => FRENCH_MAY.has(word)) || before.some((word) => word === "je" || word.startsWith("j'") || word.startsWith("j’"));
  }
  return before.some((word) => I_AM.has(word));
}

function plainWords(text: string, known: Support, tell: Told): void {
  numbers(text, known, tell);
  links(text, known, tell);
  names(text, known, tell, true);

  const matched = [...text.normalize("NFC").matchAll(TOKEN)];
  const all = matched.map((match) => match[0].toLowerCase());
  const capital = matched.map((match) => /^\p{Lu}/u.test(match[0]));
  for (const [at, token] of all.entries()) {
    const typed = known.personWords.has(token);
    // "Sample Customer Three": a number's word inside a name that was read is the name's word.
    const inName = capital[at] === true && known.words.has(token) && (capital[at - 1] === true || capital[at + 1] === true);
    if (ABSOLUTES.has(token)) {
      if (token === "personne" && BEFORE_PERSONNE.has(all[at - 1] ?? "")) continue;
      tell(
        `Your own words say "${token}". That there is none of something, or that something holds for all of them, is not yours to say: use [[none L1]] or [[count L1]], or leave it out. What you looked for is shown to the person beside your answer, so it needs no describing.`,
      );
    } else if (COUNT_WORDS.has(token) && !typed && !inName) {
      if (token === "one" && (BEFORE_ONE.has(all[at - 1] ?? "") || all[at + 1] === "of")) continue;
      tell(`Your own words count something ("${token}"). How many there are is Loonext's to say: use [[count L1]], or leave it out.`);
    } else if ((token === "not" || token === "pas" || /n['’]t$/.test(token) || token === "cannot") && !ownNot(all, at)) {
      tell("Your own words say that something is not so. Show what the record says by reference, or use [[none L1]].");
    } else if (known.lookups === 0 && STATE.has(token)) {
      tell(`You said how something stands ("${token}") without looking anything up. Look it up first, then show it by reference.`);
    }
  }
  if (known.lookups === 0 && HOLDS.test(text)) {
    tell("You told the person what their workspace holds without looking anything up. Look it up first.");
  }

  const when = [...(text.match(WHEN) ?? []), ...(text.match(WHEN_CAPITAL) ?? [])];
  if (when.some((found) => !known.personText.includes(squeezed(found)))) {
    tell("Your own words hold a day or a time said in words, such as today, Monday or an hour ago. Show the record's time by reference, or [[now]].");
  }
  if ((text.match(QUOTED) ?? []).some((found) => !known.personText.includes(squeezed(found.slice(1, -1)).trim()))) {
    tell('Your own words hold a quotation. Anybody\'s words go in by reference. A draft you write goes on lines that start with ">".');
  }
}

/**
 * What in the model's own words may not be shown. `text` is one voice's words, with every
 * reference already taken out. Returns words for the model, written here: nothing from a
 * record, and of the model's own words only one that is in a list above.
 */
export function louWordProblems(voice: LouVoice, text: string, read: LouRead, heard: LouHeard): string[] {
  const known = support(read, heard);
  const out: string[] = [];
  const tell: Told = (problem) => {
    if (!out.includes(problem) && out.length < 6) out.push(problem);
  };
  if (voice === "lou") plainWords(text, known, tell);
  if (voice === "draft") {
    numbers(text, known, tell);
    links(text, known, tell);
    names(text, known, tell, false);
  }
  if (voice === "own") {
    links(text, known, tell);
    // A sum over what was read is the server's to make: one Lou makes itself is shown unchecked.
    const readNumbers = new Set(read.numbers);
    const typed = (text.match(NUMBER) ?? []).filter((found) => /^\d+(?:[.,]\d+)*$/.test(found));
    const fresh = typed.filter((found) => !known.personNumbers.has(digits(found)));
    if (fresh.some((found) => readNumbers.has(Number(found.replaceAll(/,(?=\d{3}(?:\D|$))/g, "").replace(",", "."))))) {
      tell(
        "Your own working holds a number that was read from the records. Arithmetic on what you read is the server's: use [[sum L1: column]], or show the values by reference and leave the adding out.",
      );
    }
    if (tokens(text).some((token) => ABOUT_US.has(token) || STATE.has(token))) {
      tell(
        "Double round brackets are for general knowledge and sums only. Anything about this workspace, its people or its records has to be looked up and shown by reference.",
      );
    }
  }
  return out;
}

/** Does Lou's wording speak of the workspace's records at all? For saying that none were looked at. */
export function louSpeaksOfRecords(text: string): boolean {
  return tokens(text).some((token) => RECORDS.has(token));
}

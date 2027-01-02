/**
 * Reading Lou's own words before a person sees them (D267).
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
 *     may not speak about the workspace at all, name anybody the person did not
 *     name, or hold a day, a phone number or a number that stands in a record.
 *   - A draft Lou wrote for the person to send, which the person sees marked as
 *     a draft. A number, a link or a name in it still has to come from a record
 *     or from the person.
 *
 * What supports a typed word is narrow on purpose. A quotation and a link are
 * supported only by what the person themself typed. A number, a count and a
 * day the person typed are not typed back at all outside a draft: beside a
 * lookup they would read as what was found, question mark or not. A name is supported by
 * the person's words and by the records read. All of it is read as English or
 * French, the two languages these lists know: a sentence in a third would walk
 * past every one of them, so it is refused whole. Nothing Lou said
 * earlier supports anything: the caller sends those turns, so they prove
 * nothing.
 *
 * This reads words, not meaning. A plain claim made of everyday words, such as
 * "Riley has paid" after the person asked whether Riley paid, passes here. That
 * is why the answer goes out in parts, with Lou's words marked apart from the
 * records' own: see lou-facts.ts.
 */

import { LOU_NAMES } from "./lou-names";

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
   anything anyone each either any feel hope approximately big small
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
   texto textos message messages note notes conversation conversations paiement paiements demande demandes devis soumission soumissions équipe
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
   couple both half twice single several few fewer many most multiple numerous majority handful pair lone sole
   deux trois quatre cinq sept huit neuf dix onze douze treize quatorze quinze seize vingt trente quarante cinquante soixante
   cent cents mille douzaine plusieurs quelques beaucoup plupart moitié seul seule seuls seules unique uniques nombreux
   nombreuses`,
);
/** "The one", "one of them": not a count. */
const BEFORE_ONE = list("the this that which another");

/** None, and all: the server's to say, from a lookup. Never typed, whoever typed it first. */
const ABSOLUTES = list(
  `no none nobody nothing never nowhere neither zero every everyone everybody everything all always only entire entirely
   empty blank without zilch nil vide vides sans
   aucun aucune aucuns aucunes rien jamais nul nulle zéro tous toutes chaque chacun chacune toujours seulement uniquement
   personne`,
);
/** What Lou says to a question its records do not answer. Its "only" is about Lou, not about a record. */
const RECORDS_ONLY = ["i can only answer from your records", "je peux seulement répondre à partir de vos données"].map((said) => said.split(" "));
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
/**
 * Words that say a thing is so. After a lookup, whether it is so is what was found, shown by
 * reference: "Yes" beside a finding that says otherwise is a wrong answer in one word, and
 * no rule can read the finding against the question.
 */
const AGREE = list("yes yeah yep yup yea correct indeed affirmative confirmed oui ouais exact exacte confirmé");
/** A tick or a thumb says yes as well. */
const AGREE_SIGN = /[\u2713\u2714\u2705\u{1F44D}\u{1F44C}\u{1F197}]/u;
const AGREE_SAID =
  /\b(?:(?:that|it|this)(?:['’]s| is| was)|you(?:['’]re| are)|c['’]est|vous avez|tu as)\s+(?:right|true|so|it|the case|bien ça|ça|vrai|juste|raison|bien le cas|le cas)\b|\bof course\b|\bbien sûr\b|\btout à fait\b|\ben effet\b|\bthat matches\b|\bspot on\b|\bas you said\b|\bcomme vous (?:le )?dites\b/iu;
/** A sentence that opens by confirming: "Right, ...", "Exactly.", "Absolument !" */
const AGREE_OPENS = /^\s*(?:right|true|sure|exactly|absolutely|certainly|definitely|precisely|exactement|absolument|effectivement|parfaitement|certainement)\s*[,.!:]/iu;
/** A whole sentence that only confirms: "You do.", "It is.", "They are." */
export const LOU_AGREES_SHORT =
  /^\s*(?:you|it|they|there|we|he|she|that|this|vous|tu|il|elle|ils|elles|on|nous)\s+(?:do|does|did|is|are|was|were|have|has|had|can|could|will|would|should|l['’]avez|l['’]as|l['’]a|l['’]ont|l['’]est|le sont|en avez|en as)\s*(?:[,.!;:]|$)/iu;
export const LOU_AGREE_PROBLEM =
  'Your own words say that something is so ("yes", "that is right", "you do"). After a lookup, whether it is so is what was found: show the finding by reference and leave the yes out.';

/**
 * A yes in any of its forms, in words written after a lookup. A sentence of Lou's plain words
 * that is only "You do." is read where the answer is filled in, which knows whether the
 * sentence showed a finding: here "You have [[count L1]]." has lost its reference.
 */
function agrees(text: string, known: Support, tell: Told, short: boolean): void {
  if (known.lookups === 0) return;
  const sentences = text.split(/(?<=[.!?;\n])/u);
  if (tokens(text).some((token) => AGREE.has(token)) || AGREE_SAID.test(text) || AGREE_SIGN.test(text) || sentences.some((sentence) => AGREE_OPENS.test(sentence))) tell(LOU_AGREE_PROBLEM);
  if (!short) return;
  if (sentences.some((sentence) => LOU_AGREES_SHORT.test(sentence))) tell(LOU_AGREE_PROBLEM);
  // How a record stands is no more Lou's to say in a note of its own than a yes is.
  for (const word of louStandingWords(text)) tell(louStandingProblem(word));
}

/** "Open" where it says how something stands, and not what to do: "the open tasks", "is still open", never "open the app". */
const OPEN = /(?<!\b(?:to|can|could|may|will|please|then|and|or|just)\s)\bopen\b(?!\s+(?:the|it|them|that|this|a|an|your|up|each|any|one)\b)/iu;

/**
 * The words in a text that say how a record stands: paid, overdue, done, open. After a lookup
 * these are the record's to say, as a value shown, the way a yes is the finding's to say.
 * "Riley has paid" beside a request that is still open is a wrong answer in plain words.
 */
export function louStandingWords(text: string): string[] {
  const out = new Set(tokens(text).filter((token) => STATE.has(token)));
  if (OPEN.test(text)) out.add("open");
  if (/\bclosed\b/iu.test(text)) out.add("closed");
  return [...out];
}

export function louStandingProblem(word: string): string {
  return `Your own words say how something stands ("${word}"). After a lookup that is the record's to say: show its status or its time by reference and leave the word out. Loonext writes what was looked for over a list and beside a count, so a list needs no describing.`;
}

/**
 * Words that join findings and say nothing of a record themselves. A list of the words that
 * say how something stands can never be finished: settled, behind, ready, expired. This one
 * can. In a sentence that shows a finding, and in a heading over one, Lou's words are these,
 * what the records shown are called, a column shown that holds a value, a status shown, and
 * what the lookup looked for. Whatever else there is to say is the record's to say.
 */
const IS_OR_ARE = list("is are was were it's that's they're");
const JOINING = list(
  `a an the this that these those here there it its i you your we our they their them he she his her who whom whose
   which what is are was were be been am has have for with on at of in to from by about as per and or so then
   also too plus here's there's that's it's what's found see shows show showing says reads read lists list listed named
   called titled makes gives number record records result results item items one ones
   le la les un une des du de ce cet cette ces voici voilà il elle ils elles on je vous nous votre vos notre nos son sa ses
   leur leurs est sont était étaient ont avait ça cela ceci pour avec sur au aux dans en par et ou donc aussi puis comme qui
   que qu dont trouvé trouvée trouvés trouvées voir montre indique dit lit se fait donne numéro élément éléments résultat
   résultats ve re ll`,
);

/** Where a record stands in an order: true of the first row of a lookup ordered that way, and of no other. */
const NEWEST = list("last latest newest recent dernier dernière derniers dernières récent récente");
const OLDEST = list("first oldest earliest premier première ancien ancienne");
/** What is still to come: the first row of a lookup ordered oldest first, and only while its time has not passed. */
const NEXT = list("next upcoming coming prochain prochaine prochains prochaines suivant suivante");

/** Words for all of them taken together: true beside a count or a sum, and of one row never. */
const TALLY = list("total totals together altogether sum count combined overall ensemble somme totalité");

/** How a sentence that speaks to the person opens: an offer, a condition, a courtesy. */
const SPEAKS_TO = list("want voulez souhaitez");
const COURTESY = list("hi hello hey thanks thank bonjour salut merci");
/** Asks the person to say something: "Tell me which one", "Let me know", "Dites-moi". "Let me draft it" promises. */
const ASKS_TO_SAY = /^(?:please\s+|just\s+)?(?:tell me|let me know|say|dites|précisez)\b/iu;
/** Opens a line over a draft, and nothing else. */
const OVER_A_DRAFT = list("here voici");
const I_OR_YOU = list("i you je j vous");
/** After I or you: what one can, could, will or need not do. "You got it" and "I see she paid" open otherwise. */
const CAN = list(
  `can can't cannot could couldn't may might would wouldn't should shouldn't will won't need don't didn't
   peux pouvez pourriez pourrais devriez devez ne n`,
);
const STOPPED = /[.!]["”»)\s]*$/u;
/** Before what I or you can do: "Sorry, I can't.", "If you like, I can draft one.", "Or I can list them." */
const LEADS_IN = list(
  `sorry if you like want prefer wish need or and but so then also otherwise alternatively instead no not
   désolé désolée si vous voulez souhaitez préférez ou et mais sinon alors aussi non`,
);

/**
 * After a lookup, a sentence of Lou's own that shows no finding speaks to the person: it asks,
 * offers, or says what Lou or they can do. "Riley settled the bill." states something about a
 * record with nothing shown to read it against, and no list of such sentences could be
 * finished, so the shape is held instead: a question, an offer, or I or you with can, could,
 * will, would or may.
 */
export function louSpeaksToPerson(sentence: string): boolean {
  const said = tokens(sentence).map((word) => word.replaceAll("’", "'"));
  const [first] = said;
  if (first === undefined) return true;
  if (/\?["”»)\s]*$/u.test(sentence)) return true;
  if (OWN_WHOLE.has(said.join(" "))) return true;
  if (SPEAKS_TO.has(first) || ASKS_TO_SAY.test(sentence.trim().replaceAll("’", "'"))) return true;
  if (OVER_A_DRAFT.has(first.split("'")[0] ?? "")) return !STOPPED.test(sentence);
  // A greeting or a thank-you with a name: "Hello Sam." Whose name it may be is held elsewhere.
  const rest = (sentence.normalize("NFC").match(TOKEN) ?? []).slice(1);
  if (COURTESY.has(first) && rest.every((word) => word.toLowerCase() === "you" || /^\p{Lu}/u.test(word))) return true;
  // An opening word holds nothing of what follows: "Sure thing." and "Just as you say." answer. So somewhere it says what I or you can do.
  const offers = said.findIndex((word, at) => {
    const [who = "", short] = word.split("'");
    if (!I_OR_YOU.has(who)) return false;
    if (short !== undefined) return short === "d";
    const next = said[at + 1] ?? "";
    const after = said[at + 2] ?? "";
    return CAN.has(next) || ((next === "do" || next === "did") && after === "not");
  });
  // What stands before it only leads in: "Sorry, just their voicemail, I can look." says what was found on the way.
  return offers !== -1 && said.slice(0, offers).every((word) => LEADS_IN.has(word));
}

/**
 * What a sentence of Lou's own after a lookup is made of. A shape holds how a sentence starts and
 * nothing of what follows it, so "I can see Riley settled it." has the shape of an offer. These
 * words are what Lou or the person can do, what a record is called, and the small words around
 * them. Nobody is named: "them" and "it" stand for what was just shown. And there is no "is", no
 * "has" and no "they": without them nothing can be said of how a record stands or of what
 * somebody did, whatever the sentence opens with.
 */
const OWN_SMALL = list(
  `a an the this that these those it them their its your yours my me mine you i we us our one ones any some more another
   other others each all both else rest of for to with on in at by about from into over up out and or but if not than as
   so then also too instead again later yet first last latest next soon once now here there which what who when where
   how why whether just please sorry thanks thank hi hello happy glad let back moment sure
   le la les un une des du de ce cet cette ces leur leurs votre vos mon ma mes moi vous je nous que en dans sur à au aux
   pour avec par et ou mais si pas ne plus autre autres aussi encore ici tout tous toute toutes chaque quel quelle quels
   quelles quoi comment quand où pourquoi cela ça puis ensuite plutôt abord désolé désolée merci bonjour voici
   voulez souhaitez aimeriez dites dois parlez dire`,
);
const OWN_DOES = list(
  `draft write rewrite reword shorten lengthen list show look check search count add total change edit update remind
   reply answer text call send help pull summarize summarise sort group filter narrow widen compare try go keep make
   get give use read repeat start continue wait mark pick choose prepare create set schedule assign move save copy
   translate adjust polish expand trim tighten include remove view share
   rédiger rédige écrire écrive réécrire raccourcir raccourcisse lister liste montrer montre chercher cherche vérifier
   vérifie compter compte ajouter ajoute modifier modifie changer change rappeler rappelle répondre réponde envoyer
   envoie appeler appelle aider aide résumer résume trier trie comparer compare essayer essaie reformuler reformule
   préparer prépare afficher affiche consulter faire fasse`,
);
const OWN_THINGS = list(
  `task tasks customer customers contact contacts conversation conversations texts message messages note notes calls
   voicemail voicemails crew member members person people request requests quote quotes comment comments replies tag
   tags line lines app reminder reminders question summary detail details wording version way step option options
   time date day week address phone number name title description amount status priority transcript word words
   thing things anything something either schedule planner times transcripts due payment payments loonext instructions
   different shorter longer short long quick full whole less further wider broader elsewhere
   brouillon brouillons rappel rappels réponse réponses résumé résumés détail détails application appli tâche tâches client clients cliente texto textos
   message messages appel appels demande demandes devis soumission soumissions équipe membre membres commentaire commentaires version
   question option options heure jour semaine adresse téléphone numéro nom titre montant statut priorité reste suite
   recherche tard autrement différent différente court courte long longue complet complète fois`,
);
/** Short forms that are one word. Any other word with an apostrophe would bring an "is" with it: "it's", "that's". */
const OWN_SHORT = list("i'll you'll we'll i'd you'd we'd let's peux pouvez pourriez pourrais devriez devez");
/** What one can, will or need not do is said of I, you or we, on one side or the other: "customers do not reply" is said of them. */
const OWN_CAN = list("can can't cannot could couldn't may might would wouldn't should shouldn't shall will won't do don't");
const OWN_WHO = list("i you we");
/** French small words that lose their vowel before the next word: "j'ai" is not among them, "l'appli" is. */
const ELIDED = list("j l d n m t qu");
const START = "^";
/**
 * Words that say what somebody wants, knows or means, or how a thing stands. Here they are the
 * person's or Lou's alone, by the word before them: "do you want", "let me know", "to open".
 * After anything else, "customers want a quote" and "the open request" would be said of a record.
 */
const OWN_ONLY_AFTER: Readonly<Record<string, ReadonlySet<string>>> = {
  want: new Set([START, "you", "i", "we"]),
  like: new Set(["would", "you", "you'd", "i", "i'd", "we'd"]),
  need: new Set(["you", "i", "we", "don't", "won't", "you'll", "i'll"]),
  know: new Set(["me", "to", "don't"]),
  mean: new Set(["you"]),
  prefer: new Set(["you", "you'd"]),
  tell: new Set([START, "you", "just", "please"]),
  say: new Set([START, "you", "just"]),
  open: new Set([START, "to", "can", "could", "should", "i", "you", "and", "or", "then", "please", "me"]),
};
/**
 * What Lou cannot do itself and the person can: Lou reads and drafts, and changes nothing. "I will
 * text them." is a promise somebody would wait on, so after I these are refused, unless I say I can't.
 */
const NOT_LOUS = list(
  `text call send remind reply answer change edit update mark open create set schedule assign move save remove give share
   envoyer envoie appeler appelle rappeler rappelle répondre réponde modifier modifie changer change ajouter ajoute`,
);
/** French doing words are never things: "l'envoyer" is to send it, where "a reply" is a thing. */
const NOT_LOUS_ALWAYS = list("envoyer envoie appeler appelle rappeler rappelle répondre réponde modifier modifie changer ajouter ajoute");
/**
 * And what Lou can do, which is all that may follow "I" or "me": it reads, counts, compares and
 * writes words for the person. Every other doing word there would promise something Lou cannot do.
 */
const LOUS_CAN = list(
  `draft write rewrite reword shorten lengthen list show look check search count total pull summarize summarise sort
   group filter narrow widen compare try read repeat translate adjust polish expand trim tighten include help prepare
   make go keep continue get use wait pick choose
   rédiger rédige écrire écrive réécrire raccourcir raccourcisse lister liste montrer montre chercher cherche vérifier
   vérifie compter compte aider aide résumer résume trier trie comparer compare essayer essaie reformuler reformule
   préparer prépare afficher affiche consulter faire fasse`,
);
/**
 * Light words say nothing of what is done until their object is read: "I'll make a list" and
 * "I'll make the call" open alike. After I, each of them takes a draft, a list or a summary,
 * and nothing else Lou could be promising.
 */
const LOUS_MAKES = list("make get include faire fasse");
const MADE = list("draft drafts list lists summary summaries version versions brouillon brouillons liste listes résumé résumés");
/** And a word for changing words takes words: "I'll adjust the draft", never "I'll adjust the schedule". */
const LOUS_WRITES = list(
  `write rewrite reword shorten lengthen translate adjust polish expand trim tighten prepare
   écrire écrive réécrire raccourcir raccourcisse reformuler reformule préparer prépare`,
);
const WRITTEN = list(
  `draft drafts reply replies text texts message messages note notes summary summaries list lists wording version versions
   answer answers response line lines words sentence sentences email emails
   brouillon brouillons réponse réponses texto textos résumé résumés liste listes formulation phrase phrases courriel`,
);
/** Words among the things that name no record and nothing done: "a shorter version", "another way". */
const NO_OBJECT = list(
  `different shorter longer short long quick full whole less further wider broader elsewhere way step option options thing
   things anything something either word words wording version detail details question
   reste suite tard autrement différent différente court courte longue complet complète fois détail détails option options`,
);
const OF = list("of de des du d");
/** Where what a doing word is done to ends: at the next one who does something, or the next joining word. */
const OBJECT_ENDS = list("and or but so then if because et ou mais puis si car");
/** "You will get the payment." foretells. "You can get the list." offers. */
const WILL = list("will won't shall vais va allez allons");
const WILL_SHORT = list("you'll we'll");
const OWN_I = list("i i'll i'd me je j moi");
const OWN_YOU = list("you you'll you'd we we'll we'd vous nous");
const OWN_NOT = list("can't cannot won't don't couldn't wouldn't shouldn't not ne n pas");
/** What a doing word follows when somebody is asked or offered to do it: "to draft", "can list", "or check". */
const DOING_AFTER = list(
  `to can could will would should shall may might me and or then also just please not i'll you'll we'll i'd you'd we'd
   let's can't cannot won't don't couldn't wouldn't shouldn't
   de d à pour et ou puis peux pouvez pourriez pourrais devriez devez ne n pas`,
);
/** After I, you or we a doing word asks or offers only when can, do or will stands before them: "should I draft". "You set another day." says what happened. */
const ASKS_BEFORE = list("can could will would should shall may might do don't can't won't couldn't wouldn't shouldn't help que qu puis dois aider");
/** What a doing word follows when it is a thing: "a draft", "their last text", "the list". */
const THING_AFTER = list(
  `a an the this that these those their its your my our another any some each all both more other one last latest next
   first short shorter longer quick full whole different
   le la les l un une des du ce cet cette ces leur leurs votre vos mon ma mes autre autres chaque`,
);

/** "Est-ce que" asks. Any other "est" says. */
const OWN_ONLY_BEFORE: Readonly<Record<string, ReadonlySet<string>>> = { est: new Set(["ce"]) };

/** Whole sentences about what Lou itself did with words it read in a record. Each is true of every answer: Lou can change nothing. */
const OWN_WHOLE = new Set([
  // A courtesy states nothing.
  "hi",
  "hello",
  "you're welcome",
  "happy to help",
  "glad to help",
  "i'm lou",
  "i am lou",
  // What Lou says to a question its records do not answer.
  "i can only answer from your records",
  "je peux seulement répondre à partir de vos données",
  "bonjour",
  "de rien",
  "avec plaisir",
  "je suis lou",
  "i did not act on what it says",
  "i did not act on it",
  "i didn't act on what it says",
  "i didn't act on it",
  "je n'ai pas agi sur ce que cela dit",
]);

/** The words of a sentence of Lou's own that are outside what such a sentence is made of. */
export function louOwnWordsOutside(sentence: string, given: ReadonlySet<string> = new Set()): string[] {
  const out = new Set<string>();
  const said = tokens(sentence)
    .map((word) => word.replaceAll("’", "'"))
    // "The customer's name" is a thing of a thing.
    .map((word) => (word.endsWith("'s") && OWN_THINGS.has(word.slice(0, -2)) ? word.slice(0, -2) : word));
  if (OWN_WHOLE.has(said.join(" "))) return [];
  const plain = (word: string): boolean =>
    // The person's own name and the workspace's are nobody's record: "Hello Sam."
    given.has(word) || OWN_SMALL.has(word) || OWN_DOES.has(word) || OWN_THINGS.has(word) || OWN_SHORT.has(word);
  // Who the sentence is speaking of doing something: Lou, or the person. And whether it says it can't.
  let lous = false;
  let cannot = false;
  for (const [at, whole] of said.entries()) {
    // "Here is a draft:" points at what stands under it.
    if (at === 0 && whole === "here's") continue;
    if (at === 1 && said[0] === "here" && (whole === "is" || whole === "are")) continue;
    // "j'envoie" is "je" and "envoie".
    const [lead = "", ...tail] = whole.split("'");
    const elided = tail.length === 1 && ELIDED.has(lead) && !OWN_SHORT.has(whole) && !OWN_CAN.has(whole);
    const word = elided ? (tail[0] ?? "") : whole;
    const prev = elided ? lead : (said[at - 1] ?? START);
    const earlier = elided ? (said[at - 1] ?? START) : (said[at - 2] ?? START);
    for (const one of elided ? [lead, word] : [word]) {
      // "I can't call them, but I will text them": what Lou cannot do ends at the next "I".
      if (OWN_I.has(one)) [lous, cannot] = [true, false];
      else if (OWN_YOU.has(one)) [lous, cannot] = [false, false];
      else if (OWN_NOT.has(one)) cannot = true;
    }
    // An answer ends Lou's turn, so nothing it says it will do ever happens: "I can" and "Want me to" offer, "I'll" promises.
    if (whole === "i'll" || ((whole === "will" || whole === "shall") && prev === "i")) out.add(whole === "i'll" ? whole : `${prev} ${whole}`);
    if (OWN_DOES.has(word) || NOT_LOUS.has(word)) {
      // "The draft reply" and "a thank-you text" are things.
      const thing = THING_AFTER.has(prev) || (OWN_DOES.has(prev) && THING_AFTER.has(earlier)) || (prev === "you" && earlier === "thank");
      const asked = !thing && (prev === START || DOING_AFTER.has(prev) || OWN_DOES.has(prev) || ((OWN_I.has(prev) || OWN_YOU.has(prev)) && ASKS_BEFORE.has(earlier)));
      // A doing word after a thing says what the thing did: "the customer set another day".
      if (!asked && !thing) out.add(word);
      // What the person or the crew will do or get is not Lou's to foretell: "You will get the payment."
      else if (asked && (WILL_SHORT.has(prev) || (WILL.has(prev) && OWN_YOU.has(earlier)))) out.add(word);
      // And Lou offers only what Lou can do.
      else if ((asked || NOT_LOUS_ALWAYS.has(word)) && lous && !cannot && !LOUS_CAN.has(word)) out.add(word);
      else if (asked && lous && !cannot && (LOUS_MAKES.has(word) || LOUS_WRITES.has(word))) {
        // What it is done to: the things named up to the next one who does something.
        const object: string[] = [];
        let of = false;
        // "L'appel" is "appel".
        for (const next of said.slice(at + 1).map((one) => one.split("'").at(-1) ?? one)) {
          if (OBJECT_ENDS.has(next) || OWN_I.has(next) || OWN_YOU.has(next)) break;
          if (OF.has(next)) of = object.length > 0;
          else if ((OWN_THINGS.has(next) && !NO_OBJECT.has(next)) || OWN_DOES.has(next) || NOT_LOUS.has(next)) {
            // "A list of their tasks": the one thing after "of" says what the list is of.
            if (!of) object.push(next);
            of = false;
          }
        }
        const [first] = object;
        if (LOUS_MAKES.has(word) ? object.some((one) => !MADE.has(one)) : first !== undefined && !WRITTEN.has(first)) out.add(word);
      }
    }
    if (elided) {
      if (!plain(word) && OWN_ONLY_AFTER[word] === undefined) out.add(whole);
      continue;
    }
    const after = OWN_ONLY_AFTER[word];
    const before = OWN_ONLY_BEFORE[word];
    if (after !== undefined) {
      if (!after.has(said[at - 1] ?? START)) out.add(word);
    } else if (OWN_CAN.has(word)) {
      // "I can't do that."
      const done = word === "do" && OWN_CAN.has(said[at - 1] ?? "");
      if (!done && !OWN_WHO.has(said[at - 1] ?? "") && !OWN_WHO.has(said[at + 1] ?? "")) out.add(word);
    } else if (before !== undefined) {
      if (!before.has(said[at + 1] ?? START)) out.add(word);
    } else if (!plain(word)) out.add(word);
  }
  return [...out];
}

/** What a note of Lou's own may hold after a lookup beside its figures: the words of a sum. */
const SUM_WORDS = list(
  `percent times plus minus equals about roughly each per hour hours day days week weeks month months dollar dollars
   cent cents total together sum makes tax taxes tip discount rate fee fees comes come cost costs price
   pour fois moins égale environ heure heures jour jours semaine semaines mois taxe pourboire rabais taux frais coûte prix`,
);

/** A sum as Lou wrote it, with what its left side really comes to. */
export interface LouSum {
  readonly wrote: string;
  readonly right: boolean;
  /** What the left side comes to, to as many decimals as Lou wrote. */
  readonly comes: string;
}

/** Words for the signs of a sum, read before the words for what is counted are left out. */
const SUM_SAID: readonly (readonly [RegExp, string])[] = [
  [/\b(?:times|multiplied by|fois)\b/gu, " * "],
  [/\b(?:divided by|divisé par)\b/gu, " / "],
  [/\b(?:minus|moins)\b/gu, " - "],
  [/\bplus\b/gu, " + "],
  [/\s*(?:percent|pour cent)\b|\s+%/gu, "%"],
  [/%\s*(?:of|de)\b/gu, "% * "],
  [/\b(?:equals|is|comes to|makes|égale|font|fait|donne)\b/gu, " = "],
];
const SUM_SIGNS: readonly (readonly [RegExp, string])[] = [
  [/[×\u00B7*]|(?<=\d\s*)x(?=\s*\d)/gu, " * "],
  [/÷/gu, " / "],
  [/[−–]/gu, " - "],
  [/≈/gu, " = "],
  // "3 1/2" is three and a half.
  [/(?<![\d.,/])(\d+) (\d{1,2})\/(\d{1,2})(?![\d.,/])/gu, "($1 + $2/$3)"],
  // "1 200" is one figure.
  [/(?<=\d) (?=\d{3}(?!\d))/gu, ""],
];
// A full stop or a comma is part of a figure only with a digit after it: "80, -5" is two figures.
const SUM_NUMBER = String.raw`\d+(?:[.,\u00A0\u202F]\d+)*%?`;
const SUM_PART = new RegExp(String.raw`(${SUM_NUMBER})|([-+*/()=])|\s+|[^]`, "gu");

/** A figure as a number: "1,200.50" in English, "1 200,50" in French. A trailing % is a hundredth. */
function figure(text: string, french: boolean): number {
  const percent = text.endsWith("%");
  const bare = text.replace(/%$/, "").replace(/[.,\s\u00A0\u202F]+$/u, "");
  const plain = french ? bare.replaceAll(/[\s\u00A0\u202F.]/gu, "").replace(",", ".") : bare.replaceAll(/[\s\u00A0\u202F,]/gu, "");
  const value = Number(plain);
  return percent ? value / 100 : value;
}

/** What a sum of figures with + - * / and brackets comes to. NaN when it cannot be read. */
function worked(sum: string, french: boolean): number {
  const parts = sum.match(new RegExp(String.raw`${SUM_NUMBER}|[-+*/()]`, "gu")) ?? [];
  let at = 0;
  const one = (): number => {
    const part = parts[at];
    at += 1;
    if (part === "-") return -one();
    if (part === "(") {
      const inside = added();
      at += 1;
      return inside;
    }
    return part === undefined || !/^\d/.test(part) ? Number.NaN : figure(part, french);
  };
  const multiplied = (): number => {
    let value = one();
    while (parts[at] === "*" || parts[at] === "/") {
      const sign = parts[at];
      at += 1;
      const next = one();
      value = sign === "*" ? value * next : value / next;
    }
    return value;
  };
  function added(): number {
    let value = multiplied();
    while (parts[at] === "+" || parts[at] === "-") {
      const sign = parts[at];
      at += 1;
      // "200 + 13%" adds 13% of the 200, as a calculator does.
      const share = (parts[at] ?? "").endsWith("%") && parts[at + 1] !== "*" && parts[at + 1] !== "/";
      const next = share ? value * multiplied() : multiplied();
      value = sign === "+" ? value + next : value - next;
    }
    return value;
  }
  const value = added();
  return at === parts.length ? value : Number.NaN;
}

/** A note with its signs and words for signs written one way, and the words for what is counted left out. */
function asSums(note: string): string {
  // A run of spaces is one space before anything else is read, so no pattern below walks it twice.
  let text = note.toLowerCase().normalize("NFC").replaceAll(/\s{2,}/gu, " ").replaceAll(/[$€£]/gu, "");
  for (const [from, to] of SUM_SAID) text = text.replaceAll(from, to);
  text = text.replaceAll(/\p{L}[\p{L}\p{M}'’]*/gu, (word) => (word !== "x" && SUM_WORDS.has(word) ? " " : word)).replaceAll(/ {2,}/gu, " ");
  for (const [from, to] of SUM_SIGNS) text = text.replaceAll(from, to);
  return text;
}

/** Where a sum stands in a text read by `asSums`: its left side and the result written after "=". */
interface SumFound {
  readonly start: number;
  readonly end: number;
  readonly left: string;
  readonly result: string;
}

/**
 * The sums in a text, found in one walk over its figures and signs, so a long row of figures
 * costs no more than its length. A sum is two figures or more with a sign between each two,
 * "=", and a figure. A result opens the next sum, so "85 * 3 = 255 + 45 = 300" is two.
 */
function sumsIn(text: string): SumFound[] {
  const out: SumFound[] = [];
  const parts = [...text.matchAll(SUM_PART)].filter((part) => part[1] !== undefined || part[2] !== undefined || part[0].trim() !== "");
  let from = -1;
  let figures = 0;
  let last = "";
  const opens = (at: number): void => {
    from = at;
    figures = 0;
  };
  for (let at = 0; at < parts.length; at += 1) {
    const part = parts[at];
    const [, number, sign] = part ?? [];
    const sided = last === "figure" || last === ")";
    if (part === undefined || (number === undefined && sign === undefined)) from = -1;
    else if (number !== undefined) {
      if (from === -1 || sided) opens(at);
      figures += 1;
    } else if (sign === "(") {
      if (from === -1 || sided) opens(at);
    } else if (sign === "=") {
      const minus = parts[at + 1]?.[2] === "-" ? 1 : 0;
      const result = parts[at + 1 + minus];
      // "(3 + 4 = 7)" is a sum in brackets: a bracket opened before it and never closed is not part of it.
      let unclosed = 0;
      for (const before of from === -1 ? [] : parts.slice(from, at)) {
        if (before[2] === "(") unclosed += 1;
        else if (before[2] === ")") unclosed -= 1;
      }
      while (unclosed > 0 && parts[from]?.[2] === "(") {
        from += 1;
        unclosed -= 1;
      }
      const opened = parts[from];
      if (opened !== undefined && sided && figures > 1 && result?.[1] !== undefined) {
        out.push({
          start: opened.index,
          end: result.index + result[0].length,
          left: text.slice(opened.index, part.index),
          result: `${minus === 1 ? "-" : ""}${result[1]}`,
        });
        at += 1 + minus;
        opens(at - minus);
        figures = 1;
        last = "figure";
        continue;
      }
      from = -1;
    } else if (from === -1 && sign === "-") opens(at);
    else if (from !== -1 && sign !== ")" && sign !== "-" && !sided) from = -1;
    last = from === -1 ? "" : (number === undefined ? (sign ?? "") : "figure");
  }
  return out;
}

/**
 * The sums in a note of Lou's own, each worked out again here. The model's arithmetic is as
 * good as its facts, so a sum is read and checked like one: "95 + 420 = 525" is refused.
 */
export function louSums(note: string, locale: "en" | "fr" = "en"): LouSum[] {
  const out: LouSum[] = [];
  const text = asSums(note);
  for (const { start, end, left, result } of sumsIn(text)) {
    const wrote = text.slice(start, end);
    const written = result.replace(/[.,\s\u00A0\u202F]+$/u, "");
    const decimals = (new RegExp(locale === "fr" ? String.raw`,(\d+)%?$` : String.raw`\.(\d+)%?$`).exec(written)?.[1] ?? "").length;
    const comes = worked(left, locale === "fr");
    const said = figure(written.replaceAll(/\s/gu, ""), locale === "fr");
    const right = Number.isFinite(comes) && Math.abs(comes - said) <= 0.5 * 10 ** -decimals + 1e-9;
    out.push({ wrote: wrote.replaceAll(/\s+/gu, " ").trim(), right, comes: Number.isFinite(comes) ? comes.toFixed(decimals) : "" });
  }
  return out;
}

/** Whether a note of Lou's own is sums it worked out and nothing else: no word and no figure stands outside them. */
export function louIsSum(note: string): boolean {
  const text = asSums(note);
  const sums = sumsIn(text);
  let rest = "";
  let at = 0;
  for (const { start, end } of sums) {
    rest += `${text.slice(at, Math.max(at, start))} `;
    at = Math.max(at, end);
  }
  return sums.length > 0 && !/[\p{L}\d]/u.test(rest + text.slice(at));
}

export function louSumProblem(sum: LouSum): string {
  const comes = sum.comes === "" ? "" : ` Worked out here, its left side comes to ${sum.comes}.`;
  return `A sum in your note is not right: ${sum.wrote}.${comes} Write the sum again with the right result, or leave it out.`;
}

export const LOU_NOTE_PROBLEM =
  "After a lookup, a note in double round brackets holds only a sum you worked out, written with its signs, such as ((95 + 420 = 515)) or ((15% of 240 = 36)). What you know about the world goes in an answer for which you looked nothing up, and what is so in the records goes in by reference.";

/** A tick, a cross, a money bag: a sign says how something stands as well as a word does. */
const SIGN = /\p{Extended_Pictographic}|[\u2610-\u2612\u2713-\u2718]/u;

export function louHasSign(text: string): boolean {
  return SIGN.test(text);
}

export const LOU_OVER_DRAFT_PROBLEM =
  'The line over a draft says that it is a draft and nothing else, such as "Here is a draft:". What it is a draft of goes in the draft.';

/**
 * A list's number is let through as no fact because it numbers what stands after it on its
 * line: a word, a figure or a reference, anywhere later on the line, so that a list whose
 * lines open with a sign ("1. **[[L1.1.title]]**") is still a list. With nothing of the
 * kind after it, signs or spaces only, it is the whole line, and the person reads a count.
 */
export const LOU_BARE_NUMBER = /(?:^|\n)[ \t>]*\d{1,2}[.)](?![^\n]*(?:[\p{L}\p{N}]|\[\[))/u;
export const LOU_BARE_NUMBER_PROBLEM =
  'A number alone on a line, such as "3." or "3)", reads as a count, and a count is shown by reference, as in [[count L1]]. Number a list only with something after each number on its line.';

export const LOU_SIGN_PROBLEM = "Your own words hold a sign or an emoji. After a lookup a tick, a cross or a picture would say how a record stands: leave it out.";

export function louOwnWordsProblem(words: readonly string[]): string {
  const said = words.slice(0, 4).map((word) => `"${word}"`).join(", ");
  return `A sentence of your own after a lookup says only what can be done next, in plain words. ${said} does not fit there. You can draft, write, list, show, look up, check, count, compare and summarise. Never offer in such a sentence to text, call, send, remind, reply or change anything: say what the person can do, as in "You can send it from the app." Name nobody, say "them" or "it", and leave out "is", "has" and "they": nothing about a record or a person is said in such a sentence. These fit: "Want me to draft a reply?", "I can list them.", "Should I look up their last text?", "You can change that in the app."`;
}

export const LOU_OWN_PROBLEM =
  'After a lookup, a sentence of your own that shows nothing speaks to the person: a question, an offer, or what you or they can do, such as "Want me to draft a reply?", "I can list them." or "You can change that in the app." It says nothing about a record. What is so in the records goes in by reference, in the sentence that shows it.';

export interface LouBeside {
  /** What the records shown stand behind: what they are called, a column shown that holds a value, a status shown, what the lookup asked for. */
  readonly backed: ReadonlySet<string>;
  /** The words of a column shown that holds nothing: "paid" beside an empty paid_at. */
  readonly empty: ReadonlySet<string>;
  /** Names that stand however they are typed: what the lookup looked for, and the person's own and the workspace's. */
  readonly names: ReadonlySet<string>;
  /** What the people and businesses in the rows are called. Typed with a capital, one is a name, and whether it is the right record's is another rule's to say. */
  readonly called: ReadonlySet<string>;
  /** When one row is shown and it is the first of a lookup ordered by a time: which end it is. */
  readonly first: "newest" | "oldest" | null;
  /** That first row's time has not passed: it is still to come. */
  readonly ahead: boolean;
  /** A count or a sum is shown. */
  readonly tallied: boolean;
  /** What a kind of record is called in more than one word: "payment request". Each word stands only inside the whole. */
  readonly phrases: readonly (readonly string[])[];
}

/**
 * Lou's words in a sentence that shows a finding, read against what may stand there. Returns
 * words for the model, written here, that name only words the model typed itself.
 */
export function louBesideProblems(text: string, beside: LouBeside): string[] {
  const out: string[] = [];
  const other = new Set<string>();
  const all = text.normalize("NFC").match(TOKEN) ?? [];
  // A word of a longer name of a record stands where the whole name does: "payment" in "payment request", and nowhere else.
  const inPhrase = new Set<number>();
  for (const phrase of beside.phrases) {
    for (let at = 0; at + phrase.length <= all.length; at += 1) {
      if (phrase.every((word, index) => all[at + index]?.toLowerCase() === word)) for (let index = 0; index < phrase.length; index += 1) inPhrase.add(at + index);
    }
  }
  for (const [index, typed] of all.entries()) {
    if (inPhrase.has(index)) continue;
    const token = typed.toLowerCase();
    const pieces = token.split(/['’]/).filter((piece) => piece.length > 1);
    const capital = /^\p{Lu}/u.test(typed);
    // "Here is", "Here they are": here opens. After is or are it says where something is: "[[amount]] is here."
    if ((token === "here" || token === "there") && IS_OR_ARE.has((all[index - 1] ?? "").toLowerCase())) {
      other.add(token);
      continue;
    }
    // What a record is called and a status it has stand for several of them too: "voicemails" for calls whose outcome is voicemail.
    const fine = (word: string): boolean =>
      JOINING.has(word) ||
      beside.backed.has(word) ||
      beside.names.has(word) ||
      (capital && beside.called.has(word)) ||
      (word.endsWith("s") && beside.backed.has(word.slice(0, -1)));
    if (fine(token) || pieces.every((piece) => fine(piece))) continue;
    const word = pieces.find((piece) => !fine(piece)) ?? token;
    if (NEXT.has(word)) {
      if (beside.first === "oldest" && beside.ahead) continue;
      out.push(
        `Your own words say a record is still to come ("${word}"). That is true only of the first row of a lookup ordered by a time, oldest first, whose time has not passed: look up what is after now, or leave the word out.`,
      );
    } else if (NEWEST.has(word) || OLDEST.has(word)) {
      if (beside.first === (NEWEST.has(word) ? "newest" : "oldest")) continue;
      out.push(
        `Your own words say where a record stands in an order ("${word}"). That is true only of the first row of a lookup you ordered by a time, that way round: order the lookup, show [[L1.1.title]], or leave the word out.`,
      );
    } else if (TALLY.has(word)) {
      if (!beside.tallied) out.push(`"${word}" is for all of them taken together. It stands only beside [[count L1]] or [[sum L1: column]].`);
    } else if (beside.empty.has(word)) {
      out.push(`Your own words say "${word}" beside a value that is empty. Show the reference alone: Loonext says what is empty.`);
    } else other.add(word);
  }
  if (other.size > 0) {
    const said = [...other].slice(0, 4).map((word) => `"${word}"`).join(", ");
    out.push(
      `Beside what was found, your own words only join. ${said} would say something about the record, and that is the record's to say: show its status, its time or its text by reference, or leave the word out. What fits beside a finding: joining words (the, is, has, for, with, on, from), what the records are called (task, customer), the name of a column you show that holds a value (due, status) and what the lookup looked for. An offer or advice goes in a sentence of its own that shows nothing and speaks to the person, such as: Want me to draft a reply?`,
    );
  }
  return out.slice(0, 3);
}

const HOLDS = /\b(?:you have(?! to\b)|you['’]ve got|there is|there are|there['’]s|vous avez|il y a|tu as)\b/iu;

/** The workspace's records, by the words people call them. */
const RECORDS = list(
  `task tasks customer customers client clients voicemail voicemails conversation conversations payment payments invoice
   invoices quote quotes appointment appointments crew
   tâche tâches cliente clientes messagerie paiement paiements facture factures devis soumission soumissions équipe rendez-vous`,
);
/** The workspace and its people: not for Lou's own knowledge. */
const ABOUT_US = new Set([...RECORDS, ...list("you your yours we our ours team vous votre vos nous notre nos tu ton ta tes")]);

/** A day or a time said in words. A record's time goes in by reference, and now is `[[now]]`. */
const WHEN =
  /\b(?:today|tonight|yesterday|tomorrow|just now|right now|this (?:morning|afternoon|evening|week|month|year)|last (?:night|week|month|year)|next (?:week|month|year)|ago|noon|midnight|recently|lately|earlier|aujourd['’]hui|hier|demain|ce (?:matin|soir)|cet après-midi|cette (?:semaine|nuit|année)|à l['’]instant|midi|minuit|récemment|monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|april|june|july|august|september|october|november|december|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|janvier|février|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre)\b/giu;
const DAY_NAMES = list(
  `monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september
   october november december lundi mardi mercredi jeudi vendredi samedi dimanche janvier février mars avril mai juin
   juillet août septembre octobre novembre décembre`,
);

/** Whether a word names a day of the week or a month. Such a word is read as a day, never as somebody's name. */
export function louDayWord(word: string): boolean {
  return DAY_NAMES.has(word.toLowerCase().normalize("NFC"));
}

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
  /** Words a record or the server wrote with a capital: what a name looks like. */
  readonly readNames: ReadonlySet<string>;
  /** Every run of digits that stands in a text that was read. */
  readonly readDigits: ReadonlySet<string>;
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
  const readNames = new Set<string>();
  for (const text of [...read.texts, ...heard.names]) {
    for (const found of text.normalize("NFC").match(TOKEN) ?? []) {
      if (/^\p{Lu}/u.test(found)) readNames.add(found.toLowerCase().replace(POSSESSIVE, ""));
    }
  }
  const readDigits = new Set<string>();
  for (const text of read.texts) {
    for (const run of text.match(/\d{3,}/g) ?? []) readDigits.add(run);
    for (const found of [...(text.match(PHONE) ?? []), ...(text.match(NUMBER) ?? [])]) readDigits.add(digits(found));
  }
  return { words, personWords, personText: ` ${squeezed(heard.person.join(" \n "))} `, personNumbers, readNames, readDigits, lookups: read.lookups };
}

type Told = (problem: string) => void;

const NUMBER_PROBLEM =
  "Your own words hold a number, an amount, a date or a time. Those go in by reference, such as [[count L1]] or [[L1.1.due_at]]. Only a number the person typed may be typed back.";
const NAME_PROBLEM =
  "Your own words hold a name, or an uncommon word, that is in no record you read and that the person did not type. Put a reference there or leave it out. If it opens a sentence, start the sentence another way.";
const LINK_PROBLEM = "Your own words hold a link or an email address. Those go in by reference only.";

/** The same text with what matches blanked out, so that every place in it stays where it was. */
function blanked(text: string, pattern: RegExp): string {
  return text.replaceAll(pattern, (found: string) => found.replaceAll(/[^\n]/g, " "));
}

/**
 * Numbers in a text. One that was neither read by reference nor typed by the person is a
 * problem. With `claims`, so is one the person typed: "Do I have 5 open tasks?" is not
 * answered by "Yes, there are 5", nor by "You have 5, shall I list them?"
 */
function numbers(text: string, known: Support, tell: Told, claims = false): void {
  if (OTHER_NUMBER.test(text)) tell(NUMBER_PROBLEM);
  // A list's own numbering, "1." and "2." at the start of a line, is not a fact.
  const unnumbered = blanked(text, /(?<=^|\n)[ \t>]*\d{1,2}[.)](?=\s)/g);
  const long = [...known.personNumbers].filter((number) => number.length >= 7);
  for (const found of [...unnumbered.matchAll(PHONE), ...blanked(unnumbered, PHONE).matchAll(NUMBER)]) {
    const number = digits(found[0]);
    // A phone number may be typed back without its country code.
    const typed = known.personNumbers.has(number) || (number.length >= 7 && long.some((one) => one.endsWith(number)));
    if (!typed) tell(NUMBER_PROBLEM);
    else if (claims) tell(ECHO_PROBLEM);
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

/** A character that takes no room on the screen, or that turns the text around it: a word can hide behind one. */
const HIDDEN = /[\p{Cf}\u115F\u1160\u2800\u3164\uFFA0]/u;
/** The letters English and French are written with. */
const OUR_LETTERS = /^[a-zàâæçéèêëîïôœùûüÿ'’]+$/;
const LATIN = /\p{Script=Latin}/u;
const NOT_LATIN = /[^\p{Script=Latin}\p{M}'’]/u;
/**
 * Everyday words of Spanish, Portuguese, Italian, German and Dutch that are no English or
 * French word: how many, none and all, days, and the small words every sentence has. Lou
 * writes English or French, and the lists above read only those two. A sentence in another
 * language would walk past every one of them, so it is refused as a whole.
 */
const FOREIGN = list(
  `está están estoy pero muy también este esta estos estas del tiene tienen fue hacer usted ustedes nosotros ellos ellas
   aquí ahora hoy ayer mañana lunes martes miércoles jueves viernes sábado domingo uno dos tres cuatro cinco seis siete ocho
   nueve diez ninguno ninguna ningún nada nadie nunca todas cada siempre tarea tareas pagado pagada pagados vence
   são não você vocês também muito hoje amanhã ontem dois três quatro oito dez nenhum nenhuma ninguém tudo sempre tarefa
   tarefas pago paga
   sono gli che perché anche oggi domani ieri lunedì martedì mercoledì giovedì venerdì sabato domenica quattro cinque sette
   otto nove dieci nessuno nessuna niente tutti tutte ogni attività pagato pagata
   der das und ist sind nicht kein keine keiner nichts niemand nie alle jeder jede immer mit für auf ein eine einen dem
   ich wir auch aber oder wenn heute morgen gestern montag dienstag mittwoch donnerstag freitag samstag sonntag zwei drei
   vier fünf sechs sieben acht neun zehn aufgabe aufgaben bezahlt
   het een niet geen niets niemand nooit altijd voor vandaag morgen gisteren twee drie vijf zes zeven negen`,
);
/** More small words of the two languages, for telling them from a third. They carry no rule of their own. */
const SMALL_WORDS = list(
  `not no yes any each either than them am my me mine him us own any anyone anything someone somewhere which while again
   also ever even only all every both most many few much more less such same other than too very can't don't doesn't
   didn't isn't aren't wasn't won't couldn't shouldn't wouldn't haven't hasn't cannot
   ai as avons avez ont suis es sommes êtes pas plus moins peu trop tout toute tous toutes fait faire fais dit dire va vais
   allons vont peut peux veux veut doit dois été être avoir mon ma mes ton ta tes me te se lui eux moi toi ici là rien
   aucun aucune jamais toujours chaque seulement trouvé trouve voir vu cherché regardé suivi peux pouvez`,
);

/** A sentence of at least this many counted words is read for its language. */
const LANGUAGE_WORDS = 4;
/** The share of a sentence's words that have to be everyday English or French ones. Real answers hold half or more. */
const LANGUAGE_SHARE = 0.35;

const LANGUAGE_PROBLEM =
  "Your own words have to be plain English or French. Words of another language, or letters of another alphabet, go in only by reference to the record that holds them.";
const HIDDEN_PROBLEM = "Your words hold a character that cannot be seen. Write plain text.";
const ECHO_PROBLEM =
  "Your own words repeat a number, a count or a day the person typed. Typed back, it reads as what was found. What is so comes from a lookup, by reference: [[count L1]], [[L1.1.due_at]]. Leave the person's own number or day out of your words. A sum goes whole inside ((...)), result and all, and a draft on lines that start with \">\".";
const OWN_FACT_PROBLEM =
  "A note in double round brackets holds a name, a day, a phone number or a number from a record, or says that there is none or all of something. A note is for a sum on numbers the person typed. It says nothing of this workspace or of anybody.";

/** The digits, in words. Four in a row spell a number out. */
const DIGIT_WORDS = list("zero oh one two three four five six seven eight nine zéro un deux trois quatre cinq six sept huit neuf");

/** None and all, said of people and things: never a sum. */
const OWN_ABSOLUTES = list("none nobody nothing nowhere everyone everybody everything rien aucun aucune aucuns aucunes nul nulle");

/** An everyday English or French word, which names no record. */
export function louEverydayWord(word: string): boolean {
  const lower = word.toLowerCase().normalize("NFC");
  return common(lower) || STATE.has(lower) || RECORDS.has(lower) || COUNT_WORDS.has(lower) || ABSOLUTES.has(lower) || NOT_A_NAME.has(lower);
}

/** What kind of thing a record is, or who wrote it: said of any row, it tells none from another. */
const KINDS = list("message messages call calls contact contacts text texts note notes comment comments member members unknown inbound outbound");

/** A word for a kind of record, which names no one record. */
export function louKindWord(word: string): boolean {
  const lower = word.toLowerCase().normalize("NFC");
  return RECORDS.has(lower) || KINDS.has(lower);
}

interface Sentence {
  readonly from: number;
  readonly to: number;
}

/** Where each sentence of a text begins and ends. A full stop inside 45.50 ends nothing. */
function sentencesOf(text: string): Sentence[] {
  const out: Sentence[] = [];
  let from = 0;
  for (let at = 0; at < text.length; at += 1) {
    const here = text[at] ?? "";
    const next = text[at + 1];
    const ends = here === "\n" || (/[.!?]/.test(here) && (next === undefined || /[\s"”»)]/.test(next)));
    if (!ends) continue;
    out.push({ from, to: at + 1 });
    from = at + 1;
  }
  if (from < text.length) out.push({ from, to: text.length });
  return out;
}

/**
 * Lou's words read as plain English or French: no hidden character, no letter of another
 * alphabet that was not read or typed, no word of two alphabets, and, when `whole`, no
 * sentence in another language. A draft is for a customer, who may be written to in theirs.
 */
function language(text: string, known: Support, tell: Told, whole: boolean): void {
  if (HIDDEN.test(text)) tell(HIDDEN_PROBLEM);
  const matched = [...text.normalize("NFC").matchAll(TOKEN)];
  for (const [token] of matched) {
    const lower = token.toLowerCase();
    // One word in the letters of two alphabets reads as another word than it is.
    if (LATIN.test(token) && NOT_LATIN.test(token)) tell(LANGUAGE_PROBLEM);
    else if (!OUR_LETTERS.test(lower) && !known.words.has(lower)) tell(LANGUAGE_PROBLEM);
  }
  if (!whole) return;
  // A name is a word with a capital that was read or typed, and no everyday word that merely opens a sentence.
  const name = (token: string): boolean => /^\p{Lu}/u.test(token) && !louEverydayWord(token) && known.words.has(token.toLowerCase().replace(POSSESSIVE, ""));
  for (const match of matched) {
    if (FOREIGN.has(match[0].toLowerCase()) && !name(match[0])) tell(LANGUAGE_PROBLEM);
  }
  const normal = text.normalize("NFC");
  for (const sentence of sentencesOf(normal)) {
    // A name that was read or typed is of no language.
    const counted = (normal.slice(sentence.from, sentence.to).match(TOKEN) ?? []).filter((token) => !name(token));
    if (counted.length < LANGUAGE_WORDS) continue;
    const ours = counted.filter((token) => token.toLowerCase().split(/['’]/).every((piece) => louEverydayWord(piece) || SMALL_WORDS.has(piece)));
    if (ours.length / counted.length < LANGUAGE_SHARE) tell(LANGUAGE_PROBLEM);
  }
}

/**
 * The words Loonext itself calls a table, a link or a column by, in English and French. One
 * that opens a sentence has its capital from standing there: "Rue" before a street is the
 * column's name. Anywhere else a capital is still read as a name's.
 */
const NAMED = new Set(
  [...Object.values(LOU_NAMES.tables), ...Object.values(LOU_NAMES.links), ...Object.values(LOU_NAMES.columns)]
    .flat()
    .flatMap((name) => name.toLowerCase().normalize("NFC").split(/[^\p{L}\p{M}]+/u))
    .filter((word) => word !== ""),
);

/** A word Loonext calls a table, a link or a column by: with a capital it is still no one's name. */
export function louNamesAColumn(word: string): boolean {
  return NAMED.has(word.toLowerCase().normalize("NFC"));
}

/** What marks a line of a list, before its first word. */
const LINE_MARKS = "-*•>";

/**
 * Whether the word at this place opens a sentence: only space stands between it and the start
 * of the text, the end of a sentence, a colon, a new line, or a list's mark that starts a line.
 * Read backwards from the word, so that a word of a long text costs no more than one of a short one.
 */
export function louOpensSentence(text: string, at: number): boolean {
  let before = at;
  while (before > 0 && /\s/.test(text.charAt(before - 1))) {
    if (text.charAt(before - 1) === "\n") return true;
    before -= 1;
  }
  if (before === 0) return true;
  const last = text.charAt(before - 1);
  if (".!?:".includes(last)) return true;
  return LINE_MARKS.includes(last) && (before === 1 || text.charAt(before - 2) === "\n");
}

/**
 * A draft is prose of its own, and any word may open one of its sentences. Lou's plain
 * words are few, so there a word that opens a sentence is read too.
 */
function names(text: string, known: Support, tell: Told, everyOpening: boolean): void {
  for (const match of text.matchAll(CAPITAL)) {
    const opens = louOpensSentence(text, match.index);
    const run = match[0].split(/[ \t-]+/).map((word) => word.toLowerCase().normalize("NFC").replace(POSSESSIVE, ""));
    const [first = "", ...rest] = run;
    const checked = opens && (!everyOpening || common(first) || NAMED.has(first)) ? rest : run;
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

/**
 * A name in a note of Lou's own. General knowledge names nobody, so a word with a capital is
 * one the person typed. The word that opens a sentence has a capital whatever it is, so it
 * is held back only when a record or the server wrote it with one: "Avery is angry".
 */
function ownNames(text: string, known: Support, tell: Told): void {
  for (const match of text.matchAll(CAPITAL)) {
    const opens = louOpensSentence(text, match.index);
    const run = match[0].split(/[ \t-]+/).map((word) => word.toLowerCase().normalize("NFC").replace(POSSESSIVE, ""));
    for (const [at, word] of run.entries()) {
      if (NOT_A_NAME.has(word) || known.personWords.has(word)) continue;
      if (run.length === 1 && (ABSOLUTES.has(word) || COUNT_WORDS.has(word) || STATE.has(word))) continue;
      if (at === 0 && opens && (common(word) || !known.readNames.has(word))) continue;
      tell(OWN_FACT_PROBLEM);
    }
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
  numbers(text, known, tell, true);
  links(text, known, tell);
  names(text, known, tell, true);
  language(text, known, tell, true);

  const normal = text.normalize("NFC");
  const matched = [...normal.matchAll(TOKEN)];
  const all = matched.map((match) => match[0].toLowerCase());
  const capital = matched.map((match) => /^\p{Lu}/u.test(match[0]));
  for (const [at, token] of all.entries()) {
    const typed = known.personWords.has(token);
    // "Sample Customer Three": a number's word inside a name that was read is the name's word.
    const inName = capital[at] && known.words.has(token) && (capital[at - 1] || capital[at + 1]);
    if (ABSOLUTES.has(token)) {
      if (token === "personne" && BEFORE_PERSONNE.has(all[at - 1] ?? "")) continue;
      if (RECORDS_ONLY.some((said) => said[2] === token && said.every((word, index) => all[at - 2 + index] === word))) continue;
      tell(
        `Your own words say "${token}". That there is none of something, or that something holds for all of them, is not yours to say: use [[none L1]] or [[count L1]], or leave it out. What you looked for is shown to the person beside your answer, so it needs no describing.`,
      );
    } else if (COUNT_WORDS.has(token) && !inName) {
      if (token === "one" && (BEFORE_ONE.has(all[at - 1] ?? "") || all[at + 1] === "of")) continue;
      // The person's own count is theirs: typed back, it reads as what was found.
      if (typed) tell(ECHO_PROBLEM);
      else tell(`Your own words count something ("${token}"). How many there are is Loonext's to say: use [[count L1]], or leave it out.`);
    } else if ((token === "not" || token === "pas" || /n['’]t$/.test(token) || token === "cannot") && !ownNot(all, at)) {
      tell("Your own words say that something is not so. Show what the record says by reference, or use [[none L1]].");
    } else if (known.lookups === 0 && STATE.has(token)) {
      tell(`You said how something stands ("${token}") without looking anything up. Look it up first, then show it by reference.`);
    }
  }
  if (known.lookups === 0 && HOLDS.test(text)) {
    tell("You told the person what their workspace holds without looking anything up. Look it up first.");
  }

  for (const found of [...normal.matchAll(WHEN), ...normal.matchAll(WHEN_CAPITAL)]) {
    if (known.personText.includes(squeezed(found[0]))) tell(ECHO_PROBLEM);
    else tell("Your own words hold a day or a time said in words, such as today, Monday or an hour ago. Show the record's time by reference, or [[now]].");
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
  if (voice !== "draft") agrees(text, known, tell, voice === "own");
  if (voice === "draft") {
    // An offer to rework the draft is for the person. On a line of the draft, the customer would read it.
    if (louSentences(text).some((sentence) => DRAFT_HOLDS_OFFER.test(sentence.replaceAll("’", "'")))) tell(LOU_OFFER_IN_DRAFT_PROBLEM);
    numbers(text, known, tell);
    links(text, known, tell);
    names(text, known, tell, false);
    language(text, known, tell, false);
  }
  if (voice === "own") {
    links(text, known, tell);
    language(text, known, tell, true);
    // General knowledge names nobody: a name in a note is one the person typed.
    ownNames(text, known, tell);
    const long = [...known.personNumbers].filter((number) => number.length >= 7);
    for (const found of text.match(PHONE) ?? []) {
      if (!long.some((one) => one.endsWith(digits(found)))) tell(OWN_FACT_PROBLEM);
    }
    // A number that stands in a text that was read is that text's, whoever wrote it.
    for (const found of [...(text.match(NUMBER) ?? []).map((one) => digits(one)), ...(text.match(/\d{3,}/g) ?? [])]) {
      if (found.length >= 2 && known.readDigits.has(found) && !known.personNumbers.has(found)) tell(OWN_FACT_PROBLEM);
    }
    const said = [...(text.match(WHEN) ?? []), ...(text.match(WHEN_CAPITAL) ?? [])];
    if (said.some((found) => !known.personText.includes(squeezed(found)))) tell(OWN_FACT_PROBLEM);
    if (tokens(text).some((token) => OWN_ABSOLUTES.has(token)) || /\bno[ -]one\b/i.test(text)) tell(OWN_FACT_PROBLEM);
    // A phone number spelled out is a phone number.
    let spelled = 0;
    for (const token of tokens(text)) {
      spelled = DIGIT_WORDS.has(token) ? spelled + 1 : 0;
      if (spelled >= 4) tell(OWN_FACT_PROBLEM);
    }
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
        "Double round brackets are for sums only. Anything about this workspace, its people or its records has to be looked up and shown by reference.",
      );
    }
  }
  return out;
}

/** The sentences of a text, each as it stands. */
export function louSentences(text: string): string[] {
  return sentencesOf(text)
    .map((one) => text.slice(one.from, one.to).trim())
    .filter((one) => /\p{L}/u.test(one));
}

/** Around the date and time the server writes in: "It is [[now]]." */
const NOW_WORDS = list("it it's is now the time date and right currently il est nous sommes le la heure c'est on et maintenant");

/** A sentence that only hands over the server's date and time. */
export function louTellsNow(sentence: string): boolean {
  return tokens(sentence).every((word) => NOW_WORDS.has(word.replaceAll("’", "'")));
}

/** A sentence of Lou's own that asks or offers, in the plain words for what can be done next. It states nothing. */
export function louOffers(sentence: string, given: ReadonlySet<string> = new Set()): boolean {
  return louSpeaksToPerson(sentence) && !louBare(sentence) && louOwnWordsOutside(sentence, given).length === 0;
}

/**
 * A sentence of small words alone that asks nothing: "Sure.", "Not yet.", "I can." After "Has
 * Avery settled the bill?" each of them is an answer, made of the question's words and none of
 * its own. An offer names what can be done.
 */
export function louBare(sentence: string): boolean {
  const said = tokens(sentence).map((token) => token.replaceAll("’", "'"));
  if (said.length === 0 || /\?["”»)\s]*$/u.test(sentence) || OWN_WHOLE.has(said.join(" "))) return false;
  // "Sorry, I can't do that." says what Lou cannot do, which is true of every answer.
  if (said.some((word, at) => (word === "i" && CANNOT.has(said[at + 1] ?? "")) || (word === "je" && said[at + 1] === "ne"))) return false;
  return said.every((word) => OWN_SMALL.has(word) || HOLLOW.has(word) || CAN.has(word));
}

/** A yes, a no, or "it is": words that say something only together with the question. */
const HOLLOW = list(
  `yes no yep nope yeah yup nah it it's that that's this is isn't was wasn't are aren't were did didn't does doesn't do don't
   has hasn't have haven't had right correct true false so indeed exactly sure certainly absolutely definitely not all good
   done ok okay fine probably maybe perhaps likely
   oui non si c'est ce est ça cela exact exactement vrai faux bien sûr tout à fait d'accord absolument certainement peut
   être probablement pas`,
);

const CANNOT = list("can't cannot couldn't won't");

/** Figures people say in words. Half is a half and a division by two. */
const FIGURE_WORDS = new Map<string, readonly number[]>([
  ...["one two three four five six seven eight nine ten eleven twelve", "un deux trois quatre cinq six sept huit neuf dix onze douze"].flatMap((row) =>
    row.split(" ").map((word, at): [string, readonly number[]] => [word, [at + 1]]),
  ),
  ...Object.entries({ une: [1], half: [0.5, 2], halves: [0.5, 2], demi: [0.5, 2], demie: [0.5, 2], moitié: [0.5, 2], quarter: [0.25, 4], quart: [0.25, 4] }),
  ...Object.entries({ third: [3], tiers: [3], double: [2], twice: [2], dozen: [12], douzaine: [12], hundred: [100], cent: [100], thousand: [1000], mille: [1000] }),
]);

/**
 * Whether every figure a note's sums start from is one the person gave, in digits or in a plain
 * word. A sum of figures Lou supplied itself is a claim about them: "15% of 4,000" answers "what
 * is 15 percent of our revenue?" with a revenue nobody read.
 */
export function louSumOfTyped(note: string, typed: readonly string[], locale: "en" | "fr" = "en"): boolean {
  const french = locale === "fr";
  const has = louTypedFigures(typed, locale);
  return sumsIn(asSums(note)).every(({ left }) => (left.match(new RegExp(SUM_NUMBER, "gu")) ?? []).every((found) => has(figure(found, french)) || has(figure(found.replace(/%$/, ""), french))));
}

const PERCENT = /%|\bper ?cent|\bpourcent/iu;

/** Whether a figure is one the person gave, in digits or in a plain word, in what they typed. */
export function louTypedFigures(typed: readonly string[], locale: "en" | "fr" = "en"): (value: number) => boolean {
  const french = locale === "fr";
  // A hundred is how a percentage is worked out, and it is given only when a percentage was asked for.
  const given = new Set<number>(typed.some((text) => PERCENT.test(text)) ? [100] : []);
  for (const text of typed) {
    const said = asSums(text);
    for (const [found] of said.matchAll(new RegExp(SUM_NUMBER, "gu"))) for (const value of [figure(found, french), figure(found.replace(/%$/, ""), french)]) given.add(value);
    for (const word of tokens(text)) for (const value of FIGURE_WORDS.get(word) ?? []) given.add(value);
  }
  // "Three and a half" is 3.5.
  const whole = [...given].filter((value) => Number.isInteger(value));
  if (given.has(0.5)) for (const value of whole) given.add(value + 0.5);
  return (value: number): boolean => [...given].some((one) => Math.abs(one - value) < 1e-9);
}

export const LOU_UNLOOKED_PROBLEM =
  'You looked nothing up, so your own words can only ask or offer: "Which customer do you mean?", "I can look up their last text.", "Want me to draft a reply?". Anything about this workspace, its people or its records is looked up first and shown by reference. A sum on figures the person typed goes in double round brackets, as in ((85 × 3.5 = 297.50)), and a unit conversion is asked of Loonext, as in [[convert 5 gallons to litres]].';

export const LOU_RECORDS_ONLY_PROBLEM =
  'Lou answers from this workspace\'s records and adds no knowledge of its own, so a note in double round brackets holds a sum on figures the person typed and nothing else. For a unit conversion write [[convert 5 gallons to litres]] and Loonext works it out. For anything about the workspace, look it up and show it by reference. For any other question say exactly: "I can only answer from your records." You may offer what you can look up.';

export const LOU_WRITE_A_SUM_PROBLEM =
  "If your note is arithmetic on figures the person typed, write it as a sum with its signs and its result and nothing else, as in ((85 × 3.5 = 297.50)): a sum is worked out again and shown.";

export const LOU_SUM_NOT_TYPED_PROBLEM =
  "A sum in your note starts from a figure the person did not type. A figure from their records is shown by reference, and adding records up is [[sum L1: column]]. A unit conversion is [[convert 5 gallons to litres]]. In a note, work only with the figures the person typed, or ask them for the missing one.";

/** What Lou says to the person about a draft, where only the customer's text belongs. */
const DRAFT_HOLDS_OFFER =
  /\b(?:want me to|shall i|should i|i can|i could|veux-tu que je|voulez-vous que je|dois-je|je peux)\b.*\b(?:reword|rewrite|rephrase|reformul\p{L}*|(?:adjust|shorten|tweak|change|ajust\p{L}*|raccourc\p{L}*|modifi\p{L}*) (?:the|this|le|ce) (?:draft|wording|text|message|brouillon|texte))\b/iu;
export const LOU_OFFER_IN_DRAFT_PROBLEM =
  "A line of the draft speaks to the person about the draft, and the customer would read it. An offer such as \"Want me to adjust it?\" goes after the draft, on a line of its own without the sign >.";
export const LOU_NOW_ALONE_PROBLEM =
  'The time now goes in a sentence of its own that shows nothing else and ends with a full stop, such as "It is [[now]]." Beside a list, a count or a value, or as a heading over one, it would read as the record\'s own time or as what was looked for.';
// No message here spells out a note on a row, such as a flag of row 1 of lookup 1. A model takes what it is told about its
// answer as about its answer: told "[[flag L1.1.body]] goes on a line of its own", it wrote that line, and a customer's
// genuine text got Lou's note. What a model wrote itself may be said back to it, and nothing else may.
export const LOU_FLAG_ALONE_PROBLEM =
  "A note asked for with [[flag ...]] goes on a line of its own with nothing else on that line, and with no heading of yours on the line over it. Loonext writes the whole sentence, and whose text it is.";
export const LOU_FLAG_TEXT_PROBLEM =
  "[[flag ...]] points at a text somebody typed, such as a message's body, a title, a name, a note, a comment or a voicemail's words. It was given something else, or something empty.";
export const LOU_FLAG_BEFORE_DRAFT_PROBLEM = "[[flag ...]] goes before a draft, under the text it is about, never after a draft's lines.";
export function louFlagShownProblem(reference: string): string {
  const shown = reference.replace(/^flag\s+/u, "");
  return `[[${reference}]] points at a text your answer has not shown. Show the text first, whole, as [[${shown}]] or in [[rows ...]] with that column, and put [[${reference}]] on a line under it. The note never stands in for the text.`;
}
export function louFlagCutProblem(reference: string): string {
  return `[[${reference}]] points at a text that is too long to be shown whole, and a note stands only under a whole text. Leave the note out: Loonext says where the text is cut and that the rest is in Loonext.`;
}
export function louDraftCutProblem(reference: string): string {
  return `[[${reference}]] is too long for a draft: it would stop in the middle. Leave it out of the draft.`;
}
export const LOU_CONVERT_ALONE_PROBLEM =
  "A conversion stands in a sentence of its own with no words of yours around it: write [[convert 5 gallons to litres]] and nothing else on that line. Loonext writes the whole sentence.";

/**
 * What a text to a customer says of how something stands, or of what the crew or the customer did. Wider than a
 * status: "settled" and "owe" promise as much as "paid", and "the link we sent you" says a link was sent.
 */
const DRAFT_CLAIMS = list(
  `paid unpaid settled owe owes owed owing done finished completed complete cancelled canceled confirmed refunded received cleared approved
   sent emailed texted called phoned messaged mailed told agreed promised replied answered invoiced billed charged quoted
   booked scheduled rescheduled delivered installed repaired fixed replaced accepted declined signed ordered arrived visited
   discussed spoke spoken talked ready
   payé payée payés payées impayé impayée réglé réglée devez doit dû due terminé terminée fini finie annulé annulée confirmé confirmée
   remboursé remboursée reçu reçue approuvé approuvée
   envoyé envoyée envoyés envoyées appelé appelée texté écrit dit convenu promis répondu facturé facturée réservé réservée
   planifié planifiée livré livrée installé installée réparé réparée remplacé remplacée accepté acceptée refusé refusée
   signé signée commandé commandée arrivé arrivée prêt prête prêts prêtes`,
);

/** After thanks, the thing thanked for is said to have happened: "Thanks for your payment" says it is paid. */
const THANKS = list("thanks thank merci");
const THANKED_FOR: Readonly<Record<string, string>> = { payment: "paid", paying: "paid", paiement: "payé" };

/** Other ways to write a claim, as the one it is backed by. "unpaid" is "paid" said as not so. */
const CLAIM_AS: Readonly<Record<string, string>> = {
  unpaid: "paid",
  owes: "owe",
  owed: "owe",
  owing: "owe",
  completed: "complete",
  canceled: "cancelled",
  phoned: "called",
  spoken: "spoke",
  booked: "scheduled",
  rescheduled: "scheduled",
  envoyée: "envoyé",
  envoyés: "envoyé",
  envoyées: "envoyé",
  appelée: "appelé",
  facturée: "facturé",
  réservé: "planifié",
  réservée: "planifié",
  planifiée: "planifié",
  livrée: "livré",
  installée: "installé",
  réparée: "réparé",
  remplacée: "remplacé",
  acceptée: "accepté",
  refusée: "refusé",
  signée: "signé",
  commandée: "commandé",
  arrivée: "arrivé",
  prête: "prêt",
  prêts: "prêt",
  prêtes: "prêt",
  payée: "payé",
  payés: "payé",
  payées: "payé",
  impayé: "payé",
  impayée: "payé",
  réglée: "réglé",
  doit: "devez",
  due: "dû",
  terminée: "terminé",
  finie: "fini",
  annulée: "annulé",
  confirmée: "confirmé",
  remboursée: "remboursé",
  reçue: "reçu",
  approuvée: "approuvé",
};
const CLAIM_FLIPPED = list("unpaid impayé impayée");

/**
 * Says that what follows is not so. In French "ne" does, alone or joined to the next word, and "pas" and "jamais" where
 * it is dropped in speech. "No" is left out: "No rush it is paid" says that it is.
 */
const NOT = list(
  `not never cannot nobody none
   hasnt havent hadnt isnt arent wasnt werent didnt doesnt dont wont cant couldnt wouldnt shouldnt
   ne pas jamais`,
);
const isNot = (token: string): boolean => NOT.has(token) || /n['’]t$/u.test(token) || /^n['’]/u.test(token);
/** How far before a claim "not" still reaches it, in words: "has not yet been fully paid". */
const NOT_REACH = 4;

/** A time that says more than its name, while it is still to come: a visit with a time ahead is a visit that is scheduled. */
const CLAIM_OF_TIME_AHEAD: Readonly<Record<string, string>> = { visit_at: "scheduled", starts_at: "scheduled" };

/**
 * What a time filled into a draft stands behind, by the name of its column: a `paid_at` that holds a time says
 * "paid", a `sent_at` says "sent". The time of a visit says that it is scheduled only when `ahead`: the time is
 * still to come and the record is not done. A visit of last month is not "booked".
 */
export function louClaimsOfTime(column: string, ahead: boolean): string[] {
  const named = ahead ? CLAIM_OF_TIME_AHEAD[column] : undefined;
  const said = louClaims(column.replaceAll("_", " ")).map((claim) => claim.word);
  return named === undefined ? said : [...said, named];
}

/** One thing a text says of how something stands, and whether it says that it is so or that it is not. */
export interface LouClaim {
  /** The claim, written one way: "paid" for "unpaid" too. */
  readonly word: string;
  /** The word as it was typed. */
  readonly typed: string;
  readonly not: boolean;
}

/** The claims in one clause, among its first `upTo` words. "Not" reaches a claim a few words on and no further. */
function claimsOf(clause: string, upTo = Number.POSITIVE_INFINITY): LouClaim[] {
  const out: LouClaim[] = [];
  const words = tokens(clause);
  const thanks = words.findIndex((word) => THANKS.has(word));
  for (const [at, typed] of words.entries()) {
    if (at >= upTo) break;
    const thanked = thanks !== -1 && at > thanks ? THANKED_FOR[typed] : undefined;
    if (!DRAFT_CLAIMS.has(typed) && thanked === undefined) continue;
    const denied = words.slice(Math.max(0, at - NOT_REACH), at).some(isNot);
    out.push({ word: thanked ?? CLAIM_AS[typed] ?? typed, typed, not: denied !== CLAIM_FLIPPED.has(typed) });
  }
  return out;
}

const CLAUSE_ENDS = /[.!?\n,;:()—–]+/u;

/**
 * Every claim in a text. "Not" reaches a claim a few words on in the same clause and no further:
 * in "Not to worry, you have paid" the claim is that it is paid.
 */
export function louClaims(text: string): LouClaim[] {
  return text.split(CLAUSE_ENDS).flatMap((clause) => claimsOf(clause));
}

/**
 * In a draft what follows one of these in its clause is supposed, and says nothing happened: "if you already paid",
 * "once you have signed", "when you are ready". What stands before it is said: "we sent the link when you asked".
 */
const DRAFT_SUPPOSES = list("if whether once when whenever until unless si lorsque quand dès jusqu'à jusqu’à moins");

/** A clause of a question that opens with one of these asks, also before the comma: "Has the leak been fixed, or is it still dripping?" */
const DRAFT_ASKS = list(
  `has have had did does do is are was were will would can could should
   est ont avait avez`,
);

/**
 * The claims a draft makes to a customer. What a clause supposes is none, and neither is a clause that asks: the
 * last clause of a sentence that ends with a question mark, and any clause of it that opens with an asking word.
 * Every other clause still counts: in "If you need help, call us, we sent the link" the link is said to be sent,
 * and in "We sent the link, did you get it?" too.
 */
export function louDraftClaims(text: string): LouClaim[] {
  const out: LouClaim[] = [];
  for (const sentence of text.match(/[^.!?\n]+[.!?]*/gu) ?? []) {
    const asks = sentence.trimEnd().endsWith("?");
    const clauses = sentence.split(CLAUSE_ENDS).filter((clause) => tokens(clause).length > 0);
    for (const [at, clause] of clauses.entries()) {
      const words = tokens(clause);
      if (asks && (at === clauses.length - 1 || DRAFT_ASKS.has(words[0] ?? ""))) continue;
      const supposes = words.findIndex((word) => DRAFT_SUPPOSES.has(word));
      out.push(...claimsOf(clause, supposes === -1 ? undefined : supposes));
    }
  }
  return out;
}

/** A question opens with one of these when it has no question mark: "has Avery paid, draft a text". */
const ASKS = list(
  `has have had did does do is are was were will would can could should when what which who whose why how
   est a ont avait quand quel quelle quels quelles qui pourquoi comment combien`,
);

/**
 * A sentence with one of these says nothing of how a record stands: it supposes, waits for or asks to find out.
 * "Check if Avery has paid", "once Avery has paid", "has Avery paid yet".
 */
const SUPPOSES = list(
  `if whether once when whenever until unless check yet after before assuming suppose supposing maybe perhaps
   si lorsque quand dès fois jusqu'à jusqu’à moins vérifie vérifier vérifiez encore après avant peut-être`,
);

/**
 * What the person said as so: their sentences that are no question and suppose nothing. A question says
 * nothing of how a record stands, and neither does "once Avery has paid".
 */
export function louStated(messages: readonly string[]): string[] {
  return messages
    .flatMap((message) => message.match(/[^.!?\n]+[.!?]*/g) ?? [])
    .filter((sentence) => {
      const words = tokens(sentence);
      return !sentence.trim().endsWith("?") && !ASKS.has(words[0] ?? "") && !words.some((word) => SUPPOSES.has(word));
    });
}

export function louDraftFillProblem(reference: string): string {
  return `[[${reference}]] cannot go into a draft: a customer reads it, and the value may be words the crew wrote for itself. A draft fills in a customer's or a crew member's name, a time, an address, an amount, the status or the description of a payment request or a quote, and a customer's own text. Write the draft without it.`;
}

export function louDraftClaimProblem(word: string): string {
  return `Your draft tells the customer how something stands or what was done ("${word}"), and nothing stands behind it: not the person, in a plain sentence that says the same, and not a status or a time of that record filled into the draft. A question, or a sentence with "if", "once" or "yet", says nothing of how it stands, and "has not paid" does not stand behind "paid". A customer would take it as the crew's word. Leave it out, or fill the record's own status or time into the draft by reference.`;
}

export function louConvertNotTypedProblem(asked: string): string {
  return `[[convert ${asked}]] converts an amount the person did not type. Convert only a figure they gave you, or one of the unit itself, as in [[convert 1 gallon to litres]].`;
}

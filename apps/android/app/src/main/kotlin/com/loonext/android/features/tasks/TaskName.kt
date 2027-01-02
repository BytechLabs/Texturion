package com.loonext.android.features.tasks

import java.util.Locale

/*
 * D332: a short name for a task that is made from what a customer wrote.
 *
 *   "Hi, our furnace stopped blowing warm air. Can you come look this week?"
 *
 * becomes "Furnace stopped blowing warm air".
 *
 * A hand port of `packages/shared/src/task-name.ts`, where the rules are written
 * out, run against `packages/shared/vectors/task-name.json`. The patterns are the
 * same ones, word for word.
 */

private const val NAME_MAX = 80
private const val CLAUSE_MIN = 24
private const val MANNERS_MAX = 5

private val SPACES = Regex("""[\s\p{Z}\uFEFF]+""")

private val SHORT_WORDS = setOf(
    "st", "ste", "ave", "av", "rd", "dr", "blvd", "boul", "ln", "ct", "cres", "hwy", "apt", "no", "mr", "mrs", "ms", "mme", "mlle", "m",
    "ext", "approx", "env", "etc", "vs", "ch",
)

private const val NAME = """\p{Lu}[\p{L}'’-]*"""
private const val END = """(?![\p{L}\p{N}'’-])"""
private const val HELLO =
    """(?:hi|hey|hello|hiya|howdy|yo|good (?:morning|afternoon|evening|day)|morning|afternoon|evening|bonjour|bonsoir|salut|""" +
    """all[oô]|coucou)${END}"""
private const val HELLO_TO = """(?: (?:there|again|guys|all|everyone|folks|team|sir|madam|encore|[àa] tous|[àa] vous))?"""
private const val NEXT_WORDS =
    """(?:i|i'm|i’m|we|we're|we’re|our|my|the|a|this|it|it's|it’s|its|is|are|do|does|can|could|would|will|just|please|need|""" +
    """looking|wondering|any|when|what|how|je|j'|j’|on|nous|notre|nos|mon|ma|mes|le|la|les|il|c'est|c’est|est-ce|pouvez|""" +
    """pourriez|avez|quand|combien)"""

private val GREETING = Regex("""^${HELLO}${HELLO_TO}[ ,.!:;–-]*""", RegexOption.IGNORE_CASE)
private val SPOKEN_TO = listOf(
    Regex("""^${NAME}(?: ${NAME})? ?[,!:–-] ?"""),
    Regex("""^${NAME} (?=${NEXT_WORDS}${END})"""),
)
private val GREETING_BY_NAME = Regex("""^${HELLO} \p{L}{2,15}, ?""", RegexOption.IGNORE_CASE)
private val WHO_THEN = Regex(
    """^(?:[Tt]his is|[Ii]t['’]?s|[Ii]['’]?m|[Mm]y name(?: is|['’]s)|[Ii]ci|[Cc]['’]est|[Jj]e m['’]appelle|[Jj]e suis|""" +
    """[Mm]on nom est) ${NAME}(?: ${NAME})?(?: (?:from|at|over at|on|with|de|du|d['’]|à|au|chez) ?[^,.;]{1,40})? ?(?:[,;:–-]|""" +
    """and|et) +""",
)
private val HERE_THEN = Regex("""^${NAME}(?: ${NAME})? (?:here|ici) ?[,;:–-] ?""")
private val SMALL_TALK = Regex(
    """^(?:just |i was |we were |i'm |i’m )*(?:wondering|checking|curious)(?: to see)? (?:if|whether) |""" +
    """^(?:sorry to bother(?: you)?|(?:i |we )?hope (?:you|all|this|everything)[^,.;]*|j'espère que[^,.;]*|j’espère que[^,.;]*|""" +
    """désolée? de (?:vous |te )?déranger) ?[,;:–-] ?|^(?:so|ok|okay|and|also|but|well|thanks|thank you|et|aussi|donc|alors|""" +
    """merci)[ ,!:–-]+(?=[^ ])""",
    RegexOption.IGNORE_CASE,
)

private val MANNERS = listOf(
    Regex(
        """^(?:thank|thanks|thx|ty|cheers|merci|many thanks|appreciate|much appreciated|sorry|désolée?|how are you|how's it going|""" +
        """how’s it going|hope |i hope|we hope|j'espère|j’espère|comment (?:allez|vas|ça)|happy |merry |have a |bonne |bon |joyeu)""",
        RegexOption.IGNORE_CASE,
    ),
    Regex(
        """^(?:yes|yep|yeah|no|nope|ok|okay|sure|perfect|great|sounds good|got it|oui|non|parfait|super|d'accord|""" +
        """d’accord)${END}[ !,.]*$""",
        RegexOption.IGNORE_CASE,
    ),
)
private val WHO = listOf(
    Regex(
        """^(?:[Tt]his is|[Ii]t['’]?s|[Ii]['’]?m|[Mm]y name(?: is|['’]s)|[Ii]ci|[Cc]['’]est|[Jj]e m['’]appelle|[Jj]e suis|""" +
        """[Mm]on nom est) ${NAME}(?: ${NAME})?(?: (?:from|at|over at|on|with|de|du|d['’]|à|au|chez) ?.{1,40})?$""",
    ),
    Regex("""^${NAME}(?: ${NAME})?(?: (?:here|ici))?$"""),
)
private val BESIDE_THE_POINT = Regex(
    """^(?:are you (?:guys )?(?:available|free|around|open|busy|working)|do you (?:guys )?have (?:any |some )?(?:time|""" +
    """availability|openings?)(?! to )|(?:this is|it's|it’s|it is) (?:urgent|an emergency|important)|(?:urgent|emergency|""" +
    """urgence)${END}|c['’]est (?:urgent|une urgence)|(?:i|we) (?:got|found) your (?:number|name|info)|you (?:guys )?(?:did|""" +
    """were|came|helped|fixed|installed|built|painted)${END}|(?:just )?following up$|(?:when|what (?:day|time)|how soon) |""" +
    """let me know|let us know|(?:please |can you |could you |pls )*(?:call|text|phone|ring|message) (?:me|us)|(?:please |""" +
    """can you |could you |pls )*(?:give|get back)|i'm (?:home|free|available)|i’m (?:home|free|available)|we're (?:home|free|""" +
    """available)|we’re (?:home|free|available)|we're at|we’re at|i'm at|i’m at|(?:my|our|the) address|is (?:today|tomorrow|""" +
    """this)|any (?:time|day)|êtes-vous (?:disponible|libre|ouvert)|es-tu (?:disponible|libre)|avez-vous (?:du temps|""" +
    """des disponibilités|de la place)|quand |quel jour|à quelle heure|dites-moi|laissez-moi savoir|(?:pouvez-vous |""" +
    """pourriez-vous )?(?:m'|m’|me |nous )(?:appeler|rappeler|texter|écrire)|(?:appelez|rappelez|textez|écrivez)-(?:moi|nous)|""" +
    """je suis (?:à la maison|disponible|libre)|nous sommes (?:à la maison|disponibles|libres|au )|on est (?:à la maison|""" +
    """disponibles?|libres?|au ))""",
    RegexOption.IGNORE_CASE,
)

private val ASKING = listOf(
    """(?:please|pls|plz|s'il vous plaît|s’il vous plaît|s'il te plaît|s’il te plaît|svp|stp),? """,
    """(?:is it possible|would it be possible) (?:for (?:you|someone|somebody) )?to """,
    """(?:would|are|will) you (?:guys )?be able to |are you (?:guys )?able to |would you (?:guys )?mind """,
    """(?:can|could|would|will) (?:you|you guys|someone|somebody|anyone|one of you) (?:please |maybe |possibly |""" +
        """also )?(?:come (?:over |out |by |back )?(?:and |to )|stop by (?:and |to )|swing by (?:and |to )|send (?:someone|""" +
        """somebody) (?:over |out |by )?to )?""",
    """(?:i|we)(?: am| are|'m|’m|'re|’re) (?:looking|hoping|trying) (?:for (?:you|someone|somebody) )?to """,
    """(?:i|we)(?: am| are|'m|’m|'re|’re)? ?looking for (?:(?:a|an|some|someone to|somebody to) )?""",
    """looking (?:for (?:someone to |somebody to |a |an |some )?|to )""",
    """do you (?:guys )?have (?:any |some )?time to |any chance (?:that )?(?:you|someone|somebody) (?:can|could|""" +
        """would be able to) """,
    """(?:i|we)(?: need| want|(?:'d|’d| would) (?:need|like|love)) (?:you|someone|somebody) to (?:come (?:over |out |by |""" +
        """back )?(?:and |to ))?""",
    """(?:i|we)(?: need| want|(?:'d|’d| would) (?:need|like|love)) (?:to (?:get |have )?)?(?:(?:a|an|some) )?""",
    """(?:i|we)(?: have|'ve got|’ve got| have got| got) (?:(?:a|an|some|this) |(?=no ))""",
    """there(?:'s|’s| is| are) (?:a |an |some )?""",
    """(?:est-ce que |est-ce qu'|est-ce qu’)?(?:vous |tu |on |quelqu'un |quelqu’un )?(?:pouvez|pourriez|peux|pourrais|pourrait|""" +
        """peut)(?:-vous|-tu|-on)? (?:s'il vous plaît |s’il vous plaît |svp )?(?:venir |passer )?(?=(?:(?:me|nous) )?\p{L}+(?:er|""" +
        """ir|re|oir)(?:$|[ ,.]))""",
    """est-(?:ce|il) possible (?:de |d'|d’)""",
    """(?:j'|j’|je |on |nous )(?:aimerais|aimerait|aimerions|voudrais|voudrait|voudrions|veux|veut|voulons) (?:avoir |""" +
        """obtenir )?(?:une? |des )?""",
    """(?:j'ai|j’ai|j'aurais|j’aurais|on a|on aurait|nous avons|nous aurions) besoin (?:d'une? |d’une? |de |d'|d’)""",
    """(?:j'ai|j’ai|on a|nous avons) (?:(?:une? |des )|(?=plus ))""",
    """il y a (?:une? |des |de l'|de l’|de la )""",
    """(?:give|get|send) (?:me|us) (?:an? )?(?=(?:price|quote|estimate)${END})""",
    """(?:me |nous )?(?:donner|faire|envoyer|préparer) (?:une? )?(?=(?:prix|soumission|devis|estimation)${END})""",
).map { Regex("^(?:$it)", RegexOption.IGNORE_CASE) }

private val OURS = Regex(
    """^(?:our|my|notre|nos|mon|ma|mes) (?!(?:husband|wife|spouse|partner|mom|mum|mother|dad|father|parents|son|daughter|kids?|""" +
    """brother|sister|tenants?|neighbou?rs?|landlord|boss|name|address|mari|femme|conjointe?|mère|père|fils|fille|enfants?|""" +
    """frère|sœur|soeur|locataires?|voisine?s?|propriétaire|nom|adresse)${END})(?=\p{L})""",
    RegexOption.IGNORE_CASE,
)
private val PLEASE_LAST = Regex(
    """[ ,]+(?:please|pls|plz|thanks|thank you|thx|merci|svp|stp|s['’]il vous plaît|s['’]il te plaît)[ !.?]*$""",
    RegexOption.IGNORE_CASE,
)
/** Where a long sentence goes on to the next thing: "and the other one", "because it". */
private val NEXT_THING = Regex(
    """ (?:(?:but|because|mais|parce que?)|(?:and|so|et|donc) (?:i|i['’]m|we|we['’]re|it|it['’]s|they|there|there['’]s|""" +
        """he|she|the|this|that|my|our|now|then|je|j['’]\p{L}+|on|nous|il|ils|elle|elles|ça|c['’]est|le|la|les|mon|ma|mes|""" +
        """notre|nos))$END""",
    RegexOption.IGNORE_CASE,
)

private val LOOSE_END = Regex(
    """ (?:and|or|the|a|an|to|of|for|in|on|at|with|my|our|et|ou|le|la|les|un|une|des|de|du|à|au|pour|avec|mon|ma|mes|notre|""" +
    """nos)$""",
    RegexOption.IGNORE_CASE,
)

private val LETTER_OR_DIGIT = Regex("""[\p{L}\p{N}]""")
private val NOT_LETTERS = Regex("""[^\p{L}\p{N}]""")
private val ONE_LETTER = Regex("""^\p{L}$""")
private val SMALL_LETTER = Regex("""^\p{Ll}""")
private val LINE_ENDS = Regex("""[\n\r]+""")
private val OPENING_MARKS = Regex("""^[ "“”'’«»*\u2022\u00B7–-]+""")
private val CLOSING_MARKS = Regex("""[ .,!?]+$""")
private val ASKED_TAIL = Regex("""[ .,!?;:…–"”»-]+$""")
private val SAID_TAIL = Regex("""[ .,!;:–"”»-]+$""")
private val CUT_TAIL = Regex("""[ ,;:–-]+$""")
private val WORD = Regex("""[\p{L}\p{N}]+""")
private val WEB_ADDRESS = Regex("""^\S+://""")

private fun String.without(pattern: Regex): String = pattern.replaceFirst(this, "")

private fun String.without(patterns: List<Regex>): String = patterns.fold(this) { left, pattern -> left.without(pattern) }

private fun saysSomething(text: String): Boolean =
    text.length >= 6 && text.split(" ").count { LETTER_OR_DIGIT.containsMatchIn(it) } >= 2

private fun sentences(text: String): List<String> {
    val found = mutableListOf<String>()
    val lines = mutableListOf<MutableList<String>>()
    for (typed in text.split(LINE_ENDS)) {
        val line = typed.split(SPACES).filter { it.isNotEmpty() }
        if (line.isEmpty()) continue
        // A line that goes on in small letters is one sentence, however it was typed.
        val above = lines.lastOrNull()?.takeIf { SMALL_LETTER.containsMatchIn(line[0]) }
        if (above != null) above += line else lines += line.toMutableList()
    }
    for (line in lines) {
        var current = ""
        for (word in line) {
            current = if (current.isEmpty()) word else "$current $word"
            val closed = word.trimEnd('"', '”', '’', '\'', ')')
            val stem = closed.trimEnd('.', '!', '?', '…')
            if (stem == closed) continue
            val bare = stem.lowercase(Locale.ROOT).replace(NOT_LETTERS, "")
            if (closed == "$stem." && (bare in SHORT_WORDS || ONE_LETTER.matches(bare))) continue
            found += current
            current = ""
        }
        if (current.isNotEmpty()) found += current
    }
    return found
}

/** Without a greeting, and a name that is spoken to. */
private fun ungreeted(sentence: String): String {
    val left = sentence.without(OPENING_MARKS)
    val greeted = left.without(GREETING_BY_NAME).without(GREETING)
    return if (greeted == left) left else greeted.without(SPOKEN_TO)
}

/** Without who writes and small talk in front, too. */
private fun plain(sentence: String): String {
    var left = ungreeted(sentence)
    repeat(2) { left = left.without(listOf(WHO_THEN, HERE_THEN, SMALL_TALK)) }
    return left.trim()
}

private fun asked(sentence: String): String {
    var left = sentence
    repeat(2) {
        for (opener in ASKING) {
            val next = left.without(opener)
            if (next != left && saysSomething(next)) left = next
        }
    }
    return left.without(OURS).takeIf(::saysSomething) ?: left
}

/** The start of a name that is too long for a line, cut where a thought ends. */
internal fun shortened(text: String): String {
    if (text.length <= NAME_MAX) return text
    val start = text.take(NAME_MAX)
    val comma = listOf(", ", "; ", " - ").maxOf { start.lastIndexOf(it) }
    if (comma >= CLAUSE_MIN) return start.take(comma)
    val next = NEXT_THING.findAll(start).lastOrNull()?.range?.first ?: 0
    if (next >= CLAUSE_MIN) return start.take(next)
    val space = text.take(NAME_MAX - 1).lastIndexOf(' ')
    val cut = if (space > 0) space else NAME_MAX - 1
    // Never through the middle of an emoji.
    val whole = if (text[cut - 1].isHighSurrogate()) cut - 1 else cut
    return text.take(whole).without(LOOSE_END).without(LOOSE_END).without(CUT_TAIL) + "…"
}

private fun finished(text: String, wasAsked: Boolean): String {
    val polite = text.without(PLEASE_LAST)
    val bare = (if (saysSomething(polite)) polite else text).without(if (wasAsked) ASKED_TAIL else SAID_TAIL)
    val short = shortened(bare)
    if (WEB_ADDRESS.containsMatchIn(short)) return short
    return short.replaceFirstChar { it.uppercase(Locale.ROOT) }
}

/** The short name, or "" when there are no words to make one from. */
internal fun taskNameFromText(text: String): String {
    val whole = text.replace(SPACES, " ").trim()
    if (whole.isEmpty()) return ""
    val said = sentences(text).map(::plain).filter { it.without(CLOSING_MARKS).isNotEmpty() }
    val about = said.filter { sentence ->
        val bare = sentence.without(CLOSING_MARKS)
        saysSomething(bare) && (MANNERS + WHO).none { it.containsMatchIn(bare) }
    }
    val picked = about.firstOrNull { !BESIDE_THE_POINT.containsMatchIn(it.without(CLOSING_MARKS)) }
        ?: about.firstOrNull() ?: said.firstOrNull() ?: whole
    val name = asked(picked)
    return finished(name, name != picked)
}

private fun plainWords(text: String): List<String> = WORD.findAll(text.lowercase(Locale.ROOT)).map { it.value }.toList()

/**
 * Whether a customer's text says more than the task's name does, and is worth showing under it.
 * "Hi, we have no hot water" says no more than "No hot water".
 */
internal fun textSaysMore(text: String, name: String): Boolean {
    if (text.trim() == name.trim()) return false
    if (name != taskNameFromText(text)) return true
    val said = sentences(text).filter { plain(it).without(CLOSING_MARKS).isNotEmpty() }
    val start = ungreeted(said.firstOrNull().orEmpty())
    if (said.size > 1 || WHO_THEN.containsMatchIn(start) || HERE_THEN.containsMatchIn(start)) return true
    val written = plainWords(text.without(PLEASE_LAST))
    val named = plainWords(name)
    return written.size - named.size > MANNERS_MAX || written.takeLast(named.size) != named
}

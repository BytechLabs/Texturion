import Foundation

/// D332: a short name for a task that is made from what a customer wrote.
///
///   "Hi, our furnace stopped blowing warm air. Can you come look this week?"
///
/// becomes "Furnace stopped blowing warm air".
///
/// A hand port of `packages/shared/src/task-name.ts`, where the rules are written
/// out, run against `packages/shared/vectors/task-name.json`. The patterns are the
/// same ones, word for word, and lengths are counted in UTF-16 as they are there.
enum TaskName {
    private static let nameMax = 80
    private static let clauseMin = 24
    private static let mannersMax = 5

    private static let shortWords: Set<String> = [
        "st", "ste", "ave", "av", "rd", "dr", "blvd", "boul", "ln", "ct", "cres", "hwy", "apt", "no", "mr", "mrs", "ms", "mme", "mlle", "m",
        "ext", "approx", "env", "etc", "vs", "ch"
    ]

    private static let name = #"\p{Lu}[\p{L}'’-]*"#
    private static let end = #"(?![\p{L}\p{N}'’-])"#
    private static let hello = #"""
        (?:hi|hey|hello|hiya|howdy|yo|good (?:morning|afternoon|evening|day)|morning|afternoon|evening|bonjour|bonsoir|salut|\#
        all[oô]|coucou)\#(end)
        """#
    private static let helloTo = #"(?: (?:there|again|guys|all|everyone|folks|team|sir|madam|encore|[àa] tous|[àa] vous))?"#
    private static let nextWords = #"""
        (?:i|i'm|i’m|we|we're|we’re|our|my|the|a|this|it|it's|it’s|its|is|are|do|does|can|could|would|will|just|please|need|\#
        looking|wondering|any|when|what|how|je|j'|j’|on|nous|notre|nos|mon|ma|mes|le|la|les|il|c'est|c’est|est-ce|pouvez|\#
        pourriez|avez|quand|combien)
        """#

    private static let greeting = pattern(#"^\#(hello)\#(helloTo)[ ,.!:;–-]*"#, anyCase: true)
    private static let spokenTo = [
        pattern(#"^\#(name)(?: \#(name))? ?[,!:–-] ?"#),
        pattern(#"^\#(name) (?=\#(nextWords)\#(end))"#)
    ]
    private static let greetingByName = pattern(#"^\#(hello) \p{L}{2,15}, ?"#, anyCase: true)
    private static let whoThen = pattern(
        #"""
        ^(?:[Tt]his is|[Ii]t['’]?s|[Ii]['’]?m|[Mm]y name(?: is|['’]s)|[Ii]ci|[Cc]['’]est|[Jj]e m['’]appelle|[Jj]e suis|\#
        [Mm]on nom est) \#(name)(?: \#(name))?(?: (?:from|at|over at|on|with|de|du|d['’]|à|au|chez) ?[^,.;]{1,40})? ?(?:[,;:–-]|\#
        and|et) +
        """#
    )
    private static let hereThen = pattern(#"^\#(name)(?: \#(name))? (?:here|ici) ?[,;:–-] ?"#)
    private static let smallTalk = pattern(
        #"""
        ^(?:just |i was |we were |i'm |i’m )*(?:wondering|checking|curious)(?: to see)? (?:if|whether) |\#
        ^(?:sorry to bother(?: you)?|(?:i |we )?hope (?:you|all|this|everything)[^,.;]*|j'espère que[^,.;]*|j’espère que[^,.;]*|\#
        désolée? de (?:vous |te )?déranger) ?[,;:–-] ?|^(?:so|ok|okay|and|also|but|well|thanks|thank you|et|aussi|donc|alors|\#
        merci)[ ,!:–-]+(?=[^ ])
        """#,
        anyCase: true
    )

    private static let manners = [
        pattern(
            #"""
            ^(?:thank|thanks|thx|ty|cheers|merci|many thanks|appreciate|much appreciated|sorry|désolée?|how are you|how's it going|\#
            how’s it going|hope |i hope|we hope|j'espère|j’espère|comment (?:allez|vas|ça)|happy |merry |have a |bonne |bon |joyeu)
            """#,
            anyCase: true
        ),
        pattern(
            #"""
            ^(?:yes|yep|yeah|no|nope|ok|okay|sure|perfect|great|sounds good|got it|oui|non|parfait|super|d'accord|\#
            d’accord)\#(end)[ !,.]*$
            """#,
            anyCase: true
        )
    ]
    private static let who = [
        pattern(
            #"""
            ^(?:[Tt]his is|[Ii]t['’]?s|[Ii]['’]?m|[Mm]y name(?: is|['’]s)|[Ii]ci|[Cc]['’]est|[Jj]e m['’]appelle|[Jj]e suis|\#
            [Mm]on nom est) \#(name)(?: \#(name))?(?: (?:from|at|over at|on|with|de|du|d['’]|à|au|chez) ?.{1,40})?$
            """#
        ),
        pattern(#"^\#(name)(?: \#(name))?(?: (?:here|ici))?$"#)
    ]
    private static let besideThePoint = pattern(
        #"""
        ^(?:are you (?:guys )?(?:available|free|around|open|busy|working)|do you (?:guys )?have (?:any |some )?(?:time|\#
        availability|openings?)(?! to )|(?:this is|it's|it’s|it is) (?:urgent|an emergency|important)|(?:urgent|emergency|\#
        urgence)\#(end)|c['’]est (?:urgent|une urgence)|(?:i|we) (?:got|found) your (?:number|name|info)|you (?:guys )?(?:did|\#
        were|came|helped|fixed|installed|built|painted)\#(end)|(?:just )?following up$|(?:when|what (?:day|time)|how soon) |\#
        let me know|let us know|(?:please |can you |could you |pls )*(?:call|text|phone|ring|message) (?:me|us)|(?:please |\#
        can you |could you |pls )*(?:give|get back)|i'm (?:home|free|available)|i’m (?:home|free|available)|we're (?:home|free|\#
        available)|we’re (?:home|free|available)|we're at|we’re at|i'm at|i’m at|(?:my|our|the) address|is (?:today|tomorrow|\#
        this)|any (?:time|day)|êtes-vous (?:disponible|libre|ouvert)|es-tu (?:disponible|libre)|avez-vous (?:du temps|\#
        des disponibilités|de la place)|quand |quel jour|à quelle heure|dites-moi|laissez-moi savoir|(?:pouvez-vous |\#
        pourriez-vous )?(?:m'|m’|me |nous )(?:appeler|rappeler|texter|écrire)|(?:appelez|rappelez|textez|écrivez)-(?:moi|nous)|\#
        je suis (?:à la maison|disponible|libre)|nous sommes (?:à la maison|disponibles|libres|au )|on est (?:à la maison|\#
        disponibles?|libres?|au ))
        """#,
        anyCase: true
    )

    private static let asking: [NSRegularExpression] = [
        #"(?:please|pls|plz|s'il vous plaît|s’il vous plaît|s'il te plaît|s’il te plaît|svp|stp),? "#,
        #"(?:is it possible|would it be possible) (?:for (?:you|someone|somebody) )?to "#,
        #"(?:would|are|will) you (?:guys )?be able to |are you (?:guys )?able to |would you (?:guys )?mind "#,
        #"""
            (?:can|could|would|will) (?:you|you guys|someone|somebody|anyone|one of you) (?:please |maybe |possibly |\#
            also )?(?:come (?:over |out |by |back )?(?:and |to )|stop by (?:and |to )|swing by (?:and |to )|send (?:someone|\#
            somebody) (?:over |out |by )?to )?
            """#,
        #"(?:i|we)(?: am| are|'m|’m|'re|’re) (?:looking|hoping|trying) (?:for (?:you|someone|somebody) )?to "#,
        #"(?:i|we)(?: am| are|'m|’m|'re|’re)? ?looking for (?:(?:a|an|some|someone to|somebody to) )?"#,
        #"looking (?:for (?:someone to |somebody to |a |an |some )?|to )"#,
        #"""
            do you (?:guys )?have (?:any |some )?time to |any chance (?:that )?(?:you|someone|somebody) (?:can|could|\#
            would be able to) 
            """#,
        #"""
            (?:i|we)(?: need| want|(?:'d|’d| would) (?:need|like|love)) (?:you|someone|somebody) to (?:come (?:over |out |by |\#
            back )?(?:and |to ))?
            """#,
        #"(?:i|we)(?: need| want|(?:'d|’d| would) (?:need|like|love)) (?:to (?:get |have )?)?(?:(?:a|an|some) )?"#,
        #"(?:i|we)(?: have|'ve got|’ve got| have got| got) (?:(?:a|an|some|this) |(?=no ))"#,
        #"there(?:'s|’s| is| are) (?:a |an |some )?"#,
        #"""
            (?:est-ce que |est-ce qu'|est-ce qu’)?(?:vous |tu |on |quelqu'un |quelqu’un )?(?:pouvez|pourriez|peux|pourrais|pourrait|\#
            peut)(?:-vous|-tu|-on)? (?:s'il vous plaît |s’il vous plaît |svp )?(?:venir |passer )?(?=(?:(?:me|nous) )?\p{L}+(?:er|\#
            ir|re|oir)(?:$|[ ,.]))
            """#,
        #"est-(?:ce|il) possible (?:de |d'|d’)"#,
        #"""
            (?:j'|j’|je |on |nous )(?:aimerais|aimerait|aimerions|voudrais|voudrait|voudrions|veux|veut|voulons) (?:avoir |\#
            obtenir )?(?:une? |des )?
            """#,
        #"(?:j'ai|j’ai|j'aurais|j’aurais|on a|on aurait|nous avons|nous aurions) besoin (?:d'une? |d’une? |de |d'|d’)"#,
        #"(?:j'ai|j’ai|on a|nous avons) (?:(?:une? |des )|(?=plus ))"#,
        #"il y a (?:une? |des |de l'|de l’|de la )"#,
        #"(?:give|get|send) (?:me|us) (?:an? )?(?=(?:price|quote|estimate)\#(end))"#,
        #"(?:me |nous )?(?:donner|faire|envoyer|préparer) (?:une? )?(?=(?:prix|soumission|devis|estimation)\#(end))"#
    ].map { pattern("^(?:\($0))", anyCase: true) }

    private static let ours = pattern(
        #"""
        ^(?:our|my|notre|nos|mon|ma|mes) (?!(?:husband|wife|spouse|partner|mom|mum|mother|dad|father|parents|son|daughter|kids?|\#
        brother|sister|tenants?|neighbou?rs?|landlord|boss|name|address|mari|femme|conjointe?|mère|père|fils|fille|enfants?|\#
        frère|sœur|soeur|locataires?|voisine?s?|propriétaire|nom|adresse)\#(end))(?=\p{L})
        """#,
        anyCase: true
    )
    private static let pleaseLast = pattern(
        #"[ ,]+(?:please|pls|plz|thanks|thank you|thx|merci|svp|stp|s['’]il vous plaît|s['’]il te plaît)[ !.?]*$"#,
        anyCase: true
    )
    /// Where a long sentence goes on to the next thing: "and the other one", "because it".
    private static let nextThing = pattern(
        #" (?:(?:but|because|mais|parce que?)|(?:and|so|et|donc) (?:i|i['’]m|we|we['’]re|it|it['’]s|they|there|there['’]s|"#
            + #"he|she|the|this|that|my|our|now|then|je|j['’]\p{L}+|on|nous|il|ils|elle|elles|ça|c['’]est|le|la|les|mon|ma|mes|"#
            + #"notre|nos))\#(end)"#,
        anyCase: true
    )
    private static let looseEnd = pattern(
        #"""
         (?:and|or|the|a|an|to|of|for|in|on|at|with|my|our|et|ou|le|la|les|un|une|des|de|du|à|au|pour|avec|mon|ma|mes|notre|\#
        nos)$
        """#,
        anyCase: true
    )

    private static let spaces = pattern(#"[\s\p{Z}\uFEFF]+"#)
    private static let letterOrDigit = pattern(#"[\p{L}\p{N}]"#)
    private static let notLetters = pattern(#"[^\p{L}\p{N}]"#)
    private static let oneLetter = pattern(#"^\p{L}$"#)
    private static let smallLetter = pattern(#"^\p{Ll}"#)
    private static let openingMarks = pattern(#"^[ "“”'’«»*\u2022\u00B7–-]+"#)
    private static let closingMarks = pattern(#"[ .,!?]+$"#)
    private static let askedTail = pattern(#"[ .,!?;:…–"”»-]+$"#)
    private static let saidTail = pattern(#"[ .,!;:–"”»-]+$"#)
    private static let cutTail = pattern(#"[ ,;:–-]+$"#)
    private static let betweenWords = pattern(#"[^\p{L}\p{N}]+"#)
    private static let webAddress = pattern(#"^\S+://"#)

    /// Every pattern is written out above and compiled by `TaskNameTests`.
    private static func pattern(_ source: String, anyCase: Bool = false) -> NSRegularExpression {
        // swiftlint:disable:next force_try
        try! NSRegularExpression(pattern: source, options: anyCase ? .caseInsensitive : [])
    }

    private static func all(_ text: String) -> NSRange { NSRange(location: 0, length: (text as NSString).length) }

    private static func says(_ pattern: NSRegularExpression, in text: String) -> Bool {
        pattern.firstMatch(in: text, range: all(text)) != nil
    }

    private static func replacing(_ pattern: NSRegularExpression, in text: String, with template: String) -> String {
        pattern.stringByReplacingMatches(in: text, range: all(text), withTemplate: template)
    }

    private static func without(_ patterns: NSRegularExpression..., in text: String) -> String {
        without(patterns, in: text)
    }

    private static func without(_ patterns: [NSRegularExpression], in text: String) -> String {
        patterns.reduce(text) { left, pattern in replacing(pattern, in: left, with: "") }
    }

    private static func saysSomething(_ text: String) -> Bool {
        text.utf16.count >= 6 && text.split(separator: " ").filter { says(letterOrDigit, in: String($0)) }.count >= 2
    }

    /// Without these marks at its end.
    private static func trimmed(_ text: String, _ marks: String) -> String {
        var left = Substring(text)
        while let last = left.last, marks.contains(last) { left.removeLast() }
        return String(left)
    }

    private static func sentences(_ text: String) -> [String] {
        var found: [String] = []
        var lines: [[String]] = []
        for typed in text.split(whereSeparator: \.isNewline) {
            let line = replacing(spaces, in: String(typed), with: " ").split(separator: " ").map(String.init)
            guard let first = line.first else { continue }
            // A line that goes on in small letters is one sentence, however it was typed.
            if !lines.isEmpty, says(smallLetter, in: first) {
                lines[lines.count - 1] += line
            } else {
                lines.append(line)
            }
        }
        for line in lines {
            var current = ""
            for word in line {
                current += current.isEmpty ? word : " " + word
                let closed = trimmed(word, "\"”’')")
                let stem = trimmed(closed, ".!?…")
                if stem == closed { continue }
                let bare = without(notLetters, in: stem.lowercased())
                if closed == stem + "." && (shortWords.contains(bare) || says(oneLetter, in: bare)) { continue }
                found.append(current)
                current = ""
            }
            if !current.isEmpty { found.append(current) }
        }
        return found
    }

    /// Without a greeting, and a name that is spoken to.
    private static func ungreeted(_ sentence: String) -> String {
        let left = without(openingMarks, in: sentence)
        let greeted = without(greetingByName, greeting, in: left)
        return greeted == left ? left : without(spokenTo, in: greeted)
    }

    /// Without who writes and small talk in front, too.
    private static func plain(_ sentence: String) -> String {
        var left = ungreeted(sentence)
        for _ in 0..<2 { left = without(whoThen, hereThen, smallTalk, in: left) }
        return left.trimmingCharacters(in: .whitespaces)
    }

    private static func asked(_ sentence: String) -> String {
        var left = sentence
        for _ in 0..<2 {
            for opener in asking {
                let next = without(opener, in: left)
                if next != left && saysSomething(next) { left = next }
            }
        }
        let bare = without(ours, in: left)
        return saysSomething(bare) ? bare : left
    }

    /// The first `units` of a text, and never half an emoji at the end.
    private static func start(of text: NSString, units: Int) -> NSString {
        let isHalf = units > 0 && UTF16.isLeadSurrogate(text.character(at: units - 1))
        return text.substring(to: isHalf ? units - 1 : units) as NSString
    }

    /// The start of a name that is too long for a line, cut where a thought ends.
    static func shortened(_ text: String) -> String {
        let whole = text as NSString
        guard whole.length > nameMax else { return text }
        let long = start(of: whole, units: nameMax)
        let comma = [", ", "; ", " - "]
            .map { long.range(of: $0, options: .backwards) }
            .filter { $0.location != NSNotFound }
            .map(\.location).max() ?? 0
        if comma >= clauseMin { return long.substring(to: comma) }
        let next = nextThing.matches(in: long as String, range: NSRange(location: 0, length: long.length)).last
        if let next, next.range.location >= clauseMin { return long.substring(to: next.range.location) }
        let space = start(of: whole, units: nameMax - 1).range(of: " ", options: .backwards).location
        let cut = space == NSNotFound || space == 0 ? nameMax - 1 : space
        return without(looseEnd, looseEnd, cutTail, in: start(of: whole, units: cut) as String) + "…"
    }

    private static func finished(_ text: String, wasAsked: Bool) -> String {
        let polite = without(pleaseLast, in: text)
        let bare = without(wasAsked ? askedTail : saidTail, in: saysSomething(polite) ? polite : text)
        let short = shortened(bare)
        return says(webAddress, in: short) ? short : short.prefix(1).uppercased() + short.dropFirst()
    }

    /// The short name, or "" when there are no words to make one from.
    static func fromText(_ text: String) -> String {
        let whole = replacing(spaces, in: text, with: " ").trimmingCharacters(in: .whitespaces)
        guard !whole.isEmpty else { return "" }
        let said = sentences(text).map(plain).filter { !without(closingMarks, in: $0).isEmpty }
        let about = said.filter { sentence in
            let bare = without(closingMarks, in: sentence)
            return saysSomething(bare) && !(manners + who).contains { says($0, in: bare) }
        }
        let picked = about.first { !says(besideThePoint, in: without(closingMarks, in: $0)) }
            ?? about.first ?? said.first ?? whole
        let name = asked(picked)
        return finished(name, wasAsked: name != picked)
    }

    private static func plainWords(_ text: String) -> [Substring] {
        replacing(betweenWords, in: text.lowercased(), with: " ").split(separator: " ")
    }

    /// Whether a customer's text says more than the task's name does, and is worth showing under it.
    /// "Hi, we have no hot water" says no more than "No hot water".
    static func saysMore(_ text: String, than name: String) -> Bool {
        if text.trimmingCharacters(in: .whitespacesAndNewlines) == name.trimmingCharacters(in: .whitespacesAndNewlines) {
            return false
        }
        guard name == fromText(text) else { return true }
        let said = sentences(text).filter { !without(closingMarks, in: plain($0)).isEmpty }
        let start = ungreeted(said.first ?? "")
        if said.count > 1 || says(whoThen, in: start) || says(hereThen, in: start) { return true }
        let written = plainWords(without(pleaseLast, in: text))
        let named = plainWords(name)
        return written.count - named.count > mannersMax || Array(written.suffix(named.count)) != named
    }
}

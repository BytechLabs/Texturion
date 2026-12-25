import Foundation

/// #689 A: the quick-add line.
///
///   "Fix furnace @rehman tomorrow 9am #urgent"
///
/// becomes a title, one person, a due time, a priority and labels. Nothing here
/// saves anything: it returns what it understood, and the screen shows that as a
/// preview the member confirms.
///
/// A hand port of `packages/shared/src/quick-add.ts`, run against
/// `packages/shared/vectors/quick-add.json`. The rules, in the order they bind,
/// are written out at the top of that file; this one only records where the
/// port differs in mechanism:
///
///  - no regular expressions. `\b` does not compile in a Swift regex literal and
///    a pattern copied across three languages is where this repository has been
///    bitten, so each shape (`9:30pm`, `3rd`, `2026-11-12`) is read by hand;
///  - the member's zone is a `TimeZone`, and the wall clock of an instant in it
///    comes from a `Calendar` set to that zone. All other date arithmetic is on
///    plain integers (days from civil), so it cannot drift with the device zone.
///
/// A word the parser is not sure of is always left in the title.

enum QuickAddPriority: String, Sendable, Equatable {
    case low
    case normal
    case high
    case urgent
}

struct QuickAddMember: Sendable, Equatable {
    let userId: String
    let name: String
}

struct QuickAddLabel: Sendable, Equatable {
    let id: String
    let name: String
}

struct QuickAddContext: Sendable {
    /// The instant the line is typed.
    let now: Date
    /// The zone of the member who is typing.
    let timeZone: TimeZone
    /// The member typing, for "@me".
    let selfUserId: String
    let members: [QuickAddMember]
    let labels: [QuickAddLabel]
}

struct QuickAddUnderstood: Sendable, Equatable {
    /// "assignee", "due", "priority" or "label".
    let kind: String
    /// The words as typed.
    let text: String
}

struct QuickAddResult: Sendable, Equatable {
    /// What is left once everything understood is taken out.
    let title: String
    /// In the order they were named.
    let assignees: [QuickAddMember]
    /// UTC instant, ISO 8601 with milliseconds, or nil.
    let dueAt: String?
    /// True when the line named a time of day.
    let dueHasTime: Bool
    let priority: QuickAddPriority?
    let labels: [QuickAddLabel]
    let understood: [QuickAddUnderstood]
    /// Words that looked like a mention or a label and matched nothing; they stay in the title.
    let ignored: [String]
}

private let priorityWords: [String: QuickAddPriority] = [
    "urgent": .urgent, "urgente": .urgent,
    "high": .high, "haute": .high, "elevee": .high,
    "low": .low, "basse": .low, "faible": .low,
    "normal": .normal, "normale": .normal,
]

private let weekdays: [String: Int] = [
    "sunday": 0, "sun": 0, "dimanche": 0,
    "monday": 1, "mon": 1, "lundi": 1,
    "tuesday": 2, "tue": 2, "tues": 2, "mardi": 2,
    "wednesday": 3, "wed": 3, "mercredi": 3,
    "thursday": 4, "thu": 4, "thur": 4, "thurs": 4, "jeudi": 4,
    "friday": 5, "fri": 5, "vendredi": 5,
    "saturday": 6, "sat": 6, "samedi": 6,
]

private let months: [String: Int] = [
    "jan": 1, "january": 1, "janvier": 1, "feb": 2, "february": 2, "fevrier": 2,
    "mar": 3, "march": 3, "mars": 3, "apr": 4, "april": 4, "avril": 4, "may": 5, "mai": 5,
    "jun": 6, "june": 6, "juin": 6, "jul": 7, "july": 7, "juillet": 7, "aug": 8, "august": 8, "aout": 8,
    "sep": 9, "sept": 9, "september": 9, "septembre": 9, "oct": 10, "october": 10, "octobre": 10,
    "nov": 11, "november": 11, "novembre": 11, "dec": 12, "december": 12, "decembre": 12,
]

private enum PartOfDay {
    case morning
    case afternoon
    case evening

    var hour: Int {
        switch self {
        case .morning: return 9
        case .afternoon: return 13
        case .evening: return 18
        }
    }
}

private let partWords: [String: PartOfDay] = [
    "morning": .morning, "matin": .morning,
    "afternoon": .afternoon, "apres-midi": .afternoon,
    "evening": .evening, "night": .evening, "soir": .evening,
]

private let todayWords: Set<String> = ["today", "aujourd'hui", "aujourdhui"]
private let tomorrowWords: Set<String> = ["tomorrow", "tmrw", "tmr", "demain"]
private let thisWords: Set<String> = ["this", "ce", "cet"]
private let inWords: Set<String> = ["in", "dans"]
private let oneWords: Set<String> = ["a", "an", "un", "une"]
private let andWords: Set<String> = ["and", "et", "&"]
private let untilWords: Set<String> = [
    "to", "through", "thru", "until", "till", "-", "–", "a", "au", "jusqu'a", "jusqu'au",
]
private let betweenWords: Set<String> = ["between", "entre"]
private let articleWords: Set<String> = ["the", "le"]

/// Words that go with the date or the time they stand in front of.
private let dateLeads: Set<String> = ["by", "for", "before", "due", "pour", "avant", "d'ici"]
/// The same, in front of a named day only: "turn the water on tomorrow".
private let namedDateLeads: Set<String> = ["on", "the", "le"]
private let timeLeads: Set<String> = ["at", "by", "around", "before", "avant", "vers"]
/// "Stop by friday" is a visit, not a deadline.
private let dropByWords: Set<String> = ["stop", "drop", "swing", "come", "pass", "go"]
/// What can follow "at 9" when 9 is an hour and not a street number.
private let afterHourWords: Set<String> = untilWords.union(["for", "with", "and", "on", "sharp"])

private let sendWords: Set<String> = ["send", "envoyer", "envoie", "envoyez", "envoyons"]
/// What follows a person who is sent somewhere, and not something sent to them.
private let afterSentWords: Set<String> = [
    "to", "over", "out", "back", "home", "there", "for", "at", "on", "with", "chez", "au", "aux", "pour",
    "avec", "sur",
]

private let defaultHour = 9
private let afternoonHour = 17

private struct Civil {
    var y: Int
    var m: Int
    var d: Int
}

private struct TimeOfDay {
    var h: Int
    var mi: Int
    /// Written with "am", so an afternoon or an evening leaves it alone.
    var am = false
}

private struct WallClock {
    var civil: Civil
    var clock: TimeOfDay
    var weekday: Int
}

// MARK: - Calendar arithmetic on plain integers

/// Days since 1970-01-01 of a civil date (proleptic Gregorian).
private func daysFromCivil(_ c: Civil) -> Int {
    let y = c.m <= 2 ? c.y - 1 : c.y
    let era = (y >= 0 ? y : y - 399) / 400
    let yoe = y - era * 400
    let mp = (c.m + 9) % 12
    let doy = (153 * mp + 2) / 5 + c.d - 1
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy
    return era * 146_097 + doe - 719_468
}

private func civilFromDays(_ days: Int) -> Civil {
    let z = days + 719_468
    let era = (z >= 0 ? z : z - 146_096) / 146_097
    let doe = z - era * 146_097
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365
    let y = yoe + era * 400
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100)
    let mp = (5 * doy + 2) / 153
    let d = doy - (153 * mp + 2) / 5 + 1
    let m = mp < 10 ? mp + 3 : mp - 9
    return Civil(y: m <= 2 ? y + 1 : y, m: m, d: d)
}

private func addDays(_ civil: Civil, _ days: Int) -> Civil {
    civilFromDays(daysFromCivil(civil) + days)
}

private func daysInMonth(_ y: Int, _ m: Int) -> Int {
    let next = m == 12 ? Civil(y: y + 1, m: 1, d: 1) : Civil(y: y, m: m + 1, d: 1)
    return daysFromCivil(next) - daysFromCivil(Civil(y: y, m: m, d: 1))
}

private func civilKey(_ c: Civil) -> Int {
    c.y * 10_000 + c.m * 100 + c.d
}

/// Milliseconds since the epoch of a UTC wall clock (what `Date.UTC` returns).
private func utcMillis(_ c: Civil, _ k: TimeOfDay) -> Int {
    ((daysFromCivil(c) * 24 + k.h) * 60 + k.mi) * 60_000
}

private func millis(of date: Date) -> Int {
    Int((date.timeIntervalSince1970 * 1000).rounded())
}

/// The wall clock of an instant (milliseconds) in a zone.
private func wallClock(_ instant: Int, _ zone: TimeZone) -> WallClock {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = zone
    let date = Date(timeIntervalSince1970: Double(instant) / 1000)
    let parts = calendar.dateComponents([.year, .month, .day, .hour, .minute, .weekday], from: date)
    return WallClock(
        civil: Civil(y: parts.year ?? 1970, m: parts.month ?? 1, d: parts.day ?? 1),
        clock: TimeOfDay(h: (parts.hour ?? 0) % 24, mi: parts.minute ?? 0),
        // Calendar counts Sunday as 1; the rules count it as 0.
        weekday: ((parts.weekday ?? 1) - 1 + 7) % 7
    )
}

private func offsetAt(_ instant: Int, _ zone: TimeZone) -> Int {
    let w = wallClock(instant, zone)
    return utcMillis(w.civil, w.clock) - (instant / 60_000) * 60_000
}

/// The instant (milliseconds) at which a zone's wall clock reads this civil
/// date and time.
private func zonedToInstant(_ civil: Civil, _ clock: TimeOfDay, _ zone: TimeZone) -> Int {
    let guess = utcMillis(civil, clock)
    var instant = guess - offsetAt(guess, zone)
    // Across a daylight-saving change the offset at the guess is not the offset
    // at the answer; one more step settles it.
    let corrected = guess - offsetAt(instant, zone)
    if corrected != instant { instant = corrected }
    return instant
}

private func isoString(_ instant: Int) -> String {
    let formatter = ISO8601DateFormatter()
    formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    formatter.timeZone = TimeZone(identifier: "UTC")
    return formatter.string(from: Date(timeIntervalSince1970: Double(instant) / 1000))
}

// MARK: - Words

private struct Word {
    /// As typed, for the preview and for the title.
    let raw: String
    /// Lower case, without accents or trailing sentence punctuation.
    let low: String
}

private func stripTail(_ text: String) -> String {
    var chars = Array(text)
    while let last = chars.last, ",.;!?)".contains(last) { chars.removeLast() }
    return String(chars)
}

private func fold(_ text: String) -> String {
    let plain = text.lowercased().replacingOccurrences(of: "’", with: "'")
    var out = String.UnicodeScalarView()
    for scalar in plain.decomposedStringWithCanonicalMapping.unicodeScalars
    where !(0x0300 ... 0x036F).contains(scalar.value) {
        out.append(scalar)
    }
    return String(out)
}

private func toWords(_ line: String) -> [Word] {
    line.split(whereSeparator: { $0.isWhitespace }).map { piece in
        let raw = String(piece)
        return Word(raw: raw, low: fold(stripTail(raw)))
    }
}

private func isDigit(_ c: Character) -> Bool {
    guard let v = c.asciiValue else { return false }
    return v >= 48 && v <= 57
}

/// The ASCII digits at the start of `chars`, from `from`.
private func leadingDigits(_ chars: [Character], from: Int = 0) -> (value: Int, count: Int) {
    var value = 0
    var count = 0
    var i = from
    while i < chars.count, isDigit(chars[i]) {
        // Capped so a very long run cannot overflow; the callers reject long runs.
        if count < 12 { value = value * 10 + Int(chars[i].asciiValue! - 48) }
        count += 1
        i += 1
    }
    return (value, count)
}

private func lowWord(_ words: [Word], _ i: Int) -> String {
    i >= 0 && i < words.count ? words[i].low : ""
}

/// "9", "14": one or two digits and nothing else.
private func shortNumber(_ low: String) -> Int? {
    let chars = Array(low)
    let digits = leadingDigits(chars)
    return digits.count >= 1 && digits.count <= 2 && digits.count == chars.count ? digits.value : nil
}

/// An hour alone, read the way a trade day is read.
private func parseBareHour(_ low: String) -> TimeOfDay? {
    guard let hour = shortNumber(low), hour >= 1, hour <= 23 else { return nil }
    return TimeOfDay(h: hour <= 6 ? hour + 12 : hour, mi: 0)
}

private struct ClockHit {
    let clock: TimeOfDay
    let words: Int
    /// "9h": a time only with something beside it that says so.
    var loose = false
}

/// The time of day that starts at `i`: 9am, "9 am", 9:30pm, 14:00, noon, 9h30, "14 h 30".
private func clockAt(_ words: [Word], _ i: Int) -> ClockHit? {
    let low = lowWord(words, i)
    if low == "noon" || low == "midi" { return ClockHit(clock: TimeOfDay(h: 12, mi: 0), words: 1) }

    let chars = Array(low)
    let hourDigits = leadingDigits(chars)
    guard hourDigits.count >= 1, hourDigits.count <= 2 else { return nil }
    let hour = hourDigits.value
    let next = lowWord(words, i + 1)

    var rest = String(chars[hourDigits.count...])
    var minute = 0
    var hasMinutes = false
    if rest.hasPrefix(":") {
        let minuteDigits = leadingDigits(chars, from: hourDigits.count + 1)
        guard minuteDigits.count == 2 else { return nil }
        minute = minuteDigits.value
        hasMinutes = true
        rest = String(chars[(hourDigits.count + 3)...])
    }

    let halves = ["am", "a.m", "pm", "p.m"]
    let apartHalf = rest.isEmpty && halves.contains(next)
    let half = apartHalf ? next : rest
    if halves.contains(half) {
        if hour < 1 || hour > 12 || minute > 59 { return nil }
        let pm = half.hasPrefix("p")
        return ClockHit(
            clock: TimeOfDay(h: hour % 12 + (pm ? 12 : 0), mi: minute, am: !pm),
            words: apartHalf ? 2 : 1
        )
    }
    if hasMinutes {
        guard rest.isEmpty, hour <= 23, minute <= 59 else { return nil }
        return ClockHit(clock: TimeOfDay(h: hour, mi: minute), words: 1)
    }

    var count = 1
    if rest.hasPrefix("h") {
        let tail = Array(rest.dropFirst())
        let minuteDigits = leadingDigits(tail)
        guard tail.isEmpty || (tail.count == 2 && minuteDigits.count == 2) else { return nil }
        minute = minuteDigits.value
    } else if rest.isEmpty, ["h", "heure", "heures"].contains(next) {
        count = 2
        let last = lowWord(words, i + 2)
        if last.count == 2, let apart = shortNumber(last) {
            minute = apart
            count = 3
        }
    } else {
        return nil
    }
    let read = chars[0] == "0" ? TimeOfDay(h: hour, mi: 0) : parseBareHour(String(hour))
    guard let clock = read, minute <= 59 else { return nil }
    return ClockHit(clock: TimeOfDay(h: clock.h, mi: minute), words: count, loose: true)
}

/// "12", "3rd", "1er": a day of the month, 1 to 31.
private func ordinalDay(_ low: String) -> Int? {
    let chars = Array(low)
    let digits = leadingDigits(chars)
    guard digits.count >= 1, digits.count <= 2 else { return nil }
    let suffix = String(chars[digits.count...])
    guard ["", "st", "nd", "rd", "th", "er"].contains(suffix) else { return nil }
    return digits.value >= 1 && digits.value <= 31 ? digits.value : nil
}

/// Where the second half of "x to y" starts, when `j` is the word between them.
private func afterTo(_ words: [Word], first: Int, _ j: Int) -> Int? {
    let low = lowWord(words, j)
    let between = andWords.contains(low) && betweenWords.contains(lowWord(words, first - 1))
    return untilWords.contains(low) || between ? j + 1 : nil
}

/// "2026-11-12": four digits, two, two, with hyphens between.
private func parseIsoDate(_ low: String) -> (y: Int, m: Int, d: Int)? {
    let chars = Array(low)
    guard chars.count == 10, chars[4] == "-", chars[7] == "-" else { return nil }
    for (index, c) in chars.enumerated() where index != 4 && index != 7 && !isDigit(c) {
        return nil
    }
    let y = leadingDigits(chars, from: 0).value
    let m = leadingDigits(Array(chars[5 ..< 7])).value
    let d = leadingDigits(Array(chars[8 ..< 10])).value
    return (y, m, d)
}

private struct DayHit {
    var civil: Civil
    var words: Int
    /// A weekday or a date, and not "tomorrow" or "in 3 days".
    var named: Bool
}

private func weekdayOf(_ civil: Civil) -> Int {
    // 1970-01-01 was a Thursday.
    ((daysFromCivil(civil) + 4) % 7 + 7) % 7
}

private func nextMonday(_ today: WallClock) -> Int {
    let days = (8 - today.weekday) % 7
    return days == 0 ? 7 : days
}

/// "nov 12", "12 nov", "12th of november 2026": without a year, the next one from `from` on.
private func monthDateAt(_ words: [Word], _ i: Int, from: Civil) -> DayHit? {
    var count = 2
    var readMonth = months[lowWord(words, i)]
    var readDay = ordinalDay(lowWord(words, i + 1))
    if readMonth == nil || readDay == nil {
        readDay = ordinalDay(lowWord(words, i))
        if lowWord(words, i + 1) == "of" { count = 3 }
        readMonth = months[lowWord(words, i + count - 1)]
    }
    guard let month = readMonth, let day = readDay else { return nil }
    let typed = Array(lowWord(words, i + count))
    let year = leadingDigits(typed)
    if typed.count == 4, year.count == 4, year.value / 100 == 20 {
        let civil = Civil(y: year.value, m: month, d: day)
        guard day <= daysInMonth(civil.y, month), civilKey(civil) >= civilKey(from) else { return nil }
        return DayHit(civil: civil, words: count + 1, named: true)
    }
    guard let civil = nextOccurrence(month, day, from) else { return nil }
    return DayHit(civil: civil, words: count, named: true)
}

private func amountOf(_ low: String) -> Int? {
    if oneWords.contains(low) { return 1 }
    let chars = Array(low)
    let digits = leadingDigits(chars)
    guard digits.count >= 1, digits.count <= 3, digits.count == chars.count, digits.value >= 1 else {
        return nil
    }
    return digits.value
}

/// The day that starts at `i`. A bare weekday or date is the next one after `from`.
private func dayAt(_ words: [Word], _ i: Int, today: WallClock, from: Civil) -> DayHit? {
    func low(_ offset: Int) -> String { lowWord(words, i + offset) }
    func relative(_ days: Int, _ count: Int) -> DayHit {
        DayHit(civil: addDays(today.civil, days), words: count, named: false)
    }
    let w = low(0)

    if todayWords.contains(w) { return relative(0, 1) }
    if tomorrowWords.contains(w) { return relative(1, 1) }
    if w == "apres-demain" { return relative(2, 1) }
    if w == "apres", low(1) == "demain" { return relative(2, 2) }
    if w == "day", low(1) == "after", low(2) == "tomorrow" {
        var hit = relative(2, 3)
        hit.named = low(-1) == "the"
        return hit
    }
    if w == "next", low(1) == "week" { return relative(nextMonday(today), 2) }
    if w == "semaine", low(1) == "prochaine" { return relative(nextMonday(today), 2) }
    if w == "la", low(1) == "semaine", low(2) == "prochaine" { return relative(nextMonday(today), 3) }

    func inNextWeek(_ weekday: Int, _ count: Int) -> DayHit {
        var hit = relative(nextMonday(today) + (weekday + 6) % 7, count)
        hit.named = true
        return hit
    }
    let second = weekdays[low(1)]
    if w == "next", let second { return inNextWeek(second, 2) }
    let isThis = thisWords.contains(w)
    if let named = isThis ? second : weekdays[w] {
        let count = isThis ? 2 : 1
        if low(count) == "prochain" { return inNextWeek(named, count + 1) }
        let the = articleWords.contains(low(count)) ? 1 : 0
        if var date = monthDateAt(words, i + count + the, from: today.civil) {
            date.words += count + the
            return date
        }
        let ahead = (named - weekdayOf(from) + 7) % 7
        return DayHit(civil: addDays(from, ahead == 0 ? 7 : ahead), words: count, named: true)
    }

    if inWords.contains(w), let n = amountOf(low(1)) {
        if ["day", "days", "jour", "jours"].contains(low(2)) { return relative(n, 3) }
        if ["week", "weeks", "semaine", "semaines"].contains(low(2)) { return relative(n * 7, 3) }
    }

    if let iso = parseIsoDate(w) {
        guard iso.m >= 1, iso.m <= 12, iso.d >= 1, iso.d <= daysInMonth(iso.y, iso.m) else { return nil }
        return DayHit(civil: Civil(y: iso.y, m: iso.m, d: iso.d), words: 1, named: true)
    }
    return monthDateAt(words, i, from: from)
}

private func partAt(_ words: [Word], _ i: Int) -> (part: PartOfDay, words: Int)? {
    if lowWord(words, i) == "apres", lowWord(words, i + 1) == "midi" { return (.afternoon, 2) }
    guard let part = partWords[lowWord(words, i)] else { return nil }
    return (part, 1)
}

private struct DateHit {
    enum When {
        case day(Civil, PartOfDay?)
        case instant(Int)
    }

    let when: When
    let words: Int
    var named = false
}

/// The date that starts at `i`, if any, with the part of the day after it.
private func dateAt(_ words: [Word], _ i: Int, today: WallClock, now: Int) -> DateHit? {
    let low = lowWord(words, i)
    if low == "tonight" { return DateHit(when: .day(today.civil, .evening), words: 1) }
    if thisWords.contains(low), let part = partAt(words, i + 1) {
        return DateHit(when: .day(today.civil, part.part), words: 1 + part.words)
    }
    if inWords.contains(low), let n = amountOf(lowWord(words, i + 1)) {
        let unit = lowWord(words, i + 2)
        if ["minute", "minutes", "min", "mins"].contains(unit) {
            return DateHit(when: .instant(now + n * 60_000), words: 3)
        }
        if ["hour", "hours", "hr", "hrs", "heure", "heures", "h"].contains(unit) {
            return DateHit(when: .instant(now + n * 3_600_000), words: 3)
        }
    }
    guard let day = dayAt(words, i, today: today, from: today.civil) else { return nil }
    let part = partAt(words, i + day.words)
    return DateHit(when: .day(day.civil, part?.part), words: day.words + (part?.words ?? 0), named: day.named)
}

/// "tuesday to thursday", "nov 12 to 14", "du 12 au 14 novembre": the last day, and how many words.
private func dateRangeAt(_ words: [Word], _ i: Int, today: WallClock) -> (last: Civil, words: Int)? {
    func the(_ j: Int) -> Int { articleWords.contains(lowWord(words, j)) ? j + 1 : j }
    if let firstDay = ordinalDay(lowWord(words, i)), let second = afterTo(words, first: i, i + 1),
       let lastDay = ordinalDay(lowWord(words, the(second))), lastDay > firstDay,
       let end = monthDateAt(words, the(second), from: today.civil) {
        return (end.civil, the(second) + end.words - i)
    }

    guard let start = dayAt(words, i, today: today, from: today.civil) else { return nil }
    let from = start.civil
    guard let j = afterTo(words, first: i, i + start.words) else { return nil }
    if let end = dayAt(words, the(j), today: today, from: from) {
        return civilKey(end.civil) > civilKey(from) ? (end.civil, the(j) + end.words - i) : nil
    }
    guard months[lowWord(words, i)] != nil, let lastDay = ordinalDay(lowWord(words, j)),
          lastDay > from.d, lastDay <= daysInMonth(from.y, from.m) else { return nil }
    return (Civil(y: from.y, m: from.m, d: lastDay), j + 1 - i)
}

/// "9am to 11am", "2 to 4pm", "de 9h à 11h": the first time, and how many words.
private func clockRangeAt(_ words: [Word], _ i: Int, besideDate: Bool) -> (clock: TimeOfDay, words: Int)? {
    let start = clockAt(words, i)
    let bare = start == nil ? parseBareHour(lowWord(words, i)) : nil
    if start == nil, bare == nil { return nil }
    guard let j = afterTo(words, first: i, i + (start?.words ?? 1)) else { return nil }
    let end = clockAt(words, j)
    let endHour = parseBareHour(lowWord(words, j))
    if let start {
        if end == nil, endHour == nil { return nil }
        return (start.clock, j + (end?.words ?? 1) - i)
    }
    if let end, let hour = shortNumber(lowWord(words, i)) {
        let sameHalf = hour < 12 && hour + 12 <= end.clock.h
        return (TimeOfDay(h: sameHalf ? hour + 12 : hour, mi: 0), j + end.words - i)
    }
    let sure = besideDate || lowWord(words, i - 1) == "at"
    guard sure, endHour != nil, let first = bare else { return nil }
    return (first, j + 1 - i)
}

/// The next time this month and day come round, today included; nil when no year has it.
private func nextOccurrence(_ month: Int, _ day: Int, _ today: Civil) -> Civil? {
    for year in today.y ... (today.y + 4) {
        if day > daysInMonth(year, month) { continue }
        let candidate = Civil(y: year, m: month, d: day)
        if civilKey(candidate) >= civilKey(today) { return candidate }
    }
    return nil
}

/// A tag that is a reference (`t-142`, `contact-1a2b3c4d`, `conv-1a2b3c4d`),
/// never a label. `tag` is already lower case.
private func isReferenceTag(_ tag: String) -> Bool {
    let chars = Array(tag)
    func hex8(_ from: Int) -> Bool {
        guard chars.count == from + 8 else { return false }
        for c in chars[from...] {
            guard let v = c.asciiValue, (v >= 48 && v <= 57) || (v >= 97 && v <= 102) else {
                return false
            }
        }
        return true
    }
    if tag.hasPrefix("t-") {
        let digits = leadingDigits(chars, from: 2)
        return digits.count >= 1 && digits.count <= 9 && 2 + digits.count == chars.count
    }
    if tag.hasPrefix("contact-") { return hex8(8) }
    if tag.hasPrefix("conv-") { return hex8(5) }
    return false
}

private func nameParts(_ member: QuickAddMember) -> [String] {
    fold(member.name).split(whereSeparator: { $0.isWhitespace }).map(String.init)
}

/// The one member the query names, or nil when it names none or several.
private func matchMember(_ members: [QuickAddMember], _ query: String) -> QuickAddMember? {
    let exactFirst = members.filter { nameParts($0).first == query }
    if exactFirst.count == 1 { return exactFirst[0] }
    let starts = members.filter { member in nameParts(member).contains { $0.hasPrefix(query) } }
    if starts.count == 1 { return starts[0] }
    let whole = members.filter { nameParts($0).joined().hasPrefix(query) }
    return whole.count == 1 ? whole[0] : nil
}

/// A teammate written in full, or by a first name only one of them has.
private func memberNamedAt(
    _ words: [Word], _ i: Int, _ members: [QuickAddMember]
) -> (member: QuickAddMember, words: Int)? {
    guard i < words.count else { return nil }
    for member in members {
        let parts = nameParts(member)
        guard parts.count > 1, i + parts.count <= words.count else { continue }
        if words[i ..< (i + parts.count)].map(\.low) == parts { return (member, parts.count) }
    }
    let first = members.filter { nameParts($0).first == words[i].low }
    return first.count == 1 ? (first[0], 1) : nil
}

/// The teammates sent somewhere by the "send" at `i`, and how many words name them.
private func sentAt(
    _ words: [Word], _ i: Int, _ members: [QuickAddMember], endsAt: (Int) -> Bool
) -> (people: [QuickAddMember], words: Int)? {
    var people: [QuickAddMember] = []
    var j = i + 1
    while true {
        guard let named = memberNamedAt(words, j, members) else { return nil }
        people.append(named.member)
        j += named.words
        if andWords.contains(lowWord(words, j)) {
            j += 1
        } else if !words[j - 1].raw.hasSuffix(",") || memberNamedAt(words, j, members) == nil {
            break
        }
    }
    let sent = j >= words.count
        || afterSentWords.contains(words[j].low)
        || words[j].raw.lowercased() == "à"
        || endsAt(j)
    return sent ? (people, j - i - 1) : nil
}

/// "at 9", unless a street name follows.
private func bareHourAt(_ words: [Word], _ i: Int, dateFollows: (Int) -> Bool) -> ClockHit? {
    guard let clock = parseBareHour(words[i].low) else { return nil }
    let after = lowWord(words, i + 1)
    let alone = i + 1 >= words.count
        || words[i].raw != words[i].low
        || after.hasPrefix("@")
        || after.hasPrefix("#")
        || afterHourWords.contains(after)
        || dateFollows(i + 1)
    return alone ? ClockHit(clock: clock, words: 1) : nil
}

private func isDateLead(_ low: String, named: Bool) -> Bool {
    dateLeads.contains(low) || (named && namedDateLeads.contains(low))
}

// MARK: - The parse

func parseQuickAdd(_ line: String, _ ctx: QuickAddContext) -> QuickAddResult {
    let words = toWords(line)
    let now = millis(of: ctx.now)
    let today = wallClock(now, ctx.timeZone)

    var kept: [String?] = words.map { Optional($0.raw) }
    var understood: [QuickAddUnderstood] = []
    var ignored: [String] = []
    var labels: [QuickAddLabel] = []
    var assignees: [QuickAddMember] = []
    var priority: QuickAddPriority?
    var mentionedAt = -2

    var dateHit: DateHit?
    var dateText = ""
    var dateEnd = -1
    var ranged = false
    var clock: TimeOfDay?
    var clockText = ""
    var clockWords = 0 ..< 0

    func textOf(_ from: Int, _ count: Int) -> String {
        words[from ..< (from + count)].map(\.raw).joined(separator: " ")
    }
    func take(_ from: Int, _ count: Int) -> String {
        for k in from ..< (from + count) { kept[k] = nil }
        return textOf(from, count)
    }
    func assign(_ member: QuickAddMember) {
        if !assignees.contains(where: { $0.userId == member.userId }) { assignees.append(member) }
    }
    /// Where the date or time at `at` starts, once the small words in front are counted in.
    func withLeads(_ at: Int, _ leads: (String) -> Bool) -> Int {
        var from = at
        while from > 0, at - from < 2, kept[from - 1] != nil, leads(words[from - 1].low) {
            if words[from - 1].low == "by", dropByWords.contains(lowWord(words, from - 2)) { break }
            from -= 1
        }
        return from
    }
    /// Whether a date starts at `at`, counting the small words in front of it.
    func dateFollows(_ at: Int) -> Bool {
        for j in at ..< (at + 3) {
            if dateAt(words, j, today: today, now: now) != nil { return true }
            if !isDateLead(lowWord(words, j), named: true) { return false }
        }
        return false
    }

    var i = 0
    while i < words.count {
        let word = words[i]
        let low = word.low

        if low.hasPrefix("@"), low.count > 1 {
            let query = String(low.dropFirst())
            let found: QuickAddMember?
            if query == "me" || query == "moi" {
                found = ctx.members.first { $0.userId == ctx.selfUserId }
            } else {
                found = matchMember(ctx.members, query)
            }
            if let found {
                if mentionedAt == i - 2, andWords.contains(lowWord(words, i - 1)) { kept[i - 1] = nil }
                mentionedAt = i
                assign(found)
                understood.append(QuickAddUnderstood(kind: "assignee", text: take(i, 1)))
            } else {
                ignored.append(word.raw)
            }
            i += 1
            continue
        }

        if low.hasPrefix("#"), low.count > 1 {
            let tag = String(low.dropFirst())
            if isReferenceTag(tag) {
                i += 1
                continue
            }
            if let value = priorityWords[tag] {
                if priority == nil {
                    priority = value
                    understood.append(QuickAddUnderstood(kind: "priority", text: take(i, 1)))
                }
                i += 1
                continue
            }
            if let label = ctx.labels.first(where: { fold($0.name) == tag }) {
                if !labels.contains(where: { $0.id == label.id }) {
                    labels.append(label)
                    understood.append(QuickAddUnderstood(kind: "label", text: take(i, 1)))
                } else {
                    _ = take(i, 1)
                }
            } else {
                ignored.append(word.raw)
            }
            i += 1
            continue
        }

        if sendWords.contains(low),
           let sent = sentAt(words, i, ctx.members, endsAt: { dateFollows($0) || clockAt(words, $0) != nil }) {
            sent.people.forEach { assign($0) }
            understood.append(QuickAddUnderstood(kind: "assignee", text: textOf(i + 1, sent.words)))
            i += 1 + sent.words
            continue
        }

        if dateHit == nil {
            if let range = dateRangeAt(words, i, today: today) {
                dateHit = DateHit(when: .day(range.last, nil), words: range.words, named: true)
                dateText = textOf(i, range.words)
                // The times belong to every day of it, so they stay with it.
                for k in clockWords { kept[k] = words[k].raw }
                clock = nil
                clockText = ""
                ranged = true
                i += range.words
                continue
            }
            if let hit = dateAt(words, i, today: today, now: now) {
                let from = withLeads(i) { isDateLead($0, named: hit.named) }
                dateHit = hit
                i += hit.words
                dateText = take(from, i - from)
                dateEnd = i
                continue
            }
        }

        if clock == nil, !ranged {
            if let range = clockRangeAt(words, i, besideDate: dateEnd == i) {
                clock = range.clock
                clockText = textOf(i, range.words)
                i += range.words
                continue
            }
            let afterAt = i > 0 && kept[i - 1] != nil && words[i - 1].low == "at"
            var hit = clockAt(words, i)
            if hit == nil, afterAt { hit = bareHourAt(words, i, dateFollows: dateFollows) }
            if let hit {
                let accented = i > 0 && words[i - 1].raw.lowercased() == "à"
                let from = withLeads(i) { timeLeads.contains($0) || ($0 == "a" && (accented || hit.loose)) }
                if !hit.loose || from < i || dateEnd == i || dateFollows(i + hit.words) {
                    clock = hit.clock
                    i += hit.words
                    clockText = take(from, i - from)
                    clockWords = from ..< i
                    continue
                }
            }
        }
        i += 1
    }

    var dueAt: String?
    var dueHasTime = false
    if dateHit != nil || clock != nil {
        var instant: Int
        switch dateHit?.when {
        case let .instant(value):
            instant = value
            dueHasTime = true
            if let clock {
                instant = zonedToInstant(wallClock(instant, ctx.timeZone).civil, clock, ctx.timeZone)
            }
        case let .day(civil, part):
            let isToday = civilKey(civil) == civilKey(today.civil)
            var at = clock
            if let part {
                if let typed = clock {
                    if typed.h < 12, !typed.am, part != .morning { at = TimeOfDay(h: typed.h + 12, mi: typed.mi) }
                } else {
                    let usual = TimeOfDay(h: part.hour, mi: 0)
                    // "this morning" typed after it is only today.
                    if !isToday || zonedToInstant(civil, usual, ctx.timeZone) > now { at = usual }
                }
            }
            dueHasTime = at != nil
            instant = zonedToInstant(civil, at ?? TimeOfDay(h: defaultHour, mi: 0), ctx.timeZone)
            if at == nil, isToday, instant <= now {
                instant = zonedToInstant(civil, TimeOfDay(h: afternoonHour, mi: 0), ctx.timeZone)
            }
        case nil:
            let at = clock ?? TimeOfDay(h: defaultHour, mi: 0)
            instant = zonedToInstant(today.civil, at, ctx.timeZone)
            if instant <= now {
                instant = zonedToInstant(addDays(today.civil, 1), at, ctx.timeZone)
            }
            dueHasTime = true
        }
        dueAt = isoString(instant)
        understood.append(
            QuickAddUnderstood(
                kind: "due",
                text: [dateText, clockText].filter { !$0.isEmpty }.joined(separator: " ")
            )
        )
    }

    let title = kept.compactMap { $0 }.joined(separator: " ")
    return QuickAddResult(
        title: title,
        assignees: assignees,
        dueAt: dueAt,
        dueHasTime: dueHasTime,
        priority: priority,
        labels: labels,
        understood: understood,
        ignored: ignored
    )
}

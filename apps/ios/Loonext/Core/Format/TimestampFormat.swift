import Foundation

/// #720: which words a date or time is shown in. Hand-port of
/// `packages/shared/src/timestamp-shape.ts`; `TimestampShapeTests` runs it against
/// `packages/shared/vectors/timestamp-shape.json`.
///
/// Calendar days are counted in the reader's zone, so a text from 11 PM last night is
/// "yesterday" even when it was four hours ago.
enum TimestampBucket: String {
    case now
    case minutesAgo
    case today
    case yesterday
    case tomorrow
    case thisWeek
    case thisYear
    case older
}

struct TimestampShape: Equatable {
    let bucket: TimestampBucket
    /// Whole minutes ago; set only for `.minutesAgo`, 0 otherwise.
    let minutes: Int
}

func timestampShape(atMs: Int64, nowMs: Int64, timeZone: TimeZone) -> TimestampShape {
    let ago = nowMs - atMs
    if abs(ago) < 60_000 { return TimestampShape(bucket: .now, minutes: 0) }
    if ago > 0 && ago < 3_600_000 {
        return TimestampShape(bucket: .minutesAgo, minutes: Int(ago / 60_000))
    }
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = timeZone
    let at = Date(timeIntervalSince1970: Double(atMs) / 1000)
    let now = Date(timeIntervalSince1970: Double(nowMs) / 1000)
    let daysAgo = calendar.dateComponents(
        [.day],
        from: calendar.startOfDay(for: at),
        to: calendar.startOfDay(for: now)
    ).day ?? 0
    let bucket: TimestampBucket
    if daysAgo == 0 {
        bucket = .today
    } else if daysAgo == 1 {
        bucket = .yesterday
    } else if daysAgo == -1 {
        bucket = .tomorrow
    } else if abs(daysAgo) < 7 {
        bucket = .thisWeek
    } else if calendar.component(.year, from: at) == calendar.component(.year, from: now) {
        bucket = .thisYear
    } else {
        bucket = .older
    }
    return TimestampShape(bucket: bucket, minutes: 0)
}

/// #720: the ONE place this app draws a date or a time a person reads.
///
/// The label comes from `timestampShape` ("now", "12m", "3:42 PM", "Yesterday", "Sat",
/// "Sep 9", "Sep 9, 2025"); `exact` is the full moment with its zone
/// ("Tue, Nov 10, 2026, 3:42 PM EST") for a long-press and for VoiceOver.
/// `TimestampGuardTests` fails on any other file drawing a date itself.
enum TimestampFormat {
    /// `clock` is `long` that never says an age, for times that are read against each other.
    enum Style {
        case short
        case long
        case clock
        /// A planned time days away, inside a sentence: "until Sun 8 AM", with the minutes
        /// only when there are some, the weekday where `long` says "Tomorrow", and no year.
        case schedule
    }

    private static func isFrench(_ locale: String?) -> Bool {
        (locale ?? UiLocaleStore.readerLocale) == MessageLocale.frCA
    }

    /// English names come from `en_US` and French from `fr_CA`; the patterns are
    /// explicit so the names are all the locale decides.
    private static func formatter(
        _ locale: String?, _ timeZone: TimeZone, english: String, french: String
    ) -> DateFormatter {
        let formatter = DateFormatter()
        formatter.timeZone = timeZone
        // No locale means the reader's, as on Android, never English by default.
        if isFrench(locale ?? UiLocaleStore.readerLocale) {
            formatter.locale = Locale(identifier: "fr_CA")
            formatter.dateFormat = french
        } else {
            formatter.locale = Locale(identifier: "en_US")
            formatter.dateFormat = english
        }
        return formatter
    }

    private static func draw(
        _ date: Date, _ locale: String?, _ timeZone: TimeZone, english: String, french: String
    ) -> String {
        formatter(locale, timeZone, english: english, french: french).string(from: date)
    }

    /// "Eastern Time" for "America/Toronto"; a zone this phone does not know stays as it is.
    static func timezoneName(_ identifier: String, locale: String? = nil) -> String {
        let reader = Locale(identifier: isFrench(locale) ? "fr_CA" : "en_US")
        return TimeZone(identifier: identifier)?.localizedName(for: .generic, locale: reader)
            ?? identifier
    }

    /// "Pacific Time" for "America/Los_Angeles", to start a line with.
    static func timezoneTitle(_ identifier: String, locale: String? = nil) -> String {
        // iOS can add its own bracket: "Central Time (Canada)" for Winnipeg.
        let name = timezoneName(identifier, locale: locale)
            .replacingOccurrences(of: #" \(.*\)$"#, with: "", options: .regularExpression)
        // French writes these names in lower case.
        return "\(name.prefix(1).uppercased())\(name.dropFirst())"
    }

    /// "Pacific Time (Los Angeles)" for "America/Los_Angeles".
    static func timezoneLabel(_ identifier: String, locale: String? = nil) -> String {
        let city = (identifier.split(separator: "/").last.map(String.init) ?? identifier)
            .replacingOccurrences(of: "_", with: " ")
        return "\(timezoneTitle(identifier, locale: locale)) (\(city))"
    }

    /// "December 2026", or "décembre 2026".
    static func monthAndYear(_ date: Date, locale: String? = nil, timeZone: TimeZone = .current) -> String {
        draw(date, locale, timeZone, english: "MMMM yyyy", french: "MMMM yyyy")
    }

    /// "Mar", or "mars".
    static func shortMonth(_ date: Date, locale: String? = nil, timeZone: TimeZone = .current) -> String {
        draw(date, locale, timeZone, english: "MMM", french: "MMM")
    }

    static func monthAndDay(
        _ date: Date, locale: String? = nil, timeZone: TimeZone = .current, dayFirstInEnglish: Bool = false
    ) -> String {
        draw(date, locale, timeZone, english: dayFirstInEnglish ? "d MMMM" : "MMMM d", french: "d MMMM")
    }

    /// "Aug 12", or "12 août". `includeYear` is for a day too far off to go without one.
    static func shortDate(
        _ date: Date, includeYear: Bool = false, locale: String? = nil, timeZone: TimeZone = .current
    ) -> String {
        if includeYear {
            return draw(date, locale, timeZone, english: "MMM d, yyyy", french: "d MMM yyyy")
        }
        return draw(date, locale, timeZone, english: "MMM d", french: "d MMM")
    }

    static func weekdayDate(
        _ date: Date, includeYear: Bool, locale: String? = nil, timeZone: TimeZone = .current
    ) -> String {
        if includeYear {
            return draw(date, locale, timeZone, english: "EEE MMM d yyyy", french: "EEE d MMM yyyy")
        }
        return draw(date, locale, timeZone, english: "EEE MMM d", french: "EEE d MMM")
    }

    static func longDate(_ date: Date, locale: String? = nil, timeZone: TimeZone = .current) -> String {
        draw(date, locale, timeZone, english: "MMMM d, yyyy", french: "d MMMM yyyy")
    }

    static func longDate(_ iso: String?, locale: String? = nil, timeZone: TimeZone = .current) -> String? {
        parseWireTimestamp(iso).map { longDate($0, locale: locale, timeZone: timeZone) }
    }

    /// "9 h 30" is one time, so it never breaks over two lines.
    private static func unbroken(_ time: String) -> String {
        time.replacingOccurrences(of: " h", with: "\u{A0}h").replacingOccurrences(of: "h ", with: "h\u{A0}")
    }

    /// A time of day alone ("3:42 PM", "15 h 42"), for a clock that sits under a heading
    /// that names the day.
    static func clock(
        _ date: Date, locale: String? = nil, timeZone: TimeZone = .current
    ) -> String {
        unbroken(draw(date, locale, timeZone, english: "h:mm a", french: "H 'h' mm"))
    }

    /// "9 AM" or "5:30 PM", "9 h" or "17 h 30": the minutes show only when there are any.
    static func briefClock(_ date: Date, locale: String? = nil, timeZone: TimeZone = .current) -> String {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        if calendar.component(.minute, from: date) == 0 {
            return unbroken(draw(date, locale, timeZone, english: "h a", french: "H 'h'"))
        }
        return clock(date, locale: locale, timeZone: timeZone)
    }

    /// Two times of day in one line: "9 – 11 AM", "9:30 AM – 1:00 PM", "9 h – 11 h".
    static func clockRange(
        _ start: Date, _ end: Date, locale: String? = nil, timeZone: TimeZone = .current
    ) -> String {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        let onTheHour = calendar.component(.minute, from: start) == 0 && calendar.component(.minute, from: end) == 0
        let sameHalf = start < end
            && calendar.component(.hour, from: start) / 12 == calendar.component(.hour, from: end) / 12
        let hour = onTheHour ? "h" : "h:mm"
        let french = onTheHour ? "H 'h'" : "H 'h' mm"
        let first = draw(start, locale, timeZone, english: sameHalf ? hour : "\(hour) a", french: french)
        let last = draw(end, locale, timeZone, english: "\(hour) a", french: french)
        return "\(unbroken(first)) – \(unbroken(last))"
    }

    /// Two days in one line: "Dec 21 – 27", "Dec 28 – Jan 3", "21 – 27 déc.".
    static func dayRange(
        _ start: Date, _ end: Date, locale: String? = nil, timeZone: TimeZone = .current
    ) -> String {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        let oneMonth = calendar.isDate(start, equalTo: end, toGranularity: .month)
        let first = draw(start, locale, timeZone, english: "MMM d", french: oneMonth ? "d" : "d MMM")
        let last = draw(end, locale, timeZone, english: oneMonth ? "d" : "MMM d", french: "d MMM")
        return "\(first) – \(last)"
    }

    static func compactWallHour(_ hour: Int, locale: String?) -> String {
        if locale == MessageLocale.frCA { return "\(hour)\u{00A0}h" }
        let twelve = hour % 12 == 0 ? 12 : hour % 12
        let suffix = hour < 12 ? "AM" : "PM"
        return "\(twelve)\u{00A0}\(suffix)"
    }

    static func weekday(_ date: Date, locale: String? = nil, timeZone: TimeZone = .current) -> String {
        draw(date, locale, timeZone, english: "EEEE", french: "EEEE")
    }

    static func shortWeekday(_ date: Date, locale: String? = nil, timeZone: TimeZone = .current) -> String {
        draw(date, locale, timeZone, english: "EEE", french: "EEE")
    }

    /// "Thursday, December 24", or "jeudi 24 décembre".
    static func weekdayAndDay(_ date: Date, locale: String? = nil, timeZone: TimeZone = .current) -> String {
        draw(date, locale, timeZone, english: "EEEE, MMMM d", french: "EEEE d MMMM")
    }

    /// A bad or absent timestamp is blank, never "Invalid Date".
    static func label(
        _ iso: String?,
        style: Style = .short,
        locale: String? = nil,
        now: Date = Date(),
        timeZone: TimeZone = .current
    ) -> String {
        guard let date = parseWireTimestamp(iso) else { return "" }
        return label(date, style: style, locale: locale, now: now, timeZone: timeZone)
    }

    static func label(
        _ date: Date,
        style: Style = .short,
        locale: String? = nil,
        now: Date = Date(),
        timeZone: TimeZone = .current
    ) -> String {
        let words = locale ?? UiLocaleStore.readerLocale
        let isSchedule = style == .schedule
        let isExact = isSchedule || style == .clock
        let long = style != .short
        let shape = timestampShape(
            atMs: Int64((date.timeIntervalSince1970 * 1000).rounded()),
            nowMs: Int64((now.timeIntervalSince1970 * 1000).rounded()),
            timeZone: timeZone
        )
        let time = isSchedule
            ? briefClock(date, locale: locale, timeZone: timeZone)
            : clock(date, locale: locale, timeZone: timeZone)
        switch shape.bucket {
        case .now:
            return isExact ? time : AppStrings.translate(words, "time.now")
        case .minutesAgo:
            return isExact
                ? time
                : AppStrings.translate(words, "time.minutesAgo", ["count": String(shape.minutes)])
        case .today:
            return time
        case .yesterday:
            return long
                ? AppStrings.translate(words, "time.yesterdayAt", ["time": time])
                : AppStrings.translate(words, "time.yesterday")
        case .tomorrow:
            if isSchedule {
                return "\(draw(date, locale, timeZone, english: "EEE", french: "EEE")) \(time)"
            }
            return long
                ? AppStrings.translate(words, "time.tomorrowAt", ["time": time])
                : AppStrings.translate(words, "time.tomorrow")
        case .thisWeek:
            let day = draw(date, locale, timeZone, english: "EEE", french: "EEE")
            return long ? "\(day) \(time)" : day
        case .thisYear:
            let day = draw(date, locale, timeZone, english: "MMM d", french: "d MMM")
            return long ? "\(day), \(time)" : day
        case .older:
            let day = isSchedule
                ? draw(date, locale, timeZone, english: "MMM d", french: "d MMM")
                : draw(date, locale, timeZone, english: "MMM d, yyyy", french: "d MMM yyyy")
            return long ? "\(day), \(time)" : day
        }
    }

    /// A plain calendar date, "Aug 8, 2026" or "8 août 2026", in the reader's zone.
    /// Never a relative label. Blank when the timestamp does not parse.
    static func calendarDate(
        _ iso: String?, locale: String? = nil, timeZone: TimeZone = .current
    ) -> String {
        guard let date = parseWireTimestamp(iso) else { return "" }
        return draw(date, locale, timeZone, english: "MMM d, yyyy", french: "d MMM yyyy")
    }

    /// "EST", or "HNE" in French.
    static func zoneSign(_ date: Date, locale: String? = nil, timeZone: TimeZone) -> String {
        draw(date, locale, timeZone, english: "zzz", french: "zzz")
    }

    /// "Tue, Nov 10, 2026, 3:42 PM EST": weekday, date, time and zone.
    static func exact(
        _ iso: String?, locale: String? = nil, timeZone: TimeZone = .current
    ) -> String {
        guard let date = parseWireTimestamp(iso) else { return "" }
        let date1 = draw(
            date, locale, timeZone, english: "EEE, MMM d, yyyy", french: "EEE d MMM yyyy")
        let zone = zoneSign(date, locale: locale, timeZone: timeZone)
        return "\(date1), \(clock(date, locale: locale, timeZone: timeZone)) \(zone)"
    }

    /// What VoiceOver says: the visible label, then the exact time (the exact time alone
    /// for a compact "12m").
    static func spoken(
        _ iso: String?,
        locale: String? = nil,
        now: Date = Date(),
        timeZone: TimeZone = .current
    ) -> String {
        let exactText = exact(iso, locale: locale, timeZone: timeZone)
        if exactText.isEmpty { return "" }
        let labelText = label(iso, style: .long, locale: locale, now: now, timeZone: timeZone)
        // "12m" is read aloud as "12 m"; the exact time says the same thing in words.
        let isMinutes = labelText.hasSuffix("m") && Int(labelText.dropLast()) != nil
        return isMinutes ? exactText : "\(labelText), \(exactText)"
    }
}

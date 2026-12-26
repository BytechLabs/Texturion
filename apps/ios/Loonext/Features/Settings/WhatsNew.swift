import Foundation
import SwiftUI

/// #321 — what shipped, in the app.
///
/// # A hand port of `packages/shared/src/whats-new.ts`
///
/// The entries and the marker rule are shared because three clients show them,
/// and a badge that lights on one client and not another is worse than no
/// badge. `WhatsNewPortTests` pins the rule; the prose is checked by eye
/// against the TypeScript because prose cannot be asserted.
///
/// # The two rules that make the marker worth having
///
/// It does NOT light for a workspace that just arrived. Somebody who signed up
/// today has no memory of missing anything, and a badge advertising six months
/// of changes is one they learn to ignore immediately.
///
/// The seen-stamp happens when the section OPENS, not when the app launches.
/// Stamping on launch would clear the marker for somebody who never looked,
/// which is the one way to make the feature actively misleading.

struct WhatsNewEntry: Identifiable, Sendable {
    /// ISO date the change reached customers.
    let date: String
    /// #228: the CATALOGUE KEY, not the words — the same choice `WhatsNew.kt`
    /// made, field for field.
    ///
    /// The list below is a top-level `let` built before anybody has a locale,
    /// so an entry holding its own sentence could only ever hold one language's.
    /// Everything that reads these — the unseen marker, the port tests — works
    /// on the date and on identity, never on the prose.
    let title: String
    let body: String

    var id: String { "\(date)-\(title)" }
}

/// Newest first, generated from packages/shared/whats-new.json (#756).
///
/// No links on this client, deliberately: the settings detail cannot deep-link
/// into a tab without a router it does not have, and a link that goes nowhere
/// is worse than a sentence saying where to look. The web page carries them.
let whatsNewEntries: [WhatsNewEntry] = whatsNewGeneratedEntries

/// The newest entry's date, which is what the marker compares against.
func latestWhatsNewDate(_ entries: [WhatsNewEntry] = whatsNewEntries) -> String {
    entries.reduce("") { newest, entry in entry.date > newest ? entry.date : newest }
}

/// Is there something this member has not seen?
///
/// `lastSeen` is nil until they open the section. The fallback is when the
/// WORKSPACE arrived, and where neither is known the answer is NO — a wrong
/// badge costs trust in every later one.
func hasUnseenWhatsNew(
    lastSeen: String?,
    joinedAt: String?,
    entries: [WhatsNewEntry] = whatsNewEntries
) -> Bool {
    let latest = latestWhatsNewDate(entries)
    if latest.isEmpty { return false }
    guard let floor = lastSeen ?? joinedAt else { return false }
    return latest > String(floor.prefix(10))
}

/// Entries newer than the floor, for the list to mark as new.
func unseenWhatsNewEntries(
    lastSeen: String?,
    joinedAt: String?,
    entries: [WhatsNewEntry] = whatsNewEntries
) -> [WhatsNewEntry] {
    guard let floor = lastSeen ?? joinedAt else { return [] }
    let cut = String(floor.prefix(10))
    return entries.filter { $0.date > cut }
}

private let whatsNewSeenKey = "loonext.whats-new.seen-at"

/// The stored instant, or nil when they have never opened it on this device.
func readWhatsNewSeen() -> String? {
    let raw = UserDefaults.standard.string(forKey: whatsNewSeenKey)
    // Anything that is not ISO-ish is treated as never seen: a corrupted value
    // must not silently suppress the marker forever.
    guard let raw, raw.count >= 10 else { return nil }
    let head = raw.prefix(10)
    let shaped = head.filter { $0.isNumber || $0 == "-" }.count == 10
    return shaped ? raw : nil
}

/// Stamp now. Called when the section opens, never when the app launches.
func markWhatsNewSeen(_ now: Date = Date()) {
    UserDefaults.standard.set(
        ISO8601DateFormatter().string(from: now),
        forKey: whatsNewSeenKey
    )
}

/// What shipped, a day at a time. A day with something they have not seen says so.
struct WhatsNewSectionView: View {
    let joinedAt: String?

    /// Read before the stamp in `onAppear`, so the days stay marked while they are being read.
    @State private var seenAtOpen: String? = readWhatsNewSeen()

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    private var days: [(date: String, entries: [WhatsNewEntry])] {
        Dictionary(grouping: whatsNewEntries, by: \.date)
            .map { (date: $0.key, entries: $0.value) }
            .sorted { $0.date > $1.date }
    }

    /// Noon, so no time zone turns the day into the one before.
    private func dayLabel(_ day: String) -> String {
        TimestampFormat.longDate("\(day)T12:00:00Z", locale: appLocale, timeZone: .gmt) ?? day
    }

    var body: some View {
        let unseenDays = Set(unseenWhatsNewEntries(lastSeen: seenAtOpen, joinedAt: joinedAt).map(\.date))
        VStack(alignment: .leading, spacing: 18) {
            ForEach(days, id: \.date) { day in
                VStack(alignment: .leading, spacing: 8) {
                    HStack(spacing: 8) {
                        SectionLabel(dayLabel(day.date)).accessibilityAddTraits(.isHeader)
                        if unseenDays.contains(day.date) {
                            StatusPill(label: t("settingsMore.whatsNewBadge"), tone: .positive)
                        }
                    }
                    PaperCard {
                        VStack(alignment: .leading, spacing: 0) {
                            ForEach(day.entries) { entry in
                                if entry.id != day.entries.first?.id { RowDivider() }
                                ItemRow(
                                    title: t(entry.title),
                                    detail: TimedText(visible: t(entry.body), spoken: t(entry.body)),
                                    detailLines: .max
                                )
                            }
                        }
                        .padding(.horizontal, 16)
                        .padding(.vertical, 4)
                    }
                }
            }
        }
        .padding(.horizontal, 16)
        .onAppear { markWhatsNewSeen() }
    }
}

import SwiftUI

/// #301: where this month's new customers came from. How many are unknown is a row in
/// the same list and on the same scale as the sources, never a footnote: a ranking
/// built on a third of the customers can be reordered by the other two thirds. While
/// most are unknown no source is named as the answer, and one line leads to the fix.
/// A hand-port of the website's `lead-sources-card.tsx` and `LeadSourcesCard.kt`.
struct LeadSourcesCard: View {
    let report: LeadSourceReport
    /// Where a number is given its source. Not optional, so nobody ships a dead row (#540).
    let onSetUpSources: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    private var rows: [LeadSourceRowValue] { leadSourceRows(report, locale: appLocale) }

    /// The server decides when too few are known to say which source leads.
    private var isMostlyUnknown: Bool { report.note != nil }

    private var glance: TimedText? {
        guard !isMostlyUnknown, let first = rows.first else { return nil }
        return plainText(first.name)
    }

    var body: some View {
        PanelSection(
            AppStrings.translate(appLocale, "inbox.leadSourcesTitle"),
            glance: glance,
            action: {
                if !rows.isEmpty {
                    Text(AppStrings.translate(appLocale, "inbox.pipelineWindow"))
                        .font(.golos(10.5))
                        .foregroundStyle(BrandColor.muted500)
                }
            }
        ) {
            if rows.isEmpty { start } else { sources }
        }
    }

    /// Nothing set up and no customers from the website: one sentence about how to start
    /// says more than a table whose only row is a reproach.
    @ViewBuilder
    private var start: some View {
        Text(AppStrings.translate(appLocale, "inbox.leadSourcesNoneSetUp"))
            .font(.golos(13.5))
            .foregroundStyle(BrandColor.muted600)
            .padding(16)
        SeeAllRow(label: AppStrings.translate(appLocale, "inbox.leadSourcesSetOneUp"), onPress: onSetUpSources)
    }

    @ViewBuilder
    private var sources: some View {
        let max = ([report.unknown, 1] + rows.map(\.total)).max() ?? 1
        VStack(spacing: 6) {
            ForEach(rows) { row in
                LeadSourceRow(name: row.name, total: row.total, max: max, muted: false)
            }
            if report.unknown > 0 {
                LeadSourceRow(
                    name: AppStrings.translate(appLocale, "inbox.leadSourcesUnknown"),
                    total: report.unknown,
                    max: max,
                    muted: true
                )
            }
        }
        .padding(16)
        if isMostlyUnknown {
            SeeAllRow(label: AppStrings.translate(appLocale, "inbox.leadSourcesCover"), onPress: onSetUpSources)
        }
    }
}

private struct LeadSourceRow: View {
    let name: String
    let total: Int
    let max: Int
    let muted: Bool

    /**
     #238 — at a large Dynamic Type setting the BAR gives way, not the words.

     The row carries three things and they are not equal. The name says which
     channel and the number says how much; the bar restates the number as a
     length, for people who read a shape faster than a figure. When the reader's
     setting means all three cannot fit, keeping the decoration and truncating
     the label tells them a proportion about a source they can no longer
     identify — worse than no row at all.

     The Android twin was rendered at 200% and showed exactly that: "Your
     website" became "Your ..." and the count 14 broke across two lines as "1"
     over "4" — the number the row exists to convey, shown as a different
     number. These fixed 104 and 28 point frames are the same ones, so this
     carries the same fix rather than waiting for a device to prove it twice.

     *Applying: Zen of Clarity — when the space runs out, the decorative
     element goes first.*
     */
    @Environment(\.dynamicTypeSize) private var typeSize

    private var roomy: Bool { typeSize <= .large }

    var body: some View {
        HStack(spacing: 10) {
            Text(name)
                .font(.golos(15))
                .fixedSize(horizontal: false, vertical: true)
                .foregroundStyle(muted ? AnyShapeStyle(.secondary) : AnyShapeStyle(.primary))
                .frame(maxWidth: roomy ? 104 : .infinity, alignment: .leading)
            if roomy {
                GeometryReader { geo in
                    ZStack(alignment: .leading) {
                        Capsule()
                            .fill(Color.secondary.opacity(0.18))
                        Capsule()
                            .fill(muted ? Color.secondary.opacity(0.4) : BrandColor.accentMark.opacity(0.7))
                            .frame(
                                width: geo.size.width * CGFloat(total) / CGFloat(Swift.max(max, 1))
                            )
                    }
                }
                .frame(height: 6)
            }
            Text("\(total)")
                .font(.golos(15))
                .monospacedDigit()
                // A MINIMUM, not a fixed width: 28 points is narrower than two
                // digits at the largest settings, and a fixed frame folds them.
                .fixedSize()
                .frame(minWidth: 28, alignment: .trailing)
        }
    }
}

/** One row of the table: a source, or the folded tail. */
struct LeadSourceRowValue: Identifiable {
    let name: String
    let total: Int
    var id: String { name }
}

extension LeadSourceReport {
    /// Nobody new got in touch this month: nothing to say, so no panel.
    var hasCustomers: Bool { total > 0 }
}

/** How many sources get their own row before the rest are folded together. */
private let leadSourceTopN = 4

/// Every channel this window can name, biggest first. The website is one of them
/// (#232), ranked with the rest. Same tie-break as the server's and the other two
/// clients', so equal counts do not shuffle between a phone and a laptop.
private func leadSourceChannels(_ report: LeadSourceReport, locale: String) -> [LeadSourceRowValue] {
    var channels = report.sources.map { LeadSourceRowValue(name: $0.name, total: $0.total) }
    if report.widget > 0 {
        let site = AppStrings.translate(locale, "inbox.leadSourcesWebsite")
        channels.append(LeadSourceRowValue(name: site, total: report.widget))
    }
    return channels.sorted { $0.total != $1.total ? $0.total > $1.total : $0.name < $1.name }
}

/** The rows to render: the top few, then everything else as one. */
func leadSourceRows(_ report: LeadSourceReport, locale: String = "en") -> [LeadSourceRowValue] {
    let ranked = leadSourceChannels(report, locale: locale)
    let rest = ranked.dropFirst(leadSourceTopN)
    guard !rest.isEmpty else { return ranked }
    let label = AppStrings.translate(locale, "inbox.leadSourcesMore", ["count": String(rest.count)])
    return Array(ranked.prefix(leadSourceTopN))
        + [LeadSourceRowValue(name: label, total: rest.reduce(0) { $0 + $1.total })]
}

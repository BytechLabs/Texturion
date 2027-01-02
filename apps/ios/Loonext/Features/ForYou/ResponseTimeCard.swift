import SwiftUI

/// #239 — the response-time panel, Paper & Olive.
///
/// WHAT IT HAS TO ACHIEVE, before layout. The number is not the point; the ARC
/// is. "You answer in 4 minutes — down from 3 hours when you started" is the
/// sentence a contractor repeats to another contractor, and the reason they do not
/// churn. A panel leading with a bare median leads with the least persuasive thing
/// it knows.
///
/// Applying: Meaningful Highlights & Context — never just show the stat; package
/// it into a highlight the owner feels. Loss Aversion — the unanswered leads are
/// named, one by one, because a metric that only congratulates is one
/// nobody acts on.
///
/// PARITY. Word-for-word identical copy to web's `response-time-card.tsx` and
/// Android's `ResponseTimeCard.kt`; `ResponseTimeCopyTests` asserts the sentences
/// so a crew comparing the phone and the laptop cannot read two different numbers
/// for the same fortnight.

/// The arc sentence, or nil when there is no arc worth drawing.
///
/// #228: `locale` is LAST and defaulted on all three of these, so
/// `ResponseTimeCopyTests` — which pins the English word for word against web and
/// Android — keeps calling them unchanged and keeps reading the same sentence.
func responseArcSentence(
    _ report: ResponseTimeReport,
    _ locale: String? = nil
) -> String? {
    guard let direction = ResponseTimeFormat.arcDirection(report.improved_by_seconds),
          let then = report.baseline?.median_seconds
    else { return nil }
    let label = ResponseTimeFormat.format(then, locale: locale)
    return direction == "faster"
        ? AppStrings.translate(locale, "inbox.responseArcDown", ["previous": label])
        : AppStrings.translate(locale, "inbox.responseArcUp", ["previous": label])
}

/// The arc, or that nothing much changed. Nil while there is nothing to compare to (D284).
func responseComparison(_ report: ResponseTimeReport, _ locale: String? = nil) -> String? {
    if let arc = responseArcSentence(report, locale) { return arc }
    guard report.baseline?.median_seconds != nil, report.median_seconds != nil else { return nil }
    return AppStrings.translate(locale, "inbox.responseNoArcSame")
}

/// "2 new customers nobody answered" — singular when it is one, because it often is.
func responseUnansweredLine(_ count: Int, _ locale: String? = nil) -> String {
    count == 1
        ? AppStrings.translate(locale, "inbox.responseUnansweredOne")
        : AppStrings.translate(
            locale, "inbox.responseUnansweredMany", ["count": String(count)]
        )
}

extension ResponseTimeReport {
    /// Nobody new got in touch: nothing to say, so no panel.
    var hasLeads: Bool { leads > 0 }
}

struct ReportWindowControl: View {
    let days: Int
    let onSelect: (Int) -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        SegmentedControl(
            options: [7, 30, 90].map { option in
                SegmentedOption(
                    option,
                    title: AppStrings.translate(appLocale, "inbox.analyticsWindowDays", ["days": String(option)])
                )
            },
            selected: days,
            size: .compact,
            fill: false,
            horizontalPadding: 8,
            minSegmentWidth: 44,
            minSegmentHeight: 44,
            onSelect: { onSelect($0) }
        )
    }
}

struct ResponseTimeCard: View {
    let report: ResponseTimeReport?
    let days: Int
    let onWindow: (Int) -> Void
    /// One of the people it names.
    let onOpenConversation: @MainActor (String) -> Void
    /// #508: the inbox, for those past the hundred it names. No default: a way in nobody wired is a dead row.
    let onOpenUnanswered: @MainActor () -> Void

    /// #228. Every sentence on this card now comes from the catalogue.
    /// `response-time-parity.test.ts` reads the Swift card AND
    /// `Core/I18n/InboxStrings.swift` for iOS, so the wording is still held word
    /// for word against web and Android — it just lives where a translator can
    /// find it.
    @Environment(\.appLocale) private var appLocale
    @Environment(\.dynamicTypeSize) private var textSize
    @State private var showsAll = false

    var body: some View {
        PanelSection(
            AppStrings.translate(appLocale, "inbox.responseTimeTitle"),
            glance: report?.median_seconds.map { plainText(ResponseTimeFormat.format($0, locale: appLocale)) },
            action: { ReportWindowControl(days: days, onSelect: onWindow) }
        ) {
            if let report {
                if report.hasLeads {
                    content(for: report)
                } else {
                    noLeadHeadline(report)
                }
            } else {
                Text(AppStrings.translate(appLocale, "inbox.responseLoading"))
                    .font(.golos(13))
                    .foregroundStyle(BrandColor.muted600)
                    .padding(16)
            }
        }
    }

    private func noLeadHeadline(_ report: ResponseTimeReport) -> some View {
        Text(AppStrings.translate(appLocale, "inbox.responseNoLeads", ["days": String(report.window.days)]))
            .font(.golos(13))
            .foregroundStyle(BrandColor.muted600)
            .padding(16)
    }

    @ViewBuilder
    private func content(for report: ResponseTimeReport) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            let headline = textSize.isAccessibilitySize
                ? AnyLayout(WrappingRows(spacing: 6))
                : AnyLayout(HStackLayout(alignment: .lastTextBaseline, spacing: 6))
            headline {
                Text(ResponseTimeFormat.format(report.median_seconds, locale: appLocale))
                    .font(.golos(24, weight: .semibold))
                    .monospacedDigit()
                Text(AppStrings.translate(appLocale, "inbox.responseToAnswer"))
                    .font(.golos(13))
                    .foregroundStyle(BrandColor.muted600)
            }

            if let said = responseComparison(report, appLocale) {
                let direction = ResponseTimeFormat.arcDirection(report.improved_by_seconds)
                Text(said)
                    .font(.golos(13, weight: direction == nil ? .regular : .medium))
                    // Olive for the good direction, coral for the wrong one. A
                    // workspace that got slower is TOLD — a metric that only reports
                    // improvement is one nobody believes.
                    .foregroundStyle(
                        direction == nil ? BrandColor.muted600 : direction == "faster" ? BrandColor.olive : BrandColor.coral
                    )
            }
        }
        .padding(.horizontal, 16)
        .padding(.top, 13)
        .padding(.bottom, 10)
        rows(for: report)
        if report.unanswered > 0 { unansweredRows(report) }
    }

    /// Where the time goes.
    @ViewBuilder
    private func rows(for report: ResponseTimeReport) -> some View {
        // Half of a split says what the figure above already does.
        let hasBothHalves = report.business_hours.leads > 0 && report.after_hours.leads > 0
        let numbers = report.by_number ?? []
        let members = report.by_member ?? []
        if hasBothHalves || !numbers.isEmpty || !members.isEmpty {
            Divider().overlay(BrandColor.muted250)
            VStack(alignment: .leading, spacing: 0) {
                if hasBothHalves {
                    detailRow(
                        AppStrings.translate(appLocale, "inbox.responseDuringHours"),
                        ResponseTimeFormat.format(report.business_hours.median_seconds, locale: appLocale)
                    )
                    detailRow(
                        AppStrings.translate(appLocale, "inbox.responseAfterHours"),
                        ResponseTimeFormat.format(report.after_hours.median_seconds, locale: appLocale)
                    )
                }
                // #482: which line is letting people down. Slowest first, and
                // present only when there is more than one to compare.
                if hasBothHalves, !numbers.isEmpty { Spacer().frame(height: 8) }
                ForEach(numbers) { number in
                    detailRow(number.label ?? formatPhone(number.number_e164), ResponseTimeFormat.format(number.median_seconds, locale: appLocale))
                }
                if !members.isEmpty, hasBothHalves || !numbers.isEmpty { Spacer().frame(height: 8) }
                ForEach(members) { member in
                    detailRow(
                        member.name ?? AppStrings.translate(appLocale, "inbox.responseMemberFallback"),
                        ResponseTimeFormat.format(member.median_seconds, locale: appLocale)
                    )
                }
                if hasBothHalves, report.split_truncated {
                    Text(AppStrings.translate(
                        appLocale, "inbox.responseSplitTruncated", ["limit": String(report.split_row_limit)]
                    ))
                    .font(.golos(10.5))
                    .foregroundStyle(BrandColor.muted500)
                    .padding(.top, 4)
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 6)
        }
    }

    /// Who they are, so somebody can still write or call (D380). Answering one takes them off.
    @ViewBuilder
    private func unansweredRows(_ report: ResponseTimeReport) -> some View {
        let named = report.unanswered_customers ?? []
        let rows = showsAll ? named : named.firstMenuRows
        // The server names the newest hundred.
        let rest = report.unanswered - named.count
        Divider().overlay(BrandColor.muted250)
        Text(responseUnansweredLine(report.unanswered, appLocale))
            .font(.golos(13, weight: .medium))
            .padding(.horizontal, 16)
            .padding(.top, 12)
            .padding(.bottom, 4)
        ForEach(rows) { row in
            if row.id != rows.first?.id { RowDivider() }
            PersonRow(
                name: row.contact.name,
                phone: row.contact.phone_e164,
                detail: nil,
                at: row.opened_at,
                onOpen: { onOpenConversation(row.conversation_id) }
            )
        }
        if rows.count < named.count {
            ShowAllRow(count: named.count) { showsAll = true }
        } else if rest > 0 {
            SeeAllRow(
                label: AppStrings.translate(appLocale, "inbox.forYouMoreInInbox", ["count": String(rest)]),
                onPress: onOpenUnanswered
            )
        }
    }

    private func detailRow(_ label: String, _ value: String) -> some View {
        HStack(alignment: .lastTextBaseline) {
            Text(label)
                .font(.golos(13))
                .foregroundStyle(BrandColor.muted600)
            Spacer(minLength: 12)
            Text(value)
                .font(.golos(13))
                .monospacedDigit()
        }
        .padding(.vertical, 4)
    }
}

import SwiftUI

struct PipelineOpenItem: Codable, Identifiable, Sendable {
    let id: String
    let conversation_id: String
    let label: String?
    let amount_cents: Int?
    let currency: String?
}

/// #354 — one period's pipeline, as GET /v1/reports/pipeline returns it.
///
/// Every figure is computed server-side: a win rate computed twice is a win rate
/// that can disagree with itself, and this one is a claim about the customer's
/// own business.
/// Each wrapped property carries an initial value as well as its provider. The
/// provider covers a MISSING key on the wire; the initial value is what gives
/// the struct a zero-argument init, which `DefaultEmptyPipelineReport` below
/// needs. Without it `PipelineReport()` resolves to `init(from:)` and the build
/// fails on a missing `from:` argument — the shape that broke CI once here.
struct PipelineReport: Codable, Sendable {
    @Default<DefaultZero> var quoted: Int = 0
    @Default<DefaultZero> var won: Int = 0
    @Default<DefaultZero> var lost: Int = 0
    /// Quoted, and neither won nor lost yet. The money still outstanding.
    @Default<DefaultZero> var open: Int = 0
    var median_days_to_win: Double?
    @Default<DefaultEmptyList<PipelineOpenItem>> var open_items: [PipelineOpenItem] = []
    var open_items_total: Int? = nil
}

/// Which tag each stage currently IS, so a rename never breaks a link.
struct PipelineStageTag: Codable, Sendable {
    @Default<DefaultEmptyString> var stage: String = ""
    @Default<DefaultEmptyString> var tag_id: String = ""
    @Default<DefaultEmptyString> var name: String = ""
}

enum DefaultEmptyPipelineReport: DefaultCodableProvider {
    static var defaultValue: PipelineReport { PipelineReport() }
}

struct PipelineReportResponse: Codable, Sendable {
    @Default<DefaultZero> var days: Int = 30
    @Default<DefaultEmptyPipelineReport> var current: PipelineReport = PipelineReport()
    @Default<DefaultEmptyPipelineReport> var previous: PipelineReport = PipelineReport()
    var win_rate: Int?
    var previous_win_rate: Int?
    /// Nil when there is not enough decided work to say anything honest.
    ///
    /// #228: ENGLISH, composed by the server, and still on the wire for builds
    /// that predate `insight_key`. This client prefers the key.
    var insight: String?
    /// The same insight as a catalogue key, so the reader's own language
    /// answers. The server cannot resolve the language itself —
    /// `profiles.locale`'s null means "ask the device", which only this side
    /// knows.
    var insight_key: String?
    /// What to substitute into it. Nil exactly when `insight_key` is.
    var insight_vars: [String: String]?
    @Default<DefaultEmptyList<PipelineStageTag>> var stages: [PipelineStageTag] = []
}

/// #354, D262 — how many of the quotes were won. The page leaves it out when
/// nothing has been quoted, since "0%" would be untrue and discouraging.
///
/// The line says it all until five quotes have been answered. From then on it opens
/// on the rate, and the 30 days before. Customers somebody only marked as quoted are
/// listed too, because no other list has them. How many quotes have no answer is
/// "Quotes with no answer", and isn't said again here.
struct PipelineCard: View {
    let report: PipelineReportResponse
    let onOpenConversation: @MainActor (String) -> Void

    @Environment(\.appLocale) private var appLocale

    /// Nil while too little is decided to say anything honest. The key comes first,
    /// because the reader's own language answers it (#228). `insight` is English the
    /// server composed, for an older server.
    private var headline: String? {
        guard let key = report.insight_key else { return report.insight }
        return AppStrings.translate(appLocale, key, report.insight_vars ?? [:])
    }

    private var before: String? {
        guard let rate = report.win_rate, let previous = report.previous_win_rate, previous != rate else { return nil }
        return AppStrings.translate(appLocale, "inbox.pipelineBefore", ["rate": String(previous)])
    }

    private var wonOf: String {
        AppStrings.translate(appLocale, "inbox.pipelineWonOf", [
            "won": String(report.current.won), "quoted": String(report.current.quoted),
        ])
    }

    private var glance: TimedText? {
        guard headline != nil, let rate = report.win_rate else { return nil }
        return plainText("\(rate)%")
    }

    private var marked: [PipelineOpenItem] {
        report.current.open_items.filter { $0.id == $0.conversation_id }
    }

    var body: some View {
        if let headline {
            PanelSection(
                AppStrings.translate(appLocale, "inbox.pipelineTitle"),
                glance: glance,
                action: {
                    Text(AppStrings.translate(appLocale, "inbox.pipelineWindow"))
                        .font(.golos(10.5))
                        .foregroundStyle(BrandColor.muted500)
                }
            ) {
                said(headline)
                markedAsQuoted
            }
        } else {
            PanelSection(
                AppStrings.translate(appLocale, "inbox.pipelineTitle"), figure: wonOf, opens: !marked.isEmpty
            ) {
                markedAsQuoted.padding(.top, 12)
            }
        }
    }

    private func said(_ headline: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(headline)
                .font(.golos(15, weight: .medium))
                .foregroundStyle(BrandColor.ink)
            if let before {
                Text(before)
                    .font(.golos(13.5))
                    .foregroundStyle(BrandColor.muted600)
            }
        }
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(16)
    }

    @ViewBuilder
    private var markedAsQuoted: some View {
        if !marked.isEmpty {
            VStack(alignment: .leading, spacing: 0) {
                Text(AppStrings.translate(appLocale, "inbox.pipelineChase"))
                    .font(.golos(13))
                    .foregroundStyle(BrandColor.muted600)
                    .padding(.horizontal, 16)
                    .padding(.bottom, 8)
                ForEach(marked) { item in
                    SeeAllRow(label: name(item), onPress: { onOpenConversation(item.conversation_id) })
                }
            }
        }
    }

    private func name(_ item: PipelineOpenItem) -> String {
        item.label ?? AppStrings.translate(appLocale, "inbox.pipelineOpenConversation")
    }
}

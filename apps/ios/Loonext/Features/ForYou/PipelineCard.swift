import SwiftUI

struct PipelineOpenItem: Codable, Identifiable, Sendable {
    let id: String
    let conversation_id: String
    let label: String?
    let amount_cents: Int?
    let currency: String?
}

/// A quote that was won or lost, and whose it was.
struct DecidedQuote: Codable, Sendable {
    let conversation_id: String
    let outcome: String
    let at: String
    let contact: ContactSummary
    /// Nil with the amount when somebody only marked the conversation, and no quote was sent from here.
    var description: String?
    /// What the customer gave as the reason, or whoever heard it wrote down.
    var decline_reason: String?
    var amount_cents: Int?
    /// The dearest of several prices, when they picked none.
    var highest_cents: Int?
    var currency: String?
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
    /// The ones `won` and `lost` count, newest first.
    @Default<DefaultEmptyList<DecidedQuote>> var decided: [DecidedQuote] = []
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
/// It opens on whose they were (D381): first what somebody may still do something
/// about, then the lost ones with the reason the customer gave, then the won ones.
/// From five answers on the rate stands above them, with the 30 days before. How many
/// quotes have no answer is "Quotes to follow up", and isn't said again here.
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
                named
            }
        } else {
            PanelSection(
                AppStrings.translate(appLocale, "inbox.pipelineTitle"), figure: wonOf, opens: !marked.isEmpty || !report.current.decided.isEmpty
            ) {
                named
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
    private var named: some View {
        list("inbox.pipelineChase", marked.map { item in
            let label = item.label ?? AppStrings.translate(appLocale, "inbox.forYouUnknownCaller")
            return QuoteRow(id: item.conversation_id, name: label.hasPrefix("+") ? formatPhone(label) : label)
        })
        list("inbox.pipelineLost", decided("lost"))
        list("inbox.pipelineWon", decided("won"))
    }

    private func decided(_ outcome: String) -> [QuoteRow] {
        report.current.decided.filter { $0.outcome == outcome }.map { quote in
            QuoteRow(
                id: quote.conversation_id,
                name: menuRowName(quote.contact.name, quote.contact.phone_e164) ?? "",
                amount: quote.amount_cents.map {
                    quotePrice($0, to: quote.highest_cents, BillingCurrency(rawValue: quote.currency ?? "") ?? .usd, locale: appLocale)
                },
                detail: quote.description,
                reason: quote.decline_reason
            )
        }
    }

    @ViewBuilder
    private func list(_ title: String, _ rows: [QuoteRow]) -> some View {
        if !rows.isEmpty {
            QuoteRows(title: AppStrings.translate(appLocale, title), all: rows, onOpenConversation: onOpenConversation)
        }
    }
}

private struct QuoteRow: Identifiable {
    /// Their conversation.
    let id: String
    let name: String
    var amount: String?
    /// What it was for.
    var detail: String?
    /// Why it was lost, which stands in for what it was for.
    var reason: String?
}

private struct QuoteRows: View {
    let title: String
    let all: [QuoteRow]
    let onOpenConversation: @MainActor (String) -> Void

    @State private var showsAll = false

    var body: some View {
        let rows = showsAll ? all : all.firstMenuRows
        Text(title)
            .font(.golos(13, weight: .medium))
            .foregroundStyle(BrandColor.muted600)
            .padding(.horizontal, 16)
            .padding(.top, 12)
            .padding(.bottom, 4)
        ForEach(rows) { row in
            if row.id != rows.first?.id { RowDivider() }
            MenuRow(
                title: row.name,
                detail: row.reason ?? row.detail,
                amount: row.amount,
                detailLines: row.reason == nil ? 1 : 3,
                actions: [],
                onOpen: { onOpenConversation(row.id) }
            )
        }
        if rows.count < all.count {
            ShowAllRow(count: all.count) { showsAll = true }
        }
    }
}

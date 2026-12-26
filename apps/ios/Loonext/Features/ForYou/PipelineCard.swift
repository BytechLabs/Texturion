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

/// #354 — the pipeline panel on the home surface.
///
/// # What this has to achieve
///
/// #354 calls the win rate "the first honest business metric this product could
/// show an owner". That last word is the design constraint: an owner does not
/// act on a percentage, they act on "three quotes are still waiting on an
/// answer", which is a Monday morning's work.
///
/// *Applying: Meaningful Highlights & Context — the sentence is the headline and
/// the rate is the figure under it, matching the response-time card above.
/// Chunking — four figures at most. Loss Aversion — the outstanding quotes are
/// money the crew has not been paid yet.*
///
/// # Absent rather than empty
///
/// The card renders NOTHING when nothing has been quoted. A zero state would
/// tell a crew who have not sent a quote that they have a 0% win rate, which is
/// untrue and discouraging in the same breath. The server is silent below five
/// decided jobs for the same reason: a 100% rate off two quotes is noise
/// presented as an achievement.
///
/// # Every string is a computed property with an explicit type
///
/// Deliberately, and the reason is written down one file over: an interpolated
/// nested ternary in this view's neighbour made swiftc's type checker give up on
/// the whole body. iOS compiles only in CI here, so a body that cannot be
/// type-checked costs a full round trip to discover.
struct PipelineCard: View {
    /// Nil while it loads. The card says nothing rather than showing zeroes.
    let report: PipelineReportResponse?
    let onOpenConversation: @MainActor (String) -> Void

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dynamicTypeSize) private var textSize

    private var headline: String {
        guard let report else { return "" }
        // #228: the KEY first, the sentence second. `insight` is English the
        // server composed and is still sent for builds that cannot translate;
        // this one can, so it falls back to the sentence only against an older
        // server.
        if let namedKey = report.insight_key {
            return AppStrings.translate(appLocale, namedKey, report.insight_vars ?? [:])
        }
        if let insight = report.insight { return insight }
        let quoted: Int = report.current.quoted
        // One sentence per number, not a noun spliced into a shared frame: a
        // language whose plural changes more than the noun cannot be served by
        // swapping one word.
        let key: String = quoted == 1
            ? "inbox.pipelineTooEarlyOne"
            : "inbox.pipelineTooEarlyMany"
        return AppStrings.translate(appLocale, key, ["count": String(quoted)])
    }

    /// How the rate moved, or nil when there is nothing to compare against.
    ///
    /// Nil rather than zero when a side is missing: "unchanged" and "we do not
    /// know yet" are different facts and only one of them is reassuring.
    private var delta: Int? {
        guard let rate = report?.win_rate, let before = report?.previous_win_rate else {
            return nil
        }
        let moved: Int = rate - before
        return moved == 0 ? nil : moved
    }

    private var deltaLabel: String {
        guard let delta else { return "" }
        let sign: String = delta > 0 ? "+" : ""
        return AppStrings.translate(
            appLocale,
            "inbox.pipelineDeltaPoints",
            ["delta": "\(sign)\(delta)"]
        )
    }

    var body: some View {
        if let report, report.current.quoted > 0 {
            // #540: the same heading treatment as the other three measures — see
            // Theme/Measures.swift for why the four have to agree.
            VStack(alignment: .leading, spacing: 0) {
            MeasureHeader(AppStrings.translate(appLocale, "inbox.pipelineTitle")) {
                Text(AppStrings.translate(appLocale, "inbox.pipelineWindow"))
                    .font(.golos(10.5))
                    .foregroundStyle(BrandColor.muted500)
            }
            PaperCard {
                VStack(alignment: .leading, spacing: 14) {
                    HStack(alignment: .top, spacing: 12) {
                        VStack(alignment: .leading, spacing: 4) {
                            Text(headline)
                                .font(.golos(15, weight: .medium))
                                .foregroundStyle(BrandColor.ink)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                        Spacer(minLength: 0)
                        // #540: the figure rides with its SENTENCE. The
                        // shared rule withholds an insight below five decided
                        // jobs because a rate off two quotes is noise presented
                        // as an achievement — and this card printed that rate at
                        // 24pt beside the words saying it was too early to call.
                        if let rate = report.win_rate,
                           report.insight != nil || report.insight_key != nil {
                            VStack(alignment: .trailing, spacing: 2) {
                                Text("\(rate)%")
                                    .font(.golos(24, weight: .semibold))
                                    .foregroundStyle(BrandColor.ink)
                                if delta != nil {
                                    Text(deltaLabel)
                                        .font(.golos(11, weight: .medium))
                                        .foregroundStyle(BrandColor.muted700)
                                }
                            }
                        }
                    }
                    let figuresLayout = textSize.isAccessibilitySize
                        ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
                        : AnyLayout(HStackLayout(alignment: .top, spacing: 16))
                    figuresLayout {
                        pipelineFigure(
                            AppStrings.translate(appLocale, "inbox.pipelineQuoted"),
                            report.current.quoted
                        )
                        pipelineFigure(
                            AppStrings.translate(appLocale, "inbox.pipelineWon"),
                            report.current.won
                        )
                        pipelineFigure(
                            AppStrings.translate(appLocale, "inbox.pipelineStillOut"),
                            report.current.open
                        )
                    }
                    // #540: what the month is MADE of, under the three figures it
                    // describes. A ring was the wrong shape — it would force won,
                    // still-out and gone-quiet into one arc and lose the middle
                    // one, the only one anybody can still act on. The remainder is
                    // left as bare track on purpose: 5 won and 3 out of 10 quoted
                    // means 2 went quiet, and stretching the parts to fill the bar
                    // would hide the number worth chasing.
                    ShareBar(
                        segments: [
                            ShareSegment(
                                label: AppStrings.translate(
                                    appLocale, "inbox.pipelineWon"
                                ),
                                value: Double(report.current.won),
                                color: BrandColor.accentMark
                            ),
                            ShareSegment(
                                label: AppStrings.translate(
                                    appLocale, "inbox.pipelineStillOut"
                                ),
                                value: Double(report.current.open),
                                color: BrandColor.accentMark.opacity(0.45)
                            ),
                        ],
                        total: Double(report.current.quoted),
                        label: AppStrings.translate(
                            appLocale,
                            "inbox.pipelineShareAria",
                            [
                                "quoted": String(report.current.quoted),
                                "won": String(report.current.won),
                                "open": String(report.current.open),
                            ]
                        )
                    )
                    openItems(report.current)
                }
                .padding(16)
            }
            }
        }
    }

    @ViewBuilder
    private func openItems(_ report: PipelineReport) -> some View {
        if !report.open_items.isEmpty {
            Text(AppStrings.translate(appLocale, "inbox.pipelineChase", [
                "count": String(report.open_items_total ?? report.open_items.count),
            ]))
            .font(.golos(13))
            .foregroundStyle(.secondary)
            ForEach(report.open_items) { item in
                Button {
                    onOpenConversation(item.conversation_id)
                } label: {
                    HStack {
                        Text(item.label ?? AppStrings.translate(appLocale, "inbox.pipelineOpenConversation"))
                            .frame(maxWidth: .infinity, alignment: .leading)
                        if let amount = item.amount_cents {
                            let currency = BillingCurrency(rawValue: item.currency?.lowercased() ?? "") ?? .usd
                            Text(formatMoneyIn(amount, currency, audience: currency, locale: appLocale))
                                .monospacedDigit()
                        }
                    }
                }
            }
        }
    }

    private func pipelineFigure(_ label: String, _ value: Int) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label)
                .font(.golos(11, weight: .medium))
                .foregroundStyle(BrandColor.muted700)
            Text("\(value)")
                .font(.golos(20, weight: .semibold))
                .foregroundStyle(BrandColor.ink)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

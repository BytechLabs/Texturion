import SwiftUI

/// #288 — the ask, at the moment it has been earned.
///
/// ## What makes this a moment
///
/// The server will not say yes until the product has demonstrably worked: D12
/// activation, a month of it working, and twenty customers replied to in the last
/// thirty days. `referralAskDecision` in packages/shared holds those rules, so this
/// card and the two other clients cannot disagree about when an owner is asked for
/// a favour — and none of them re-derives it.
///
/// Applying: Meaningful Highlights & Context, and Reciprocity — the headline is
/// "You replied to 37 customers this month", a fact about their business handed
/// over before anything is requested. That ordering is the difference between a
/// prompt that reads as earned and one that reads as a pop-up, and #288's own
/// devil's advocate is about exactly that failure.
///
/// Applying: Ethical Friction, inverted — "Not now" is a plain button of the same
/// weight as the ask, not an X in a corner. A card asking for a favour has no
/// business making no hard to find, and the server holds that answer for a quarter.
struct ReferralAskCard: View {
    let moment: ReferralMoment?
    let referrals: ReferralsView?
    /// They shared the link or said "Not now". Either way the ask goes away.
    let onAnswered: () -> Void

    @Environment(\.appLocale) private var appLocale
    @State private var sharing = false

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    var body: some View {
        // Never a skeleton and never an error row. This is a favour being asked on
        // somebody's working screen; if we cannot tell whether it is the right
        // moment, silence is the answer.
        if let moment, moment.ask, let referrals {
            PaperCard {
                VStack(alignment: .leading, spacing: 0) {
                    Text(ReferralShare.askHeadline(moment.customers, locale: appLocale))
                        .font(.golos(15, weight: .semibold))
                        .foregroundStyle(BrandColor.ink)

                    Text(t(ReferralShare.rewardLineKey))
                        .font(.golos(13))
                        .foregroundStyle(BrandColor.muted600)
                        .padding(.top, 4)

                    ViewThatFits(in: .horizontal) {
                        HStack(spacing: 8) { answers }
                        VStack(alignment: .leading, spacing: 8) { answers }
                    }
                    .padding(.top, 12)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(14)
            }
            .sheet(isPresented: $sharing) {
                ShareSheet(
                    item: ReferralShare.shareText(
                        link: referrals.link, code: referrals.code, locale: appLocale
                    )
                ) { completed in
                    sharing = false
                    if completed { onAnswered() }
                }
            }
        }
    }

    @ViewBuilder
    private var answers: some View {
        Button {
            sharing = true
        } label: {
            Text(t(ReferralShare.actionKey))
                .font(.golos(13, weight: .medium))
                .lineLimit(1)
        }
        .buttonStyle(.filled)

        Button(action: onAnswered) {
            Text(t(ReferralShare.askDismissKey))
                .font(.golos(13, weight: .medium))
                .lineLimit(1)
        }
        .buttonStyle(.secondary)
    }
}

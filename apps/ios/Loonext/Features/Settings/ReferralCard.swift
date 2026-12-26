import SwiftUI

/// #288/#399 — the referral link, and what has come of it.
///
/// Inside Settings, next to billing, behind the same `billing.manage` capability
/// the endpoint enforces: the reward is a month off the invoice, so it belongs to
/// whoever the invoice belongs to. The ask at the moment it has been earned lives
/// on the home screen; this is the copy of it somebody comes looking for.
///
/// PARITY. Same words and same states as web's `referral-card.tsx` and Android's
/// `ReferralCard.kt`.
struct ReferralCard: View {
    let view: ReferralsView

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    var body: some View {
        SettingsCard(title: t(ReferralShare.titleKey), anchor: "referral") {
            VStack(alignment: .leading, spacing: 12) {
                Text(t(ReferralShare.rewardLineKey))
                    .font(.golos(13))
                    .foregroundStyle(BrandColor.muted600)

                ShareLink(
                    item: ReferralShare.shareText(link: view.link, code: view.code, locale: appLocale)
                ) {
                    Text(t(ReferralShare.actionKey))
                }
                .buttonStyle(.secondary)

                if !view.referrals.isEmpty {
                    VStack(alignment: .leading, spacing: 6) {
                        ForEach(view.referrals) { row in
                            HStack {
                                Text(ReferralShare.stageLabel(row.stage, locale: appLocale))
                                    .font(.golos(13))
                                Spacer(minLength: 12)
                                Text(TimestampFormat.label(row.created_at, locale: appLocale))
                                    .font(.golos(11.5))
                                    .monospacedDigit()
                                    .exactTime(row.created_at)
                            }
                            .foregroundStyle(BrandColor.muted600)
                        }
                    }
                }
            }
        }
    }
}

import SwiftUI

/// #310 — the waiting room, made into somewhere.
///
/// A tradesperson signs up at 9pm on a Sunday because they are fed up with
/// missing jobs, and we say "come back in a few days" while 10DLC registration
/// clears. The reason people leave is not the wait — it is that "pending" with
/// no visible movement is indistinguishable from broken.
///
/// Three things, and the order is the point: show the wait working, lead with
/// what already works (calls, from day one — a workspace that spends the wait
/// TAKING CALLS has already adopted the product), then sequence the setup that
/// does not depend on approval.
///
/// Ported 1:1 in behaviour from web's `while-you-wait.tsx` and Android's
/// `WhileYouWait.kt`; the copy comes from the shared derivation, so two devices
/// cannot describe the same wait differently.
struct WhileYouWait: View {
    let company: CompanyView?
    /// #310/#503: the card's three doors.
    ///
    /// REQUIRED, and typed. These were one optional `((String) -> Void)?`, and
    /// `ForYouTab` passed nil — so every button here was a dead tap on the
    /// first surface a new workspace sees. An optional navigation callback
    /// turns "nobody wired this" into silence instead of a compile error.
    ///
    /// Two callbacks rather than one because contacts is a TAB and the other
    /// two are settings sections; a single `(SettingsSection) -> Void` could
    /// not express the first.
    let onOpenContacts: () -> Void
    let onOpenSettings: (SettingsSection) -> Void

    @Environment(\.appLocale) private var appLocale

    private var brand: String? { company?.registration.brand?.status }
    private var campaign: String? { company?.registration.campaign?.status }

    var body: some View {
        // Only while the wait is genuinely on the carriers. A workspace we are
        // waiting ON gets nothing here — pointing it at setup work would point
        // away from the thing actually blocking it.
        if let company, company.needs_you == nil, isWaitingOnRegistration(brand: brand, campaign: campaign) {
            let progress = registrationProgress(
                brand: brand, campaign: campaign, locale: appLocale
            )

            VStack(alignment: .leading, spacing: 4) {
                Text(progress.title)
                    .font(.golos(14, weight: .semibold))
                Text(progress.next)
                    .font(.golos(14))
                    .foregroundStyle(.secondary)

                // The bar marks steps BEHIND you, not time remaining — a
                // countdown we cannot honour is worse than none. Never 0: a bar
                // at zero for four days is the spinner this replaces.
                ProgressView(value: Double(progress.percent) / 100.0)
                    .tint(BrandColor.accentMark)
                    .padding(.top, 8)
                if let expected = progress.expected {
                    Text(expected)
                        .font(.golos(13))
                        .foregroundStyle(.secondary)
                }

                // What already works. FIRST, not as a footnote.
                HStack(alignment: .top, spacing: 10) {
                    Image(systemName: "phone")
                        .font(.scaled(IconSize.small))
                    VStack(alignment: .leading, spacing: 2) {
                        Text(AppStrings.translate(appLocale, "inbox.whileWaitCallsWork"))
                            .font(.golos(14))
                        Text(AppStrings.translate(appLocale, "inbox.whileWaitCallsBody"))
                        .font(.golos(13))
                        .foregroundStyle(.secondary)
                    }
                }
                .padding(.top, 12)

                // Three, not the whole settings surface.
                setupStep(
                    AppStrings.translate(appLocale, "inbox.whileWaitContacts"),
                    onOpenContacts
                )
                setupStep(AppStrings.translate(appLocale, "inbox.whileWaitInvite")) {
                    onOpenSettings(.team)
                }
                setupStep(AppStrings.translate(appLocale, "inbox.whileWaitHours")) {
                    onOpenSettings(.hours)
                }
            }
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 14))
        }
    }

    /// One thing worth doing now.
    ///
    /// Deliberately NOT a checkbox. Completion would need a definition of
    /// "enough contacts" we do not have, and a checklist that stays unticked
    /// while somebody has plainly done the work is its own small insult.
    @ViewBuilder
    private func setupStep(
        _ label: String,
        _ action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            HStack {
                Text(label)
                    .font(.golos(14))
                Spacer()
                Image(systemName: "chevron.right")
                    .font(.scaled(IconSize.small))
                    .foregroundStyle(.secondary)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .padding(.vertical, 6)
    }
}

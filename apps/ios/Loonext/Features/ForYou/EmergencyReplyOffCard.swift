import SwiftUI

/// D316: the reply to an emergency was on without anybody choosing it, and went off. An owner or
/// admin hears that here, with the words customers no longer get, until one of them answers.
/// The website's `emergency-reply-off.tsx`.
struct EmergencyReplyOffCard: View {
    let company: CompanyView?
    let role: String?
    let isSaving: Bool
    let onAnswer: @MainActor (Bool) -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        if let company, company.emergency_reply_went_off, MemberRole.has(role, Capability.settingsManage) {
            PaperCard {
                VStack(alignment: .leading, spacing: 0) {
                    Text(AppStrings.translate(appLocale, "inbox.emergencyReplyOffTitle"))
                        .font(.golos(15, weight: .semibold))
                        .foregroundStyle(BrandColor.ink)

                    Text(AppStrings.translate(appLocale, "inbox.emergencyReplyOffBody"))
                        .font(.golos(13))
                        .foregroundStyle(BrandColor.muted600)
                        .padding(.top, 4)

                    PreviewBubble(text: company.emergency_effective_message)

                    ViewThatFits(in: .horizontal) {
                        HStack(spacing: 8) { answers }
                        VStack(alignment: .leading, spacing: 8) { answers }
                    }
                    .padding(.top, 12)
                    .disabled(isSaving)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(14)
            }
        }
    }

    @ViewBuilder
    private var answers: some View {
        Button {
            onAnswer(true)
        } label: {
            Text(AppStrings.translate(appLocale, "misc.turnOn"))
                .font(.golos(13, weight: .medium))
                .lineLimit(1)
        }
        .buttonStyle(.filled)

        Button {
            onAnswer(false)
        } label: {
            Text(AppStrings.translate(appLocale, "inbox.emergencyReplyLeaveOff"))
                .font(.golos(13, weight: .medium))
                .lineLimit(1)
        }
        .buttonStyle(.secondary)
    }
}

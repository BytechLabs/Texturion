import SwiftUI

/// #339 — the two things we can say about an old build, and they are not the
/// same kind of thing.
///
/// SOFT: a calm card at the bottom, dismissible for the session. An update
/// exists and is worth having; ignoring it costs nothing, so it does not get a
/// sheet and does not steal focus.
///
/// BLOCK: a full screen nobody can get past. D71 reserves it for security or
/// genuine incompatibility — for a plumber standing in a customer's basement,
/// being locked out is worse than almost any bug it would prevent. It always
/// names WHY and always offers the way out.
///
/// Ported 1:1 in behaviour from web's `update-prompt.tsx` and Android's
/// `UpdatePrompt.kt`, because a person with two devices must not be told two
/// different things about the same release.
struct UpdatePrompt: View {
    let state: UpdateState

    /// Dismissal is per RECOMMENDED VERSION: a tap made last week must not
    /// swallow the next release's notice.
    @State private var dismissedVersion: String?

    var body: some View {
        switch state.requirement {
        case .block:
            UpdateBlock(policy: state.policy)
        case .soft:
            if dismissedVersion != state.policy?.recommended_version {
                UpdateCard(
                    policy: state.policy,
                    onDismiss: { dismissedVersion = state.policy?.recommended_version }
                )
            }
        case .none:
            EmptyView()
        }
    }
}

private struct UpdateCard: View {
    let policy: AppReleasePolicy?
    let onDismiss: () -> Void

    @Environment(\.openURL) private var openURL
    @Environment(\.appLocale) private var appLocale

    var body: some View {
        VStack {
            Spacer()
            HStack(alignment: .top, spacing: 12) {
                Image(systemName: "arrow.down.circle")
                    .font(.scaled(IconSize.large))
                    .foregroundStyle(.secondary)
                VStack(alignment: .leading, spacing: 4) {
                    Text(AppStrings.translate(appLocale, "shell.updateReadyTitle"))
                        .font(.golos(14, weight: .semibold))
                    // The server's reason when it gave one. Never invented
                    // here: a demand we cannot explain is one nobody should
                    // trust. Not translated either, for the same reason every
                    // other client renders an API sentence verbatim — that copy
                    // is the server's to word and to translate.
                    Text(
                        policy?.message
                            ?? AppStrings.translate(appLocale, "shell.updateReadyBody")
                    )
                    .font(.golos(14))
                    .foregroundStyle(.secondary)
                    Button(AppStrings.translate(appLocale, "shell.updateAction")) {
                        openUpdate()
                    }
                    .buttonStyle(.filled)
                    .padding(.top, 8)
                }
                Spacer(minLength: 0)
                Button {
                    onDismiss()
                } label: {
                    Image(systemName: "xmark")
                        .font(.scaled(IconSize.small))
                        .foregroundStyle(.secondary)
                }
                .accessibilityLabel(AppStrings.translate(appLocale, "shell.updateDismiss"))
            }
            .padding(16)
            .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 14))
            .padding(16)
        }
    }

    private func openUpdate() {
        if let raw = policy?.update_url, let url = URL(string: raw) {
            openURL(url)
        }
    }
}

/// The floor. No dismiss control, on purpose — a block somebody can tap past
/// is not a block. The version is shown because support's first question is
/// "what are you running", and the person is by construction unable to reach
/// the settings screen that would tell them.
private struct UpdateBlock: View {
    let policy: AppReleasePolicy?

    @Environment(\.openURL) private var openURL
    @Environment(\.appLocale) private var appLocale

    var body: some View {
        ZStack {
            Color(.systemBackground).ignoresSafeArea()
            VStack(spacing: 0) {
                Image(systemName: "arrow.down.circle")
                    .font(.scaled(40))
                Text(AppStrings.translate(appLocale, "shell.updateBlockTitle"))
                    .font(.golos(20, weight: .semibold))
                    .padding(.top, 24)
                Text(
                    policy?.message
                        ?? AppStrings.translate(appLocale, "shell.updateBlockBody")
                )
                .font(.golos(14))
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
                .padding(.top, 12)

                Button(AppStrings.translate(appLocale, "shell.updateBlockAction")) {
                    if let raw = policy?.update_url, let url = URL(string: raw) {
                        openURL(url)
                    }
                }
                .buttonStyle(.filled)
                .padding(.top, 24)

                Text(versionLine)
                    .font(.golos(13))
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
                    .padding(.top, 16)
            }
            .padding(24)
        }
    }

    private var versionLine: String {
        var line = AppStrings.translate(
            appLocale,
            "shell.updateVersion",
            [
                "version": AppVersion.current
                    ?? AppStrings.translate(appLocale, "shell.updateUnknownVersion"),
            ]
        )
        if let minimum = policy?.minimum_version {
            line += AppStrings.translate(
                appLocale,
                "shell.updateMinimum",
                ["version": minimum]
            )
        }
        return line
    }
}

import SwiftUI

/// From here the count shows its limit, so nobody meets the limit by surprise.
private let nearLimitShare = 0.8

/// `button` is the label of the button `how` names, read from the button itself.
private struct LouSkill {
    let name: String
    let how: String
    var button: String?
}

private let louSkills: [String: LouSkill] = [
    "suggest_reply": LouSkill(
        name: "shell.louReplyName", how: "shell.louReplyHow", button: "thread.draftWithLou"
    ),
    "thread_summary": LouSkill(
        name: "shell.louCatchUpName", how: "shell.louCatchUpHow", button: "recordMenu.catchUp"
    ),
    "enrich": LouSkill(name: "shell.louTaskName", how: "shell.louTaskHow"),
    "voicemail_transcript": LouSkill(name: "shell.louTranscriptName", how: "shell.louTranscriptHow"),
    "voicemail_intake": LouSkill(name: "shell.louIntakeName", how: "shell.louIntakeHow"),
    "call_wrapup": LouSkill(name: "shell.louWrapupName", how: "shell.louWrapupHow"),
]

/// What Lou can do, where to press for it, and what it did this month.
@MainActor
struct LouOverview: View {
    let graph: AppGraph
    let companyId: String
    let canTurnOn: Bool
    let onOpenSettings: () -> Void

    @Environment(\.appLocale) private var appLocale
    @State private var usage: LoadState<[AiFeatureUsage]> = .loading
    @State private var retry = 0

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(AppStrings.translate(appLocale, "shell.louOverviewDescription"))
                .font(.golos(13))
                .foregroundStyle(BrandColor.muted600)
                .frame(maxWidth: .infinity, alignment: .leading)
            switch usage {
            case .loading:
                ListSkeleton(rows: 4, inset: 0)
            case .failed(let message):
                LoadError(message: message, variant: .inline) { retry += 1 }
            case .ready(let features):
                ForEach(features.filter(\.enabled) + features.filter { !$0.enabled }) { feature in
                    LouSkillCard(feature: feature, canTurnOn: canTurnOn, onOpenSettings: onOpenSettings)
                }
            }
        }
        .task(id: "\(companyId)|\(appLocale)|\(retry)") {
            let repo = SettingsRepository(api: graph.api, sessionStore: graph.sessionStore)
            do {
                usage = .ready(try await repo.usage(companyId, locale: appLocale).ai)
            } catch {
                if !Task.isCancelled { usage = .failed(error.userMessage) }
            }
        }
    }
}

private struct LouSkillCard: View {
    let feature: AiFeatureUsage
    let canTurnOn: Bool
    let onOpenSettings: () -> Void

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private var skill: LouSkill? { louSkills[feature.key] }

    private var name: String {
        if let skill { return t(skill.name) }
        return feature.label.prefix(1).uppercased() + feature.label.dropFirst()
    }

    private var nearLimit: Bool {
        feature.enabled && feature.cap > 0
            && Double(feature.used) >= Double(feature.cap) * nearLimitShare
    }

    private var status: String {
        if !feature.enabled { return t("settingsMore.off") }
        if nearLimit {
            return t("settingsMore.usedOfCap", ["used": "\(feature.used)", "cap": "\(feature.cap)"])
        }
        if feature.used > 0 { return t("shell.louThisMonth", ["count": "\(feature.used)"]) }
        return t("shell.louOn")
    }

    var body: some View {
        PaperCard {
            VStack(alignment: .leading, spacing: 4) {
                HStack(alignment: .firstTextBaseline, spacing: 16) {
                    Text(name)
                        .font(.golos(14, weight: .semibold))
                        .foregroundStyle(BrandColor.ink)
                        .accessibilityAddTraits(.isHeader)
                    Spacer(minLength: 0)
                    Text(status)
                        .font(.golos(12))
                        .foregroundStyle(BrandColor.muted600)
                }
                if let skill {
                    Text(t(skill.how, ["button": skill.button.map { t($0) } ?? ""]))
                        .font(.golos(13))
                        .foregroundStyle(BrandColor.muted600)
                }
                if feature.enabled && feature.outcomesRecorded > 0 {
                    Text(feature.outcomes.map { "\($0.count) \($0.label)" }.joined(separator: " · "))
                        .font(.golos(12))
                        .foregroundStyle(BrandColor.muted600)
                }
                if nearLimit {
                    Text(t(feature.used >= feature.cap ? "shell.louLimitReached" : "settingsMore.aiNearLimit"))
                        .font(.golos(12))
                        .foregroundStyle(BrandColor.overdueAmber)
                }
                if !feature.enabled && canTurnOn && skill != nil {
                    Button(action: onOpenSettings) {
                        Text(t("shell.louTurnOn"))
                            .font(.golos(14, weight: .semibold))
                            .foregroundStyle(BrandColor.olive)
                            .frame(minHeight: 44)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(t("shell.louTurnOnAria", ["name": name]))
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(16)
        }
    }
}

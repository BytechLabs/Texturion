import SwiftUI

/// Seconds before the next phone joins, under "one at a time". Mirrors the server's RING_STEP_SECS.
private let ringStepSeconds = 12
private let defaultRingSeconds = 45

/// NANP ringing is roughly a six-second cadence. A reading, not a unit.
func ringsIn(_ seconds: Int) -> Int {
    max(1, Int((Double(seconds) / 6).rounded()))
}

/// How many phones get a turn inside a window of this length.
func phonesReached(_ seconds: Int) -> Int {
    max(1, (seconds - 1) / ringStepSeconds + 1)
}

/// How a call reaches the team: which phones ring, and for how long.
@MainActor
struct RingCard: View {
    let scope: SettingsScope
    let company: CompanyView
    let onCompanyUpdated: @MainActor (CompanyView) -> Void

    @State private var isSaving = false
    @State private var problem: String?

    @Environment(\.appLocale) private var appLocale

    private var canEdit: Bool { SettingsRoleGate.canEditWorkspace(scope.role) }

    var body: some View {
        SettingsCard(
            title: t("settings.ringTitle"), anchor: "phone-ringing",
            summary: [
                t(company.ring_strategy == "in_turn" ? "settings.ringInTurn" : "settings.ringAll"),
                lengthLabel(company.ring_seconds),
            ].joined(separator: ", ")
        ) {
            ChoiceCards(
                options: [
                    ChoiceOption("all", title: t("settings.ringAll"), detail: t("settings.ringAllDetail")),
                    ChoiceOption("in_turn", title: t("settings.ringInTurn"), detail: t("settings.ringInTurnDetail")),
                ],
                selected: company.ring_strategy,
                enabled: canEdit && !isSaving,
                onSelect: { save("ring_strategy", .string($0), saidAs: "settings.ringUpdated") }
            )
            VStack(alignment: .leading, spacing: 6) {
                Text(t("settings.ringHowLong"))
                    .font(.golos(12))
                    .foregroundStyle(BrandColor.muted600)
                SelectField(
                    options: lengths.map { SelectOption($0, title: lengthLabel($0)) },
                    selected: company.ring_seconds,
                    label: t("settings.ringHowLong"),
                    enabled: canEdit && !isSaving,
                    onSelect: { save("ring_seconds", .number(Double($0)), saidAs: "settings.ringLengthUpdated") }
                )
            }
            .padding(.top, 10)
            if company.ring_strategy == "in_turn" {
                Text(reachNote)
                    .font(.golos(12))
                    .foregroundStyle(BrandColor.muted600)
            }
            InlineError(problem)
            if !canEdit {
                Spacer().frame(height: 4)
                ReadOnlyLine(t("settings.ringReadOnly"))
            }
            SettingChoiceNote(
                scope: scope,
                settingKey: "ring_strategy",
                current: .string(company.ring_strategy),
                defaultLabel: t("settings.ringAll")
            )
            SettingChoiceNote(
                scope: scope,
                settingKey: "ring_seconds",
                current: .number(Double(company.ring_seconds)),
                defaultLabel: lengthLabel(defaultRingSeconds)
            )
            CallEffectNote(scope: scope, reason: "no_answer_in_time")
        }
    }

    /// The saved length is always offered, even when it isn't one of the usual four.
    private var lengths: [Int] {
        Set(ringSecondChoices + [company.ring_seconds]).sorted()
    }

    private var reachNote: String {
        let phones = phonesReached(company.ring_seconds)
        let seconds = String(company.ring_seconds)
        return phones == 1
            ? t("settings.ringInTurnNoteOne", ["seconds": seconds])
            : t("settings.ringInTurnNote", ["seconds": seconds, "phones": String(phones)])
    }

    private func lengthLabel(_ seconds: Int) -> String {
        t("settings.ringSecondsLabel", ["seconds": String(seconds), "rings": String(ringsIn(seconds))])
    }

    private func save(_ field: String, _ value: JSONValue, saidAs confirmationKey: String) {
        problem = nil
        isSaving = true
        Task {
            do {
                onCompanyUpdated(
                    try await scope.repo.updateCompany(scope.companyId, patch: .object([field: value]))
                )
                scope.showMessage(t(confirmationKey))
            } catch {
                problem = error.userMessage
            }
            isSaving = false
        }
    }

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }
}

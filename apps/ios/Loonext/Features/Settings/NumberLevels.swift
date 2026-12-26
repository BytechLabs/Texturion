import SwiftUI

/// D237: every number, and what one person can do on it.
struct NumberLevels: View {
    let numbers: [NumberAccessExplanation]
    let role: String
    var enabled = true
    let onChange: @MainActor (_ numberId: String, _ level: String) -> Void

    @Environment(\.appLocale) private var appLocale

    /// Never by level, or a row would move away as it is changed.
    private var rows: [NumberAccessExplanation] {
        numbers.sorted { ($0.number_e164 ?? "") < ($1.number_e164 ?? "") }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(rows.enumerated()), id: \.element.id) { index, number in
                if index > 0 { RowDivider() }
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 12) {
                        title(number)
                        Spacer(minLength: 0)
                        field(number)
                    }
                    VStack(alignment: .leading, spacing: 6) {
                        title(number)
                        field(number)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .padding(.vertical, 8)
            }
        }
    }

    private func digits(_ number: NumberAccessExplanation) -> String {
        number.number_e164.map(formatPhone) ?? AppStrings.translate(appLocale, "settingsMore.aNumber")
    }

    private func title(_ number: NumberAccessExplanation) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(number.label ?? digits(number))
                .font(.golos(15))
                .foregroundStyle(BrandColor.ink)
            if number.label != nil {
                Text(digits(number))
                    .font(.golos(13))
                    .foregroundStyle(BrandColor.muted600)
            }
        }
    }

    private func field(_ number: NumberAccessExplanation) -> some View {
        let choices = numberAccessChoices(role)
        return SelectField(
            options: choices.map {
                SelectOption($0, title: numberAccessLevelLabel($0, locale: appLocale, role: role))
            },
            // Somebody who can't write notes sees "Can read" either way.
            selected: choices.contains(number.level) ? number.level : NumberAccessLevel.text,
            label: [number.label, digits(number)].compactMap { $0 }.joined(separator: ", "),
            enabled: enabled,
            showsDetail: false,
            onSelect: { onChange(number.phone_number_id, $0) }
        )
        .fixedSize()
    }
}

/// D237: the numbers somebody on the team can use. A change is saved as it is made.
/// Draws nothing for a role that reaches every number, or none.
struct MemberNumbers: View {
    let scope: SettingsScope
    let member: Member

    var body: some View {
        if numberAccessIsChosen(member.role) {
            SavedNumbers(
                role: member.role,
                read: { try await scope.repo.memberNumberAccess(scope.companyId, userId: member.user_id).numbers },
                keep: { numberId, level in
                    try await scope.repo.setMemberNumber(
                        scope.companyId, userId: member.user_id, numberId: numberId, level: level
                    )
                },
                onLateFailure: { scope.showMessage($0) }
            )
        }
    }
}

/// The same for somebody who has not joined yet.
struct InviteNumbers: View {
    let scope: SettingsScope
    let invite: Invite
    let onChanged: @MainActor () -> Void

    /// What has been saved here. Nil until then.
    @State private var saved: [String: String]?

    private var chosen: [String: String] { saved ?? invite.numbers ?? [:] }

    var body: some View {
        if numberAccessIsChosen(invite.role) {
            SavedNumbers(
                role: invite.role,
                read: { try await scope.repo.newcomerNumbers(scope.companyId, role: invite.role).with(chosen) },
                keep: { numberId, level in
                    var next = chosen
                    next[numberId] = level
                    try await scope.repo.changeInviteNumbers(scope.companyId, inviteId: invite.id, numbers: next)
                    saved = next
                    onChanged()
                },
                onLateFailure: { scope.showMessage($0) }
            )
        }
    }
}

extension [NumberAccessExplanation] {
    func with(_ chosen: [String: String]) -> [NumberAccessExplanation] {
        map { number in
            var number = number
            number.level = chosen[number.phone_number_id] ?? number.level
            return number
        }
    }
}

private struct SavedNumbers: View {
    /// Whether the sheet is still up when a change comes back.
    @MainActor
    private final class Presence {
        var isShown = true
    }

    let role: String
    let read: @MainActor () async throws -> [NumberAccessExplanation]
    let keep: @MainActor (_ numberId: String, _ level: String) async throws -> Void
    /// Told when the sheet was closed before a change came back refused.
    let onLateFailure: @MainActor (String) -> Void

    @State private var state: LoadState<[NumberAccessExplanation]> = .loading
    @State private var tries = 0
    @State private var saving = false
    @State private var failure: String?
    @State private var presence = Presence()

    @Environment(\.appLocale) private var appLocale

    private var hasNumbers: Bool {
        if case .ready(let numbers) = state { return !numbers.isEmpty }
        return true
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if hasNumbers {
                FieldLabel(AppStrings.translate(appLocale, "settingsMore.numbersLink"))
                    .padding(.top, 20)
                levels
                InlineError(failure)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .task(id: "\(role)|\(tries)") {
            state = .loading
            do {
                state = .ready(try await read())
            } catch is CancellationError {
                return
            } catch {
                state = .failed(error.userMessage)
            }
        }
        .onDisappear { presence.isShown = false }
    }

    @ViewBuilder
    private var levels: some View {
        switch state {
        case .loading:
            ProgressView()
                .frame(maxWidth: .infinity)
                .padding(.vertical, 20)
        case .failed(let message):
            LoadError(message: message, variant: .inline) { tries += 1 }
        case .ready(let numbers):
            NumberLevels(numbers: numbers, role: role, enabled: !saving) { numberId, level in
                change(numbers, numberId, level)
            }
        }
    }

    private func change(_ numbers: [NumberAccessExplanation], _ numberId: String, _ level: String) {
        Haptics.tap()
        failure = nil
        saving = true
        state = .ready(numbers.with([numberId: level]))
        Task {
            do {
                try await keep(numberId, level)
            } catch {
                state = .ready(numbers)
                failure = error.userMessage
                if !presence.isShown { onLateFailure(error.userMessage) }
            }
            saving = false
        }
    }
}

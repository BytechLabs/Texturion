import SwiftUI

private let wordsCap = 10
private let wordMaxLength = 15

/// Everything about an emergency in one place: whether a word alerts the whole
/// crew, which words, and what goes back to the customer (#414, #460, #553).
@MainActor
struct EmergencyCard: View {
    let scope: SettingsScope
    let company: CompanyView
    let onCompanyUpdated: @MainActor (CompanyView) -> Void

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    /// The line every reply ends with, in the language the customer is sent.
    private var safetyLine: String {
        AppStrings.translate(company.locale, emergencySafetyLineKey)
    }

    var body: some View {
        SettingsCard(title: t("settings.emergencyTitle"), anchor: "emergency-words") {
            CompanySwitchRow(
                scope: scope,
                settingKey: "emergency_keyword_enabled",
                saved: company.emergency_keyword_enabled,
                onByDefault: true,
                label: t("settings.emergencyAlertLabel"),
                supporting: t("settings.emergencyAlertHelp"),
                onCompanyUpdated: onCompanyUpdated
            ) { alerting in
                if alerting {
                    EmergencyWords(
                        scope: scope, company: company, onCompanyUpdated: onCompanyUpdated
                    )
                    Spacer().frame(height: 16)
                    reply
                } else if company.away_enabled {
                    EmergencyNotice(
                        notice: awayEmergencyNotice(
                            emergencyEnabled: false,
                            awayMessage: company.away_message ?? awayDefaultText(company),
                            keywords: company.effectiveEmergencyWords,
                            locale: appLocale
                        )
                    )
                }
            }
            if !SettingsRoleGate.canEditWorkspace(scope.role) {
                Spacer().frame(height: 4)
                ReadOnlyLine(t("settings.emergencyReadOnly"))
            }
        }
    }

    private var reply: some View {
        CompanySwitchRow(
            scope: scope,
            settingKey: "emergency_reply_enabled",
            saved: company.emergency_reply_enabled,
            onByDefault: true,
            label: t("settings.emergencyTextBack"),
            supporting: t("settings.emergencyTextBackHelp"),
            onCompanyUpdated: onCompanyUpdated
        ) { replying in
            if replying {
                AutoMessageForm(
                    scope: scope,
                    settingKey: "emergency_message",
                    label: t("settings.emergencyReplyHeading"),
                    // Nobody can remove this line, so say so before a customer does.
                    hint: t("settings.emergencySafetyLineNote", ["line": safetyLine]),
                    saved: company.emergency_message,
                    defaultText: defaultMessage(
                        locale: company.locale,
                        key: "settings.emergencyDefault",
                        custom: company.emergency_message,
                        effective: company.emergency_effective_message
                            .replacingOccurrences(of: " \(safetyLine)", with: "")
                    ),
                    saveLabel: t("settings.emergencySaveAction"),
                    savedNotice: t("settings.emergencySaved"),
                    onCompanyUpdated: onCompanyUpdated
                ) { _ in EmptyView() }
            }
        }
    }
}

/// The words that count. Adding or removing one saves it.
@MainActor
private struct EmergencyWords: View {
    let scope: SettingsScope
    let company: CompanyView
    let onCompanyUpdated: @MainActor (CompanyView) -> Void

    /// The list as it was just changed, until the server answers.
    @State private var pending: [String]?
    @State private var draft = ""
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale

    private var canEdit: Bool { SettingsRoleGate.canEditWorkspace(scope.role) }
    private var words: [String] { pending ?? company.effectiveEmergencyWords }
    private var saving: Bool { pending != nil }

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    var body: some View {
        Text(t("settings.emergencyWordsHeading"))
            .font(.golos(15))
            .padding(.top, 12)
        WrappingWords(words: words, canEdit: canEdit && !saving, onRemove: remove)
        if canEdit {
            HStack(spacing: 8) {
                TextField(t("settings.emergencyAddWordLabel"), text: $draft)
                    .textFieldStyle(.roundedBorder)
                    .autocorrectionDisabled()
                    .textInputAutocapitalization(.characters)
                    .disabled(saving)
                    .onChange(of: draft) { _, value in
                        if value.count > wordMaxLength {
                            draft = String(value.prefix(wordMaxLength))
                        }
                    }
                    .onSubmit { add() }
                Button(t("settings.emergencyAddWordAction")) { add() }
                    .buttonStyle(.secondary)
                    .controlSize(.small)
                    .disabled(saving || draft.isBlank)
            }
            .padding(.top, 8)
        }
        InlineError(error)
    }

    private func add() {
        let word = draft.trimmingCharacters(in: .whitespaces).uppercased()
        if let problem = emergencyKeywordError(word, locale: appLocale) {
            error = problem
        } else if words.contains(word) {
            error = t("settings.emergencyDuplicateWord", ["word": word])
        } else if words.count >= wordsCap {
            error = t("settings.emergencyTooManyWords")
        } else {
            save(words + [word])
            draft = ""
        }
    }

    private func remove(_ word: String) {
        if words.count == 1 {
            error = t("settings.emergencyKeepOneWord")
        } else {
            save(words.filter { $0 != word })
        }
    }

    private func save(_ next: [String]) {
        error = nil
        pending = next
        Task {
            do {
                let updated = try await scope.repo.updateCompany(
                    scope.companyId,
                    patch: .object(["emergency_keywords": .array(next.map { .string($0) })])
                )
                onCompanyUpdated(updated)
            } catch {
                self.error = error.userMessage
            }
            pending = nil
        }
    }
}

/// The one sentence appended to every emergency reply, mirroring
/// `EMERGENCY_SAFETY_LINE` in shared.
///
/// BOTH LANGUAGES ARE THE SERVER'S OWN, copied character for character from
/// `packages/shared/src/locale.ts`. This is the one sentence in the product
/// with a SAFETY property: everything else degrades to "the reader gets
/// English" when a translation is missing, and this would degrade to somebody
/// in danger being told what to do in a language they may not read. A prettier
/// French written here would preview a sentence the server never sends, which
/// is the same failure with better spelling. 911 is the number in Canada and
/// the US alike, so it is as region-neutral in French as it is in English.
let emergencySafetyLineKey = "settings.emergencySafetyLine"

/// The keyword chips, wrapped.
///
/// `Layout`-free on purpose: a handful of short words never needs a custom
/// layout pass, and `LazyVGrid` with adaptive columns would give every chip the
/// same width — which for words of very different lengths reads as a table
/// rather than as a list of words.
@MainActor
private struct WrappingWords: View {
    let words: [String]
    let canEdit: Bool
    let onRemove: (String) -> Void

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    var body: some View {
        FlexibleRows(items: words) { word in
            Button {
                if canEdit { onRemove(word) }
            } label: {
                HStack(spacing: 6) {
                    Text(word)
                        .font(.golos(13))
                    if canEdit {
                        Image(systemName: "xmark")
                            .font(.scaled(IconSize.small, weight: .semibold))
                            .foregroundStyle(BrandColor.muted600)
                    }
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 6)
                // `insetDeep`, not `paper`: this chip sits ON a card, and
                // a paper chip on a paper card is invisible in both themes.
                // The inset ladder is what the palette provides for a well
                // sitting inside a raised surface.
                .background(BrandColor.insetDeep, in: Capsule())
                .foregroundStyle(BrandColor.ink)
            }
            .buttonStyle(.plain)
            .disabled(!canEdit)
            .accessibilityLabel(
                canEdit ? t("settings.emergencyRemoveWordLabel", ["word": word]) : word
            )
        }
    }
}

/// Rows that wrap, built by chunking rather than measuring.
///
/// Four words per row at the shortest phone width, which every keyword fits
/// inside because the column refuses anything over 15 characters. Chunking is
/// exact where measurement would be approximate, and the bound is enforced by
/// the database rather than hoped for here.
@MainActor
private struct FlexibleRows<Item: Hashable, Content: View>: View {
    let items: [Item]
    @ViewBuilder let content: (Item) -> Content

    private var rows: [[Item]] {
        stride(from: 0, to: items.count, by: 3).map { start in
            Array(items[start..<min(start + 3, items.count)])
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            ForEach(Array(rows.enumerated()), id: \.offset) { row in
                HStack(spacing: 6) {
                    ForEach(row.element, id: \.self) { content($0) }
                    Spacer(minLength: 0)
                }
            }
        }
    }
}

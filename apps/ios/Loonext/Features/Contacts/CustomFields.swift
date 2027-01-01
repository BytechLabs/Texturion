import SwiftUI

/// The questions this workspace asks about its customers, in the Edit form.
///
/// Every one shows, answered or not. An answer saves when its field loses focus, and one that
/// can't be saved stays in the field with the reason under it.
struct CustomFields: View {
    static let name = "custom_fields"

    let defs: [ContactFieldDef]
    let values: [String: String]
    /// Takes the changed answers. The server keeps the others as they are.
    let onCommit: ([String: String]) async throws -> Void
    let saves: FormSaves

    @State private var drafts: [String: String]
    /// What is known to be saved.
    @State private var saved: [String: String]
    @State private var errors: [String: String] = [:]
    @State private var failure: String?
    @FocusState private var focused: String?

    @Environment(\.appLocale) private var appLocale

    init(
        defs: [ContactFieldDef],
        values: [String: String],
        saves: FormSaves,
        onCommit: @escaping ([String: String]) async throws -> Void
    ) {
        self.defs = defs
        self.values = values
        self.saves = saves
        self.onCommit = onCommit
        _drafts = State(initialValue: values)
        _saved = State(initialValue: values)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: contactFormSpacing) {
            ForEach(defs) { def in field(def) }
            if let failure { ContactFormError(text: failure) }
        }
        .onChange(of: values) { before, latest in take(latest, over: before) }
        .onChange(of: focused) { previous, _ in
            if let left = defs.first(where: { $0.key == previous }) { commit(left) }
        }
        .onAppear { saves.join(Self.name, finish: finish, forget: { drafts = saved }) }
    }

    @ViewBuilder
    private func field(_ def: ContactFieldDef) -> some View {
        switch def.kind {
        case "checkbox":
            yesOrNo(def)
        case "select":
            ContactFormField(label: def.label) {
                // No answer stays on the list, so one picked by mistake can be taken back.
                SelectField(
                    options: [SelectOption("", title: text("contactsTasks.notSet"))]
                        + (def.options ?? []).map { SelectOption($0, title: $0) },
                    selected: answer(def),
                    label: def.label,
                    fillsWidth: true
                ) { set(def, to: $0) }
                reason(def)
            }
        default:
            ContactFormField(label: def.label) {
                TextField("", text: Binding(get: { answer(def) }, set: { drafts[def.key] = $0 }))
                    .contactFormInput()
                    .keyboardType(def.kind == "number" ? .decimalPad : .default)
                    .focused($focused, equals: def.key)
                    .accessibilityLabel(def.label)
                reason(def)
            }
        }
    }

    private func yesOrNo(_ def: ContactFieldDef) -> some View {
        let value = answer(def)
        return Toggle(isOn: Binding(get: { value == "yes" }, set: { set(def, to: $0 ? "yes" : "no") })) {
            VStack(alignment: .leading, spacing: 2) {
                FieldLabel(def.label)
                // Never asked is not the same as an answered no.
                Text(
                    value.isEmpty
                        ? text("contactsTasks.notAsked") : customFieldAnswer(def, value, locale: appLocale)
                )
                .font(.golos(13))
                .foregroundStyle(BrandColor.muted500)
            }
        }
        .tint(BrandColor.accentMark)
        .accessibilityLabel(def.label)
    }

    @ViewBuilder
    private func reason(_ def: ContactFieldDef) -> some View {
        if let reason = errors[def.key] { ContactFieldError(text: reason) }
    }

    private func text(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    private func answer(_ def: ContactFieldDef) -> String {
        drafts[def.key] ?? ""
    }

    private func set(_ def: ContactFieldDef, to next: String) {
        drafts[def.key] = next
        commit(def)
    }

    private func isChanged(_ def: ContactFieldDef) -> Bool {
        answer(def) != (saved[def.key] ?? "")
    }

    /// What was saved elsewhere, without touching an answer that is being typed.
    private func take(_ latest: [String: String], over before: [String: String]) {
        saved = latest
        for def in defs where answer(def) == (before[def.key] ?? "") {
            drafts[def.key] = latest[def.key]
        }
    }

    private func commit(_ def: ContactFieldDef) {
        guard isValid(def), isChanged(def) else { return }
        Task { _ = await send() }
    }

    /// Says so when the answer isn't one its field takes.
    private func isValid(_ def: ContactFieldDef) -> Bool {
        errors[def.key] = isChanged(def)
            ? ContactFields.valueError(
                kind: def.kind, options: def.options, label: def.label, value: answer(def), locale: appLocale
            ) : nil
        return errors[def.key] == nil
    }

    private func send() async -> Bool {
        var changed: [String: String] = [:]
        for def in defs where isChanged(def) && errors[def.key] == nil { changed[def.key] = answer(def) }
        guard !changed.isEmpty else { return true }
        failure = nil
        do {
            try await onCommit(changed)
            saved.merge(changed) { _, sent in sent }
            return true
        } catch {
            failure = error.userMessage
            return false
        }
    }

    /// Saves the answers still waiting. False when one is refused or doesn't go through.
    private func finish() async -> Bool {
        let waiting = defs.filter { isChanged($0) }
        let answers = waiting.filter { isValid($0) }
        let isSaved = answers.isEmpty ? true : await send()
        return isSaved && answers.count == waiting.count
    }
}

/// An answer as it is read: a yes/no field stores "yes" and "no".
func customFieldAnswer(_ def: ContactFieldDef, _ value: String, locale: String?) -> String {
    if def.kind == "date" {
        // The day is the day wherever it is read.
        return TimestampFormat.longDate("\(value)T12:00:00Z", locale: locale, timeZone: .gmt) ?? value
    }
    guard def.kind == "checkbox" else { return value }
    switch value {
    case "yes": return AppStrings.translate(locale, "contactsTasks.yes")
    case "no": return AppStrings.translate(locale, "contactsTasks.no")
    default: return value
    }
}

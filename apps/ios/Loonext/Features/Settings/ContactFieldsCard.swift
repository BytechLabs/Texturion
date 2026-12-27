import SwiftUI

/// The longest name the API accepts.
private let fieldLabelMax = 80

private let choicesKind = "select"

/// The field a row opened, or a new one.
private struct OpenField: Identifiable {
    let field: ContactFieldDef?

    var id: String { field?.key ?? "" }
}

/// #291: the fields a workspace adds to every contact. A row opens what can be done with one.
@MainActor
struct ContactFieldsCard: View {
    let scope: SettingsScope

    @State private var state: LoadState<ContactFieldsResponse> = .loading
    @State private var attempt = 0
    @State private var opened: OpenField?

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private var saved: [ContactFieldDef] {
        if case .ready(let response) = state { return response.data }
        return []
    }

    var body: some View {
        SettingsCard(
            title: t(ContactFields.Copy.heading),
            anchor: "contact-fields",
            description: hasNone ? t(ContactFields.Copy.intro) : nil
        ) {
            switch state {
            case .loading:
                ListSkeleton(rows: 2, lines: 1, inset: 0).frame(height: 96)
            case .failed(let message):
                LoadError(message: message, variant: .inline) {
                    state = .loading
                    attempt += 1
                }
            case .ready(let response):
                fields(response)
            }
        }
        .task(id: "\(scope.companyId)|\(attempt)") { await load() }
        .sheet(item: $opened) { open in
            FieldSheet(
                field: open.field,
                others: saved.filter { $0.key != open.field?.key },
                onSave: { edited in
                    try await save(
                        open.field == nil ? saved + [edited] : saved.map { $0.key == edited.key ? edited : $0 }
                    )
                },
                onRemove: { try await save(saved.filter { $0.key != open.field?.key }) },
                onDismiss: { opened = nil }
            )
        }
    }

    private var hasNone: Bool {
        if case .ready(let response) = state { return response.data.isEmpty }
        return false
    }

    @ViewBuilder
    private func fields(_ response: ContactFieldsResponse) -> some View {
        ForEach(Array(response.data.enumerated()), id: \.element.key) { index, field in
            if index > 0 { RowDivider() }
            let kind = t(ContactFields.kindKey(field.kind))
            ItemRow(
                title: field.label,
                detail: TimedText(visible: kind, spoken: kind),
                onOpen: { opened = OpenField(field: field) }
            )
        }
        if response.data.count < response.cap {
            Button(t("settings.contactFieldsAdd")) { opened = OpenField(field: nil) }
                .buttonStyle(.secondary)
                .padding(.top, 8)
        } else {
            ReadOnlyLine(t(ContactFields.Copy.capReached, ["count": String(response.cap)]))
                .padding(.top, 8)
        }
    }

    private func load() async {
        do {
            state = .ready(try await scope.repo.contactFields(scope.companyId))
        } catch {
            if !Task.isCancelled { state = .failed(error.userMessage) }
        }
    }

    /// The server keeps the whole list, so every change sends all of it.
    private func save(_ fields: [ContactFieldDef]) async throws {
        state = .ready(try await scope.repo.saveContactFields(companyId: scope.companyId, fields: fields))
        opened = nil
    }
}

/// One field: what it is called, and its choices. The kind is asked only for a new one.
@MainActor
private struct FieldSheet: View {
    let field: ContactFieldDef?
    let others: [ContactFieldDef]
    let onSave: @MainActor (ContactFieldDef) async throws -> Void
    let onRemove: @MainActor () async throws -> Void
    let onDismiss: @MainActor () -> Void

    @State private var label: String
    @State private var kind: String
    @State private var choices: String
    @State private var isRemoving = false
    @State private var isPending = false
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale

    init(
        field: ContactFieldDef?,
        others: [ContactFieldDef],
        onSave: @escaping @MainActor (ContactFieldDef) async throws -> Void,
        onRemove: @escaping @MainActor () async throws -> Void,
        onDismiss: @escaping @MainActor () -> Void
    ) {
        self.field = field
        self.others = others
        self.onSave = onSave
        self.onRemove = onRemove
        self.onDismiss = onDismiss
        _label = State(initialValue: field?.label ?? "")
        _kind = State(initialValue: field?.kind ?? ContactFields.kinds[0])
        _choices = State(initialValue: (field?.options ?? []).joined(separator: "\n"))
    }

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private var isTyped: Bool {
        label != field?.label ?? "" || choices != (field?.options ?? []).joined(separator: "\n")
    }

    var body: some View {
        if isRemoving {
            ConfirmSheet(
                title: t("settings.contactFieldRemoveTitle", ["name": field?.label ?? ""]),
                message: t(ContactFields.Copy.deleteWarning),
                confirmLabel: t("settings.contactFieldsRemove"),
                destructive: true,
                pending: isPending,
                error: error,
                onConfirm: { run(onRemove) },
                onDismiss: onDismiss
            )
        } else {
            form.interactiveDismissDisabled(isTyped)
        }
    }

    private var form: some View {
        // Said while somebody is deciding what a field is for.
        let message = field == nil ? t(ContactFields.Copy.privacy) : nil
        return SettingSheet(
            title: field?.label ?? t("settings.contactFieldsAdd"),
            message: message.map { TimedText(visible: $0, spoken: $0) }
        ) {
            VStack(alignment: .leading, spacing: 16) {
                VStack(alignment: .leading, spacing: 6) {
                    FieldLabel(t("settings.contactFieldLabelLabel"))
                    TextField(
                        t("settings.contactFieldLabelLabel"),
                        text: $label,
                        prompt: Text(t("settings.contactFieldLabelPlaceholder"))
                    )
                    .textFieldStyle(.roundedBorder)
                    .onChange(of: label) { _, next in
                        if next.count > fieldLabelMax { label = String(next.prefix(fieldLabelMax)) }
                    }
                }
                if field == nil {
                    VStack(alignment: .leading, spacing: 6) {
                        FieldLabel(t("settings.contactFieldKindLabel"))
                        SelectField(
                            options: ContactFields.kinds.map {
                                SelectOption($0, title: t(ContactFields.kindKey($0)))
                            },
                            selected: kind,
                            label: t("settings.contactFieldKindLabel"),
                            fillsWidth: true,
                            onSelect: { kind = $0 }
                        )
                    }
                }
                if kind == choicesKind {
                    VStack(alignment: .leading, spacing: 6) {
                        FieldLabel(t("settings.contactFieldChoicesLabel"))
                        TextField(
                            t("settings.contactFieldChoicesLabel"),
                            text: $choices,
                            prompt: Text(t("settings.contactFieldChoicesPlaceholder")),
                            axis: .vertical
                        )
                        .textFieldStyle(.roundedBorder)
                        .lineLimit(3 ... 8)
                    }
                }
            }
            .disabled(isPending)
            InlineError(error)
            WrappingRows(spacing: 8) {
                Button(t(isPending ? "common.saving" : "common.save")) { save() }
                    .buttonStyle(.filled)
                if field != nil {
                    Button(t("settings.contactFieldsRemove")) {
                        error = nil
                        isRemoving = true
                    }
                    .buttonStyle(.secondary(BrandColor.destructive))
                }
            }
            .disabled(isPending)
            .padding(.top, 16)
        }
    }

    private func save() {
        let name = label.trimmingCharacters(in: .whitespacesAndNewlines)
        // Answers are stored under the key, so a saved field keeps its own when it is renamed.
        guard !name.isEmpty, let key = field?.key ?? ContactFields.key(name) else {
            error = t("settings.contactFieldsNeedName")
            return
        }
        guard !others.contains(where: { $0.key == key }) else {
            error = t("settings.contactFieldsNameTaken")
            return
        }
        var edited = field ?? ContactFieldDef(kind: kind)
        edited.key = key
        edited.label = name
        edited.options = kind == choicesKind
            ? Array(
                choices.split(separator: "\n")
                    .map { $0.trimmingCharacters(in: .whitespaces) }
                    .filter { !$0.isEmpty }
                    .prefix(ContactFields.optionsCap)
            )
            : nil
        run { try await onSave(edited) }
    }

    private func run(_ work: @escaping @MainActor () async throws -> Void) {
        isPending = true
        error = nil
        Task {
            do {
                try await work()
            } catch {
                self.error = error.userMessage
            }
            isPending = false
        }
    }
}

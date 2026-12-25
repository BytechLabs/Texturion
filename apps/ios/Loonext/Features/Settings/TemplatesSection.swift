import SwiftUI

/// Mirrors the API schema (routes/templates.ts): trimmed 1...120 / 1...2000.
private let templateNameMax = 120
private let templateBodyMax = 2000
/// Mirrors templates_category_len: a label, not a sentence.
private let templateCategoryMax = 40

/// Append a {token}, keeping one space between it and whatever came before.
private func appendToken(_ body: String, _ token: String) -> String {
    let separator = body.isEmpty || body.hasSuffix(" ") ? "" : " "
    return "\(body)\(separator){\(token)}"
}

/// "Updated 8 minutes ago by Dana".
private func updatedLine(_ iso: String, editor: String?, locale: String?) -> TimedText {
    let stamp = timedText(locale: locale) { time in time(iso) }
    let inWords = parseWireTimestamp(iso).flatMap { minutesAgoInWords(since: $0, locale: locale) }
    func say(_ time: String) -> String {
        let line = AppStrings.translate(locale, "settingsMore.updatedOn", ["when": time])
        // Who changed it: one person's edit changes what everyone else says to customers.
        guard let editor, !editor.trimmingCharacters(in: .whitespaces).isEmpty else { return line }
        return AppStrings.translate(
            locale, "settingsMore.updatedBy", ["line": line, "editor": editor]
        )
    }
    return TimedText(visible: say(inWords ?? stamp.visible), spoken: say(inWords ?? stamp.spoken))
}

/// "just now" or "8 minutes ago", where a list would say "8m"; nil past the first hour.
func minutesAgoInWords(since date: Date, locale: String?, now: Date = Date()) -> String? {
    let shape = timestampShape(
        atMs: Int64(date.timeIntervalSince1970 * 1000),
        nowMs: Int64(now.timeIntervalSince1970 * 1000),
        timeZone: .current
    )
    switch shape.bucket {
    case .now:
        return AppStrings.translate(locale, "thread.agoJustNow")
    case .minutesAgo where shape.minutes == 1:
        return AppStrings.translate(locale, "thread.agoOneMinute")
    case .minutesAgo:
        return AppStrings.translate(locale, "thread.agoMinutes", ["count": String(shape.minutes)])
    default:
        return nil
    }
}

/// Templates (parity with apps/web settings/templates): saved replies the crew
/// can send in one tap. The phones could already READ these in the composer's
/// picker but not manage them, so fixing a typo in the reply you send twenty
/// times a day meant finding a laptop. This is the web page's behaviour —
/// create, edit, delete — in the settings section grammar.
///
/// #461: CURATING the set is admin's now — a template is words the whole crew
/// sends in the business's name, the same class of thing as the away message
/// and the voicemail greeting, both already admin. USING them is untouched: the
/// composer's "/" picker reads the same list and every member still has it.
/// This section no longer appears in a member's settings index at all
/// (it needs `settings.manage`), and the API answers the three write routes
/// with the same axis.
@MainActor
struct TemplatesSectionView: View {
    let scope: SettingsScope
    let company: CompanyView
    let onCompanyUpdated: @MainActor (CompanyView) -> Void

    @State private var state: LoadState<[Template]> = .loading
    @State private var refreshKey = 0
    @State private var creating = false

    private var repo: MessagingRepository { MessagingRepository(api: scope.graph.api) }
    private var canCurate: Bool { MemberRole.has(scope.role, Capability.settingsManage) }

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    var body: some View {
        // One child, so `.task`/`.sheet` attach once: a Group applies its
        // modifiers to EVERY child, which would double the load and the sheet.
        Group {
            switch state {
            case .loading:
                ListSkeleton(rows: 4, lines: 2, inset: 0)
                    .frame(maxWidth: .infinity, minHeight: 220)
            case .failed(let message):
                LoadError(message: message) { refreshKey += 1 }
                    .frame(maxWidth: .infinity, minHeight: 220)
            case .ready(let templates):
                content(templates)
            }
        }
        .task(id: "\(scope.companyId)|\(refreshKey)") { await load() }
        .sheet(isPresented: $creating) {
            TemplateEditorSheet(
                scope: scope,
                company: company,
                template: nil,
                existingCategories: knownCategories,
                onSaved: {
                    creating = false
                    refreshKey += 1
                },
                onDelete: {},
                onDismiss: { creating = false }
            )
        }
    }

    @ViewBuilder
    private func content(_ templates: [Template]) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(t("settingsMore.templatesIntro"))
                .font(.golos(12.5))
                .foregroundStyle(BrandColor.muted600)
                .padding(.horizontal, 20)
                .padding(.top, 4)
                .padding(.bottom, 2)

            SettingsCard(title: t("settingsMore.savedReplies"), anchor: "templates-list") {
                VStack(alignment: .leading, spacing: 0) {
                    if templates.isEmpty {
                        ReadOnlyLine(t("settingsMore.noTemplatesYet"))
                    } else {
                        // #274: gathered under whatever headings the crew has
                        // written. A shop that never uses categories sees the
                        // flat list it always had.
                        ForEach(groupTemplates(templates)) { group in
                            if let label = group.label {
                                Text(label)
                                    .font(.golos(11, weight: .semibold))
                                    .foregroundStyle(BrandColor.muted500)
                                    .padding(.top, 10)
                                    .padding(.bottom, 2)
                            }
                            ForEach(Array(group.rows.enumerated()), id: \.element.id) { index, template in
                                if index > 0 { RowDivider() }
                                TemplateRowView(
                                    scope: scope,
                                    company: company,
                                    template: template,
                                    canEdit: canCurate,
                                    existingCategories: knownCategories
                                ) { refreshKey += 1 }
                            }
                        }
                    }
                    if canCurate {
                        Button(t("settingsMore.newTemplate")) { creating = true }
                            .buttonStyle(.filled)
                            .padding(.top, 10)
                    }
                }
            }

            // #298: tags live here rather than in a fifteenth settings section.
            // /features/templates-and-tags already pairs them in the product's
            // own vocabulary, so this is a name the crew has seen rather than
            // one invented for a settings row.
            TagsCard(
                scope: scope,
                company: company,
                onCompanyUpdated: onCompanyUpdated
            )
        }
    }

    /**
     * #274 — the groupings this workspace already uses.
     *
     * Offered as chips so the common act is reusing one rather than inventing
     * a near-duplicate: "Quoting" and "quotes" as separate groups is the same
     * sprawl #298 fixed for tags, one level up.
     */
    private var knownCategories: [String] {
        guard case .ready(let rows) = state else { return [] }
        var seen: Set<String> = []
        for row in rows {
            let category = (row.category ?? "")
                .trimmingCharacters(in: .whitespacesAndNewlines)
            if !category.isEmpty { seen.insert(category) }
        }
        return seen.sorted { $0.lowercased() < $1.lowercased() }
    }

    // Read fresh on every visit: this screen is the only writer of the list, so
    // anything it held on to would just be the value the next create/edit/delete
    // invalidates.
    private func load() async {
        do {
            state = .ready(try await repo.templates(companyId: scope.companyId).data)
        } catch {
            // A cancelled read was superseded by a newer one (a refreshKey bump
            // re-keys this task) — never a failure worth reporting.
            if Task.isCancelled { return }
            // A failed REFRESH keeps the list on screen (the crew is still
            // reading it); only a failed first load takes the whole section.
            if case .ready = state {
                scope.showMessage(error.userMessage)
            } else {
                state = .failed(error.userMessage)
            }
        }
    }
}

// MARK: - Row

/// A template's name and the first lines of its text. Each row owns the editor it
/// opens and the question about deleting, so a pending delete and its error belong
/// to one template rather than the whole list.
private struct TemplateRowView: View {
    let scope: SettingsScope
    let company: CompanyView
    let template: Template
    let canEdit: Bool
    /// #274: passed down so the edit sheet can offer them as chips.
    var existingCategories: [String] = []
    let onChanged: @MainActor () -> Void

    @State private var editing = false
    /// The question waits for the editor to close: one sheet is never over another.
    @State private var asksToDelete = false
    @State private var confirmingDelete = false
    @State private var deleting = false
    @State private var deleteError: String?

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private var onOpen: (@MainActor () -> Void)? {
        guard canEdit else { return nil }
        return { editing = true }
    }

    var body: some View {
        VStack(spacing: 0) {
            let text = MergeFields.nameMergeFields(template.body, locale: appLocale)
            ItemRow(
                title: template.name,
                detail: TimedText(visible: text, spoken: text),
                onOpen: onOpen
            )
            .sheet(isPresented: $editing, onDismiss: askToDelete) {
                TemplateEditorSheet(
                    scope: scope,
                    company: company,
                    template: template,
                    existingCategories: existingCategories,
                    onSaved: {
                        editing = false
                        onChanged()
                    },
                    onDelete: {
                        asksToDelete = true
                        editing = false
                    },
                    onDismiss: { editing = false }
                )
            }
        }
        .sheet(isPresented: $confirmingDelete, onDismiss: { deleteError = nil }) {
            ConfirmSheet(
                title: t("settingsMore.deleteTemplateTitle", ["name": template.name]),
                message: t("settingsMore.deleteTemplateBody"),
                confirmLabel: t("common.delete"),
                destructive: true,
                pending: deleting,
                error: deleteError,
                dismissLabel: t("settingsMore.keepIt"),
                onConfirm: { delete() },
                onDismiss: { confirmingDelete = false }
            )
        }
    }

    private func askToDelete() {
        guard asksToDelete else { return }
        asksToDelete = false
        confirmingDelete = true
    }

    private func delete() {
        deleting = true
        deleteError = nil
        let repo = MessagingRepository(api: scope.graph.api)
        Task {
            do {
                try await repo.deleteTemplate(
                    companyId: scope.companyId,
                    templateId: template.id
                )
                confirmingDelete = false
                scope.showMessage(t("settingsMore.templateDeleted"))
                onChanged()
            } catch {
                deleteError = error.userMessage
            }
            deleting = false
        }
    }
}

// MARK: - Editor

/// Create (`template` nil) or edit a saved reply — the web dialog's twin.
private struct TemplateEditorSheet: View {
    let scope: SettingsScope
    let company: CompanyView
    let template: Template?
    /// #274: the groupings this workspace already uses, offered as chips.
    /// Reusing one has to be easier than typing one, or "Quoting" and "quotes"
    /// become separate groups — the sprawl #298 fixed for tags, one level up.
    let existingCategories: [String]
    let onSaved: @MainActor () -> Void
    /// Closes this editor and asks about deleting its template.
    let onDelete: @MainActor () -> Void
    let onDismiss: @MainActor () -> Void

    @State private var name: String
    /// Not `body`: that name belongs to the View requirement below.
    @State private var draft: String
    /// #274: the crew's own grouping. Blank is how it is cleared — the API
    /// normalises "" to null, so sending it plainly is how a clear travels.
    @State private var category: String
    @State private var saving = false
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    init(
        scope: SettingsScope,
        company: CompanyView,
        template: Template?,
        existingCategories: [String] = [],
        onSaved: @escaping @MainActor () -> Void,
        onDelete: @escaping @MainActor () -> Void,
        onDismiss: @escaping @MainActor () -> Void
    ) {
        self.scope = scope
        self.company = company
        self.template = template
        self.existingCategories = existingCategories
        self.onSaved = onSaved
        self.onDelete = onDelete
        self.onDismiss = onDismiss
        _name = State(initialValue: template?.name ?? "")
        _draft = State(initialValue: template?.body ?? "")
        _category = State(initialValue: template?.category ?? "")
    }

    private var trimmedName: String {
        name.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private var trimmedBody: String {
        draft.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// Exactly the send-time substitution, so what you see is what ships. #274: every
    /// token resolved, because an unresolved {address} renders as nothing, which is
    /// exactly what a broken token looks like.
    private var preview: String {
        MergeFields.previewTemplate(
            trimmedBody,
            businessName: company.name,
            ourNumberE164: company.numbers.first { $0.status == "active" }?.number_e164
        )
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(t(template == nil ? "settingsMore.newTemplate" : "settingsMore.editTemplate"))
                .font(.golos(17, weight: .semibold))
                .foregroundStyle(BrandColor.ink)
            if let template {
                let updated = updatedLine(
                    template.updated_at, editor: template.updated_by_name, locale: appLocale
                )
                Text(updated.visible)
                    .spokenAs(updated)
                    .font(.golos(12))
                    .foregroundStyle(BrandColor.muted600)
                    .padding(.top, 2)
                    .padding(.bottom, 12)
            }
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    nameField
                    Spacer().frame(height: 14)
                    categoryField
                    Spacer().frame(height: 14)
                    messageField
                    Spacer().frame(height: 14)
                    variablesRow
                    if !trimmedBody.isEmpty {
                        PreviewBubble(
                            label: t("settingsMore.previewFor", ["name": sampleFirstName]),
                            text: preview
                        )
                    }
                    InlineError(error)
                    if template != nil {
                        Button(t("common.delete")) { onDelete() }
                            .buttonStyle(.secondary(BrandColor.destructive))
                            .controlSize(.small)
                            .disabled(saving)
                            .padding(.top, 14)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            HStack {
                Button(t("common.cancel")) { onDismiss() }
                    .buttonStyle(.secondary)
                    .disabled(saving)
                Spacer()
                Button(saveLabel) { save() }
                    .buttonStyle(.filled)
                    .disabled(saving || trimmedName.isEmpty || trimmedBody.isEmpty)
            }
            .padding(.top, 16)
        }
        .padding(20)
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .interactiveDismissDisabled(saving)
    }

    private var nameField: some View {
        VStack(alignment: .leading, spacing: 6) {
            FieldLabel(t("settingsMore.templateName"))
            TextField(t("settingsMore.templateNameSample"), text: Binding(
                get: { name },
                set: { next in
                    if next.count <= templateNameMax { name = next }
                }
            ))
            .textFieldStyle(.roundedBorder)
            .disabled(saving)
        }
    }

    private var messageField: some View {
        VStack(alignment: .leading, spacing: 6) {
            FieldLabel(t("settingsMore.templateMessage"))
            TextField(t("settingsMore.templateMessageSample"), text: Binding(
                get: { draft },
                set: { next in
                    if next.count <= templateBodyMax { draft = next }
                }
            ), axis: .vertical)
            .textFieldStyle(.roundedBorder)
            .lineLimit(3 ... 8)
            .disabled(saving)
            // Counted on the words that go out: an accent in the business's name more than
            // halves what fits in one part.
            let meter = segmentMeter(preview, locale: appLocale)
            if meter.visible {
                Text(meter.label)
                    .font(.golos(12))
                    .foregroundStyle(.secondary)
            }
        }
    }

    /// #274 — the crew's own grouping, offered rather than imposed. The chips
    /// are the categories this workspace has ALREADY used, so reusing one is a
    /// tap and inventing one is still a free-text box away.
    private var categoryField: some View {
        VStack(alignment: .leading, spacing: 6) {
            FieldLabel(t("settingsMore.templateCategory"))
            TextField(t("settingsMore.templateCategory"), text: $category, prompt: Text(verbatim: ""))
                .textFieldStyle(.roundedBorder)
                .disabled(saving)
                .onChange(of: category) { _, next in
                    if next.count > templateCategoryMax {
                        category = String(next.prefix(templateCategoryMax))
                    }
                }
            // The one already in the field is not offered again under it.
            let chosen = category.trimmingCharacters(in: .whitespacesAndNewlines)
            let offered = existingCategories.filter { $0 != chosen }
            if !offered.isEmpty {
                LazyVGrid(
                    columns: [GridItem(.adaptive(minimum: 104), spacing: 8, alignment: .leading)],
                    alignment: .leading,
                    spacing: 8
                ) {
                    ForEach(offered, id: \.self) { existing in
                        Button(existing) { category = existing }
                            .buttonStyle(.secondary)
                            .controlSize(.small)
                            .disabled(saving)
                    }
                }
            }
        }
    }

    private var variablesRow: some View {
        VStack(alignment: .leading, spacing: 6) {
            FieldLabel(t("settingsMore.templateVariables"))
            // #274: seven variables now, so they WRAP. A single row would
            // push the last ones off an iPhone, and a variable you cannot see
            // is a variable that does not exist.
            // An adaptive grid rather than a custom Layout: plain SwiftUI that
            // wraps on every width, and nothing exotic to go wrong on a device
            // this codebase can only compile in CI.
            LazyVGrid(
                columns: [GridItem(.adaptive(minimum: 104), spacing: 8, alignment: .leading)],
                alignment: .leading,
                spacing: 8
            ) {
                ForEach(MergeFields.variables) { variable in
                    Button(t(variable.nameKey)) { draft = appendToken(draft, variable.token) }
                        .buttonStyle(.secondary)
                        .controlSize(.small)
                        .disabled(saving)
                }
            }
            Text(t("settingsMore.templateVariablesHint"))
                .font(.golos(12))
                .foregroundStyle(.secondary)
                .padding(.top, 4)
        }
    }

    private var saveLabel: String {
        if saving { return t("common.saving") }
        return t(template == nil ? "settingsMore.createTemplate" : "common.save")
    }

    private func save() {
        saving = true
        error = nil
        let repo = MessagingRepository(api: scope.graph.api)
        Task {
            do {
                let trimmedCategory = category
                    .trimmingCharacters(in: .whitespacesAndNewlines)
                if let template {
                    _ = try await repo.updateTemplate(
                        companyId: scope.companyId,
                        templateId: template.id,
                        name: trimmedName,
                        body: trimmedBody,
                        category: trimmedCategory
                    )
                    scope.showMessage(t("settingsMore.templateSaved"))
                } else {
                    _ = try await repo.createTemplate(
                        companyId: scope.companyId,
                        name: trimmedName,
                        body: trimmedBody,
                        category: trimmedCategory
                    )
                    scope.showMessage(t("settingsMore.templateCreated"))
                }
                onSaved()
            } catch {
                self.error = error.userMessage
            }
            saving = false
        }
    }
}

/// #274 — templates in their groups, for the SETTINGS list.
///
/// The half of "a flat list collapses at thirty" that ordering cannot fix:
/// somebody maintaining templates is looking for a GROUP of them ("all the
/// quoting ones"), and no sort answers that.
///
/// Ungrouped rows come LAST, under no heading. They are not a category called
/// "Other" — a heading invents a group the crew did not make, and in a
/// workspace that never uses categories it would label every single row.
///
/// MIRROR of groupTemplates in apps/web settings/templates/grouping.ts.
struct TemplateGroup: Identifiable {
    let label: String?
    let rows: [Template]

    var id: String { label ?? "__ungrouped" }
}

func groupTemplates(_ rows: [Template]) -> [TemplateGroup] {
    var byCategory: [String: [Template]] = [:]
    var ungrouped: [Template] = []
    for row in rows {
        let category = (row.category ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if category.isEmpty {
            ungrouped.append(row)
        } else {
            byCategory[category, default: []].append(row)
        }
    }
    var groups = byCategory
        .sorted { $0.key.lowercased() < $1.key.lowercased() }
        .map { TemplateGroup(label: $0.key, rows: $0.value) }
    if !ungrouped.isEmpty {
        groups.append(TemplateGroup(label: nil, rows: ungrouped))
    }
    return groups
}

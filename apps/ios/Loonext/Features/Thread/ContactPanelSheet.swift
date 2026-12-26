import SwiftUI

/// The customer, opened by pressing their name: a header (inline name, number),
/// the auto-saving address and notes (G6 800ms), tags, the consent line and
/// prior conversations, with the rarely-changed settings folded into
/// Preferences (#717). Android's twin is ContactPanelSheet.kt. The open tasks
/// and the history are behind the line under the name.
@MainActor
struct ContactPanelSheet: View {
    let controller: ThreadController
    let members: [Member]
    /// Navigation into ANOTHER thread; rows stay un-tappable until it's wired
    /// (a row that goes nowhere would be a lie).
    let onOpenConversation: (@MainActor (String) -> Void)?
    /// #465: the FULL contact screen, with its history, calls and every
    /// conversation. The caller dismisses this sheet first.
    let onOpenContact: @MainActor (String) -> Void
    let onManageTags: @MainActor () -> Void
    /// With nothing open there is no line to press, and what is behind it is
    /// here. Nil hides the row.
    var onOpenGallery: (@MainActor () -> Void)?
    var onOpenHistory: (@MainActor () -> Void)?
    /// #726: whether this member may add a lead source while picking one.
    var canAddLeadSource = false

    @State private var leadSources: [LeadSource] = []

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        Group {
            if let detail = controller.conversation {
                panelBody(detail)
            }
        }
        .presentationDetents([.medium, .large])
        .task { controller.loadContactPanel() }
    }

    private func memberName(_ userId: String?) -> String? {
        guard let userId else { return nil }
        let name = members.first { $0.user_id == userId }?.display_name
        return (name?.isBlank ?? true) ? nil : name
    }

    private func panelBody(_ detail: ConversationDetail) -> some View {
        let contact = controller.contact
        let phone = formatPhone(detail.contact.phone_e164)
        let optedOut = AppStrings.translate(appLocale, "thread.optedOut")
        // #301: an unanswered source stays out in the open as the one-tap ask;
        // once answered it is a setting, and joins Preferences.
        let asksForSource =
            leadSources.contains { $0.archived_at == nil } && detail.lead_source_id == nil
        return ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                VStack(alignment: .leading, spacing: 10) {
                    VStack(alignment: .leading, spacing: 2) {
                        PanelAutosaveField(
                            label: AppStrings.translate(appLocale, "thread.fieldName"),
                            initial: contact?.name ?? detail.contact.name ?? "",
                            maxLength: contactNameMax,
                            placeholder: AppStrings.translate(appLocale, "thread.addName"),
                            multiline: false,
                            large: true
                        ) { value in
                            try await controller.saveContactField("name", value)
                        }
                        .id("\(detail.contact_id)|name")
                        CopyablePhoneNumber(
                            number: detail.contact.phone_e164,
                            label: contact?.opted_out == true ? "\(phone), \(optedOut)" : phone
                        )
                        .font(.golos(14))
                        .monospacedDigit()
                        .foregroundStyle(BrandColor.muted500)
                    }
                    // The same auto-saving fields as the contact screen.
                    PanelAutosaveField(
                        label: AppStrings.translate(appLocale, "thread.fieldAddress"),
                        initial: contact?.address ?? detail.contact.address ?? "",
                        maxLength: contactAddressMax,
                        placeholder: AppStrings.translate(appLocale, "thread.addAddress"),
                        multiline: false
                    ) { value in
                        try await controller.saveContactField("address", value)
                    }
                    .id("\(detail.contact_id)|address")
                    PanelAutosaveField(
                        label: AppStrings.translate(appLocale, "thread.fieldNotes"),
                        initial: contact?.notes ?? detail.contact.notes ?? "",
                        maxLength: contactNotesMax,
                        placeholder: AppStrings.translate(appLocale, "thread.notesPlaceholder"),
                        multiline: true
                    ) { value in
                        try await controller.saveContactField("notes", value)
                    }
                    .id("\(detail.contact_id)|notes")
                }

                ThreadTagsRow(
                    tags: detail.tags,
                    onManage: onManageTags,
                    onRemove: { controller.detachTag($0) }
                )

                // #301: where this customer came from, only while it is a
                // question somebody ASKS in the first minute of a call.
                if asksForSource {
                    RecordSection(
                        label: AppStrings.translate(
                            appLocale, "thread.sectionLeadSource"
                        )
                    ) {
                        LeadSourcePicker(
                            controller: controller,
                            detail: detail,
                            sources: leadSources,
                            canAdd: canAddLeadSource,
                            onAdded: addLeadSource
                        )
                    }
                }

                RecordSection(
                    label: AppStrings.translate(appLocale, "thread.sectionConsent")
                ) {
                    Text(
                        consentLine(
                            consentSource: contact?.consent_source
                                ?? detail.contact.consent_source,
                            consentAt: contact?.consent_at ?? detail.contact.consent_at,
                            consentAttestedBy: contact?.consent_attested_by,
                            memberName: memberName,
                            locale: appLocale
                        )
                    )
                    .font(.golos(14))
                    .foregroundStyle(.secondary)
                }

                OtherConversationsSection(
                    state: controller.otherConversations,
                    onOpen: onOpenConversation
                )

                PreferencesSection(
                    controller: controller,
                    detail: detail,
                    withSource: !asksForSource,
                    leadSources: leadSources,
                    canAddLeadSource: canAddLeadSource,
                    onLeadSourceAdded: addLeadSource
                )
                VStack(spacing: 0) {
                    if let onOpenGallery {
                        MoreRow(
                            label: AppStrings.translate(appLocale, "thread.photosAndFiles"),
                            inset: 0,
                            onOpen: onOpenGallery
                        )
                    }
                    if let onOpenHistory {
                        MoreRow(
                            label: AppStrings.translate(appLocale, "thread.whatHappened"),
                            inset: 0,
                            onOpen: onOpenHistory
                        )
                    }
                    MoreRow(
                        label: AppStrings.translate(appLocale, "thread.openContact"),
                        inset: 0
                    ) {
                        onOpenContact(detail.contact_id)
                    }
                }
            }
            .padding(.horizontal, 20)
            .padding(.top, 18)
            .padding(.bottom, 24)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .background(BrandColor.canvas.ignoresSafeArea())
        .task(id: detail.id) {
            // A list that will not load hides the picker rather than showing a
            // prompt with no answers on offer.
            leadSources = (try? await controller.leadSources()) ?? []
        }
    }

    /// One added by name can be one they archived, which is already in the list.
    private func addLeadSource(_ added: LeadSource) {
        leadSources = leadSources.filter { $0.id != added.id } + [added]
    }
}

// MARK: - Preferences

/// #717: the settings a crew sets once per customer, if ever, folded into one
/// row that says what they are set to and opens on demand.
@MainActor
private struct PreferencesSection: View {
    let controller: ThreadController
    let detail: ConversationDetail
    /// The source is answered, so it is a setting rather than an ask.
    let withSource: Bool
    let leadSources: [LeadSource]
    let canAddLeadSource: Bool
    let onLeadSourceAdded: @MainActor (LeadSource) -> Void

    @State private var open = false
    @State private var saving = false

    @Environment(\.appLocale) private var appLocale

    private var contactLocale: String? { controller.contact?.locale }
    private var companyLocale: String? { controller.company?.locale }

    private var inheritLabel: String {
        inheritedLocaleLabel(companyLocale: companyLocale, locale: appLocale)
    }

    private var summary: String {
        let language = contactLocale.map { MessageLocale.label($0) } ?? inheritLabel
        let source = withSource
            ? leadSources.first { $0.id == detail.lead_source_id }?.name
            : nil
        return [language, source].compactMap { $0 }.joined(separator: ", ")
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Button {
                open.toggle()
            } label: {
                HStack(spacing: 8) {
                    SectionLabel(AppStrings.translate(appLocale, "thread.sectionPreferences"))
                    Text(summary)
                        .font(.golos(12))
                        .foregroundStyle(BrandColor.muted500)
                        .lineLimit(1)
                        .frame(maxWidth: .infinity, alignment: .trailing)
                    Image(systemName: open ? "chevron.up" : "chevron.down")
                        .font(.scaled(IconSize.small, weight: .semibold))
                        .foregroundStyle(BrandColor.muted500)
                }
                .padding(.horizontal, 6)
                .padding(.vertical, 8)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)

            if open {
                VStack(alignment: .leading, spacing: 14) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(AppStrings.translate(appLocale, "contactsTasks.theirLanguage"))
                            .font(.golos(14, weight: .medium))
                        // #717: the workspace's own language is the inherit
                        // choice's answer, so it is a second row only when this
                        // contact is already set to it.
                        // #726: chips, so the chosen language is filled and checked
                        // and every other one is a plain outline.
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 6) {
                                ChoiceChip(
                                    label: inheritLabel,
                                    chosen: contactLocale == nil,
                                    disabled: saving
                                ) { chooseLanguage(nil) }
                                ForEach(
                                    choicesBesideDefault(
                                        MessageLocale.all,
                                        default: companyLocale.flatMap {
                                            MessageLocale.all.contains($0) ? $0 : nil
                                        },
                                        stored: contactLocale
                                    ),
                                    id: \.self
                                ) { candidate in
                                    ChoiceChip(
                                        label: MessageLocale.label(candidate),
                                        chosen: contactLocale == candidate,
                                        disabled: saving
                                    ) { chooseLanguage(candidate) }
                                }
                            }
                        }
                    }
                    if withSource && leadSources.contains(where: { $0.archived_at == nil }) {
                        VStack(alignment: .leading, spacing: 4) {
                            Text(
                                AppStrings.translate(
                                    appLocale, "thread.sectionLeadSource"
                                )
                            )
                            .font(.golos(14, weight: .medium))
                            LeadSourcePicker(
                                controller: controller,
                                detail: detail,
                                sources: leadSources,
                                canAdd: canAddLeadSource,
                                onAdded: onLeadSourceAdded
                            )
                        }
                    }
                }
                .padding(.horizontal, 6)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func chooseLanguage(_ next: String?) {
        saving = true
        Task { @MainActor in
            defer { saving = false }
            try? await controller.saveContactField("locale", next)
        }
    }
}

// MARK: - Sections

/// Prior conversations with this contact (the current thread excluded).
@MainActor
private struct OtherConversationsSection: View {
    let state: LoadState<[ConversationListItem]>?
    let onOpen: (@MainActor (String) -> Void)?

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        switch state {
        case nil, .loading?:
            EmptyView()
        case .failed?:
            Text(AppStrings.translate(appLocale, "thread.priorLoadFailed"))
                .font(.golos(13))
                .foregroundStyle(.secondary)
        case .ready(let rows)?:
            // Most customers have the one, and an empty heading says nothing.
            if !rows.isEmpty {
                RecordSection(
                    label: AppStrings.translate(appLocale, "thread.sectionOtherConversations")
                ) {
                    VStack(alignment: .leading, spacing: 0) {
                        ForEach(rows, id: \.id) { row in
                            let content = HStack(alignment: .center, spacing: 8) {
                                VStack(alignment: .leading, spacing: 1) {
                                    Text(snippetLabel(row))
                                        .font(.golos(14))
                                        .foregroundStyle(.primary)
                                        .lineLimit(1)
                                    Text(statusLabel(row.status, locale: appLocale))
                                        .font(.golos(12))
                                        .foregroundStyle(.secondary)
                                }
                                Spacer()
                                Text(relativeTime(row.last_message_at))
                                    .exactTime(row.last_message_at)
                                    .font(.golos(12))
                                    .foregroundStyle(.secondary)
                            }
                            .padding(.vertical, 8)
                            if let onOpen {
                                Button {
                                    onOpen(row.id)
                                } label: {
                                    content
                                }
                                .buttonStyle(.plain)
                            } else {
                                content
                            }
                            Divider()
                        }
                    }
                }
            }
        }
    }

    private func snippetLabel(_ row: ConversationListItem) -> String {
        guard let body = row.last_message?.body, !body.isBlank else {
            return AppStrings.translate(appLocale, "thread.conversationFallback")
        }
        return body
    }
}

// MARK: - Auto-save field

/// G6 auto-save, the contact detail screen's field verbatim (that one is file-
/// private to ContactDetailView.swift): writes the field 800ms after the last
/// keystroke (blank clears — an explicit null on the wire) with a quiet
/// status line. A new keystroke during a pending save restarts the clock; the
/// newest value wins.
@MainActor
private struct PanelAutosaveField: View {
    private enum SaveState {
        case idle, saving, saved, failed
    }

    /// Names the field to VoiceOver; the value or its placeholder shows it.
    let label: String
    let initial: String
    let maxLength: Int
    let placeholder: String
    let multiline: Bool
    /// The field is a title, so it reads at title size.
    let large: Bool
    private let writeField: (String?) async throws -> Void

    @State private var value: String
    @State private var autosave: DebouncedTextSave
    @State private var saveState: SaveState = .idle

    @Environment(\.appLocale) private var appLocale
    @Environment(\.scenePhase) private var scenePhase

    init(
        label: String,
        initial: String,
        maxLength: Int,
        placeholder: String,
        multiline: Bool,
        large: Bool = false,
        save: @escaping (String?) async throws -> Void
    ) {
        self.label = label
        self.initial = initial
        self.maxLength = maxLength
        self.placeholder = placeholder
        self.multiline = multiline
        self.large = large
        writeField = save
        _value = State(initialValue: initial)
        _autosave = State(initialValue: DebouncedTextSave(initial))
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            TextField(placeholder, text: Binding(
                get: { value },
                set: { next in
                    value = String(next.prefix(maxLength))
                    autosave.schedule(value, save: persist)
                }
            ), axis: multiline ? .vertical : .horizontal)
                .font(fieldFont)
                .accessibilityLabel(label)
                .lineLimit(multiline ? 3 ... 6 : 1 ... 1)
            Text(statusLine)
                .font(.golos(12))
                .foregroundStyle(
                    saveState == .failed
                        ? AnyShapeStyle(BrandColor.destructive)
                        : AnyShapeStyle(Color.secondary)
                )
                .frame(height: 14)
        }
        .onChange(of: initial) { previous, latest in
            guard saveState == .idle, value == previous else { return }
            value = latest
            autosave = DebouncedTextSave(latest)
        }
        .onDisappear { autosave.flush() }
        .onChange(of: scenePhase) { _, phase in
            if phase == .background { autosave.flush() }
        }
    }

    private func persist(_ value: String) async -> Bool {
        saveState = .saving
        do {
            try await writeField(value.isEmpty ? nil : value)
            saveState = .saved
            return true
        } catch {
            saveState = .failed
            return false
        }
    }

    private var fieldFont: Font {
        large ? .golos(17, weight: .semibold) : .golos(14)
    }

    private var statusLine: String {
        switch saveState {
        case .idle: ""
        case .saving: AppStrings.translate(appLocale, "common.saving")
        case .saved: AppStrings.translate(appLocale, "common.saved")
        case .failed: AppStrings.translate(appLocale, "thread.saveFailed")
        }
    }
}

// MARK: - Previews

#Preview("Panel sections") {
    ScrollView {
        VStack(alignment: .leading, spacing: 14) {
            OtherConversationsSection(
                state: .ready([
                    ConversationListItem(
                        id: "c2",
                        company_id: "co",
                        contact_id: "p1",
                        phone_number_id: "n1",
                        status: "closed",
                        is_spam: false,
                        assigned_user_id: nil,
                        pinned_at: nil,
                        pinned_by_user_id: nil,
                        last_message_at: "2026-07-10T09:00:00Z",
                        closed_at: "2026-07-11T09:00:00Z",
                        created_at: "2026-07-09T09:00:00Z",
                        updated_at: "2026-07-11T09:00:00Z",
                        contact: ContactSummary(
                            id: "p1",
                            name: "Dana Whitcomb",
                            phone_e164: "+14155550134"
                        ),
                        tags: [],
                        unread: false,
                        last_message: ConversationSnippet(
                            id: "m9",
                            direction: "outbound",
                            body: "Thanks. See you Tuesday at 9.",
                            created_at: "2026-07-10T09:00:00Z",
                            has_attachments: false
                        )
                    ),
                ]),
                onOpen: { _ in }
            )
        }
        .padding(20)
    }
}

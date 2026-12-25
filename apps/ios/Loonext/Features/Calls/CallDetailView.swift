import SwiftUI

/// #734: a call's own page, where a call row's Details action lands. Reads top
/// to bottom, like the web's call page: who called, what happened, the words,
/// then the facts, including why no phone rang (#721) and how it ended (#725).
///
/// Applying: Prioritize Intent. The words come first, because someone here is
/// usually here to read them.
@MainActor
struct CallDetailView: View {
    let graph: AppGraph
    let companyId: String
    let me: Me
    let sessionId: String
    var onOpenConversation: (String) -> Void = { _ in }
    var onOpenContact: (String) -> Void = { _ in }

    @State private var state: LoadState<Call> = .loading
    @State private var refreshKey = 0
    @State private var linked: [LinkedSourceTask] = []
    @State private var blocked: [BlockedSender] = []
    @State private var blockAsked: Call?
    @State private var newTask: NewTaskContext?
    @State private var sheet: CallSheet?

    /// The two sheets the call's actions open besides the new task.
    private enum CallSheet: Identifiable {
        case addContact(String)
        case trash(Call)

        var id: String {
            switch self {
            case .addContact(let number): "add:\(number)"
            case .trash(let call): "trash:\(call.id)"
            }
        }
    }

    @Environment(\.dismiss) private var dismiss
    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String) -> String { AppStrings.translate(appLocale, key) }

    var body: some View {
        content
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(BrandColor.canvas)
            .navigationTitle(t("shell.callActionDetails"))
            .navigationBarTitleDisplayMode(.inline)
            .task(id: "\(companyId)|\(sessionId)|\(refreshKey)") { await load() }
            .modifier(
                CallBlocking(
                    graph: graph, companyId: companyId, blocked: $blocked, asked: $blockAsked,
                    notify: { AppRouter.shared.say($0) }
                )
            )
            .newTaskSheet($newTask, graph: graph, companyId: companyId)
            .sheet(item: $sheet) { sheetBody($0) }
    }

    @ViewBuilder
    private var content: some View {
        switch state {
        case .loading:
            CenteredLoading()
        case .failed(let message):
            LoadError(message: message) { refreshKey += 1 }
        case .ready(let call):
            detail(call)
                .task(id: call.id) {
                    if let conversation = call.conversation_id {
                        linked = (try? await TaskMutations(api: graph.api).sourceTasks(
                            companyId: companyId, conversationId: conversation, query: ["call_id": call.id]
                        )) ?? []
                    }
                }
        }
    }

    private func load() async {
        let service = CallsService(api: graph.api)
        if case .loading = state,
           let cached: Call = await graph.api.cachedGet("/v1/calls/\(sessionId)", companyId: companyId),
           !Task.isCancelled {
            state = .ready(cached)
        }
        guard !Task.isCancelled else { return }
        do {
            state = .ready(try await service.call(companyId: companyId, sessionId: sessionId))
        } catch is CancellationError {
            return
        } catch {
            if case .ready = state, (error as? ApiError)?.invalidatesOfflineReads != true {
                // Keep what is on screen on a quiet refetch failure.
            } else {
                state = .failed(error.userMessage)
            }
        }
    }

    private func detail(_ call: Call) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                header(call)
                wordsCard(call)
                if !linked.isEmpty {
                    SectionHeader(label: t("thread.tasksFromSource"))
                    PaperCard {
                        VStack(alignment: .leading, spacing: 8) {
                            ForEach(linked, id: \.id) { task in
                                Button(task.title + ", " + t(task.done ? "contactsTasks.tabDone" : "contactsTasks.tabOpen")) {
                                    AppRouter.shared.openTaskId = task.id
                                }
                                .buttonStyle(.secondary)
                                .controlSize(.small)
                                .frame(minHeight: 44)
                            }
                        }
                        .padding(.horizontal, 16)
                    }
                }
                factsCard(call)
                activitySection(call)
            }
            .padding(.horizontal, 18)
            .padding(.bottom, 32)
        }
    }

    private func header(_ call: Call) -> some View {
        let when = TimestampFormat.exact(call.started_at, locale: appLocale)
        let offered = CallRecord(call: call, role: role).actions(blocked: blocked, canOpenDetails: false).visible
        let buttons = offered.filter { Self.onPage.contains($0.id) }
        return RecordHeader(showsActions: !buttons.isEmpty) {
            EmptyView()
        } content: {
            ScreenTitle(text: callerDisplayName(call, locale: appLocale))
            Text(t(callOutcomeLineKey(call)) + ", " + when)
                .font(.golos(13))
                .foregroundStyle(BrandColor.muted500)
        } trailing: {
            menu(offered.filter { !Self.onPage.contains($0.id) }, call)
        } actions: {
            ForEach(buttons) { action in
                onwardButton(t(action.labelKey)) { perform(action.id, call) }
            }
        }
    }

    /// Reaching the caller is what this page leads to, so these are buttons and
    /// the rest is the menu.
    private static let onPage = [
        CallActionId.callBack, CallActionId.text, CallActionId.contact, CallActionId.addContact,
    ]

    private var role: String? {
        me.memberships.first { $0.company_id == companyId }?.role
    }

    @ViewBuilder
    private func menu(_ actions: [RecordAction], _ call: Call) -> some View {
        if !actions.isEmpty {
            Menu {
                RecordMenuContent(actions: actions) { actionId, _ in perform(actionId, call) }
            } label: {
                Image(systemName: "ellipsis")
                    .font(.scaled(IconSize.small, weight: .semibold))
                    .foregroundStyle(BrandColor.ink)
                    .frame(width: 44, height: 44)
                    .background(BrandColor.paper, in: Circle())
            }
            .accessibilityLabel(
                AppStrings.translate(
                    appLocale, "recordMenu.moreActionsFor",
                    ["name": callerDisplayName(call, locale: appLocale)]
                )
            )
        }
    }

    private func perform(_ actionId: String, _ call: Call) {
        switch actionId {
        case CallActionId.callBack:
            CallRecord(call: call, role: role)
                .callBack(CallsManager.get(graph: graph), locale: appLocale) { AppRouter.shared.say($0) }
        case CallActionId.text:
            CallRecord(call: call, role: role).message(openConversation: onOpenConversation)
        case CallActionId.contact:
            if let id = call.contact_id { onOpenContact(id) }
        case CallActionId.addContact:
            if let number = call.caller_e164 { sheet = .addContact(number) }
        case CallActionId.task:
            let caller = callerDisplayName(call, locale: appLocale)
            newTask = NewTaskContext(
                conversationId: call.conversation_id,
                contactName: caller,
                title: AppStrings.translate(appLocale, "thread.callTaskTitle", ["name": caller]),
                callId: call.id
            )
        case CallActionId.block, CallActionId.unblock:
            blockAsked = call
        case CallActionId.deleteVoicemail:
            Haptics.tap()
            delete(call, kind: .voicemail)
        case CallActionId.deleteCall:
            Haptics.tap()
            sheet = .trash(call)
        default:
            break
        }
    }

    @ViewBuilder
    private func sheetBody(_ shown: CallSheet) -> some View {
        switch shown {
        case .addContact(let number):
            CreateContactSheet(
                mutations: ContactMutations(
                    api: graph.api,
                    multipart: MultipartClient(api: graph.api, sessionStore: graph.sessionStore)
                ),
                companyId: companyId,
                prefillPhone: number
            ) { _ in
                sheet = nil
                refreshKey += 1
            }
        case .trash(let call):
            TrashSourceSheet(
                source: .call,
                loadTasks: {
                    try await RecordDeletionRepository(api: graph.api)
                        .sourceTasks(companyId: companyId, kind: .call, id: call.id)
                },
                onDismiss: { sheet = nil },
                onConfirm: { includeTasks in
                    sheet = nil
                    delete(call, kind: .call, includeTasks: includeTasks)
                }
            )
        }
    }

    private func delete(_ call: Call, kind: TrashKind, includeTasks: Bool = false) {
        let deletion = RecordDeletionRepository(api: graph.api)
        Task { @MainActor in
            do {
                if kind == .voicemail {
                    try await deletion.deleteVoicemail(companyId: companyId, callId: call.id)
                    refreshKey += 1
                } else {
                    try await deletion.deleteCall(companyId: companyId, callId: call.id, includeTasks: includeTasks)
                    dismiss()
                }
                AppRouter.shared.notice = Toast.undoable(
                    id: AppRouter.newNoticeId(),
                    text: t(kind == .voicemail ? "thread.voicemailDeleted" : "thread.callDeleted"),
                    locale: appLocale,
                    trashLabel: t("trash.viewTrash"),
                    undo: { restore(call, kind: kind, deletion) }
                )
            } catch {
                AppRouter.shared.say(error.userMessage)
            }
        }
    }

    private func restore(_ call: Call, kind: TrashKind, _ deletion: RecordDeletionRepository) {
        Task { @MainActor in
            do {
                try await deletion.restore(companyId: companyId, kind: kind, id: call.id)
                refreshKey += 1
                AppRouter.shared.say(t(RecordDeletion.restoredKey(kind)))
            } catch {
                let status = (error as? ApiError)?.httpStatus ?? 0
                let key = RecordDeletion.restoreFailureKey(httpStatus: status)
                AppRouter.shared.say(key.map { t($0) } ?? error.userMessage)
            }
        }
    }

    private func onwardButton(_ label: String, action: @escaping @MainActor () -> Void) -> some View {
        Button {
            Haptics.tap()
            action()
        } label: {
            Text(label)
                .font(.golos(12.5, weight: .semibold))
                .foregroundStyle(BrandColor.ink)
                .padding(.horizontal, 16)
                .frame(minHeight: 44)
                .background(BrandColor.paper, in: Capsule())
        }
        .buttonStyle(.plain)
    }

    private func wordsCard(_ call: Call) -> some View {
        let transcript = callTranscriptState(call)
        return PaperCard {
            VStack(alignment: .leading, spacing: 10) {
                Text(t("shell.voicemail"))
                    .font(.golos(13, weight: .bold))
                    .foregroundStyle(BrandColor.ink)
                let intake = call.voicemail_intake?.localisedLines(appLocale) ?? []
                if !intake.isEmpty { VoicemailIntakeSummary(lines: intake) }
                if transcript.muted, let key = transcript.key {
                    Text(t(key))
                        .font(.golos(13.5))
                        .foregroundStyle(BrandColor.muted500)
                } else if let words = transcript.text {
                    VoicemailTranscript(text: words)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if call.has_voicemail == true {
                    VoicemailPlayerRow(
                        service: CallsService(api: graph.api),
                        companyId: companyId,
                        sessionId: call.call_session_id,
                        seconds: call.voicemail_seconds ?? 0,
                        transcriptShown: true
                    )
                }
                if let draft = call.voicemail_task, let conversationId = call.conversation_id {
                    CallTaskButton(
                        graph: graph,
                        companyId: companyId,
                        conversationId: conversationId,
                        callerName: callerDisplayName(call, locale: appLocale),
                        voicemailDraft: draft
                    )
                }
            }
            .padding(16)
        }
    }

    /// One labelled fact: the label small and quiet, the value beside it.
    private struct Fact: Identifiable {
        let label: String
        let value: String
        var copyValue: String? = nil
        var id: String { label }
    }

    private func facts(_ call: Call) -> [Fact] {
        let outbound = call.direction == "outbound"
        var rows: [Fact] = [
            Fact(
                label: t("shell.directionLabel"),
                value: t(outbound ? "shell.directionOutgoing" : "shell.directionIncoming")
            ),
        ]
        if let number = call.caller_e164, !number.isBlank {
            rows.append(
                Fact(label: t("shell.numberLabel"), value: formatPhone(number), copyValue: number)
            )
        }
        if let name = call.answered_by_name, !name.isBlank {
            rows.append(Fact(label: t(outbound ? "shell.placedBy" : "shell.answeredBy"), value: name))
        }
        rows.append(
            Fact(
                label: t("shell.startedLabel"),
                value: TimestampFormat.exact(call.started_at, locale: appLocale)
            )
        )
        if let endedAt = call.ended_at {
            rows.append(
                Fact(
                    label: t("shell.endedLabel"),
                    value: TimestampFormat.exact(endedAt, locale: appLocale)
                )
            )
        }
        if let attestation = call.stir_attestation, !attestation.isBlank {
            let verified = attestation == "A"
                ? t("shell.callerVerifiedYes")
                : AppStrings.translate(
                    appLocale, "shell.callerVerifiedPartly", ["attestation": attestation]
                )
            rows.append(Fact(label: t("shell.callerVerified"), value: verified))
        }
        if let why = callRoutingReason(call.routing, appLocale) {
            rows.append(Fact(label: t("shell.whyNoPhoneRang"), value: why))
        }
        if let ended = callEndReason(call.ended_reason, appLocale) {
            rows.append(Fact(label: t("shell.howItEnded"), value: ended))
        }
        return rows
    }

    /// #714: the same activity timeline a customer, a job and a thread show,
    /// which for a call is its steps from ringing to hang-up (#725).
    private func activitySection(_ call: Call) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            SectionHeader(label: t("activity.heading"))
            ActivityTimelineView(
                graph: graph,
                companyId: companyId,
                recordType: .call,
                recordId: call.id,
                onOpenConversation: activityOpenConversation,
                onOpenContact: activityOpenContact
            )
        }
    }

    /// The timeline calls back on the main actor; this screen's links are plain closures.
    private var activityOpenConversation: @MainActor (String, String?) -> Void {
        let go = onOpenConversation
        return { conversationId, _ in go(conversationId) }
    }

    private var activityOpenContact: @MainActor (String) -> Void {
        let go = onOpenContact
        return { contactId in go(contactId) }
    }

    private func factsCard(_ call: Call) -> some View {
        let rows = facts(call)
        return PaperCard {
            ForEach(rows) { row in
                HStack(alignment: .firstTextBaseline, spacing: 16) {
                    Text(row.label)
                        .font(.golos(12))
                        .foregroundStyle(BrandColor.muted500)
                    Spacer(minLength: 8)
                    CopyablePhoneNumber(number: row.copyValue, label: row.value)
                        .font(.golos(14))
                        .foregroundStyle(BrandColor.ink)
                        .multilineTextAlignment(.trailing)
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
                if row.id != rows.last?.id {
                    RowDivider()
                }
            }
        }
    }
}

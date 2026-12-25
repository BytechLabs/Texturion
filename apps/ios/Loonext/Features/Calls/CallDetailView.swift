import SwiftUI

/// #734: a call's own page, where a call row's Details action lands. Reads top
/// to bottom, like the web's call page: who called and what happened, including
/// why no phone rang (#721) or how it ended (#725), then the words.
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
                if let transcript = callTranscriptState(call) { wordsCard(call, transcript) }
                if !linked.isEmpty {
                    SectionHeader(label: t("thread.tasksFromSource"))
                    PaperCard {
                        ForEach(linked, id: \.id) { task in
                            linkedTaskRow(task)
                            if task.id != linked.last?.id { RowDivider() }
                        }
                    }
                }
                activitySection(call)
            }
            .padding(.horizontal, 18)
            .padding(.bottom, 32)
        }
    }

    private func header(_ call: Call) -> some View {
        let offered = CallRecord(call: call, role: role).actions(blocked: blocked, canOpenDetails: false).visible
        let buttons = offered.filter { Self.onPage.contains($0.id) }
        return RecordHeader(showsActions: !buttons.isEmpty) {
            EmptyView()
        } content: {
            callerTitle(call)
            meta(call)
        } trailing: {
            menu(offered.filter { !Self.onPage.contains($0.id) && $0.id != CallActionId.contact }, call)
        } actions: {
            ForEach(buttons) { action in
                Button(t(action.labelKey)) {
                    Haptics.tap()
                    perform(action.id, call)
                }
                .buttonStyle(action.id == CallActionId.callBack ? .filled : .secondary)
            }
        }
    }

    /// Calling back is what this page leads to, then a text. The name opens the
    /// contact, and the rest is the menu.
    private static let onPage = [CallActionId.callBack, CallActionId.text]

    /// Who it was. A saved customer's name opens their page.
    private func callerTitle(_ call: Call) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            if let id = call.contact_id {
                Button { onOpenContact(id) } label: {
                    HStack(spacing: 6) {
                        ScreenTitle(text: callerDisplayName(call, locale: appLocale))
                            .multilineTextAlignment(.leading)
                        Image(systemName: "chevron.right")
                            .font(.scaled(IconSize.small, weight: .semibold))
                            .foregroundStyle(BrandColor.muted500)
                            .accessibilityHidden(true)
                    }
                }
                .buttonStyle(.plain)
                .accessibilityLabel(callerDisplayName(call, locale: appLocale))
            } else {
                ScreenTitle(text: callerDisplayName(call, locale: appLocale))
                    .phoneNumberCopyOnHold(isUnnamed(call) ? call.caller_e164 : nil)
            }
            if blocked.contains(where: { $0.phone_e164 == call.caller_e164 }) { BlockedBadge() }
        }
    }

    /// The number itself is the title, because nobody saved a name for it.
    private func isUnnamed(_ call: Call) -> Bool {
        call.caller_e164.map { formatPhone($0) } == callerDisplayName(call, locale: appLocale)
    }

    private func meta(_ call: Call) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(callOutcomeLabel(call, locale: appLocale))
                .fontWeight(isActionableMiss(call) ? .semibold : .regular)
                .foregroundStyle(isActionableMiss(call) ? BrandColor.overdueAmber : BrandColor.muted500)
            Text(TimestampFormat.exact(call.started_at, locale: appLocale))
            if let number = call.caller_e164, !number.isBlank, !isUnnamed(call) {
                CopyablePhoneNumber(number: number)
            }
            // A spoofed number is the one thing nobody can judge from the digits.
            if let attestation = call.stir_attestation, !attestation.isBlank, attestation != "A" {
                Text(
                    t("shell.callerVerified") + ": "
                        + AppStrings.translate(appLocale, "shell.callerVerifiedPartly", ["attestation": attestation])
                )
            }
        }
        .font(.golos(14))
        .foregroundStyle(BrandColor.muted500)
    }

    private func linkedTaskRow(_ task: LinkedSourceTask) -> some View {
        Button { AppRouter.shared.openTaskId = task.id } label: {
            HStack(spacing: 8) {
                Text(task.title)
                    .font(.golos(14))
                    .foregroundStyle(BrandColor.ink)
                    .multilineTextAlignment(.leading)
                Spacer(minLength: 8)
                if task.done {
                    Text(t("contactsTasks.tabDone"))
                        .font(.golos(12))
                        .foregroundStyle(BrandColor.muted500)
                }
                Image(systemName: "chevron.right")
                    .font(.scaled(IconSize.small, weight: .semibold))
                    .foregroundStyle(BrandColor.muted500)
                    .accessibilityHidden(true)
            }
            .padding(.horizontal, 16)
            .frame(minHeight: 48)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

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

    private func wordsCard(_ call: Call, _ transcript: CallTranscriptState) -> some View {
        PaperCard {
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

    /// #714: the same activity timeline a customer, a job and a thread show,
    /// which for a call is its steps from ringing to hang-up (#725).
    private func activitySection(_ call: Call) -> some View {
        ActivityTimelineView(
            graph: graph,
            companyId: companyId,
            recordType: .call,
            recordId: call.id,
            onOpenConversation: activityOpenConversation,
            onOpenContact: activityOpenContact
        )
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
}

import SwiftUI

extension View {
    /// The one New task form: from the Tasks tab, a text, a call, a voicemail or a customer.
    func newTaskSheet(
        _ context: Binding<NewTaskContext?>,
        graph: AppGraph,
        companyId: String,
        onCreated: @escaping @MainActor (TaskRowPatch) -> Void = { _ in }
    ) -> some View {
        sheet(item: context) {
            NewTaskSheet(graph: graph, companyId: companyId, source: $0, onCreated: onCreated)
        }
    }
}

func findBookingConversation(graph: AppGraph, companyId: String, contact: Contact) async -> String? {
    let threads = try? await InboxApi(api: graph.api).conversations(
        companyId: companyId, filter: ConversationFilter(snoozed: "all"), q: contact.phone_e164
    )
    return threads?.data.first { $0.contact_id == contact.id && !$0.is_spam }?.id
}

/// GET /v1/calls/:sessionId, read only for the call's own id.
private struct CallIdRef: Decodable, Sendable {
    let id: String
}

/// The title is the only thing asked for. Everything else is filled in when it can be, and can be changed here.
struct NewTaskSheet: View {
    let graph: AppGraph
    let companyId: String
    let source: NewTaskContext
    let onCreated: @MainActor (TaskRowPatch) -> Void

    @State private var draft: NewTaskDraft
    @State private var members: [Member] = []
    @State private var tags: [Tag] = []
    @State private var alreadyMade: [LinkedSourceTask] = []
    @State private var callId: String?
    @State private var findingCall: Bool
    @State private var findingConversation = false
    @State private var creating = false
    @State private var key = NewTaskKey()
    /// Create was pressed while the call or conversation was still being looked up.
    @State private var createsWhenFound = false
    @State private var failure: String?
    @FocusState private var titleFocused: Bool

    @Environment(\.dismiss) private var dismiss
    @Environment(\.appLocale) private var appLocale
    @Environment(\.workspaceZone) private var workspaceZone

    init(
        graph: AppGraph,
        companyId: String,
        source: NewTaskContext,
        onCreated: @escaping @MainActor (TaskRowPatch) -> Void
    ) {
        self.graph = graph
        self.companyId = companyId
        self.source = source
        self.onCreated = onCreated
        _draft = State(initialValue: NewTaskDraft(source))
        _callId = State(initialValue: source.callId)
        _findingCall = State(initialValue: source.callId == nil && source.callSessionId != nil)
    }

    private var mutations: TaskMutations { TaskMutations(api: graph.api) }
    private var meUserId: String { graph.sessionStore.current()?.userId ?? "" }
    private var isFinding: Bool { findingCall || findingConversation }
    private var isCreating: Bool { creating || createsWhenFound }

    var body: some View {
        let task = draft.filled(in: titleReader)
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    if !alreadyMade.isEmpty { alreadyMadeList }
                    titleField
                    if let quote = draft.quote { TaskQuote(text: quote) }
                    TaskFields(values: values(task), actions: actions(task), choices: choices, isForm: true)
                }
                .padding(.horizontal, 18)
                .padding(.vertical, 12)
            }
            .scrollDismissesKeyboard(.interactively)
            .safeAreaInset(edge: .bottom, spacing: 0) { createBar }
            .background(BrandColor.canvas.ignoresSafeArea())
            .tint(BrandColor.olive)
            .navigationTitle(text("thread.newTask"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                SheetDismissAction {
                    Button(text("common.cancel")) { dismiss() }.disabled(creating)
                }
            }
        }
        .presentationDetents([.large])
        .interactiveDismissDisabled(creating || draft.isTyped)
        .onChange(of: isFinding) { _, finding in
            guard !finding, createsWhenFound else { return }
            createsWhenFound = false
            create()
        }
        .onAppear { titleFocused = true }
        .task { await loadChoices() }
        .task { await readSource() }
        .task(id: draft.customer?.contactId) { await findConversation() }
    }

    private func text(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    // MARK: - What it is made from

    private var alreadyMadeList: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(text("contactsTasks.alreadyMade"))
                .font(.golos(14))
                .foregroundStyle(BrandColor.muted600)
            ForEach(alreadyMade) { made in
                Button {
                    dismiss()
                    AppRouter.shared.openTaskId = made.id
                } label: {
                    Text(made.title)
                        .font(.golos(15))
                        .multilineTextAlignment(.leading)
                        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                }
            }
        }
    }

    // MARK: - Title

    private var titleField: some View {
        TextField(
            text("contactsTasks.newTaskTitleLabel"),
            text: $draft.title,
            prompt: Text(text("contactsTasks.newTaskTitlePlaceholder")).foregroundStyle(BrandColor.muted600),
            axis: .vertical
        )
        .font(.golos(16))
        .foregroundStyle(BrandColor.ink)
        .lineLimit(1 ... 4)
        .submitLabel(.done)
        .focused($titleFocused)
        .onChange(of: draft.title) { previous, next in typedTitle(next, after: previous) }
        .padding(.horizontal, 15)
        .padding(.vertical, 13)
        .frame(minHeight: 48)
        .background(BrandColor.paper, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
    }

    private func typedTitle(_ next: String, after previous: String) {
        failure = nil
        if next.contains(where: \.isNewline) {
            // The Return key makes the task; pasted lines become one.
            let isReturnKey = next.count == previous.count + 1
            draft.title = isReturnKey ? previous : next.split(whereSeparator: \.isNewline).joined(separator: " ")
            if isReturnKey { create() }
        } else if next.count > taskTitleMax {
            draft.title = String(next.prefix(taskTitleMax))
        }
    }

    private var titleReader: QuickAddContext {
        QuickAddContext(
            now: Date(),
            timeZone: workspaceZone,
            selfUserId: meUserId,
            members: members
                .filter { $0.deactivated_at == nil && !$0.display_name.isBlank }
                .map { QuickAddMember(userId: $0.user_id, name: $0.display_name) },
            labels: tags.map { QuickAddLabel(id: $0.id, name: $0.name) }
        )
    }

    // MARK: - Fields

    private func values(_ task: NewTaskDraft.Filled) -> TaskFieldValues {
        TaskFieldValues(
            due: task.due,
            people: (task.people ?? []).map { id in
                AssigneeFace(id: id, name: members.first { $0.user_id == id }?.display_name)
            },
            customer: shownCustomer,
            address: draft.address,
            addressSource: addressProvenanceLabel(draft.suggestedAddress?.provenance, locale: appLocale),
            notes: draft.notes,
            priority: task.priority,
            repeatRule: draft.repeats?.asRule(due: task.due?.day ?? TaskClock(in: workspaceZone).today),
            labels: task.tags
        )
    }

    private var shownCustomer: TaskCustomer? {
        guard let customer = draft.customer else { return nil }
        if !customer.name.isBlank { return TaskCustomer(contactId: customer.contactId, name: customer.name) }
        if source.isFromSource { return nil }
        return TaskCustomer(contactId: customer.contactId, name: text("contactsTasks.newTaskInThisConversation"))
    }

    private func actions(_ task: NewTaskDraft.Filled) -> TaskFieldActions {
        let setCustomer: @MainActor (Contact?) -> Void = { draft.pick(customer: $0) }
        return TaskFieldActions(
            setDue: { draft.pick(due: $0) },
            setPeople: { draft.pick(people: $0) },
            setCustomer: source.isFromSource ? nil : setCustomer,
            setAddress: { draft.address = $0 },
            setNotes: { notes, _ in draft.notes = notes },
            setPriority: { draft.pick(priority: $0) },
            setRepeat: { draft.pick(repeats: $0, from: $1 ?? task.due) },
            addTag: { draft.add(tag: $0) },
            createTag: { draft.add(newTag: $0) },
            removeTag: { draft.remove(tag: $0) }
        )
    }

    private var choices: TaskFieldChoices {
        TaskFieldChoices(
            members: members,
            tags: tags,
            meUserId: meUserId,
            textingCustomer: draft.customer?.conversationId == nil ? nil : draft.customer?.name,
            searchCustomers: customerSearch(graph: graph, companyId: companyId),
            searchReferences: referenceSearchClosure(graph: graph, companyId: companyId)
        )
    }

    // MARK: - Loading

    private func loadChoices() async {
        let api = mutations
        let company = companyId
        async let people = try? await api.members(companyId: company)
        async let labels = try? await api.tags(companyId: company)
        members = await people?.data ?? []
        tags = await labels?.data ?? []
    }

    /// What else was made from this text or call, and what Lou can read from it.
    private func readSource() async {
        guard source.isFromSource else { return }
        if findingCall, let session = source.callSessionId {
            if let call: CallIdRef = try? await graph.api.get("/v1/calls/\(session)", companyId: companyId) {
                callId = call.id
            }
            findingCall = false
        }
        await loadAlreadyMade()
        await suggest()
    }

    private func loadAlreadyMade() async {
        guard let conversationId = source.conversationId else { return }
        let query: [String: String]
        if let message = source.message {
            query = ["message_id": message.id]
        } else if let callId {
            query = ["call_id": callId]
        } else {
            return
        }
        let made = try? await mutations.sourceTasks(
            companyId: companyId, conversationId: conversationId, query: query
        )
        alreadyMade = made ?? []
    }

    private func suggest() async {
        let words = source.message?.body.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let voicemailCall = source.voicemailNotes == nil ? nil : callId
        guard voicemailCall != nil || !words.isEmpty else { return }
        let lou = MessagingRepository(api: graph.api)
        guard let settings = try? await lou.aiSettings(companyId: companyId) else { return }

        let found: TaskEnrichment
        if let voicemailCall {
            guard settings.enrich_task_address else { return }
            found = await lou.enrichTask(
                companyId: companyId, messageId: nil, conversationId: nil, text: "", sourceCallId: voicemailCall
            )
        } else {
            guard settings.anyEnabled else { return }
            found = await lou.enrichTask(
                companyId: companyId,
                messageId: source.message?.id,
                conversationId: source.conversationId,
                text: words
            )
        }
        if let suggestion = TaskSuggestion(found, wanting: settings, clock: TaskClock(in: workspaceZone)) { draft.apply(suggestion) }
    }

    /// A customer's conversation, so the task shows up there too.
    private func findConversation() async {
        guard !source.isFromSource, let customer = draft.customer,
              let contactId = customer.contactId, customer.conversationId == nil
        else {
            findingConversation = false
            return
        }
        findingConversation = true
        var contact = customer.contact
        if contact == nil,
           let read: Contact = try? await graph.api.get("/v1/contacts/\(contactId)", companyId: companyId) {
            contact = read
        }
        var found: String?
        if let contact {
            found = await findBookingConversation(graph: graph, companyId: companyId, contact: contact)
        }
        guard !Task.isCancelled else { return }
        draft.found(conversation: found)
        findingConversation = false
    }

    // MARK: - Creating

    private var createBar: some View {
        VStack(alignment: .leading, spacing: 8) {
            InlineError(failure)
            Button(action: create) {
                Text(text(isCreating ? "contactsTasks.newTaskCreating" : "contactsTasks.newTaskCreate"))
                    .font(.golos(16, weight: .semibold))
                    .frame(maxWidth: .infinity, minHeight: 32)
            }
            .buttonStyle(.filled)
            .disabled(isCreating)
        }
        .padding(.horizontal, 18)
        .padding(.vertical, 10)
        .background(BrandColor.canvas)
    }

    private func create() {
        guard !isCreating else { return }
        let task = draft.filled(in: titleReader)
        guard !task.title.isEmpty else {
            failure = text("contactsTasks.newTaskTitleRequired")
            titleFocused = true
            return
        }
        guard !isFinding else {
            createsWhenFound = true
            return
        }
        creating = true
        failure = nil
        let body = draft.body(task, callId: callId)
        let outcome = draft.aiOutcome(due: task.due)
        Task {
            do {
                let made = try await send(task, body)
                if let outcome {
                    await MessagingRepository(api: graph.api).reportAiOutcome(
                        companyId: companyId, feature: AiOutcome.featureEnrich, outcome: outcome
                    )
                }
                guard let made else {
                    Haptics.confirm()
                    AppRouter.shared.notice = ThreadNotice(id: AppRouter.newNoticeId(), text: text("thread.keptTask"))
                    dismiss()
                    return
                }
                let tagsFailed = await addNewTags(task.newTags, to: made.id)
                Haptics.confirm()
                onCreated(made)
                confirm(made.id, tagsFailed: tagsFailed)
                dismiss()
            } catch {
                creating = false
                failure = reason(error)
            }
        }
    }

    /// Nil when there is no signal: the phone keeps it and adds it later (D351).
    private func send(_ task: NewTaskDraft.Filled, _ body: JSONValue) async throws -> TaskRowPatch? {
        do {
            return try await graph.outbox.createTask(
                companyId: companyId, title: task.title, task: QueuedTask(body: body, newTags: task.newTags),
                idempotencyKey: key.value(for: body)
            )
        } catch let error as ApiError where error.code == ApiErrorCode.conflict {
            // A key the server turned down would be turned down again.
            key.forget()
            throw error
        }
    }

    private func addNewTags(_ names: [String], to taskId: String) async -> Bool {
        var failed = false
        for name in names {
            let added = try? await mutations.addTag(companyId: companyId, taskId: taskId, tagId: nil, name: name)
            if added == nil { failed = true }
        }
        return failed
    }

    private func confirm(_ taskId: String, tagsFailed: Bool) {
        let made = text("contactsTasks.newTaskCreated")
        AppRouter.shared.notice = Toast.created(
            id: AppRouter.newNoticeId(),
            text: tagsFailed ? made + " " + text("contactsTasks.labelAddFailed") : made,
            locale: appLocale
        ) {
            AppRouter.shared.openTaskId = taskId
        }
    }

    private func reason(_ error: Error) -> String {
        let code = (error as? ApiError)?.code
        if source.isFromSource, code == ApiErrorCode.conflict { return text("contactsTasks.alreadyATask") }
        // The server says why a call can't become a task.
        if callId != nil, code == ApiErrorCode.validationFailed { return error.userMessage }
        return text("contactsTasks.newTaskFailed")
    }
}

/// The customers whose name or number matches. Nil when the search didn't go through.
@MainActor
func customerSearch(graph: AppGraph, companyId: String) -> @MainActor (String) async -> [Contact]? {
    let api = graph.contactsApi
    return { query in
        let words = query.trimmingCharacters(in: .whitespacesAndNewlines)
        let page = try? await api.contacts(companyId: companyId, q: words.isEmpty ? nil : words, limit: 12)
        return page?.data
    }
}

/// Somebody's own words. Without a box, so nobody takes them for the field above.
struct TaskQuote: View {
    let text: String

    var body: some View {
        Text(text)
            .font(.golos(14))
            .foregroundStyle(BrandColor.muted700)
            .multilineTextAlignment(.leading)
            .lineLimit(4)
            .padding(.horizontal, 15)
            .frame(maxWidth: .infinity, alignment: .leading)
    }
}

import Foundation

/// What is already known when New task opens, so the form can start from it.
struct NewTaskContext: Identifiable {
    let id = UUID()
    var conversationId: String?
    var contactId: String?
    var contactName = ""
    var address: String?
    var title = ""
    /// The text it is made from.
    var message: Message?
    /// The call it is made from, by its id or by the session id a conversation holds.
    var callId: String?
    var callSessionId: String?
    /// What a voicemail said, once it has been read.
    var voicemailNotes: String?

    /// A text or a call decides whose task it is.
    var isFromSource: Bool { message != nil || callId != nil || callSessionId != nil }

    /// From the call that is going on. What it is about is being said now, so its name is left to be typed.
    static func thisCall(_ sessionId: String, from callerName: String, conversationId: String) -> NewTaskContext {
        NewTaskContext(conversationId: conversationId, contactName: callerName, callSessionId: sessionId)
    }

    static func text(_ message: Message, from contactName: String, locale: String?) -> NewTaskContext {
        let name = TaskName.fromText(message.body)
        return NewTaskContext(
            conversationId: message.conversation_id,
            contactName: contactName,
            title: name.isEmpty ? AppStrings.translate(locale, "thread.taskTitleFallback") : name,
            message: message
        )
    }
}

/// The date and address Lou read from the text or voicemail a task is made from.
struct TaskSuggestion {
    struct Address {
        let line: String
        let parts: AddressFieldValues
        let provenance: String?
    }

    let due: TaskDue?
    let address: Address?

    init?(_ found: TaskEnrichment, wanting settings: CompanyAiSettings, clock: TaskClock) {
        guard found.enrichment_disabled != true else { return nil }
        due = settings.enrich_task_due ? TaskDue(dueOn: nil, dueAt: found.due_at, clock: clock) : nil
        let parts = settings.enrich_task_address ? AddressFieldValues(found.address) : AddressFieldValues()
        address = parts.isEmpty
            ? nil : Address(line: addressLine(parts), parts: parts, provenance: found.address_provenance)
    }
}

/// New task as somebody fills it in.
struct NewTaskDraft {
    struct Customer {
        var contact: Contact?
        let contactId: String?
        /// Blank when only the conversation is known.
        let name: String
        var conversationId: String?
    }

    let source: NewTaskContext
    var title: String
    private(set) var customer: Customer?
    var address: String
    var notes: String
    private(set) var repeats: TaskRepeatDraft?
    private(set) var suggestion: TaskSuggestion?

    // Nil until somebody picks, so the title can still fill it in.
    private var pickedDue: TaskDue??
    private var pickedPeople: [String]?
    private var pickedPriority: TaskPriority?
    private var pickedTags: [TaskLabel] = []
    private var removedTags: Set<String> = []

    init(_ source: NewTaskContext) {
        self.source = source
        title = oneLine(source.title)
        address = source.address ?? ""
        notes = source.voicemailNotes ?? ""
        if source.contactId != nil || source.conversationId != nil {
            customer = Customer(
                contactId: source.contactId, name: source.contactName, conversationId: source.conversationId
            )
        }
    }

    /// A repeat counts from a date, so it goes when the date does.
    mutating func pick(due: TaskDue?) {
        pickedDue = .some(due)
        if due == nil { repeats = nil }
    }

    /// The date it counts from is kept, even if the title that gave it changes.
    mutating func pick(repeats: TaskRepeatDraft?, from due: TaskDue?) {
        self.repeats = repeats
        if repeats != nil, let due { pickedDue = .some(due) }
    }

    mutating func pick(people: [String]) { pickedPeople = people }
    mutating func pick(priority: TaskPriority) { pickedPriority = priority }

    mutating func pick(customer contact: Contact?) {
        if address.isBlank || address == customerAddress { address = contact?.address ?? "" }
        guard let contact else {
            customer = nil
            return
        }
        let name = contact.name.flatMap { $0.isBlank ? nil : $0 } ?? formatPhone(contact.phone_e164)
        customer = Customer(contact: contact, contactId: contact.id, name: name)
    }

    /// The address that came with the customer, before anybody changes it.
    private var customerAddress: String? {
        guard let customer else { return nil }
        return customer.contact == nil ? source.address : customer.contact?.address
    }

    mutating func found(conversation: String?) { customer?.conversationId = conversation }

    mutating func add(tag: Tag) {
        pickedTags.append(TaskLabel(id: tag.id, name: tag.name, color: tag.color))
    }

    /// A tag nobody has used yet is made once the task exists.
    mutating func add(newTag name: String) {
        pickedTags.append(TaskLabel(id: Self.newTag + name, name: name, color: nil))
    }

    mutating func remove(tag: TaskLabel) {
        pickedTags.removeAll { $0.id == tag.id }
        removedTags.insert(tag.id)
    }

    /// What somebody already typed stays.
    mutating func apply(_ found: TaskSuggestion) {
        suggestion = found
        if address.isBlank { address = found.address?.line ?? "" }
    }

    /// Somebody wrote something here that closing the form would lose.
    var isTyped: Bool {
        title != oneLine(source.title) || notes != (source.voicemailNotes ?? "")
    }

    // MARK: - What it adds up to

    /// What the form shows, and sends, once the title has filled in what nobody picked.
    struct Filled {
        let title: String
        let due: TaskDue?
        /// Nil until we know who is making it. The server then assigns them.
        let people: [String]?
        let priority: TaskPriority
        let tags: [TaskLabel]

        /// Names of tags to make once the task exists.
        var newTags: [String] { tags.filter { $0.id.hasPrefix(NewTaskDraft.newTag) }.map(\.name) }
        fileprivate var tagIds: [String] { tags.map(\.id).filter { !$0.hasPrefix(NewTaskDraft.newTag) } }
    }

    private static let newTag = "new:"

    /// The words that were there from the start, as from a text, are left alone: only a title typed here is read.
    func filled(in context: QuickAddContext) -> Filled {
        let isOurs = !source.isFromSource || source.title.isEmpty
        let read = isOurs ? parseQuickAdd(title, context) : nil
        var due = read?.due(TaskClock(now: context.now, in: context.timeZone)) ?? suggestion?.due
        if let pickedDue { due = pickedDue }

        var people = pickedPeople
        if people == nil, let named = read?.assignees, !named.isEmpty { people = named.map(\.userId) }
        if people == nil, !context.selfUserId.isEmpty { people = [context.selfUserId] }

        let readPriority = TaskPriority.from(read?.priority?.rawValue)
        let picked = Set(pickedTags.map(\.id))
        let readTags = (read?.labels ?? []).filter { !removedTags.contains($0.id) && !picked.contains($0.id) }
        return Filled(
            title: (read?.title ?? title).trimmingCharacters(in: .whitespacesAndNewlines),
            due: due,
            people: people,
            priority: pickedPriority ?? readPriority,
            tags: readTags.map { TaskLabel(id: $0.id, name: $0.name, color: nil) } + pickedTags
        )
    }

    /// Lou's address, for as long as nobody changes it.
    var suggestedAddress: TaskSuggestion.Address? {
        guard let found = suggestion?.address, found.line == address else { return nil }
        return found
    }

    /// The words of the text, when the title doesn't say them already.
    var quote: String? {
        guard let words = source.message?.body.trimmingCharacters(in: .whitespacesAndNewlines) else { return nil }
        return !words.isEmpty && TaskName.saysMore(words, than: source.title) ? words : nil
    }

    /// POST /v1/tasks.
    func body(_ task: Filled, callId: String?) -> JSONValue {
        let messageId = source.message?.id
        let sourceCallId = messageId == nil ? callId : nil
        // A text or a call already says who the customer is, and so does a conversation.
        let link = messageId == nil && sourceCallId == nil ? customer : nil
        let suggested = suggestedAddress
        let parts = suggested?.parts ?? readAddress(address)
        let description = notes.trimmingCharacters(in: .whitespacesAndNewlines)
        return taskCreateBody(
            messageId: messageId,
            title: String(task.title.prefix(taskTitleMax)),
            assignedUserId: nil,
            dueAt: task.due?.at.map { encodeDueAt($0) },
            address: parts.flatMap {
                taskAddressBody($0, provenance: suggested?.provenance ?? AddressProvenance.manual)
            },
            sourceCallId: sourceCallId,
            contactId: link?.conversationId == nil ? link?.contactId : nil,
            conversationId: link?.conversationId,
            priority: task.priority == .normal ? nil : task.priority.rawValue,
            labelIds: task.tagIds,
            repeatRule: repeats?.wireBody(due: task.due?.day),
            assigneeIds: task.people,
            description: description.isEmpty ? nil : String(description.prefix(taskDescriptionMax)),
            dueOn: task.due?.at == nil ? task.due?.day : nil
        )
    }

    /// Whether what Lou read was kept (#431). Nil when nothing was suggested.
    func aiOutcome(due: TaskDue?) -> String? {
        AiOutcome.forEnrichment(
            suggestedAddress: suggestion?.address != nil,
            suggestedDue: suggestion?.due != nil,
            addressEdited: !address.isBlank && suggestedAddress == nil,
            addressCleared: address.isBlank,
            dueEdited: due != nil && due != suggestion?.due,
            dueCleared: due == nil
        )
    }
}

extension QuickAddResult {
    func due(_ clock: TaskClock) -> TaskDue? {
        guard let at = parseWireTimestamp(dueAt) else { return nil }
        return dueHasTime ? TaskDue(at: at, clock: clock) : TaskDue(day: clock.day(of: at))
    }
}

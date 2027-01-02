import Foundation
import UIKit
import UserNotifications

@MainActor
final class OutboxCoordinator {
    let store: Outbox

    private let repository: MessagingRepository
    private let tasks: TaskMutations
    private let files: MultipartClient
    private let sessionStore: SessionStore
    /// D226: one line for each kind, so a tick or a text to a customer never waits behind ten
    /// photos on a weak signal.
    private var running: [QueuedKind: Task<Void, Never>] = [:]
    private var again: Set<QueuedKind> = []
    /// Ticks somebody is still looking at. They are told on the screen, not by a notification.
    private var watched: Set<String> = []
    private var refusals: [String: Error] = [:]
    /// What came back for a row somebody is still looking at.
    private var answers: [String: any Sendable] = [:]
    private var backgroundTask: UIBackgroundTaskIdentifier = .invalid

    private lazy var textFlusher = flusher(agesOut: true) { [weak self] row in
        await self?.sendText(row) ?? .unreachable("")
    }
    private lazy var tickFlusher = flusher(agesOut: false) { [weak self] row in
        await self?.sendTick(row) ?? .unreachable("")
    }
    private lazy var checklistFlusher = flusher(agesOut: false) { [weak self] row in
        await self?.sendChecklist(row) ?? .unreachable("")
    }
    private lazy var noteFlusher = flusher(agesOut: false) { [weak self] row in
        await self?.sendNote(row) ?? .unreachable("")
    }

    private lazy var firstTextFlusher = flusher(agesOut: true) { [weak self] row in
        await self?.sendFirstText(row) ?? .unreachable("")
    }
    private lazy var taskFlusher = flusher(agesOut: false) { [weak self] row in
        await self?.sendTask(row) ?? .unreachable("")
    }

    init(
        store: Outbox,
        repository: MessagingRepository,
        tasks: TaskMutations,
        files: MultipartClient,
        sessionStore: SessionStore
    ) {
        self.store = store
        self.repository = repository
        self.tasks = tasks
        self.files = files
        self.sessionStore = sessionStore
        store.pruneMedia()
    }

    /// What goes by itself once it is written. The rest is sent where it is made.
    var pendingIds: Set<String> {
        Set(store.all().filter { !$0.blocked && ($0.what == .text || $0.what == .note) }.map(\.localId))
    }

    /// Something was done with no signal, and is waiting for one.
    var isHoldingWork: Bool { store.all().contains { !$0.blocked } }

    private var held: Set<String> = []

    private func flusher(
        agesOut: Bool, send: @escaping (QueuedSend) async -> SendOutcome
    ) -> OutboxFlusher {
        OutboxFlusher(
            outbox: store,
            currentLocale: { UiLocaleStore.shared.resolved },
            onBlocked: { [weak self] in self?.wasRefused($0) },
            agesOut: agesOut,
            send: send
        )
    }

    private func flusher(for kind: QueuedKind) -> OutboxFlusher {
        switch kind {
        case .text: textFlusher
        case .note: noteFlusher
        case .done: tickFlusher
        case .checklist: checklistFlusher
        case .firstText: firstTextFlusher
        case .task: taskFlusher
        }
    }

    func requestFlush() {
        for kind in QueuedKind.allCases { requestFlush(kind) }
    }

    private func requestFlush(_ kind: QueuedKind) {
        guard let userId = sessionStore.current()?.userId,
              store.all().contains(where: { !$0.blocked && $0.what == kind && belongsToUser($0, userId) })
        else { return }
        if running[kind] != nil {
            again.insert(kind)
            return
        }

        running[kind] = Task { [weak self] in
            guard let self else { return }
            _ = await flusher(for: kind).flush(isHeld: { held.contains($0) }, accepts: { row in
                row.what == kind && sessionStore.current()?.userId == userId && belongsToUser(row, userId)
            })
            let shouldRetry = again.remove(kind) != nil && !Task.isCancelled
            running[kind] = nil
            if shouldRetry { requestFlush(kind) }
            if running.isEmpty { endBackgroundTask() }
        }
    }

    func flushOnBackground() {
        requestFlush()
        guard !running.isEmpty, backgroundTask == .invalid else { return }
        backgroundTask = UIApplication.shared.beginBackgroundTask(withName: nil) { [weak self] in
            Task { @MainActor in
                self?.stop()
                self?.endBackgroundTask()
            }
        }
    }

    func flushForNotificationResponse() async {
        await flush(.text)
    }

    /// Sends what is waiting, and returns when it has been tried.
    func flush(_ kind: QueuedKind) async {
        requestFlush(kind)
        while let task = running[kind] {
            await task.value
        }
    }

    private func stop() {
        again = []
        for task in running.values { task.cancel() }
    }

    // MARK: - Notes and ticks (D226)

    /// Asks again for a row that was turned down.
    func retry(_ localId: String) {
        guard let row = store.release(localId) else { return }
        requestFlush(row.what)
    }

    /// Somebody is changing it, so the old words must not go out meanwhile.
    func hold(_ localId: String) { held.insert(localId) }

    func letGo(_ localId: String) {
        held.remove(localId)
        requestFlush()
    }

    /// D351: other words for a first text, or another name for a new task, while it is still on this phone.
    func changeWords(_ localId: String, to words: String) {
        guard let row = store.all().first(where: { $0.localId == localId }) else { return }
        var changed = row
        if var task = row.task {
            let title = words.split(whereSeparator: \.isNewline).joined(separator: " ")
            changed.title = title
            if case .object(var body) = task.body {
                body["title"] = .string(title)
                task.body = .object(body)
            }
            changed.task = task
        } else {
            changed.body = words
            changed.firstText?.body = words
            if row.firstText?.template_id != nil { changed.firstText?.template_edited = true }
        }
        _ = store.replaceIfUnchanged(row, with: changed)
    }

    /// Ticks a task, or takes the tick back. It returns once the server has it or the phone has
    /// kept it for later, and throws only when the server said no.
    func setTaskDone(
        companyId: String, taskId: String?, messageId: String?, done: Bool, conversationId: String = ""
    ) async throws {
        let owner = sessionStore.current()?.userId
        var row = QueuedSend(
            localId: UUID().uuidString,
            companyId: companyId,
            conversationId: conversationId,
            body: "",
            createdAt: ISO8601DateFormatter().string(from: Date()),
            ownerUserId: owner
        )
        row.kind = .done
        row.taskId = taskId
        row.messageId = messageId
        row.done = done
        // Only the last answer counts.
        for old in store.all() where old.what == .done && isSameTask(old, row) { store.remove(old.localId) }
        guard try await sendNow(row) else {
            return try await tasks.setTaskDone(
                companyId: companyId, taskId: taskId, messageId: messageId, done: done, expectedUserId: owner
            )
        }
    }

    /// D236: one change to a task's checklist, kept for later the way a tick is.
    func changeChecklist(companyId: String, taskId: String, change: ChecklistChange) async throws {
        let owner = sessionStore.current()?.userId
        // Two changes in one second still go in order.
        let clock = ISO8601DateFormatter()
        clock.formatOptions.insert(.withFractionalSeconds)
        var row = QueuedSend(
            localId: UUID().uuidString,
            companyId: companyId,
            conversationId: "",
            body: "",
            createdAt: clock.string(from: Date()),
            ownerUserId: owner
        )
        row.kind = .checklist
        row.taskId = taskId
        row.checklist = change
        guard try await sendNow(row) else {
            return try await tasks.changeChecklist(
                companyId: companyId, taskId: taskId, change: change, expectedUserId: owner
            )
        }
    }

    /// D351: starts a conversation with `to`. Nil when there is no signal: the phone has kept it and
    /// sends it by itself. It throws when the server said no, and then nothing is kept.
    func sendFirstText(
        companyId: String, text: ComposeBody, to: String, photos: [OutboxMediaBytes], idempotencyKey: String
    ) async throws -> ComposeResult? {
        var row = start(.firstText, companyId: companyId, title: to, idempotencyKey: idempotencyKey)
        row.body = text.body
        row.firstText = text
        guard try await sendNow(row, photos: photos) else {
            var whole = text
            whole.media = outbound(photos)
            return try await repository.compose(
                companyId: companyId, body: whole, idempotencyKey: idempotencyKey, expectedUserId: row.ownerUserId
            )
        }
        return answers.removeValue(forKey: row.localId) as? ComposeResult
    }

    /// D351: makes a task, or answers nil when the phone has kept it for when there is a signal.
    func createTask(
        companyId: String, title: String, task: KeptTask, idempotencyKey: String
    ) async throws -> TaskRowPatch? {
        var row = start(.task, companyId: companyId, title: title, idempotencyKey: idempotencyKey)
        row.task = task
        guard try await sendNow(row) else {
            return try await tasks.create(
                companyId: companyId, body: task.body, idempotencyKey: idempotencyKey, expectedUserId: row.ownerUserId
            )
        }
        return answers.removeValue(forKey: row.localId) as? TaskRowPatch
    }

    private func start(
        _ kind: QueuedKind, companyId: String, title: String, idempotencyKey: String
    ) -> QueuedSend {
        QueuedSend(
            localId: idempotencyKey,
            companyId: companyId,
            conversationId: "",
            body: "",
            createdAt: ISO8601DateFormatter().string(from: Date()),
            ownerUserId: sessionStore.current()?.userId,
            kind: kind,
            title: title
        )
    }

    /// Keeps a row, tries it, and throws what the server said if that was no. False when this
    /// phone couldn't keep it.
    private func sendNow(_ row: QueuedSend, photos: [OutboxMediaBytes] = []) async throws -> Bool {
        watched.insert(row.localId)
        defer { watched.remove(row.localId) }
        guard row.ownerUserId != nil, store.enqueue(row, media: photos) else { return false }
        await flush(row.what)
        if let refusal = refusals.removeValue(forKey: row.localId) { throw refusal }
        return true
    }

    private func isSameTask(_ a: QueuedSend, _ b: QueuedSend) -> Bool {
        (a.taskId != nil && a.taskId == b.taskId) || (a.messageId != nil && a.messageId == b.messageId)
    }

    private func wasRefused(_ row: QueuedSend) {
        let isWatched = watched.contains(row.localId)
        switch row.what {
        case .done, .checklist: store.remove(row.localId)
        // Whoever still has the form open is told there, and keeps what they typed.
        case .firstText, .task: if isWatched { store.remove(row.localId) }
        case .text, .note: break
        }
        if isWatched { return }
        showNotice(for: row)
    }

    func clear() {
        stop()
        endBackgroundTask()
        let tags = store.all().map(noticeTag)
        let center = UNUserNotificationCenter.current()
        center.removePendingNotificationRequests(withIdentifiers: tags)
        center.removeDeliveredNotifications(withIdentifiers: tags)
        store.clear()
    }

    private func belongsToUser(_ row: QueuedSend, _ userId: String) -> Bool {
        row.ownerUserId == nil || row.ownerUserId == userId
    }

    private func endBackgroundTask() {
        guard backgroundTask != .invalid else { return }
        let task = backgroundTask
        backgroundTask = .invalid
        UIApplication.shared.endBackgroundTask(task)
    }

    private func photos(of row: QueuedSend) -> [OutboxMediaBytes] {
        row.media.compactMap { queued in
            store.readMedia(row.localId, queued).map { OutboxMediaBytes(contentType: queued.contentType, bytes: $0) }
        }
    }

    private func outbound(_ photos: [OutboxMediaBytes]) -> [OutboundMedia]? {
        photos.isEmpty ? nil : photos.map {
            OutboundMedia(content_type: $0.contentType, base64: $0.bytes.base64EncodedString())
        }
    }

    private func sendText(_ row: QueuedSend) async -> SendOutcome {
        let photos = photos(of: row)
        guard photos.count == row.media.count else { return .refused(mediaLost) }
        do {
            _ = try await repository.send(
                companyId: row.companyId,
                conversationId: row.conversationId,
                body: row.body,
                media: outbound(photos),
                idempotencyKey: row.localId,
                templateId: row.templateId,
                templateEdited: row.templateEdited ?? false,
                expectedUserId: row.ownerUserId
            )
            return .sent
        } catch {
            return outcome(of: error)
        }
    }

    private func sendFirstText(_ row: QueuedSend) async -> SendOutcome {
        guard var text = row.firstText else { return .sent }
        let photos = photos(of: row)
        guard photos.count == row.media.count else { return .refused(mediaLost) }
        text.media = outbound(photos)
        do {
            try await keepAnswer(to: row) {
                try await repository.compose(
                    companyId: row.companyId, body: text, idempotencyKey: row.localId, expectedUserId: row.ownerUserId
                )
            }
            return .sent
        } catch {
            noteRefusal(error, of: row)
            var asks = row
            asks.asksAboutNight = true
            let isNight = (error as? ApiError)?.code == ApiErrorCode.quietHoursConfirmationRequired
            guard isNight, store.replaceIfUnchanged(row, with: asks) else { return outcome(of: error) }
            return outcome(of: error, progress: asks)
        }
    }

    private func sendTask(_ row: QueuedSend) async -> SendOutcome {
        guard let task = row.task else { return .sent }
        do {
            let made = try await keepAnswer(to: row) {
                try await tasks.create(
                    companyId: row.companyId, body: task.body, idempotencyKey: row.localId, expectedUserId: row.ownerUserId
                )
            }
            // The form adds them itself while it is open, and says so when one can't be.
            guard let made, !watched.contains(row.localId) else { return .sent }
            for name in task.newTags {
                do {
                    _ = try await tasks.addTag(companyId: row.companyId, taskId: made.id, tagId: nil, name: name)
                } catch where isOutOfReach(error) {
                    // The same key finds the task again, so this only tries the tag again.
                    throw error
                } catch {}
            }
            return .sent
        } catch {
            noteRefusal(error, of: row)
            return outcome(of: error)
        }
    }

    /// An answer that can't be read still means it was done. Somebody waiting for it is told.
    @discardableResult
    private func keepAnswer<Answer: Sendable>(
        to row: QueuedSend, _ send: () async throws -> Answer
    ) async throws -> Answer? {
        do {
            let answer = try await send()
            if watched.contains(row.localId) { answers[row.localId] = answer }
            return answer
        } catch let error as ApiDecodeError {
            noteRefusal(error, of: row)
            return nil
        }
    }

    private func noteRefusal(_ error: Error, of row: QueuedSend) {
        if !isOutOfReach(error), watched.contains(row.localId) { refusals[row.localId] = error }
    }

    private func sendTick(_ row: QueuedSend) async -> SendOutcome {
        do {
            try await tasks.setTaskDone(
                companyId: row.companyId,
                taskId: row.taskId,
                messageId: row.messageId,
                done: row.done == true,
                expectedUserId: row.ownerUserId
            )
            return .sent
        } catch {
            noteRefusal(error, of: row)
            return outcome(of: error)
        }
    }

    private func sendChecklist(_ row: QueuedSend) async -> SendOutcome {
        guard let taskId = row.taskId, let change = row.checklist else { return .sent }
        do {
            try await tasks.changeChecklist(
                companyId: row.companyId, taskId: taskId, change: change, expectedUserId: row.ownerUserId
            )
            return .sent
        } catch {
            noteRefusal(error, of: row)
            return outcome(of: error)
        }
    }

    /// The note first, then its files. What is already there is crossed off, so nothing goes twice.
    private func sendNote(_ row: QueuedSend) async -> SendOutcome {
        var now = row
        func crossOff(_ change: (inout QueuedSend) -> Void) -> Bool {
            var next = now
            change(&next)
            guard next == now || store.replaceIfUnchanged(now, with: next) else { return false }
            now = next
            return true
        }
        // It is being tried, so it no longer reads as waiting for a signal.
        guard crossOff({ $0.lastError = nil }) else { return .sent }
        do {
            if now.savedNoteId == nil {
                let noteId = try await postWords(row)
                guard crossOff({ $0.savedNoteId = noteId }) else { return .sent }
            }
            guard let noteId = now.savedNoteId else { return .sent }
            var turnedDown: Error?
            for file in now.media {
                guard let bytes = store.readMedia(row.localId, file) else {
                    return .refused(mediaLost, progress: now)
                }
                do {
                    try await files.uploadNoteFile(
                        companyId: row.companyId,
                        noteId: noteId,
                        fileName: file.name ?? file.fileName,
                        contentType: file.contentType,
                        bytes: bytes,
                        ownerType: row.conversationId.isEmpty ? "task_comment" : "note",
                        expectedUserId: row.ownerUserId
                    )
                } catch {
                    if isOutOfReach(error) { throw error }
                    // One file the server won't take must not hold back the others.
                    turnedDown = error
                    continue
                }
                // Taken back meanwhile: the files left stay on the phone.
                guard crossOff({ $0.media.removeAll { $0 == file } }) else { return .sent }
            }
            if let turnedDown { throw turnedDown }
            return .sent
        } catch {
            return outcome(of: error, progress: now)
        }
    }

    private func postWords(_ row: QueuedSend) async throws -> String {
        // A task with no conversation keeps its notes itself.
        guard !row.conversationId.isEmpty else {
            return try await tasks.addComment(
                companyId: row.companyId,
                taskId: row.taskId ?? "",
                body: row.body,
                commentId: row.localId,
                expectedUserId: row.ownerUserId
            ).id
        }
        return try await repository.createNote(
            companyId: row.companyId,
            conversationId: row.conversationId,
            body: row.body,
            taskId: row.taskId,
            mentionUserIds: row.mentionUserIds ?? [],
            workPhase: row.workPhase,
            idempotencyKey: row.localId,
            expectedUserId: row.ownerUserId
        ).id
    }

    private var mediaLost: String {
        AppStrings.translate(UiLocaleStore.shared.resolved, "thread.outboxMediaLost")
    }

    private func outcome(of error: Error, progress: QueuedSend? = nil) -> SendOutcome {
        if error is CancellationError { return .unreachable("", progress: progress) }
        return isOutOfReach(error)
            ? .unreachable(error.userMessage, progress: progress)
            : .refused(error.userMessage, progress: progress)
    }

    /// Nobody answered, or the person has to sign in first. Either way it is worth asking again later.
    private func isOutOfReach(_ error: Error) -> Bool {
        if error is CancellationError { return true }
        let code = (error as? ApiError)?.code
        return code == ApiErrorCode.network || code == ApiErrorCode.unauthorized || code == ApiErrorCode.mfaRequired
    }

    private func noticeTag(_ row: QueuedSend) -> String {
        outboxNoticeTag(row.conversationId.isEmpty ? row.taskId ?? row.localId : row.conversationId)
    }

    private func showNotice(for row: QueuedSend) {
        let viewed = PushHooks.viewedConversationId ?? AppRouter.shared.viewedConversationId
        let isInThread = !row.conversationId.isEmpty && row.taskId == nil
        if UIApplication.shared.applicationState == .active, isInThread, viewed == row.conversationId { return }
        let tag = noticeTag(row)
        let words: (title: String, body: String) = switch row.what {
        case .text: ("thread.outboxNotSent", "thread.outboxNoticeBody")
        case .note: ("thread.outboxNoteNotSaved", "thread.outboxNoteNoticeBody")
        case .done, .checklist: ("thread.outboxTickNotSaved", "thread.outboxTickNoticeBody")
        case .firstText: ("thread.outboxNotSent", "thread.outboxFirstTextNoticeBody")
        case .task: ("thread.outboxTaskNotAdded", "thread.outboxTaskNoticeBody")
        }
        let locale = UiLocaleStore.shared.resolved
        let content = UNMutableNotificationContent()
        content.title = AppStrings.translate(locale, words.title)
        content.body = AppStrings.translate(locale, words.body)
        content.sound = .default
        content.userInfo = [
            "url": AppConfig.appOrigin.appendingPathComponent(isInThread || row.what == .firstText ? "inbox" : "tasks")
                .appendingPathComponent(isInThread ? row.conversationId : row.taskId ?? "").absoluteString,
            "tag": tag,
        ]
        UNUserNotificationCenter.current().add(
            UNNotificationRequest(identifier: tag, content: content, trigger: nil),
            withCompletionHandler: nil
        )
    }
}

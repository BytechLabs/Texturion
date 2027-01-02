import Foundation
import Observation

/// D226: what a row in the outbox is. D351: `firstText` starts a conversation and `task` is a new task.
enum QueuedKind: String, Codable, CaseIterable, Sendable {
    case text, note, done, checklist, firstText, task
}

/// A new task as the server is asked for it.
struct KeptTask: Codable, Equatable, Sendable {
    var body: JSONValue
    /// Tags typed by name, which can only be added once the task exists.
    var newTags: [String] = []
}

/// An outgoing message is saved before contacting the server. A refusal blocks
/// the row. A lost response leaves it queued with the original idempotency key.
struct QueuedSend: Codable, Equatable, Identifiable, Sendable {
    /// Also the idempotency key: one identity for the life of this message.
    let localId: String
    let companyId: String
    /// Empty for a task that has no conversation.
    let conversationId: String
    var body: String
    /// ISO-8601, when the person actually pressed send.
    let createdAt: String
    /// Flush attempts so far — surfaced so a stuck row can be seen, not hidden.
    var attempts: Int = 0
    /// The last flush failure, for the row's own explanation.
    var lastError: String? = nil
    /// Set when the server REFUSED at flush. The row stops being retried
    /// automatically and waits for the person: a refusal is an answer, and
    /// silently re-asking would either spam a gate or, worse, eventually get a
    /// yes to a question the customer had already answered with STOP.
    var blocked: Bool = false
    /// Photos that ride with this message, as files this app owns.
    ///
    /// The bytes are already in hand when the person presses send (the
    /// composer read and normalized them to stage the chip), so queueing
    /// copies them into our own container. Nothing here refers to the picker's
    /// item, whose access ends with the picking session — a row restored after
    /// a relaunch would otherwise hold a handle to nothing and the message
    /// would send with the photo silently missing, which is the exact failure
    /// #234 exists to prevent.
    var media: [QueuedMedia] = []
    /// The person has been told this message is old and said send it anyway.
    ///
    /// Without this the age-out below would re-block the row on the very next
    /// flush, so "send it now" would be a button that does nothing.
    var staleAcknowledged: Bool = false
    /// Older rows belong to the signed-in account that owns the stored outbox.
    var ownerUserId: String? = nil
    /// Saved-reply attribution for delayed sends.
    var templateId: String? = nil
    var templateEdited: Bool? = nil
    /// Nil for a text, which is what every row was before notes and ticks were kept too.
    var kind: QueuedKind? = nil
    /// The task a note is about, or the one that was ticked.
    var taskId: String? = nil
    /// The message a task was made from. Its tick is kept on the message.
    var messageId: String? = nil
    var done: Bool? = nil
    /// What changed on the task's checklist.
    var checklist: ChecklistChange? = nil
    var mentionUserIds: [String]? = nil
    var workPhase: String? = nil
    /// The note is on the server. `media` is the files it still waits for.
    var savedNoteId: String? = nil
    /// Who a first text is for, or what a new task is called.
    var title: String? = nil
    /// A first text, without its photos: those are in `media`.
    var firstText: ComposeBody? = nil
    /// It was turned down only because it is night where the customer is.
    var asksAboutNight: Bool? = nil
    var task: KeptTask? = nil

    var what: QueuedKind { kind ?? .text }
    var id: String { localId }
    /// When a first text was asked to go out. Nil when that is as soon as it can.
    var goesAt: Date? { firstText?.send_at.flatMap(parseSnoozeInstant) }
}

/// One queued photo: a file in this app's container, plus what it is.
struct QueuedMedia: Codable, Equatable, Sendable {
    let fileName: String
    let contentType: String
    /// What the person's own file is called. Only a note's files show it.
    var name: String? = nil
}

/// A file on its way to our own storage: a small photo in hand, or one already on disk.
struct OutboxMediaBytes: Sendable {
    let contentType: String
    var bytes = Data()
    /// Copied as it is, so ten big files never sit in memory together.
    var file: URL? = nil
    var name: String? = nil
}

/// How long a queued message keeps sending itself before it stops and asks.
///
/// A day, because the thing being protected against is not the basement — it
/// is the phone that was in a drawer all weekend. "On my way" delivered Monday
/// morning is worse than not delivered: the customer reads it as current. Past
/// this the row waits for a person, who is the only one who knows whether the
/// message still means anything.
let outboxAgeOutHours: Double = 24

/// Said to the person, not logged — so it names the decision they now own.
///
/// #228: the sentence lives in `ThreadStrings` under Android's own key, and
/// these two constants are its ENGLISH form — what a caller with no reader in
/// hand gets, and what the assertion table compares against. The flusher below
/// resolves the key itself, because it has a locale.
let outboxStaleMessage = AppStrings.translate(nil, "thread.outboxStale")

/// Said when the photo is gone but the words are still worth sending.
let outboxMediaLostMessage = AppStrings.translate(nil, "thread.outboxMediaLost")

/// Persistence for the outbox.
///
/// `UserDefaults` is injectable for the reason `ComposerDrafts` makes it so:
/// what this must survive — app kill, a reboot, a flush racing itself — is
/// exactly what a device test would never catch reliably, and a throwaway
/// suite makes all of it assertable.
@MainActor
@Observable
final class Outbox {
    /// ONE key holding the whole queue, rather than a key per message: a queue
    /// is read and rewritten as a unit on every flush, and a crash between two
    /// per-message writes could otherwise leave it half-updated. It is small
    /// by construction — a person can only type so many messages while offline.
    private static let storageKey = "outbox:queued"

    private let defaults: UserDefaults
    private let mediaRoot: URL
    private var queueFile: URL { mediaRoot.appendingPathComponent("queue.json") }
    private var revision = 0

    /// Application Support, not Caches: the system may evict a cache under
    /// storage pressure, and a photo that disappears because the phone was
    /// full is the silent drop this whole file exists to prevent. It stays out
    /// of device backups: these are customers' photos and words.
    init(defaults: UserDefaults = .standard, mediaRoot: URL? = nil) {
        self.defaults = defaults
        self.mediaRoot = mediaRoot
            ?? FileManager.default
                .urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
                .appendingPathComponent("Outbox", isDirectory: true)
        adoptOlderQueue()
    }

    /// What an earlier build left behind: a queue in `UserDefaults`, which every
    /// backup copies, or a folder that backups still include.
    private func adoptOlderQueue() {
        let manager = FileManager.default
        let older = defaults.data(forKey: Self.storageKey)
        guard older != nil || manager.fileExists(atPath: mediaRoot.path) else { return }
        try? manager.createPrivateDirectory(at: mediaRoot)
        guard let older else { return }
        do {
            if !manager.fileExists(atPath: queueFile.path) { try older.write(to: queueFile, options: .atomic) }
            defaults.removeObject(forKey: Self.storageKey)
        } catch {
            return // `all()` still reads it where it is.
        }
    }

    func all() -> [QueuedSend] {
        _ = revision
        let stored = (try? Data(contentsOf: queueFile)) ?? defaults.data(forKey: Self.storageKey)
        guard let data = stored else { return [] }
        // A queue we cannot decode is a queue we cannot send. Reporting empty
        // rather than crashing keeps the app usable; the raw value is left in
        // place, so nothing is destroyed on the way past.
        return (try? JSONDecoder().decode([QueuedSend].self, from: data)) ?? []
    }

    @discardableResult
    func put(_ send: QueuedSend) -> Bool {
        let next = all().filter { $0.localId != send.localId } + [send]
        return write(next)
    }

    func enqueue(_ send: QueuedSend, media: [OutboxMediaBytes]) -> Bool {
        var row = send
        row.media = media.isEmpty ? [] : saveMedia(row.localId, media)
        guard row.media.count == media.count, put(row) else {
            try? FileManager.default.removeItem(at: directory(for: row.localId))
            return false
        }
        return true
    }

    func replaceIfUnchanged(_ expected: QueuedSend, with updated: QueuedSend) -> Bool {
        var rows = all()
        guard let index = rows.firstIndex(of: expected) else { return false }
        rows[index] = updated
        return write(rows)
    }

    /// Lets a row that was turned down be tried again, because somebody asked for it.
    func release(_ localId: String) -> QueuedSend? {
        guard var row = all().first(where: { $0.localId == localId }) else { return nil }
        row.blocked = false
        row.lastError = nil
        // Photos whose files are gone are dropped HERE rather than at flush, because the row
        // said so and this is the person taking it up. Leaving them on would make the next
        // flush refuse for the same reason and the button do nothing.
        row.media = row.media.filter { readMedia(localId, $0) != nil }
        // They have been told it is old and chose to send it, so it must not stop again for that.
        row.staleAcknowledged = true
        if let goesAt = row.goesAt, goesAt < Date() {
            // Its time went by while there was no signal, so now it goes at once, and asks if it is night.
            row.firstText?.send_at = nil
            row.firstText?.quiet_hours_confirmed = nil
        } else if row.asksAboutNight == true {
            // Sending it again after being told it is night there is the yes that was asked for.
            row.firstText?.quiet_hours_confirmed = true
        }
        row.asksAboutNight = nil
        return put(row) ? row : nil
    }

    /// Drops the row AND the photos it owned — nothing outlives its message.
    func remove(_ localId: String) {
        if write(all().filter { $0.localId != localId }) {
            try? FileManager.default.removeItem(at: directory(for: localId))
        }
    }

    /// #330 — everything, and the photos with it, when the session ends.
    ///
    /// The queue holds what somebody was in the middle of saying to a customer, and
    /// the photos they attached. On a phone the company does not own, that has to go
    /// when the session does: a tech leaves, the owner signs their phone out from
    /// Devices, and an unsent message to a homeowner must not be sitting there
    /// afterwards — nor flush to the customer under a session that no longer exists.
    ///
    /// The whole directory rather than a walk over the rows: a row that failed to
    /// decode is a row `all()` cannot see, and its photos would survive a per-row
    /// sweep. What must not remain is the bytes.
    func clear() {
        defaults.removeObject(forKey: Self.storageKey)
        try? FileManager.default.removeItem(at: mediaRoot)
        revision += 1
    }

    /// The ticks the server has not heard about, for what the app reads meanwhile.
    func savedTicks(of userId: String?) -> [SavedTick] {
        guard let userId else { return [] }
        return all()
            .filter { ($0.what == .done || $0.what == .checklist) && !$0.blocked && $0.ownerUserId == userId }
            .map {
                SavedTick(
                    taskId: $0.taskId, messageId: $0.messageId, done: $0.done == true,
                    at: $0.createdAt, checklist: $0.checklist, by: $0.ownerUserId
                )
            }
    }

    /// Everything queued for one thread, oldest first (the timeline order).
    func forConversation(_ conversationId: String) -> [QueuedSend] {
        all()
            .filter { $0.conversationId == conversationId }
            .sorted { $0.createdAt < $1.createdAt }
    }

    // MARK: - Photos

    /// Copy staged bytes into our container, before the row is written.
    ///
    /// That order is deliberate. Files first then row means a crash in between
    /// leaves orphaned files, which `pruneMedia` sweeps. Row first then files
    /// would leave a row pointing at photos that do not exist — a message that
    /// can never be sent as written, which is the worse of the two.
    ///
    /// Composer limits keep this synchronous write to three files of 1 MB each, and copying a
    /// file inside the app's own container moves no bytes.
    func saveMedia(_ localId: String, _ items: [OutboxMediaBytes]) -> [QueuedMedia] {
        let dir = directory(for: localId)
        try? FileManager.default.createPrivateDirectory(at: mediaRoot)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return items.enumerated().compactMap { index, item in
            // Index, not the original filename: a picked name is untrusted
            // input (it can carry path separators) and is never shown here.
            let name = "\(index).bin"
            do {
                let target = dir.appendingPathComponent(name)
                if let file = item.file {
                    try FileManager.default.copyItem(at: file, to: target)
                } else {
                    try item.bytes.write(to: target)
                }
                return QueuedMedia(fileName: name, contentType: item.contentType, name: item.name)
            } catch {
                return nil
            }
        }
    }

    /// Nil when the file is gone — the caller must not send as if it were there.
    func readMedia(_ localId: String, _ item: QueuedMedia) -> Data? {
        try? Data(contentsOf: directory(for: localId).appendingPathComponent(item.fileName))
    }

    /// Delete photo files whose message is no longer queued.
    func pruneMedia() {
        let live = Set(all().map(\.localId))
        let dirs = try? FileManager.default.contentsOfDirectory(
            at: mediaRoot,
            includingPropertiesForKeys: nil
        )
        for dir in dirs ?? [] where dir != queueFile && !live.contains(dir.lastPathComponent) {
            try? FileManager.default.removeItem(at: dir)
        }
    }

    private func directory(for localId: String) -> URL {
        mediaRoot.appendingPathComponent(localId, isDirectory: true)
    }

    private func write(_ rows: [QueuedSend]) -> Bool {
        do {
            let data = try JSONEncoder().encode(rows)
            try FileManager.default.createPrivateDirectory(at: mediaRoot)
            try data.write(to: queueFile, options: .atomic)
            defaults.removeObject(forKey: Self.storageKey)
            revision += 1
            return true
        } catch {
            return false
        }
    }
}

/// True once a row has waited longer than `outboxAgeOutHours`.
///
/// A createdAt we cannot parse is NEVER stale. Guessing "old" from an
/// unreadable timestamp would stop a message the person is still waiting on,
/// and of the two ways to be wrong that is the one that loses a delivery.
///
/// `.withInternetDateTime` alone rejects the fractional seconds our own rows
/// can carry, so both spellings are tried — a parse that silently fails here
/// would disable the age-out entirely and nothing would ever say so.
private func agedOut(_ item: QueuedSend, _ now: Date) -> Bool {
    let plain = ISO8601DateFormatter()
    plain.formatOptions = [.withInternetDateTime]
    let fractional = ISO8601DateFormatter()
    fractional.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    guard let created = fractional.date(from: item.createdAt)
        ?? plain.date(from: item.createdAt)
    else { return false }
    return now.timeIntervalSince(created) > outboxAgeOutHours * 3600
}

/// The three answers a flush can get, which is the distinction #234 turns on.
enum SendOutcome: Equatable, Sendable {
    case sent
    /// The server answered no. Not retried automatically. `progress` is the row as the send left it.
    case refused(String, progress: QueuedSend? = nil)
    /// We never got an answer. Stays queued.
    case unreachable(String, progress: QueuedSend? = nil)
}

/// What one flush attempt did, so the caller can refresh exactly what changed.
struct FlushResult: Equatable, Sendable {
    var sent: [String] = []
    var blocked: [String] = []
    var stillQueued: [String] = []
}

/// Drains the outbox. One at a time, in the order the person wrote them.
///
/// SERIAL, not parallel, and that is a product decision rather than a
/// simplification: these are messages to one customer, and delivering "on my
/// way" before "running 20 late" would be worse than delivering both slowly.
///
/// RE-ENTRANCY is the #234 flap requirement. An LTE/Wi-Fi handoff can fire two
/// connectivity callbacks within a second; both hop to the main actor, so they
/// cannot interleave mid-statement, but the second WOULD start a fresh pass
/// over the same rows while the first was awaiting its request. The flag is
/// what stops that. The idempotency key would still collapse the duplicates
/// server-side, but the client would show two rows and count two sends, and
/// "the key saves us" is not a reason to send twice.
@MainActor
final class OutboxFlusher {
    private let outbox: Outbox
    private let send: (QueuedSend) async -> SendOutcome
    /// Injected so the age-out is assertable without waiting a day.
    private let now: () -> Date
    /// #228: the reader's language, for the one sentence this class writes.
    private let currentLocale: () -> String?
    private let onBlocked: (QueuedSend) -> Void
    /// A text goes stale. What somebody did on a task stays true.
    private let agesOut: Bool
    private var isFlushing = false

    init(
        outbox: Outbox,
        now: @escaping () -> Date = { Date() },
        locale: String? = nil,
        currentLocale: (() -> String?)? = nil,
        onBlocked: @escaping (QueuedSend) -> Void = { _ in },
        agesOut: Bool = true,
        send: @escaping (QueuedSend) async -> SendOutcome
    ) {
        self.outbox = outbox
        self.now = now
        self.currentLocale = currentLocale ?? { locale }
        self.onBlocked = onBlocked
        self.agesOut = agesOut
        self.send = send
    }

    func flush(
        isHeld: (String) -> Bool = { _ in false }, accepts: (QueuedSend) -> Bool = { _ in true }
    ) async -> FlushResult {
        if isFlushing { return FlushResult() }
        isFlushing = true
        defer { isFlushing = false }

        var result = FlushResult()
        for item in outbox.all().sorted(by: { $0.createdAt < $1.createdAt }) {
            if Task.isCancelled { break }
            guard !isHeld(item.localId), accepts(item) else { continue }
            // A blocked row waits for the person, never for the network.
            if item.blocked {
                result.blocked.append(item.localId)
                continue
            }
            // Old enough that sending it is a decision rather than a delivery.
            // One with its own time is as new as that time, and the server says when it has passed.
            if agesOut, !item.staleAcknowledged, item.goesAt == nil, agedOut(item, now()) {
                var stale = item
                stale.blocked = true
                stale.lastError = AppStrings.translate(currentLocale(), "thread.outboxStale")
                if outbox.replaceIfUnchanged(item, with: stale) {
                    result.blocked.append(item.localId)
                    onBlocked(stale)
                }
                continue
            }
            let outcome = await send(item)
            guard !Task.isCancelled, accepts(item) else { break }
            switch outcome {
            case .sent:
                outbox.remove(item.localId)
                result.sent.append(item.localId)
            case .refused(let message, let progress):
                // An answer. Stop retrying and let the row explain itself.
                let now = progress ?? item
                var updated = now
                updated.attempts += 1
                updated.lastError = message
                updated.blocked = true
                if outbox.replaceIfUnchanged(now, with: updated) {
                    result.blocked.append(item.localId)
                    onBlocked(updated)
                }
            case .unreachable(let message, let progress):
                let now = progress ?? item
                var updated = now
                updated.attempts += 1
                updated.lastError = message
                if outbox.replaceIfUnchanged(now, with: updated) {
                    result.stillQueued.append(item.localId)
                }
                // Stop the pass: the network is down for this one, so it is
                // down for the rest, and hammering it would only burn battery
                // in the exact place battery matters.
                return result
            }
        }
        return result
    }
}

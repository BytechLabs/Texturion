import Foundation

/// Client-side composer drafts, one per conversation (SPEC: the server keeps
/// NO drafts — restore-on-failure and cross-open persistence are purely ours).
/// Text only: staged photos/files reference transient picker grants that do
/// not survive the process, so persisting them would restore dead chips.
///
/// Kept in a file rather than `UserDefaults`, which every device backup copies.
@MainActor
final class ComposerDrafts {
    /// The new-conversation screen's draft rides a fixed slot.
    static let newConversation = "new"

    /// The teammates named on a note draft ride WITH the text. Persisting only
    /// the words restored a draft that still read "@Sam" and notified nobody,
    /// which is worse than losing the draft: the note on screen was evidence of
    /// something that would not happen.
    private struct Draft: Codable, Equatable {
        var text = ""
        var isNote = false
        var mentions: [PickedMention] = []
    }

    /// Where earlier builds kept a draft, in `UserDefaults`, by conversation.
    private enum OldKey {
        static let text = "composer-draft:"
        static let mode = "loonext:composer-draft-mode:"
        static let mentions = "composer-draft-mentions:"
        static let all = [text, mode, mentions]
    }

    static let directory = URL.applicationSupportDirectory
        .appendingPathComponent("ComposerDrafts", isDirectory: true)

    /// Counts sign-outs. A composer saves a moment after the last keystroke, so
    /// one still open when the session ends must not write its draft back.
    private static var session = 0

    private let directory: URL
    private let session = ComposerDrafts.session
    private var file: URL { directory.appendingPathComponent("drafts.json") }

    init(directory: URL = ComposerDrafts.directory, defaults: UserDefaults = .standard) {
        self.directory = directory
        moveOldDrafts(from: defaults)
    }

    /// Every draft on this phone, when the session ends.
    static func forgetAll(directory: URL = ComposerDrafts.directory, defaults: UserDefaults = .standard) {
        session += 1
        try? FileManager.default.removeItem(at: directory)
        removeOldDrafts(from: defaults)
    }

    func load(_ conversationId: String) -> String {
        drafts()[conversationId]?.text ?? ""
    }

    func save(_ conversationId: String, text: String) {
        update(conversationId) { $0.text = text.isBlank ? "" : text }
    }

    func loadMode(_ conversationId: String) -> ComposerMode {
        drafts()[conversationId]?.isNote == true ? .note : .text
    }

    func saveMode(_ conversationId: String, mode: ComposerMode) {
        update(conversationId) { $0.isNote = mode == .note }
    }

    func loadMentions(_ conversationId: String) -> [PickedMention] {
        drafts()[conversationId]?.mentions ?? []
    }

    func saveMentions(_ conversationId: String, mentions: [PickedMention]) {
        update(conversationId) { $0.mentions = mentions }
    }

    func clear(_ conversationId: String) {
        var next = drafts()
        guard next.removeValue(forKey: conversationId) != nil else { return }
        write(next)
    }

    // MARK: - Storage

    private func drafts() -> [String: Draft] {
        guard let data = try? Data(contentsOf: file) else { return [:] }
        return (try? JSONDecoder().decode([String: Draft].self, from: data)) ?? [:]
    }

    private func update(_ conversationId: String, _ change: (inout Draft) -> Void) {
        var next = drafts()
        var draft = next[conversationId] ?? Draft()
        let before = draft
        change(&draft)
        guard draft != before else { return }
        next[conversationId] = draft == Draft() ? nil : draft
        write(next)
    }

    @discardableResult
    private func write(_ drafts: [String: Draft]) -> Bool {
        guard session == Self.session else { return false }
        do {
            try FileManager.default.createPrivateDirectory(at: directory)
            try JSONEncoder().encode(drafts).write(to: file, options: .atomic)
            return true
        } catch {
            return false
        }
    }

    private func moveOldDrafts(from defaults: UserDefaults) {
        let old = defaults.dictionaryRepresentation()
        var next = drafts()
        for (key, value) in old where key.hasPrefix(OldKey.text) {
            let id = String(key.dropFirst(OldKey.text.count))
            guard let text = value as? String, next[id] == nil else { continue }
            let mentions = (old[OldKey.mentions + id] as? Data)
                .flatMap { try? JSONDecoder().decode([PickedMention].self, from: $0) }
            next[id] = Draft(
                text: text,
                isNote: old[OldKey.mode + id] as? String == ComposerMode.note.rawValue,
                mentions: mentions ?? []
            )
        }
        let hasOld = old.keys.contains { key in OldKey.all.contains { key.hasPrefix($0) } }
        if hasOld, write(next) { Self.removeOldDrafts(from: defaults) }
    }

    private static func removeOldDrafts(from defaults: UserDefaults) {
        for key in defaults.dictionaryRepresentation().keys
            where OldKey.all.contains(where: { key.hasPrefix($0) }) {
            defaults.removeObject(forKey: key)
        }
    }
}

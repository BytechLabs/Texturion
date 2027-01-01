import Foundation

/// Saves a text a moment after the last keystroke. One that doesn't go through is kept, for the
/// next try.
@MainActor
final class DebouncedTextSave {
    /// Saves a text. `was` is the one it was written over.
    typealias Save = @MainActor (_ text: String, _ was: String) async -> Bool

    private struct Edit {
        let value: String
        let save: Save
    }

    private var saved: String
    private var pending: Edit?
    private var timer: Task<Void, Never>?
    /// The save on its way, and what it carries.
    private var sent: Task<Bool, Never>?
    private var sending: String?

    init(_ initial: String) {
        saved = initial.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    func schedule(_ draft: String, save: @escaping Save) {
        pending = Edit(value: draft.trimmingCharacters(in: .whitespacesAndNewlines), save: save)
        timer?.cancel()
        timer = Task {
            do {
                try await Task.sleep(for: .milliseconds(800))
            } catch {
                return
            }
            flush()
        }
    }

    func flush() {
        stopTimer()
        guard pending != nil else { return }
        Task { _ = await send() }
    }

    /// Saves what is waiting and stays for the answer. False when it didn't go through.
    func finish() async -> Bool {
        repeat {
            stopTimer()
            guard await send() else { return false }
        } while pending != nil
        return true
    }

    /// For when the field is gone: `onLost` runs when what was typed in it couldn't be saved.
    func leave(_ onLost: @escaping @MainActor () -> Void) {
        Task { if await !finish() { onLost() } }
    }

    /// Nothing that is waiting is saved.
    func forget() {
        stopTimer()
        pending = nil
    }

    private func stopTimer() {
        timer?.cancel()
        timer = nil
    }

    private func send() async -> Bool {
        while let sent {
            let text = sending
            // The one that just failed isn't tried twice for one press.
            if await !sent.value, pending?.value == text { return false }
            // Typed since, so its own timer sends it.
            if timer != nil { return true }
        }
        guard let edit = pending else { return true }
        guard edit.value != saved else {
            pending = nil
            return true
        }
        let attempt = Task {
            let isSaved = await edit.save(edit.value, saved)
            if isSaved {
                saved = edit.value
                if pending?.value == edit.value { pending = nil }
            }
            sent = nil
            return isSaved
        }
        sending = edit.value
        sent = attempt
        return await attempt.value
    }
}

/// The fields of one form that save by themselves, so that closing it can wait for all of them.
@MainActor
final class FormSaves {
    private var fields: [(name: String, finish: @MainActor () async -> Bool, forget: @MainActor () -> Void)] = []

    /// `finish` saves what the field still holds, and answers false when it can't.
    func join(
        _ name: String, finish: @escaping @MainActor () async -> Bool, forget: @escaping @MainActor () -> Void
    ) {
        fields.removeAll { $0.name == name }
        fields.append((name, finish, forget))
    }

    func join(_ name: String, _ autosave: DebouncedTextSave) {
        join(name, finish: autosave.finish, forget: autosave.forget)
    }

    /// Saves every field. The name of the first one that couldn't be is the answer.
    func finish() async -> String? {
        var unsaved: String?
        for field in fields {
            if await !field.finish(), unsaved == nil { unsaved = field.name }
        }
        return unsaved
    }

    func forget() {
        for field in fields { field.forget() }
        fields = []
    }

    /// For when the form is gone: `onLost` runs when something typed in it couldn't be saved.
    func leave(_ onLost: @escaping @MainActor () -> Void) {
        Task { if await finish() != nil { onLost() } }
    }
}

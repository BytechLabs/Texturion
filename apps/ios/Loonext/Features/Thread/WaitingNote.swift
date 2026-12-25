import SwiftUI

/// The newest words of a note this phone has kept, and what it is waiting for (D224).
struct WaitingNote: Equatable, Sendable {
    let localId: String
    /// Empty once the words are saved and only files are left.
    let body: String
    let fileCount: Int
    /// It was tried and nobody answered, so it goes by itself when there is a signal.
    let hasNoSignal: Bool
    let refusal: String?

    init(_ row: QueuedSend) {
        localId = row.localId
        body = row.savedNoteId == nil ? row.body : ""
        fileCount = row.media.count
        hasNoSignal = row.lastError != nil
        refusal = row.blocked ? row.lastError : nil
    }
}

extension QueuedSend {
    /// The note is saved, and its files are on their way to it.
    var isAddingFiles: Bool { savedNoteId != nil && lastError == nil }
}

struct WaitingNoteText: View {
    let note: WaitingNote
    let onRetry: @MainActor () -> Void
    let onDelete: @MainActor () -> Void

    @State private var isDeleting = false
    @Environment(\.appLocale) private var appLocale

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            if !note.body.isBlank {
                Text(note.body)
                    .font(.golos(14))
                    .foregroundStyle(BrandColor.ink)
            }
            if note.fileCount > 0 {
                Text(fileCount)
                    .font(.golos(13))
                    .foregroundStyle(BrandColor.ink)
            }
            Text(status)
                .font(.golos(13))
                .foregroundStyle(note.refusal == nil ? BrandColor.muted600 : BrandColor.destructive)
            if note.refusal != nil || note.hasNoSignal {
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 8) { buttons }
                    VStack(alignment: .leading, spacing: 8) { buttons }
                }
                .controlSize(.small)
                .padding(.top, 2)
            }
        }
        .confirmDialog(
            text("thread.deleteNoteTitle"),
            isPresented: $isDeleting,
            message: text("thread.deleteNoteBody"),
            confirmLabel: text("common.delete"),
            cancelLabel: text("thread.keepIt"),
            onConfirm: onDelete
        )
    }

    @ViewBuilder
    private var buttons: some View {
        Button(text("common.retry"), action: onRetry)
            .buttonStyle(.secondary)
        Button(text("common.delete")) { isDeleting = true }
            .buttonStyle(.secondary)
    }

    private func text(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    private var fileCount: String {
        note.fileCount == 1
            ? text("thread.oneAttachment")
            : AppStrings.translate(appLocale, "thread.manyAttachments", ["count": String(note.fileCount)])
    }

    private var status: String {
        note.refusal ?? text(note.hasNoSignal ? "thread.noteWaiting" : "common.saving")
    }
}

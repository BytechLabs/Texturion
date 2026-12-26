import SwiftUI

/// The newest words of a note this phone has kept, and what it is waiting for (D226).
struct WaitingNote: Equatable, Sendable {
    let localId: String
    /// Empty once the words are saved and only files are left.
    let body: String
    let fileCount: Int
    /// It was tried and nobody answered, so it goes by itself when there is a signal.
    let hasNoSignal: Bool
    let refusal: String?

    /// Asking again can help the words. A file that was turned down is turned down again.
    var canTryAgain: Bool { !body.isBlank }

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

/// One that only waits needs nobody, so it says so and offers nothing. One that was refused asks.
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
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                if let sign {
                    Image(systemName: sign)
                        .font(.scaled(IconSize.small))
                        .accessibilityHidden(true)
                }
                Text(status)
                    .font(.golos(13))
            }
            .foregroundStyle(note.refusal == nil ? BrandColor.muted600 : BrandColor.destructive)
            if note.refusal != nil {
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 8) { buttons }
                    VStack(alignment: .leading, spacing: 8) { buttons }
                }
                .controlSize(.small)
                .padding(.top, 2)
            }
        }
        .confirmDialog(
            text(note.canTryAgain ? "thread.deleteNoteTitle" : "thread.deleteFileTitle"),
            isPresented: $isDeleting,
            message: text("thread.deleteNoteBody"),
            confirmLabel: text("common.delete"),
            cancelLabel: text("thread.keepIt"),
            onConfirm: onDelete
        )
    }

    @ViewBuilder
    private var buttons: some View {
        if note.canTryAgain {
            Button(text("common.retry"), action: onRetry)
                .buttonStyle(.secondary)
        }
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

    private var sign: String? {
        if note.refusal != nil { return "exclamationmark.circle" }
        return note.hasNoSignal ? "wifi.slash" : nil
    }

    private var status: String {
        note.refusal ?? text(note.hasNoSignal ? "thread.noteWaiting" : "common.saving")
    }
}

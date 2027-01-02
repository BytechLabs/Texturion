import SwiftUI

extension Outbox {
    /// D351: first texts or new tasks this phone has kept, oldest first.
    func waitingStarts(_ kind: QueuedKind, companyId: String, userId: String) -> [QueuedSend] {
        all()
            .filter { $0.what == kind && $0.companyId == companyId && $0.ownerUserId == userId }
            // One that was never tried is still on its way from the form.
            .filter { $0.blocked || $0.attempts > 0 }
            .sorted { $0.createdAt < $1.createdAt }
    }
}

/// D351: they stand over the list they will be in, and look like its rows. It goes by itself, so it
/// offers nothing until it is pressed. One that was refused says why and offers the next step.
struct WaitingStarts: View {
    let outbox: OutboxCoordinator
    let rows: [QueuedSend]
    let kind: QueuedKind

    @Environment(\.appLocale) private var appLocale

    private var refused: [QueuedSend] { rows.filter(\.blocked) }
    private var kept: [QueuedSend] { rows.filter { !$0.blocked } }

    var body: some View {
        group(kind == .task ? "thread.taskNotAdded" : "thread.outboxNotSent", refused)
        group("thread.noteWaiting", kept)
    }

    @ViewBuilder
    private func group(_ heading: String, _ rows: [QueuedSend]) -> some View {
        let title = AppStrings.translate(appLocale, heading)
        if rows.isEmpty {
            EmptyView()
        } else if kind == .task {
            TaskListHeading(title: title) { EmptyView() }
            list(rows)
        } else {
            Section {
                list(rows)
                    .listRowBackground(BrandColor.paper)
                    .listRowSeparatorTint(BrandColor.inset)
            } header: {
                SectionHeader(label: title)
            }
        }
    }

    private func list(_ rows: [QueuedSend]) -> some View {
        ForEach(rows) { row in
            WaitingStart(row: row, onRetry: { outbox.retry(row.localId) }, onDelete: { outbox.store.remove(row.localId) })
        }
    }
}

private struct WaitingStart: View {
    let row: QueuedSend
    let onRetry: @MainActor () -> Void
    let onDelete: @MainActor () -> Void

    @State private var isDeleting = false
    @Environment(\.appLocale) private var appLocale
    @Environment(\.dynamicTypeSize) private var textSize

    private var isText: Bool { row.what == .firstText }
    private var isLargeText: Bool { textSize.isAccessibilitySize }

    var body: some View {
        layout {
            sign
            VStack(alignment: .leading, spacing: 8) {
                Menu {
                    Button(text("common.delete"), systemImage: "trash", role: .destructive) { isDeleting = true }
                } label: {
                    words
                }
                .buttonStyle(.plain)
                if row.blocked {
                    Button(text(nextStep), action: onRetry)
                        .buttonStyle(.secondary)
                        .controlSize(.small)
                }
            }
        }
        .padding(.vertical, isText ? 0 : 12)
        .padding(.leading, isText ? 0 : taskTitleInset - 44)
        .padding(.trailing, isText ? 0 : 18)
        .confirmDialog(
            text(isText ? "thread.deleteTextTitle" : "thread.deleteKeptTaskTitle"),
            isPresented: $isDeleting,
            message: text(isText ? "thread.deleteKeptTextBody" : "thread.deleteKeptTaskBody"),
            confirmLabel: text("common.delete"),
            cancelLabel: text("thread.keepIt"),
            onConfirm: onDelete
        )
    }

    /// The inbox puts the face over the words at the largest sizes. A task keeps its ring beside them.
    private var layout: AnyLayout {
        if isText, isLargeText { return AnyLayout(VStackLayout(alignment: .leading, spacing: 8)) }
        return AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: isText ? 12 : 0))
    }

    /// Where the list has a face or a ring, in line with the first words.
    private var sign: some View {
        Image(systemName: row.blocked ? "exclamationmark.circle" : "wifi.slash")
            .font(.scaled(IconSize.standard))
            .foregroundStyle(row.blocked ? BrandColor.destructive : BrandColor.muted600)
            .frame(width: isText ? 40 : 44)
            .accessibilityHidden(true)
    }

    private var words: some View {
        VStack(alignment: .leading, spacing: isText ? 2 : 3) {
            Text(row.title ?? "")
                .font(.golos(isText ? 14 : 15, weight: .medium))
                .foregroundStyle(BrandColor.ink)
                .lineLimit(isLargeText ? nil : isText ? 1 : 2)
            if isText {
                Text(preview)
                    .font(.golos(12))
                    .foregroundStyle(BrandColor.muted600)
                    .lineLimit(2)
            }
            if row.blocked {
                Text(row.lastError ?? "")
                    .font(.golos(isText ? 12 : 13))
                    .foregroundStyle(BrandColor.destructive)
            }
        }
        .multilineTextAlignment(.leading)
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
    }

    /// The list under it says the same about a first text with a time.
    private var preview: String {
        guard let goesAt = row.goesAt, !row.blocked else { return row.body }
        return AppStrings.translate(appLocale, "inbox.rowScheduledFor", ["when": sendAtLabel(goesAt, locale: appLocale)])
    }

    private var nextStep: String {
        if let goesAt = row.goesAt, goesAt < Date() { return "thread.sendNow" }
        return row.asksAboutNight == true ? "thread.sendAnyway" : "common.retry"
    }

    private func text(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }
}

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
/// offers nothing. One that was refused says why. Pressing it opens the whole of it, and what can be done
/// is there: no thumb beside a row sends a text at night.
struct WaitingStarts: View {
    let outbox: OutboxCoordinator
    let rows: [QueuedSend]
    let kind: QueuedKind

    /// What a group shows before somebody asks for the rest, so the work under it stays in sight.
    private static let preview = 3

    @State private var opened: Set<String> = []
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
            list(rows, in: heading)
        } else {
            Section {
                list(rows, in: heading)
                    .listRowBackground(BrandColor.paper)
                    .listRowSeparatorTint(BrandColor.inset)
            } header: {
                SectionHeader(label: title)
            }
        }
    }

    @ViewBuilder
    private func list(_ rows: [QueuedSend], in heading: String) -> some View {
        let shown = opened.contains(heading) ? rows : Array(rows.prefix(Self.preview))
        ForEach(shown) { row in
            WaitingStart(row: row, outbox: outbox)
                .lastRowLine(hidden: row.id == rows.last?.id)
        }
        if shown.count < rows.count {
            let more = ["count": String(rows.count - shown.count)]
            Button(AppStrings.translate(appLocale, "contactsTasks.showCount", more)) { opened.insert(heading) }
                .buttonStyle(.secondary)
                .controlSize(.small)
                .padding(.horizontal, kind == .task ? 18 : 0)
                .lastRowLine(hidden: true)
        }
    }
}

private struct WaitingStart: View {
    let row: QueuedSend
    let outbox: OutboxCoordinator

    @State private var isOpen = false
    /// What was pressed comes once the sheet is gone.
    @State private var next: (@MainActor () -> Void)?
    @State private var isEditing = false
    @State private var isDeleting = false
    @Environment(\.appLocale) private var appLocale
    @Environment(\.dynamicTypeSize) private var textSize

    private var isText: Bool { row.what == .firstText }
    private var isLargeText: Bool { textSize.isAccessibilitySize }

    var body: some View {
        Button { isOpen = true } label: {
            layout {
                sign
                words
            }
            .padding(.vertical, isText ? 0 : 12)
            .padding(.leading, isText ? 0 : taskTitleInset - 44)
            .padding(.trailing, isText ? 0 : 18)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .sheet(isPresented: $isOpen, onDismiss: { next?() }) { whole }
        .sheet(isPresented: $isEditing) { editor }
        .confirmDialog(
            text(isText ? "thread.deleteTextTitle" : "thread.deleteKeptTaskTitle"),
            isPresented: $isDeleting,
            message: text(isText ? "thread.deleteKeptTextBody" : "thread.deleteKeptTaskBody"),
            confirmLabel: text("common.delete"),
            cancelLabel: text("thread.keepIt"),
            onConfirm: { outbox.store.remove(row.localId) }
        )
    }

    /// The inbox puts the face over the words at the largest sizes. A task keeps its ring beside them.
    private var layout: AnyLayout {
        if isText, isLargeText { return AnyLayout(VStackLayout(alignment: .leading, spacing: 8)) }
        return AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: isText ? 12 : 0))
    }

    /// Where the list has a face or a ring, in line with the first words.
    private var sign: some View {
        Image(systemName: symbol)
            .font(.scaled(IconSize.standard))
            .foregroundStyle(row.blocked ? BrandColor.destructive : BrandColor.muted600)
            .frame(width: isText ? 40 : 44)
            .accessibilityHidden(true)
    }

    private var symbol: String {
        if row.blocked { return "exclamationmark.circle" }
        // Once there is a signal it still waits for its time, as the inbox shows it then.
        return row.goesAt == nil ? "wifi.slash" : "clock"
    }

    private var words: some View {
        VStack(alignment: .leading, spacing: isText ? 2 : 3) {
            Text(row.title ?? "")
                .font(.golos(isText ? 14 : 15, weight: .medium))
                .foregroundStyle(BrandColor.ink)
                .lineLimit(isLargeText ? nil : isText ? 1 : 2)
            if isText {
                Text(row.body)
                    .font(.golos(12))
                    .foregroundStyle(BrandColor.muted600)
                    .lineLimit(2)
            }
            state.font(.golos(isText ? 12 : 13))
        }
        .multilineTextAlignment(.leading)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    /// Why it didn't go, or the time it was asked to go at.
    @ViewBuilder
    private var state: some View {
        if row.blocked {
            Text(row.lastError ?? "").foregroundStyle(BrandColor.destructive)
        } else if let goesAt = row.goesAt {
            let when = ["when": sendAtLabel(goesAt, locale: appLocale)]
            Text(AppStrings.translate(appLocale, "inbox.rowScheduledFor", when)).foregroundStyle(BrandColor.muted600)
        }
    }

    private var whole: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    if !isText { Text(row.title ?? "").font(.golos(16)) }
                    if !row.body.isEmpty {
                        Text(row.body).font(.golos(16)).textSelection(.enabled)
                    }
                    if !row.media.isEmpty { Text(attachments).font(.golos(14)) }
                    state.font(.golos(14))
                    if row.blocked {
                        Button(text(nextStep)) {
                            isOpen = false
                            outbox.retry(row.localId)
                        }
                        .buttonStyle(.secondary)
                    }
                    Button(text(editKey)) { close { isEditing = true } }
                        .buttonStyle(.secondary)
                    Button(text("common.delete")) { close { isDeleting = true } }
                        .buttonStyle(.secondary(BrandColor.destructive))
                }
                .foregroundStyle(BrandColor.ink)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(18)
            }
            .background(BrandColor.canvas.ignoresSafeArea())
            .navigationTitle(isText ? row.title ?? "" : text("thread.newTask"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                SheetDismissAction(placement: .confirmationAction) {
                    Button(text("common.close")) { isOpen = false }
                }
            }
        }
        .presentationDetents([.medium, .large])
        .onAppear { next = nil }
    }

    private func close(then: @escaping @MainActor () -> Void) {
        next = then
        isOpen = false
    }

    private var editKey: String { isText ? "thread.scheduledEditText" : "contactsTasks.edit" }

    private var editor: some View {
        EditWordsSheet(
            titleKey: editKey, was: isText ? row.body : row.title ?? "", mayBeEmpty: !row.media.isEmpty,
            maxLength: isText ? 4_096 : taskTitleMax, onSave: { outbox.changeWords(row.localId, to: $0) }
        )
        .onAppear { outbox.hold(row.localId) }
        .onDisappear { outbox.letGo(row.localId) }
    }

    private var attachments: String {
        row.media.count == 1
            ? text("thread.oneAttachment")
            : AppStrings.translate(appLocale, "thread.manyAttachments", ["count": String(row.media.count)])
    }

    private var nextStep: String {
        if let goesAt = row.goesAt, goesAt < Date() { return "thread.sendNow" }
        return row.asksAboutNight == true ? "thread.sendAnyway" : "common.retry"
    }

    private func text(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }
}

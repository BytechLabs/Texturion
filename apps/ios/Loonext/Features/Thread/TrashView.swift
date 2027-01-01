import SwiftUI

/// What pressing a row opened. One at a time: Delete forever takes the sheet's place.
private struct TrashPanel: Identifiable {
    enum Step: String { case details, purge }

    let step: Step
    let row: TrashRow

    var id: String { "\(step.rawValue):\(row.rowKey)" }
}

/// #735: the Trash, native. Deleted things wait here for 30 days, a line each.
/// Pressing a line opens what it was, with Restore as the one main action. Delete
/// forever has no way back, so it asks first through the shared destructive
/// confirmation and names what will be erased.
///
/// Reached from the account sheet's Trash row, the thread's "View Trash" and the
/// delete toast, all through `AppRouter.openTrash`; the shell presents it as a sheet.
/// Host-agnostic: it carries its own header, like `NotificationsView`.
/// Web twin: `components/settings/trash-list.tsx`.
@MainActor
struct TrashView: View {
    let graph: AppGraph
    let companyId: String
    let meUserId: String

    @State private var model: TrashModel
    @State private var panel: TrashPanel?
    @State private var refusal: String?
    @State private var refreshKey = 0
    @State private var notice: ThreadNotice?
    @State private var noticeSeq: Int64 = 0
    @State private var noticeDismissTask: Task<Void, Never>?

    @Environment(\.appLocale) private var appLocale

    init(graph: AppGraph, companyId: String, meUserId: String) {
        self.graph = graph
        self.companyId = companyId
        self.meUserId = meUserId
        _model = State(initialValue: TrashModel(api: graph.api, companyId: companyId))
    }

    private func t(_ key: String) -> String { AppStrings.translate(appLocale, key) }

    var body: some View {
        VStack(spacing: 0) {
            TrashHeader()
            content
        }
        .background(BrandColor.canvas.ignoresSafeArea())
        .overlay(alignment: .bottom) { noticeToast }
        .sheet(item: $panel, onDismiss: { if panel == nil { refusal = nil } }) { opened in
            sheet(opened)
        }
        .task(id: "\(companyId)#\(refreshKey)") { await model.refresh() }
    }

    @ViewBuilder
    private var content: some View {
        switch model.state {
        case .loading:
            ListSkeleton(rows: 5, lines: 2)
        case .failed(let message):
            LoadError(message: message) {
                model.prepareRetry()
                refreshKey += 1
            }
        case .ready:
            if model.rows.isEmpty {
                EmptyState(
                    title: t("trash.emptyTitle"),
                    systemImage: "trash",
                    fill: true
                )
            } else {
                TrashRowsList(
                    rows: model.rows,
                    hasMore: model.nextCursor != nil,
                    loadingMore: model.loadingMore,
                    onOpen: { open(.details, $0) },
                    onLoadMore: { loadMore() }
                )
            }
        }
    }

    @ViewBuilder
    private func sheet(_ opened: TrashPanel) -> some View {
        let row = opened.row
        let busy = model.busy.contains(row.rowKey)
        switch opened.step {
        case .details:
            TrashSheet(
                row: row,
                meUserId: meUserId,
                memberNames: model.memberNames,
                loadPhoto: { try await model.photoUrl(row) },
                busy: busy,
                error: refusal,
                onRestore: { act(on: row) { await model.restore(row, locale: appLocale) } },
                onPurge: { open(.purge, row) }
            )
        case .purge:
            TrashPurgeSheet(
                row: row,
                busy: busy,
                error: refusal,
                onConfirm: { act(on: row) { await model.purge(row, locale: appLocale) } },
                onDismiss: { panel = nil }
            )
        }
    }

    private func open(_ step: TrashPanel.Step, _ row: TrashRow) {
        refusal = nil
        panel = TrashPanel(step: step, row: row)
    }

    /// Closes the sheet with a toast, or leaves it open with the server's reason.
    private func act(on row: TrashRow, _ work: @escaping @MainActor () async -> TrashOutcome?) {
        refusal = nil
        Task {
            guard let outcome = await work() else { return }
            // The sheet may have been closed by the time the answer comes.
            let isOpen = panel?.row.rowKey == row.rowKey
            switch outcome {
            case .done(let text):
                if isOpen { panel = nil }
                show(text)
            case .refused(let text):
                if isOpen { refusal = text } else { show(text) }
            }
        }
    }

    private func loadMore() {
        Task { await model.loadMore() }
    }

    private func show(_ text: String) {
        noticeSeq += 1
        let shown = ThreadNotice(id: noticeSeq, text: text)
        notice = shown
        noticeDismissTask?.cancel()
        let shownSeq = shown.id
        noticeDismissTask = Task {
            try? await Task.sleep(for: .seconds(shown.seconds))
            if !Task.isCancelled, noticeSeq == shownSeq { notice = nil }
        }
    }

    @ViewBuilder
    private var noticeToast: some View {
        if let shown = notice {
            ToastView(notice: shown) { notice = nil }
                .padding(.bottom, 12)
        }
    }
}

/// The title and the one sentence that says how long things wait.
struct TrashHeader: View {
    @Environment(\.appLocale) private var appLocale

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(AppStrings.translate(appLocale, "trash.title"))
                .font(.display(24))
                .kerning(-0.2)
                .foregroundStyle(BrandColor.ink)
                .accessibilityAddTraits(.isHeader)
            Text(AppStrings.translate(appLocale, "trash.description"))
                .font(.golos(13))
                .foregroundStyle(BrandColor.muted700)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 18)
        .padding(.top, 16)
        .padding(.bottom, 12)
    }
}

/// The rows and the Show more button, with no network: the screen draws it from the
/// model and the #238 accessibility audit draws it from fixtures.
struct TrashRowsList: View {
    let rows: [TrashRow]
    let hasMore: Bool
    let loadingMore: Bool
    let onOpen: @MainActor (TrashRow) -> Void
    let onLoadMore: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        ScrollView {
            LazyVStack(spacing: 13) {
                PaperCard {
                    ForEach(Array(rows.enumerated()), id: \.element.rowKey) { index, row in
                        if index > 0 { RowDivider() }
                        TrashRowView(row: row, onOpen: { onOpen(row) })
                            .padding(.horizontal, 16)
                    }
                }
                if hasMore {
                    Button {
                        onLoadMore()
                    } label: {
                        Text(AppStrings.translate(
                            appLocale,
                            loadingMore ? "trash.loadingMore" : "trash.loadMore"
                        ))
                        // A plain button is only as tappable as its drawn text without this.
                    }
                    .buttonStyle(.secondary)
                    .controlSize(.small)
                    .disabled(loadingMore)
                }
            }
            .padding(.horizontal, 18)
            .padding(.bottom, 24)
        }
    }
}

/// The sign of a thing about to go, in the list and in what the row opens.
private struct LastDaySign: View {
    let row: TrashRow

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        StatusPill(
            label: TrashText.daysLeftLabel(purgeAfter: row.purge_after, locale: appLocale),
            tone: .warn,
            systemImage: "exclamationmark.triangle"
        )
    }
}

/// One deleted thing. Only one about to go has a sign; the rest say how many days they have.
struct TrashRowView: View {
    let row: TrashRow
    let onOpen: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        let who = TrashText.whoLabel(row, locale: appLocale)
        let detail = TrashText.detailLabel(row, locale: appLocale)
        let left = TrashText.daysLeftLabel(purgeAfter: row.purge_after, locale: appLocale)
        let isLastDay = TrashText.daysLeft(purgeAfter: row.purge_after) == 0
        return ItemRow(
            title: who,
            copyValue: TrashText.number(in: who, of: row),
            detail: detail.isEmpty ? nil : TimedText(visible: detail, spoken: detail),
            detailLines: 1,
            value: isLastDay ? nil : left,
            onOpen: onOpen
        ) {
            Image(systemName: TrashText.symbol(row))
                .font(.scaled(IconSize.standard))
                .foregroundStyle(BrandColor.muted600)
                .frame(width: 22)
                .accessibilityLabel(TrashText.kindLabel(row, locale: appLocale))
        } sign: {
            if isLastDay { LastDaySign(row: row) }
        }
    }
}

/// The photo itself, small enough that Restore stays in view. It takes no room when it can't be shown.
private struct TrashedPhoto: View {
    let label: String
    let load: @MainActor () async throws -> URL?

    @State private var url: URL?
    @State private var failed = false

    var body: some View {
        if !failed {
            AsyncImage(url: url) { phase in
                switch phase {
                case .success(let image):
                    image.resizable().scaledToFit().accessibilityLabel(label)
                case .failure:
                    Color.clear.onAppear { failed = true }
                default:
                    Color.clear
                }
            }
            .frame(maxWidth: .infinity)
            .frame(height: 160)
            .background(BrandColor.inset)
            .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
            .padding(.bottom, 12)
            .task {
                url = try? await load()
                failed = url == nil && !Task.isCancelled
            }
        }
    }
}

/// The deleted words, looking like what they were: a text, or the crew's own note.
private struct TrashedWords: View {
    let words: String
    let isNote: Bool

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: 16, style: .continuous)
        Text(words)
            .font(.golos(16))
            .foregroundStyle(isNote ? BrandColor.noteInk : BrandColor.ink)
            .padding(.horizontal, 14)
            .padding(.vertical, 10)
            .background(isNote ? BrandColor.note : BrandColor.paper, in: shape)
            .overlay(shape.strokeBorder(BrandColor.avatarTint))
            .padding(.vertical, 2)
    }
}

/// What one deleted thing was, and the way back.
struct TrashSheet: View {
    let row: TrashRow
    let meUserId: String
    let memberNames: [String: String]
    let loadPhoto: @MainActor () async throws -> URL?
    let busy: Bool
    let error: String?
    let onRestore: @MainActor () -> Void
    let onPurge: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale
    @Environment(\.workspaceZone) private var workspaceZone

    private func t(_ key: String) -> String { AppStrings.translate(appLocale, key) }

    var body: some View {
        let kind = TrashText.kindLabel(row, locale: appLocale)
        let who = TrashText.whoLabel(row, locale: appLocale)
        let detail = TrashText.detailLabel(row, locale: appLocale)
        let deleted = timedText(
            locale: appLocale,
            drawTime: { TimestampFormat.label($0, style: .clock, locale: appLocale) }
        ) { time in
            TrashText.deletedLine(
                row, when: time(row.deleted_at), locale: appLocale, meUserId: meUserId, memberNames: memberNames
            )
        }
        SettingSheet(title: kind) {
            if TrashText.isPhoto(row) { TrashedPhoto(label: kind, load: loadPhoto) }
            VStack(alignment: .leading, spacing: 8) {
                if TrashText.daysLeft(purgeAfter: row.purge_after) == 0 { LastDaySign(row: row) }
                // A file with no name, or a voicemail with no length, has only its kind to show.
                if who != kind {
                    CopyablePhoneNumber(number: TrashText.number(in: who, of: row), label: who)
                        .font(.golos(17, weight: .semibold))
                }
                if let words = TrashText.words(row) {
                    TrashedWords(words: words, isNote: row.details?.direction == MessageDirection.note)
                } else if !detail.isEmpty, detail != kind {
                    CopyablePhoneNumber(number: TrashText.number(in: detail, of: row), label: detail)
                }
                ForEach(row.details?.linked_tasks ?? []) { job in
                    Text(TrashText.taskLabel(job, locale: appLocale))
                }
                if let time = TrashText.timeLine(row, clock: TaskClock(in: workspaceZone), locale: appLocale) {
                    Text(time)
                }
                if let later = TrashText.laterLine(row, locale: appLocale) { Text(later) }
                Text(deleted.visible)
                    .spokenAs(deleted)
                    .foregroundStyle(BrandColor.muted600)
                InlineError(error)
            }
            .font(.golos(15))
            .foregroundStyle(BrandColor.ink)
            .fixedSize(horizontal: false, vertical: true)
            Button(t(busy ? "common.working" : "trash.restore")) { onRestore() }
                .buttonStyle(.filled)
                .disabled(busy)
                .padding(.vertical, 16)
            RowDivider()
            ItemRow(title: t("trash.deleteForever"), onOpen: onPurge)
                .disabled(busy)
        }
    }
}

/// The question before something is erased for good.
private struct TrashPurgeSheet: View {
    let row: TrashRow
    let busy: Bool
    let error: String?
    let onConfirm: @MainActor () -> Void
    let onDismiss: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        ConfirmSheet(
            title: AppStrings.translate(appLocale, "trash.deleteForeverTitle"),
            message: TrashText.purgeLabel(row, locale: appLocale),
            confirmLabel: AppStrings.translate(appLocale, "trash.deleteForeverConfirm"),
            destructive: true,
            pending: busy,
            error: error,
            dismissLabel: AppStrings.translate(appLocale, "trash.keep"),
            onConfirm: onConfirm,
            onDismiss: onDismiss
        )
    }
}

// MARK: - #238 accessibility audit

/// The Trash with one row of each kind, for the accessibility audit and its
/// light and dark screenshots. No network, no model.
@MainActor
func trashListFixture() -> some View {
    TrashAuditScreen()
}

@MainActor
private struct TrashAuditScreen: View {
    @State private var opened: TrashPanel?

    private static func isoAfter(days: Double) -> String {
        ISO8601DateFormatter().string(from: Date().addingTimeInterval(days * 86_400))
    }

    private var rows: [TrashRow] {
        [
            TrashRow(
                id: "t1",
                kind: "conversation",
                deleted_at: Self.isoAfter(days: -1),
                deleted_by_user_id: "u-me",
                purge_after: Self.isoAfter(days: 29),
                conversation: TrashDetails(
                    contact_name: "Dana Whitcomb",
                    contact_phone: "+14165550134",
                    message_count: 12
                )
            ),
            TrashRow(
                id: "t2",
                kind: "message",
                deleted_at: Self.isoAfter(days: -3),
                deleted_by_user_id: "u-other",
                purge_after: Self.isoAfter(days: 27),
                message: TrashDetails(
                    contact_phone: "+14155550188",
                    conversation_id: "c2",
                    direction: MessageDirection.outbound,
                    snippet: "Thursday",
                    linked_tasks: [TrashLinkedTask(id: "k1", number: 7, trashed: true, title: "Replace the tap")]
                )
            ),
            TrashRow(
                id: "t5",
                kind: "file",
                deleted_at: Self.isoAfter(days: -5),
                purge_after: Self.isoAfter(days: 25),
                file: TrashDetails(
                    contact_name: "Priya Nair",
                    file_name: "IMG_4021.jpg",
                    content_type: "image/jpeg"
                )
            ),
            TrashRow(
                id: "t6",
                kind: "task",
                deleted_at: Self.isoAfter(days: -6),
                deleted_by_user_id: "u-other",
                purge_after: Self.isoAfter(days: 24),
                task: TrashDetails(
                    contact_name: "Maria Alvarez", title: "Furnace service", later: 2,
                    scheduled_at: Self.isoAfter(days: 2)
                )
            ),
            TrashRow(
                id: "t3",
                kind: "call",
                deleted_at: Self.isoAfter(days: -10),
                purge_after: Self.isoAfter(days: 20),
                call: TrashDetails(
                    contact_name: "Marta Reyes",
                    outcome: CallOutcome.missed,
                    has_voicemail: true
                )
            ),
            TrashRow(
                id: "t4",
                kind: "voicemail",
                deleted_at: Self.isoAfter(days: -29),
                deleted_by_user_id: "u-me",
                purge_after: Self.isoAfter(days: 0.5),
                voicemail: TrashDetails(
                    contact_phone: "+14155550134",
                    voicemail_seconds: 42
                )
            ),
        ]
    }

    var body: some View {
        VStack(spacing: 0) {
            TrashHeader()
            TrashRowsList(
                rows: rows,
                hasMore: true,
                loadingMore: false,
                onOpen: { opened = TrashPanel(step: .details, row: $0) },
                onLoadMore: {}
            )
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(BrandColor.canvas)
        .sheet(item: $opened) { panel in
            switch panel.step {
            case .details:
                TrashSheet(
                    row: panel.row,
                    meUserId: "u-me",
                    memberNames: ["u-other": "Sam Okafor"],
                    loadPhoto: { nil },
                    busy: false,
                    error: nil,
                    onRestore: {},
                    onPurge: { opened = TrashPanel(step: .purge, row: panel.row) }
                )
            case .purge:
                TrashPurgeSheet(row: panel.row, busy: false, error: nil, onConfirm: {}, onDismiss: { opened = nil })
            }
        }
    }
}

import SwiftUI

/// Below this a size tells nobody anything, and the spreadsheets are not counted in it.
private let sizeWorthSaying = 1_000_000

/// Taking a copy of the whole workspace, as one zip file. The row says where it stands, and
/// opens what can be done about it.
@MainActor
struct WorkspaceExportRow: View {
    let scope: SettingsScope

    /// The newest export, or none, once the server has answered.
    @State private var latest: LoadState<DataExport?> = .loading
    @State private var reads = 0
    @State private var isBusy = false
    @State private var isOpen = false
    @State private var problem: String?

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        SettingsRowAnchor(anchor: "export-data") {
            ItemRow(
                title: t("settingsMore.exportDataTitle"),
                detail: standing.map { TimedText(visible: $0, spoken: $0) },
                onOpen: onOpen
            )
        }
        .task(id: "\(scope.companyId)|\(reads)") { await watch() }
        .sheet(isPresented: $isOpen, onDismiss: { problem = nil }) { exportSheet }
    }

    private var row: DataExport? {
        if case .ready(let row) = latest { return row }
        return nil
    }

    private var isMaking: Bool { row.map { UsageExport.isBuilding($0.status) } ?? false }

    /// There is nothing to do about an export while it is being made.
    private var onOpen: (@MainActor () -> Void)? {
        if isMaking { return nil }
        return { isOpen = true }
    }

    /// Nothing for an export that has been deleted since: there is only a new one to make.
    private var standing: String? {
        if case .failed(let problem) = latest { return problem }
        guard let row else { return nil }
        if isMaking { return t("settingsMore.exportDataBuilding") }
        if row.status == DataExportStatus.failed { return t("settingsMore.exportDataFailed") }
        if row.files.isEmpty { return nil }
        return t(
            "settingsMore.exportDataKept",
            [
                "made": TimestampFormat.calendarDate(row.completed_at, locale: appLocale),
                "deleted": TimestampFormat.calendarDate(row.expires_at, locale: appLocale),
            ]
        )
    }

    private var exportSheet: some View {
        let files = row?.files ?? []
        let message = files.isEmpty ? t("settingsMore.exportDataDescription") : nil
        return SettingSheet(
            title: t("settingsMore.exportDataTitle"),
            message: message.map { TimedText(visible: $0, spoken: $0) }
        ) {
            WrappingRows(spacing: 8) {
                // A workspace too big for one zip has a button for each part of it.
                ForEach(Array(files.enumerated()), id: \.element.id) { index, file in
                    let label = downloadLabel(file, number: index + 1, of: files.count)
                    if files.count == 1 {
                        Button(label) { download(index) }.buttonStyle(.filled).disabled(isBusy)
                    } else {
                        Button(label) { download(index) }.buttonStyle(.secondary).disabled(isBusy)
                    }
                }
                if files.isEmpty {
                    Button(t("settingsMore.exportDataAction")) { start() }
                        .buttonStyle(.filled)
                        .disabled(isBusy)
                }
            }
            if !files.isEmpty {
                // Not one more download.
                Divider().padding(.vertical, 12)
                Button(t("settingsMore.exportDataAgain")) { start() }
                    .buttonStyle(.secondary)
                    .disabled(isBusy)
            }
            InlineError(problem)
        }
    }

    private func downloadLabel(_ file: DataExportFile, number: Int, of total: Int) -> String {
        let bytes = file.size_bytes ?? 0
        let size = formatBytes(bytes, locale: appLocale)
        if total > 1 {
            return t(
                "settingsMore.exportDataDownloadPart",
                ["number": String(number), "total": String(total), "size": size]
            )
        }
        return bytes < sizeWorthSaying
            ? t("settingsMore.exportDataDownload")
            : t("settingsMore.exportDataDownloadSize", ["size": size])
    }

    private func readNewest() async throws {
        latest = .ready(
            try await scope.repo.dataExports(scope.companyId, kind: "workspace").data.first
        )
    }

    /// Reads the newest export, and reads it again while it is being made.
    private func watch() async {
        var polls = 0
        while !Task.isCancelled {
            do {
                try await readNewest()
            } catch {
                if !Task.isCancelled { latest = .failed(error.userMessage) }
                return
            }
            guard UsageExport.shouldAskAgain(polls: polls, exports: row.map { [$0] } ?? []) else { return }
            try? await Task.sleep(for: UsageExport.pause(afterPolls: polls))
            polls += 1
        }
    }

    private func start() {
        whileBusy {
            _ = try await scope.repo.requestWorkspaceExport(scope.companyId)
            Haptics.confirm()
            try await readNewest()
            reads += 1
            isOpen = false
        }
    }

    private func download(_ index: Int) {
        guard let row else { return }
        whileBusy {
            let linked = try await scope.repo.exportWithLinks(scope.companyId, id: row.id)
            if linked.files.indices.contains(index) {
                openExternal(linked.files[index].url)
            } else {
                try await readNewest()
            }
        }
    }

    private func whileBusy(_ work: @escaping @MainActor () async throws -> Void) {
        isBusy = true
        problem = nil
        Task {
            do {
                try await work()
            } catch {
                problem = error.userMessage
            }
            isBusy = false
        }
    }

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }
}

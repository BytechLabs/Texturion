import SwiftUI

/// Below this a size tells nobody anything, and the spreadsheets are not counted in it.
private let sizeWorthSaying = 1_000_000

/// Taking a copy of the whole workspace, as one zip file.
@MainActor
struct WorkspaceExportCard: View {
    let scope: SettingsScope

    /// The newest export, or none, once the server has answered.
    @State private var latest: LoadState<DataExport?> = .loading
    @State private var reads = 0
    @State private var isStarting = false

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        if MemberRole.has(scope.role, Capability.contactsBulk) {
            SettingsCard(
                title: t("settingsMore.exportDataTitle"), anchor: "export-data",
                description: t("settingsMore.exportDataDescription")
            ) {
                content
            }
            .task(id: "\(scope.companyId)|\(reads)") { await watch() }
        }
    }

    @ViewBuilder
    private var content: some View {
        if let row, UsageExport.isBuilding(row.status) {
            Text(t("settingsMore.exportDataBuilding"))
                .font(.golos(14))
                .foregroundStyle(BrandColor.ink)
                .frame(minHeight: 44)
        } else if let row, !row.files.isEmpty {
            ready(row)
        } else {
            VStack(alignment: .leading, spacing: 8) {
                if case .failed(let problem) = latest { InlineError(problem) }
                if row?.status == DataExportStatus.failed {
                    InlineError(t("settingsMore.exportDataFailed"))
                }
                Button(t("settingsMore.exportDataAction")) { start() }
                    .buttonStyle(.secondary)
                    .disabled(isStarting || isLoading)
            }
        }
    }

    private var row: DataExport? {
        if case .ready(let row) = latest { return row }
        return nil
    }

    private var isLoading: Bool {
        if case .loading = latest { return true }
        return false
    }

    private func ready(_ row: DataExport) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 4) {
                download(row.files)
                Menu {
                    Button(t("settingsMore.exportDataAgain")) { start() }
                } label: {
                    Image(systemName: "ellipsis")
                        .font(.scaled(IconSize.standard, weight: .semibold))
                        .foregroundStyle(BrandColor.ink)
                        .frame(width: 44, height: 44)
                        .contentShape(Rectangle())
                }
                .disabled(isStarting)
                .accessibilityLabel(t("recordMenu.moreActions"))
            }
            Text(
                t(
                    "settingsMore.exportDataKept",
                    [
                        "made": TimestampFormat.calendarDate(row.completed_at, locale: appLocale),
                        "deleted": TimestampFormat.calendarDate(row.expires_at, locale: appLocale),
                    ]
                )
            )
            .font(.golos(12))
            .foregroundStyle(BrandColor.muted600)
        }
    }

    /// One button. A workspace too big for one zip opens a menu of its parts.
    @ViewBuilder
    private func download(_ files: [DataExportFile]) -> some View {
        if files.count == 1, let file = files.first {
            Button { openExternal(file.url) } label: {
                Label(downloadLabel(file, number: 1, of: 1), systemImage: "arrow.down.circle")
            }
            .buttonStyle(.secondary)
        } else {
            Menu {
                ForEach(Array(files.enumerated()), id: \.element.id) { index, file in
                    Button(downloadLabel(file, number: index + 1, of: files.count)) { openExternal(file.url) }
                }
            } label: {
                Label(t("settingsMore.exportDataDownload"), systemImage: "arrow.down.circle")
            }
            .menuStyle(.button)
            .buttonStyle(.secondary)
        }
    }

    private func downloadLabel(_ file: DataExportFile, number: Int, of total: Int) -> String {
        let bytes = file.size_bytes ?? 0
        let size = formatBytes(bytes)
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
        isStarting = true
        Task {
            do {
                _ = try await scope.repo.requestWorkspaceExport(scope.companyId)
                Haptics.confirm()
                try await readNewest()
                reads += 1
            } catch {
                scope.showMessage(error.userMessage)
            }
            isStarting = false
        }
    }

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }
}

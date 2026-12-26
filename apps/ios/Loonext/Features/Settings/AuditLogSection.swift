import SwiftUI

/// The kinds of change the server can filter by, in the order they are offered.
enum AuditKind: String, CaseIterable {
    case team
    case customers
    case deletions
    case numbers
    case settings
    case billing

    var labelKey: String {
        switch self {
        case .team: "settingsMore.auditKindTeam"
        case .customers: "settingsMore.auditKindCustomers"
        case .deletions: "settingsMore.auditKindDeletions"
        case .numbers: "settingsMore.auditKindNumbers"
        case .settings: "settingsMore.auditKindSettings"
        case .billing: "settingsMore.auditKindBilling"
        }
    }
}

enum AuditPeriod: Hashable {
    case anyTime
    case lastWeek
    /// The month that starts at this moment.
    case month(Date)
}

struct AuditFilters: Equatable {
    /// The log keeps a year, so older months are always empty.
    private static let monthsKept = 12

    var actor: String?
    var kind: AuditKind?
    var period = AuditPeriod.anyTime

    var count: Int {
        [actor != nil, kind != nil, period != .anyTime].count { $0 }
    }

    /// This month and the ones before it that can hold a change, newest first.
    static func months(now: Date = Date(), calendar: Calendar = .current) -> [Date] {
        guard let thisMonth = calendar.dateInterval(of: .month, for: now)?.start else { return [] }
        return (0...monthsKept).compactMap { calendar.date(byAdding: .month, value: -$0, to: thisMonth) }
    }

    /// What to ask the server for. `until` is not included in the window.
    func query(lang: String, now: Date = Date(), calendar: Calendar = .current) -> [String: String?] {
        var since: Date?
        var until: Date?
        switch period {
        case .anyTime:
            break
        case .lastWeek:
            since = calendar.date(byAdding: .day, value: -6, to: calendar.startOfDay(for: now))
        case .month(let start):
            since = start
            until = calendar.date(byAdding: .month, value: 1, to: start)
        }
        let wire = ISO8601DateFormatter()
        return [
            "actor": actor,
            "kind": kind?.rawValue,
            "lang": lang,
            "since": since.map(wire.string(from:)),
            "until": until.map(wire.string(from:)),
        ]
    }
}

/// Who changed what in this workspace. The server writes each line (D190).
@MainActor
struct AuditLogSectionView: View {
    let scope: SettingsScope

    @State private var filters: AuditFilters
    @State private var members: [Member] = []
    @State private var state: LoadState<Page<AuditEntry>> = .loading
    /// Kept while another filter loads, so the buttons do not blink away and back.
    @State private var hasEntries = false
    @State private var isFiltering = false
    @State private var loadingOlder = false
    @State private var exporting = false
    @State private var exported: ExportedCsv?

    @Environment(\.appLocale) private var appLocale

    init(scope: SettingsScope, filters: AuditFilters = AuditFilters()) {
        self.scope = scope
        _filters = State(initialValue: filters)
    }

    private var hasRows: Bool {
        guard case .ready(let page) = state else { return false }
        return !page.data.isEmpty
    }

    var body: some View {
        VStack(spacing: 12) {
            header
            switch state {
            case .loading:
                ListSkeleton(rows: 6, lines: 2, inset: 0)
                    .frame(height: 420)
            case .failed(let problem):
                LoadError(message: problem) { Task { await load() } }
                    .frame(height: 200)
            case .ready(let page) where page.data.isEmpty:
                noChanges
            case .ready(let page):
                list(page)
            }
        }
        .padding(.horizontal, 16)
        .task(id: scope.companyId) {
            // The list still loads without the names, and says so itself when it cannot.
            members = (try? await scope.repo.members(scope.companyId).data) ?? []
        }
        .task(id: filters) { await load() }
        .sheet(item: $exported) { file in
            ShareSheet(item: file.url) { completed in
                if completed { scope.showMessage(t("settingsMore.auditExported")) }
                exported = nil
            }
            .presentationDetents([.medium, .large])
            .ignoresSafeArea()
        }
    }

    /// What the log is, Filter, and Export in the menu. An empty log has neither of the two.
    private var header: some View {
        HStack(spacing: 8) {
            ReadOnlyLine(t("settingsMore.auditIntro"))
                .frame(maxWidth: .infinity, alignment: .leading)
            if hasEntries || filters.count > 0 {
                ListFilterButton(count: filters.count) { isFiltering = true }
                    .sheet(isPresented: $isFiltering) { filterSheet }
            }
            if hasRows {
                Menu {
                    Button(t(exporting ? "contactsTasks.exporting" : "contactsTasks.exportCsv")) { export() }
                        .disabled(exporting)
                } label: {
                    PaperIconButton.icon(systemImage: "ellipsis", foreground: BrandColor.ink)
                        .contentShape(Circle())
                }
                .accessibilityLabel(t("recordMenu.moreActions"))
            }
        }
    }

    private var filterSheet: some View {
        SettingSheet(title: t("inbox.filterAction")) {
            VStack(alignment: .leading, spacing: 12) {
                SelectField(
                    options: whoOptions, selected: filters.actor, label: t("settingsMore.auditPerson"), fillsWidth: true
                ) { filters.actor = $0 }
                SelectField(
                    options: kindOptions, selected: filters.kind, label: t("settingsMore.auditChange"), fillsWidth: true
                ) { filters.kind = $0 }
                SelectField(
                    options: periodOptions, selected: filters.period, label: t("settingsMore.auditWhen"),
                    fillsWidth: true
                ) { filters.period = $0 }
                if filters.count > 0 {
                    Button { filters = AuditFilters() } label: {
                        Text(t("contactsTasks.clearFilters")).frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.secondary)
                }
            }
        }
    }

    private var whoOptions: [SelectOption<String?>] {
        [SelectOption<String?>(nil, title: t("contactsTasks.everyone"))]
            + members.map { SelectOption<String?>($0.user_id, title: $0.display_name) }
    }

    private var kindOptions: [SelectOption<AuditKind?>] {
        [SelectOption<AuditKind?>(nil, title: t("settingsMore.auditAllChanges"))]
            + AuditKind.allCases.map { SelectOption<AuditKind?>($0, title: t($0.labelKey)) }
    }

    private var periodOptions: [SelectOption<AuditPeriod>] {
        [
            SelectOption(.anyTime, title: t("settingsMore.auditAnyTime")),
            SelectOption(.lastWeek, title: t("settingsMore.auditLastWeek")),
        ] + AuditFilters.months().map { month in
            SelectOption(.month(month), title: TimestampFormat.monthAndYear(month, locale: appLocale))
        }
    }

    @ViewBuilder
    private var noChanges: some View {
        if filters.count == 0 {
            EmptyState(
                title: t("settingsMore.auditEmpty"),
                description: t("settingsMore.auditEmptyBody"),
                systemImage: "list.bullet.rectangle"
            )
        } else {
            EmptyState(
                title: t("settingsMore.auditNoMatch"),
                systemImage: "list.bullet.rectangle",
                actionTitle: t("contactsTasks.clearFilters"),
                action: { filters = AuditFilters() }
            )
        }
    }

    private func list(_ page: Page<AuditEntry>) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(page.data.enumerated()), id: \.element.id) { index, entry in
                if index > 0 { Divider() }
                row(entry)
            }
            if page.next_cursor != nil {
                Divider()
                Button(t("settingsMore.auditShowOlder")) { showOlder(page) }
                    .buttonStyle(.secondary)
                    .controlSize(.small)
                    .frame(maxWidth: .infinity, minHeight: 48)
                    .contentShape(Rectangle())
                    .disabled(loadingOlder)
            }
        }
        .padding(.horizontal, 16)
        .background(BrandColor.paper, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
    }

    private func row(_ entry: AuditEntry) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            // Selectable, because a line can name a phone number.
            Text(entry.summary)
                .font(.golos(15))
                .foregroundStyle(BrandColor.ink)
                .textSelection(.enabled)
            Text(TimestampFormat.label(entry.occurred_at, style: .long, locale: appLocale))
                .font(.golos(12))
                .foregroundStyle(BrandColor.muted600)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.vertical, 12)
    }

    private func load() async {
        state = .loading
        do {
            let page = try await scope.repo.auditLog(scope.companyId, query: filters.query(lang: appLocale))
            guard !Task.isCancelled else { return }
            state = .ready(page)
            if !page.data.isEmpty { hasEntries = true }
        } catch {
            guard !Task.isCancelled else { return }
            state = .failed(error.userMessage)
        }
    }

    private func showOlder(_ shown: Page<AuditEntry>) {
        let asked = filters
        loadingOlder = true
        Task {
            defer { loadingOlder = false }
            do {
                let older = try await scope.repo.auditLog(
                    scope.companyId, query: asked.query(lang: appLocale), cursor: shown.next_cursor
                )
                guard asked == filters else { return }
                state = .ready(Page(data: shown.data + older.data, next_cursor: older.next_cursor))
            } catch {
                scope.showMessage(error.userMessage)
            }
        }
    }

    private func export() {
        exporting = true
        Task {
            defer { exporting = false }
            do {
                let csv = try await scope.repo.auditLogCsv(
                    scope.companyId, query: filters.query(lang: appLocale)
                )
                exported = try ExportedCsv(csv, name: "audit-log.csv")
            } catch {
                scope.showMessage(error.userMessage)
            }
        }
    }

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }
}

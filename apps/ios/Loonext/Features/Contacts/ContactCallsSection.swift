import SwiftUI

/// Every call with a customer, newest first, behind one line. A new voicemail plays where it stands.
struct ContactCallsSection: View {
    let graph: AppGraph
    let companyId: String
    let contactId: String
    let isBlocked: Bool
    @Binding var isOpen: Bool
    let onReady: @MainActor () -> Void

    @State private var showsAll = false
    @State private var state: LoadState<[Call]> = .loading
    @State private var nextCursor: String?
    @State private var loadingMore = false
    @State private var refreshKey = 0

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            switch state {
            case .loading:
                // Nothing yet says there is anything to open.
                EmptyView()
            case .failed(let message):
                fold { LoadError(message: message, variant: .inline) { refreshKey += 1 } }
            case .ready(let calls):
                if !calls.isEmpty { fold { list(calls) } }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .task(id: "\(contactId)|\(refreshKey)") { await reload() }
        .task(id: contactId) {
            for await event in await graph.realtime.events() where event.event == "call.updated" {
                refreshKey += 1
            }
        }
        .task(id: contactId) {
            for await _ in await graph.realtime.reconnected() { refreshKey += 1 }
        }
        .resyncOnForeground { refreshKey += 1 }
    }

    private func fold(@ViewBuilder _ list: @escaping () -> some View) -> some View {
        ContactFold(
            title: AppStrings.translate(appLocale, "contactsTasks.callsSection"), isOpen: $isOpen, content: list
        )
    }

    private func list(_ calls: [Call]) -> some View {
        let toReturn = callsToReturn(calls)
        let rows = foldCalls(calls)
        return VStack(alignment: .leading, spacing: 0) {
            ForEach(cappedContactRows(rows, showAll: showsAll)) { row in
                ContactCallRow(
                    call: row.call, service: CallsService(api: graph.api), companyId: companyId,
                    waits: toReturn.contains(row.id),
                    times: row.times,
                    isBlocked: isBlocked
                )
            }
            if !showsAll, rows.count > contactListCap {
                ContactShowAll(count: rows.count) { showsAll = true }
            } else if nextCursor != nil {
                Button(AppStrings.translate(appLocale, "contactsTasks.showMore"), action: loadMore)
                    .buttonStyle(.secondary)
                    .controlSize(.small)
                    .frame(minHeight: 44)
                    .disabled(loadingMore)
            }
        }
    }

    private func fetch(cursor: String?) async throws -> Page<Call> {
        try await graph.api.get(
            "/v1/calls",
            query: ["contact_id": contactId, "cursor": cursor, "limit": "25"],
            companyId: companyId
        )
    }

    private func reload() async {
        do {
            let page = try await fetch(cursor: nil)
            var isFirst = true
            if case .ready = state { isFirst = false }
            nextCursor = page.next_cursor
            state = .ready(page.data)
            if isFirst { onReady() }
        } catch {
            // What is on screen stays when reading it again fails.
            if case .ready = state { return }
            guard !Task.isCancelled else { return }
            state = .failed(error.userMessage)
        }
    }

    private func loadMore() {
        guard let cursor = nextCursor, !loadingMore else { return }
        loadingMore = true
        Task {
            defer { loadingMore = false }
            guard let page = try? await fetch(cursor: cursor) else { return }
            nextCursor = page.next_cursor
            guard case .ready(let existing) = state else { return }
            let seen = Set(existing.map(\.id))
            state = .ready(existing + page.data.filter { !seen.contains($0.id) })
        }
    }
}

/// How a call went and when. Pressing it opens the call's page, where a heard voicemail plays.
private struct ContactCallRow: View {
    let call: Call
    let service: CallsService
    let companyId: String
    /// False when they have a newer call to return, so only that one is red.
    let waits: Bool
    /// How many times in a row they rang, when the row stands for all of them.
    let times: Int
    let isBlocked: Bool

    /// Playing a voicemail makes it heard, and its player must not go while it plays.
    @State private var wasNew = false

    @Environment(\.appLocale) private var appLocale

    private var isMissed: Bool { waits && isActionableMiss(call) && !isBlocked }

    private var isNew: Bool { isNewVoicemail(call) && !isBlocked }

    private var showsPlayer: Bool {
        (isNew || wasNew) && !isBlocked && (call.voicemail_seconds ?? 0) > 0
    }

    private var outcome: String {
        isNew
            ? AppStrings.translate(appLocale, "shell.callHistoryNewVoicemail")
            : callOutcomeLabel(call, locale: appLocale, withReason: !isBlocked, times: times)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Button {
                AppRouter.shared.openCallSessionId = call.call_session_id
            } label: {
                summary
            }
            .buttonStyle(.plain)
            if showsPlayer {
                NewVoicemailWords(call: call, service: service, companyId: companyId)
                    .padding(.leading, 34)
                    .padding(.bottom, 8)
            }
        }
        .onAppear { wasNew = isNew }
        .onChange(of: isNew) { _, new in
            if new { wasNew = true }
        }
    }

    private var summary: some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Image(systemName: callDirectionSymbol(call))
                .font(.scaled(IconSize.standard))
                .foregroundStyle(isMissed ? BrandColor.destructive : BrandColor.muted500)
                .frame(width: 22)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(outcome)
                    .font(.golos(14, weight: isNew ? .semibold : .regular))
                    .foregroundStyle(isMissed ? BrandColor.destructive : BrandColor.ink)
                HStack(spacing: 6) {
                    if isNew { AttentionDot() }
                    Text(TimestampFormat.label(call.started_at, style: .long, locale: appLocale))
                        .accessibilityLabel(TimestampFormat.spoken(call.started_at, locale: appLocale))
                        .font(.golos(12))
                        .foregroundStyle(BrandColor.muted500)
                }
                if !showsPlayer, let words = voicemailWords(call) { VoicemailFirstWords(words: words) }
            }
            Spacer(minLength: 0)
        }
        .multilineTextAlignment(.leading)
        .padding(.vertical, 6)
        .frame(minHeight: 44)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}

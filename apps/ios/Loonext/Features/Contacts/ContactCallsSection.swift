import SwiftUI

/// Every call with a customer, newest first, behind one line. A voicemail plays where it stands.
struct ContactCallsSection: View {
    let graph: AppGraph
    let companyId: String
    let contactId: String
    @Binding var isOpen: Bool
    let onOpenConversation: (@MainActor (String) -> Void)?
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
        return VStack(alignment: .leading, spacing: 0) {
            ForEach(cappedContactRows(calls, showAll: showsAll), id: \.id) { call in
                ContactCallRow(
                    call: call, service: CallsService(api: graph.api), companyId: companyId,
                    onOpen: openAction(for: call),
                    waits: toReturn.contains(call.id)
                )
            }
            if !showsAll, calls.count > contactListCap {
                ContactShowAll(count: calls.count) { showsAll = true }
            } else if nextCursor != nil {
                Button(AppStrings.translate(appLocale, "contactsTasks.showMore"), action: loadMore)
                    .buttonStyle(.secondary)
                    .controlSize(.small)
                    .frame(minHeight: 44)
                    .disabled(loadingMore)
            }
        }
    }

    private func openAction(for call: Call) -> (@MainActor () -> Void)? {
        guard let id = call.conversation_id, let onOpenConversation else { return nil }
        return { onOpenConversation(id) }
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

/// How a call went and when. Pressing it opens the conversation it is in.
private struct ContactCallRow: View {
    let call: Call
    let service: CallsService
    let companyId: String
    let onOpen: (@MainActor () -> Void)?
    /// False when they have a newer call to return, so only that one is red.
    let waits: Bool

    @Environment(\.appLocale) private var appLocale

    private var isMissed: Bool { waits && isActionableMiss(call) }

    private var voicemailSeconds: Int {
        call.outcome == CallOutcome.voicemail ? call.voicemail_seconds ?? 0 : 0
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if let onOpen {
                Button(action: onOpen) { words }.buttonStyle(.plain)
            } else {
                words
            }
            if voicemailSeconds > 0 {
                VoicemailPlayerRow(
                    service: service,
                    companyId: companyId,
                    sessionId: call.call_session_id,
                    seconds: voicemailSeconds,
                    storedTranscript: call.voicemail_transcript.flatMap { $0.isBlank ? nil : $0 }
                )
                .padding(.leading, 34)
                .padding(.bottom, 8)
            }
        }
    }

    private var words: some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Image(systemName: callDirectionSymbol(call))
                .font(.scaled(IconSize.standard))
                .foregroundStyle(isMissed ? BrandColor.destructive : BrandColor.muted500)
                .frame(width: 22)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(callOutcomeLabel(call, locale: appLocale))
                    .font(.golos(14))
                    .foregroundStyle(isMissed ? BrandColor.destructive : BrandColor.ink)
                Text(TimestampFormat.label(call.started_at, style: .long, locale: appLocale))
                    .accessibilityLabel(TimestampFormat.spoken(call.started_at, locale: appLocale))
                    .font(.golos(12))
                    .foregroundStyle(BrandColor.muted500)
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

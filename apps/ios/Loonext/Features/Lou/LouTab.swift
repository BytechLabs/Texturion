import SwiftUI

private let starters = ["shell.louAskOwed", "shell.louAskTomorrow", "shell.louAskQuotes"]
private let sideInset: CGFloat = 18
/// What the floating navigation covers. The keyboard covers the navigation in turn.
private let navigationHeight: CGFloat = 88
/// Shorter than this it is only the bar of an attached keyboard.
private let shortestKeyboard: CGFloat = 120

/// Ask Lou about the workspace's own records. Nothing asked here is kept.
struct LouTab: View {
    let graph: AppGraph
    let companyId: String
    let me: Me

    @State private var loadError: String?
    @State private var retry = 0
    @State private var isKeyboardUp = false

    @Environment(\.appLocale) private var appLocale

    private var talk: LouTalk { LouTalk.of(companyId) }

    private var settings: SettingsRepository {
        SettingsRepository(api: graph.api, sessionStore: graph.sessionStore)
    }

    private var role: String? {
        me.memberships.first { $0.company_id == companyId }?.role
    }

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    var body: some View {
        VStack(spacing: 0) {
            header
            page
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            Color.clear
                .frame(height: isKeyboardUp ? 0 : navigationHeight)
                .allowsHitTesting(false)
        }
        .background(BrandColor.canvas)
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { shown in
            let frame = shown.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect
            isKeyboardUp = (frame?.height ?? 0) > shortestKeyboard
        }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in
            isKeyboardUp = false
        }
        .task(id: "\(companyId)|\(retry)") { await load() }
    }

    private var header: some View {
        HStack(spacing: 12) {
            ScreenTitle(text: t("shell.navLou"))
            Spacer(minLength: 0)
            if !talk.turns.isEmpty {
                Button(t("shell.louAskClear")) { talk.clear() }
                    .buttonStyle(.secondary)
                    .controlSize(.small)
            }
            PaperIconButton(systemImage: "slider.horizontal.3", label: t("shell.louSettings")) {
                AppRouter.shared.openSettingsSection = .ai
            }
        }
        .padding(.horizontal, sideInset)
        .padding(.top, 18)
    }

    @ViewBuilder
    private var page: some View {
        switch talk.isOn {
        case true?:
            if talk.turns.isEmpty {
                suggestions
            } else {
                answers
            }
            AskField(isWaiting: talk.isWaiting) { ask($0) }
        case false?:
            AskingIsOff(canTurnOn: MemberRole.atLeast(role, required: MemberRole.admin)) { try await turnOn() }
        case nil:
            if let loadError {
                LoadError(message: loadError) { retry += 1 }
            }
        }
    }

    /// Low on the page, next to the field and under the thumb.
    private var suggestions: some View {
        ScrollView {
            PaperCard {
                ForEach(starters, id: \.self) { key in
                    if key != starters.first { RowDivider().padding(.horizontal, 16) }
                    ItemRow(title: t(key), onOpen: { ask(t(key)) })
                        .padding(.horizontal, 16)
                }
            }
            .padding(.horizontal, sideInset)
        }
        .defaultScrollAnchor(.bottom)
        .scrollBounceBehavior(.basedOnSize)
    }

    private var answers: some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 28) {
                    ForEach(talk.turns) { turn in
                        LouTurnView(turn: turn, onAskAgain: { askAgain(turn) }, opening: opening)
                            .id(turn.id)
                    }
                }
                .padding(.horizontal, sideInset)
                .padding(.vertical, 12)
            }
            .scrollDismissesKeyboard(.interactively)
            // The question goes to the top, so its answer is read from the first word.
            .onChange(of: talk.turns.last?.id, initial: true) { _, last in
                withAnimation { proxy.scrollTo(last, anchor: .top) }
            }
            .onChange(of: talk.isWaiting) { _, isWaiting in
                guard !isWaiting, let last = talk.turns.last else { return }
                withAnimation { proxy.scrollTo(last.id, anchor: .top) }
                if let said = last.result { announce(said) }
            }
        }
    }

    private func announce(_ result: LouAnswer) {
        AccessibilityNotification.Announcement(result.answer ?? t(askLouFailureKey(result.reason))).post()
    }

    private func ask(_ question: String) {
        let talk = self.talk
        Task { await talk.ask(question, through: graph.api) }
    }

    private func askAgain(_ turn: LouTurn) {
        let talk = self.talk
        Task { await talk.askAgain(turn, through: graph.api) }
    }

    /// What opening a record does, or nil when it has no place of its own.
    private func opening(_ source: LouSource) -> (@MainActor () -> Void)? {
        guard let open = louSourceOpening(source, in: AppRouter.shared) else { return nil }
        let repo = MessagingRepository(api: graph.api)
        let companyId = self.companyId
        return {
            Task {
                await repo.reportAiOutcome(
                    companyId: companyId, feature: AiOutcome.featureAsk, outcome: AiOutcome.used
                )
            }
            open()
        }
    }

    private func load() async {
        guard talk.isOn == nil else { return }
        loadError = nil
        do {
            talk.isOn = try await settings.aiSettings(companyId).ask_lou
        } catch {
            if !Task.isCancelled { loadError = error.userMessage }
        }
    }

    private func turnOn() async throws {
        var changed = try await settings.aiSettings(companyId)
        changed.ask_lou = true
        try await settings.updateAiSettings(companyId, changed)
        talk.isOn = true
    }
}

/// Where a record behind an answer opens.
@MainActor
func louSourceOpening(_ source: LouSource, in router: AppRouter) -> (@MainActor () -> Void)? {
    switch source.kind {
    case "task": return { router.openTaskId = source.id }
    case "contact": return { router.openContactId = source.id }
    case "call": return { router.openCallSessionId = source.id }
    default:
        guard let conversationId = source.conversation_id else { return nil }
        return {
            router.pendingHighlightMessageId = source.message_id
            router.openConversationId = conversationId
        }
    }
}

private struct AskField: View {
    let isWaiting: Bool
    let onAsk: @MainActor (String) -> Void

    @State private var draft = ""
    @FocusState private var isTyping: Bool

    @Environment(\.appLocale) private var appLocale

    private var question: String { draft.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var canSend: Bool { !question.isEmpty && !isWaiting }

    var body: some View {
        let label = AppStrings.translate(appLocale, "shell.louAskSend")
        HStack(alignment: .bottom, spacing: 4) {
            TextField(
                AppStrings.translate(appLocale, "shell.louAskField"),
                text: Binding(get: { draft }, set: { draft = String($0.prefix(askLouQuestionMax)) }),
                axis: .vertical
            )
            .lineLimit(1 ... 6)
            .font(.golos(16))
            .padding(.vertical, 12)
            .focused($isTyping)
            .accessibilityLabel(label)
            Button {
                onAsk(question)
                draft = ""
                // The keyboard would cover the answer.
                isTyping = false
            } label: {
                Image(systemName: "arrow.up")
                    .font(.scaled(IconSize.standard, weight: .semibold))
                    .foregroundStyle(canSend ? BrandColor.onLime : BrandColor.muted500)
                    .frame(width: 34, height: 34)
                    .background(Circle().fill(canSend ? BrandColor.lime : BrandColor.insetDeep))
                    .frame(width: 44, height: 44)
                    .contentShape(Circle())
            }
            .buttonStyle(.plain)
            .disabled(!canSend)
            .accessibilityLabel(label)
        }
        .padding(.leading, 16)
        .padding(.trailing, 2)
        .background(
            RoundedRectangle(cornerRadius: 24, style: .continuous)
                .fill(BrandColor.paper)
                .strokeBorder(BrandColor.insetDeep, lineWidth: 1)
        )
        .padding(.horizontal, sideInset)
        .padding(.vertical, 12)
    }
}

private struct AskingIsOff: View {
    let canTurnOn: Bool
    let turnOn: @MainActor () async throws -> Void

    @State private var isSaving = false
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    var body: some View {
        VStack(spacing: 0) {
            EmptyState(
                title: t("shell.louAskOff"),
                description: canTurnOn ? nil : t("shell.louAskOffHow"),
                actionTitle: canTurnOn ? t("shell.louAskTurnOn") : nil,
                action: canTurnOn ? { save() } : nil
            )
            .disabled(isSaving)
            InlineError(error)
        }
    }

    private func save() {
        isSaving = true
        error = nil
        Task {
            do {
                try await turnOn()
            } catch {
                self.error = error.userMessage
            }
            isSaving = false
        }
    }
}

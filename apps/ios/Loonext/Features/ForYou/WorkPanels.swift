import SwiftUI

/// Tasks nobody has yet. There is no tick: the thing to do with one is give it to somebody.
struct UnassignedTasksPanel: View {
    let tasks: [ForYouTriageTask]
    let total: Int
    let onOpenTask: @MainActor (String) -> Void
    let onSeeAll: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    private var alert: String? {
        let late = tasks.filter(\.overdue).count
        return late > 0 ? AppStrings.translate(appLocale, "inbox.forYouLate", ["count": String(late)]) : nil
    }

    var body: some View {
        PanelSection(
            AppStrings.translate(appLocale, "inbox.forYouSectionUnassigned"),
            figure: String(total),
            alert: alert
        ) {
            ForEach(Array(tasks.enumerated()), id: \.element.task_id) { index, task in
                if index > 0 { RowDivider() }
                TaskQueueRow(task: task) { onOpenTask(task.task_id) }
            }
            if total > tasks.count {
                SeeAllRow(label: AppStrings.translate(appLocale, "quotes.showAll", ["count": String(total)]), onPress: onSeeAll)
            }
        }
    }
}

/// The member's own tasks that can wait: another day, or no day yet.
struct OtherTasksPanel: View {
    let tasks: [ForYouTask]
    let total: Int
    let onOpenTask: @MainActor (String) -> Void
    let onDone: (@MainActor (ForYouTask) -> Void)?
    let onSeeAll: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        PanelSection(AppStrings.translate(appLocale, "inbox.forYouSectionTasks"), figure: String(total)) {
            ForEach(Array(tasks.enumerated()), id: \.element.task_id) { index, task in
                if index > 0 { RowDivider() }
                TaskQueueRow(task: task, onDone: finishing(task, onDone), onOpen: { onOpenTask(task.task_id) })
            }
            if total > tasks.count {
                SeeAllRow(label: AppStrings.translate(appLocale, "quotes.showAll", ["count": String(total)]), onPress: onSeeAll)
            }
        }
    }
}

private let recentCallsShown = 5
/// More than show, for the ones `callsToShow` leaves out.
let recentCallsLoaded = 15

extension ForYouContent {
    /// What the calls panel shows: a call the list of needs already names isn't said again here.
    var callsToShow: [Call] {
        var named: [String: String] = [:]
        for row in forYou.waiting_on_you { named[row.conversation_id] = row.missed_call?.at }
        for row in forYou.triage?.conversations ?? [] { named[row.conversation_id] = row.missed_call?.at }
        let rest = recentCalls.filter { call in
            guard let id = call.conversation_id, let at = named[id] else { return true }
            return !isActionableMiss(call) && at != call.started_at
        }
        return Array(rest.prefix(recentCallsShown))
    }
}

/// The last few calls, and the way in to the rest.
struct RecentCallsPanel: View {
    let calls: [Call]
    let onOpenConversation: @MainActor (String) -> Void
    let onOpenCalls: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        PanelSection(AppStrings.translate(appLocale, "inbox.forYouRecentCalls")) {
            ForEach(Array(calls.enumerated()), id: \.element.id) { index, call in
                if index > 0 { RowDivider() }
                row(call)
            }
            SeeAllRow(label: AppStrings.translate(appLocale, "inbox.forYouViewAllCalls"), onPress: onOpenCalls)
        }
    }

    private func row(_ call: Call) -> some View {
        let outcome = callOutcomeLabel(call, locale: appLocale)
        let names = [call.contact_name, call.caller_name].compactMap { $0 }
        let waits = isActionableMiss(call)
        return PersonRow(
            name: names.first(where: { !$0.isBlank }),
            phone: call.caller_e164,
            detail: plainText(outcome),
            detailColor: waits ? BrandColor.destructive : BrandColor.muted600,
            at: call.started_at,
            sign: sign(call, waits: waits),
            onOpen: { open(call) }
        )
    }

    /// The face, unless nobody got to talk: then it has to show at a glance.
    private func sign(_ call: Call, waits: Bool) -> RowSign? {
        if waits { return RowSign(symbol: "phone.down", color: BrandColor.destructive) }
        if call.outcome == CallOutcome.voicemail { return RowSign(symbol: "recordingtape") }
        if call.outcome == CallOutcome.missed, call.direction == "outbound" {
            return RowSign(symbol: "phone.arrow.up.right")
        }
        return nil
    }

    private func open(_ call: Call) {
        if let id = call.conversation_id { onOpenConversation(id) } else { onOpenCalls() }
    }
}

/// #342: spam marks that do not look like spam. A marked conversation is silent
/// everywhere else, so after a slip a customer keeps texting nobody.
struct SpamReviewPanel: View {
    let items: [SpamReviewItem]
    let onOpenConversation: @MainActor (String) -> Void
    let onAnswer: @MainActor (_ conversationId: String, _ notSpam: Bool) -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        PanelSection(
            AppStrings.translate(appLocale, "inbox.forYouSectionSpamReview"),
            figure: String(items.count)
        ) {
            ForEach(Array(items.enumerated()), id: \.element.conversation_id) { index, item in
                if index > 0 { RowDivider() }
                MenuRow(
                    title: menuRowName(item.contact?.name, item.contact?.phone_e164)
                        ?? AppStrings.translate(appLocale, "inbox.forYouUnknownCaller"),
                    detail: spamReviewReason(item, locale: appLocale),
                    actions: answers(item),
                    onOpen: { onOpenConversation(item.conversation_id) }
                )
            }
        }
    }

    private func answers(_ item: SpamReviewItem) -> [LineAction] {
        [
            LineAction(id: "not_spam", label: AppStrings.translate(appLocale, "inbox.forYouNotSpam")) {
                onAnswer(item.conversation_id, true)
            },
            LineAction(id: "spam", label: AppStrings.translate(appLocale, "inbox.forYouStillSpam")) {
                onAnswer(item.conversation_id, false)
            },
        ]
    }
}

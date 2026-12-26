import SwiftUI

/// The derived notifications feed (D24). Pressing a row marks what it stands for read and
/// opens it. The unread count stays live via the company realtime channel plus a 60s poll.
///
/// Host-agnostic: carries its own header row (mirrors the Android
/// NotificationsScreen), so it drops into a sheet or a pushed screen as-is.
@MainActor
struct NotificationsView: View {
    let graph: AppGraph
    let companyId: String
    /// #358: whose read state this screen cares about. The read.* events ride
    /// the company topic, so a colleague's reading must be ignored.
    let meUserId: String
    let onOpenConversation: @MainActor (_ conversationId: String, _ messageId: String?) -> Void
    let onOpenTask: @MainActor (_ taskId: String) -> Void
    let onOpenWebhooks: @MainActor () -> Void

    @State private var model: NotificationsFeedModel
    @State private var refreshKey = 0

    @Environment(\.appLocale) private var appLocale

    init(
        graph: AppGraph,
        companyId: String,
        meUserId: String,
        onOpenConversation: @escaping @MainActor (_ conversationId: String, _ messageId: String?) -> Void,
        onOpenTask: @escaping @MainActor (_ taskId: String) -> Void,
        onOpenWebhooks: @escaping @MainActor () -> Void
    ) {
        self.graph = graph
        self.companyId = companyId
        self.meUserId = meUserId
        self.onOpenConversation = onOpenConversation
        self.onOpenTask = onOpenTask
        self.onOpenWebhooks = onOpenWebhooks
        _model = State(initialValue: NotificationsFeedModel(
            api: NotificationsFeedApi(api: graph.api),
            companyId: companyId
        ))
    }

    var body: some View {
        Group {
            switch model.state {
            case .loading:
                ListSkeleton(rows: 6, lines: 1)

            case .failed(let message):
                LoadError(message: message) {
                    model.prepareRetry()
                    refreshKey += 1
                }

            case .ready:
                feed
            }
        }
        .background(BrandColor.canvas.ignoresSafeArea())
        .overlay(alignment: .bottom) { toastNotice }
        .animation(.default, value: model.toastKey)
        .task(id: "\(companyId)#\(refreshKey)") { await model.refresh() }
        // The feed is derived from messages/conversations/tasks/calls — any of
        // those moving can add an item or change the badge.
        .task(id: companyId) {
            for await event in await graph.realtime.events() {
                // #358: `read.` is this person's own read state moving,
                // probably on another device. Filtered to them: the event
                // rides the company topic, so without the check every member
                // would refetch whenever anybody opened a thread.
                let mine = event.event.hasPrefix("read.")
                    && readEventUserId(event.payload) == meUserId
                if mine
                    || event.event.hasPrefix("message.")
                    || event.event.hasPrefix("conversation.")
                    || event.event.hasPrefix("task.")
                    || event.event.hasPrefix("call.")
                {
                    refreshKey += 1
                }
            }
        }
        .task(id: companyId) {
            for await _ in await graph.realtime.reconnected() {
                refreshKey += 1
            }
        }
        // #215 Part A: rebuild the feed on foreground so an item derived from a
        // frame missed while backgrounded appears (and the badge corrects).
        .resyncOnForeground { refreshKey += 1 }
        // 60s badge poll — the backstop when realtime is quiet or degraded.
        .task(id: companyId) {
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(60))
                if Task.isCancelled { return }
                await model.pollUnread()
            }
        }
    }

    private var feed: some View {
        VStack(spacing: 0) {
            HStack(alignment: .firstTextBaseline) {
                Text(AppStrings.translate(appLocale, "inbox.notificationsHeading"))
                    .font(.display(24))
                    .kerning(-0.2)
                    .foregroundStyle(BrandColor.ink)
                Spacer()
                Button(AppStrings.translate(appLocale, "inbox.notifReadAll")) { model.markAllRead() }
                    .buttonStyle(.secondary)
                    .controlSize(.small)
                    // Keeps its space, so nothing moves when the last one is read.
                    .opacity(model.hasUnread ? 1 : 0)
                    .disabled(!model.hasUnread)
                    .accessibilityHidden(!model.hasUnread)
            }
            .padding(.horizontal, 18)
            .padding(.top, 16)
            .padding(.bottom, 12)

            // #343: before the list AND before the caught-up line — "all
            // caught up" is the exact wrong thing to read when alerts have
            // been switched off underneath you.
            NotificationPauseNotice(pause: model.alertPause)

            if model.items.isEmpty {
                EmptyState(
                    title: AppStrings.translate(appLocale, "inbox.notifCaughtUp"),
                    systemImage: "bell",
                    fill: true
                )
            } else {
                let groups = groupNotifications(model.items)
                ScrollView {
                    LazyVStack(spacing: 13) {
                        PaperCard {
                            ForEach(Array(groups.enumerated()), id: \.element.newest.feedKey) { index, group in
                                if index > 0 { RowDivider() }
                                NotificationRow(group: group) { open(group) }
                            }
                        }
                        if model.nextCursor != nil {
                            Button {
                                model.loadOlder()
                            } label: {
                                Text(
                                    AppStrings.translate(
                                        appLocale,
                                        model.loadingMore
                                            ? "inbox.notifLoadingOlder"
                                            : "inbox.notifShowOlder"
                                    )
                                )
                            }
                            .buttonStyle(.secondary)
                            .controlSize(.small)
                            .disabled(model.loadingMore)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 4)
                        }
                    }
                    .padding(.horizontal, 18)
                    .padding(.bottom, 24)
                }
                // Pull to refresh, matching Android. Awaiting the real refresh
                // settles the spinner when the feed lands.
                .refreshable { await model.refresh() }
            }
        }
    }

    private func open(_ group: NotificationGroup) {
        model.markRead(group.unread)
        switch notificationTarget(group.newest) {
        case .task(let taskId):
            onOpenTask(taskId)
        case .webhooks:
            onOpenWebhooks()
        case .thread(let conversationId, let messageId):
            onOpenConversation(conversationId, messageId)
        case nil:
            break
        }
    }

    @ViewBuilder
    private var toastNotice: some View {
        if let toastKey = model.toastKey {
            Text(AppStrings.translate(appLocale, toastKey))
                .font(.golos(14))
                .padding(.horizontal, 16)
                .padding(.vertical, 10)
                .glassEffect()
                .padding(.bottom, 16)
                .transition(.opacity)
        }
    }
}

/// A dot when it is new, what happened, and when.
private struct NotificationRow: View {
    let group: NotificationGroup
    let onTap: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    private var item: NotificationItem { group.newest }
    private var isUnread: Bool { !group.unread.isEmpty }

    var body: some View {
        let what = summaryFor(group, appLocale)
        Button(action: onTap) {
            HStack(spacing: 10) {
                AttentionDot()
                    .opacity(isUnread ? 1 : 0)
                Image(systemName: iconFor(item.type))
                    .font(.scaled(IconSize.standard))
                    .foregroundStyle(BrandColor.muted600)
                    .frame(minWidth: 24)
                Text(what)
                    .font(.golos(13.5, weight: isUnread ? .semibold : .regular))
                    .foregroundStyle(isUnread ? BrandColor.ink : BrandColor.muted600)
                    .lineLimit(2)
                    .multilineTextAlignment(.leading)
                    .phoneNumberCopyOnHold((item.contact?.phone_e164).flatMap { phone in
                        what.contains(formatPhone(phone)) ? phone : nil
                    })
                    .frame(maxWidth: .infinity, alignment: .leading)
                Text(relativeTime(item.created_at))
                    .exactTime(item.created_at)
                    .font(.golos(11))
                    .foregroundStyle(BrandColor.muted500)
                    .fixedSize()
            }
            .padding(.leading, 10)
            .padding(.trailing, 15)
            .padding(.vertical, 10)
            .frame(minHeight: 48)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(notificationTarget(item) == nil)
        // Announce read/unread to VoiceOver — the visual AttentionDot + bold
        // weight that convey it to sighted users aren't otherwise exposed.
        .accessibilityValue(
            isUnread ? AppStrings.translate(appLocale, "inbox.notifStateUnread") : ""
        )
    }
}

/// #228: the locale is a PARAMETER because this is a plain function rather than
/// a view. Its single call site is the row above, which reads it once from the
/// environment. Two keys per type, not one with an optional name spliced in: a
/// language that reorders "de {who}" cannot be served by concatenation.
private func summaryFor(_ group: NotificationGroup, _ locale: String) -> String {
    let row = group.newest
    let who: String? = row.contact.map { $0.name ?? formatPhone($0.phone_e164) }

    func say(_ named: String, _ bare: String) -> String {
        var vars = ["count": groupDigits(group.count, locale: locale)]
        guard let who else { return AppStrings.translate(locale, bare, vars) }
        vars["who"] = who
        return AppStrings.translate(locale, named, vars)
    }

    switch row.type {
    case NotificationType.inboundMessage:
        return group.count > 1
            ? say("inbox.notifNewMessagesManyFrom", "inbox.notifNewMessagesMany")
            : say("inbox.notifNewMessageFrom", "inbox.notifNewMessage")
    case NotificationType.assigned:
        return say("inbox.notifAssignedFrom", "inbox.notifAssigned")
    case NotificationType.taskAssigned:
        return say("inbox.notifTaskAssignedFrom", "inbox.notifTaskAssigned")
    case NotificationType.missedCall:
        return say("inbox.notifMissedCallFrom", "inbox.notifMissedCall")
    case NotificationType.mention:
        return say("inbox.notifMentionFrom", "inbox.notifMention")
    case NotificationType.webhookDisabled:
        return AppStrings.translate(locale, "inbox.notifWebhookDisabled")
    default:
        // A type added server-side after this build shipped — show something
        // honest instead of crashing or hiding it.
        return say("inbox.notifUpdateFrom", "inbox.notifUpdate")
    }
}

private func iconFor(_ type: String) -> String {
    switch type {
    case NotificationType.inboundMessage: "bubble.left"
    case NotificationType.assigned: "person.crop.circle.badge.checkmark"
    case NotificationType.taskAssigned: "checklist"
    case NotificationType.missedCall: "phone.arrow.down.left"
    case NotificationType.mention: "at"
    case NotificationType.webhookDisabled: "powerplug"
    default: "bell"
    }
}

/// #343 — "your notifications are paused", said to the crew rather than only to
/// the owner.
///
/// At the workspace's daily ceiling, alerts stop reaching every member while an
/// email goes to the owner alone. A tech's phone simply goes quiet, and the
/// reasonable inference from that side is that the business had a slow
/// afternoon. Same failure shape as a spam thread absorbing messages (#342) and
/// a queue count that stopped at the page size (#306).
///
/// Renders nothing on almost every day. A notice, not an alarm.
private struct NotificationPauseNotice: View {
    let pause: AlertPause?

    @Environment(\.appLocale) private var appLocale

    private var headline: String {
        guard let pause else { return "" }
        let key: String = {
            if pause.email_paused && pause.push_paused { return "inbox.notifPausedBoth" }
            return pause.email_paused
                ? "inbox.notifPausedEmail"
                : "inbox.notifPausedPush"
        }()
        return AppStrings.translate(appLocale, key)
    }

    /// When only one channel is spent, saying which is the difference between
    /// "we are broken" and "you are still covered".
    private var stillCovered: String {
        guard let pause, pause.email_paused, !pause.push_paused else { return "" }
        return AppStrings.translate(appLocale, "inbox.notifPausedStillPush")
    }

    private var pausedLine: TimedText {
        timedText(locale: appLocale) { time in
            let resumes: String
            if let at = pause?.resets_at {
                resumes = AppStrings.translate(
                    appLocale,
                    "inbox.notifPausedResumes",
                    ["when": time(at)]
                )
            } else {
                resumes = ""
            }
            return AppStrings.translate(
                appLocale,
                "inbox.notifPausedBody",
                [
                    "what": headline,
                    "still": stillCovered,
                    "resumes": resumes,
                ]
            )
        }
    }

    var body: some View {
        if let pause, pause.anyPaused {
            Text(pausedLine.visible)
            .spokenAs(pausedLine)
            .font(.golos(11.5))
            .foregroundStyle(BrandColor.coral)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 14)
            .padding(.vertical, 10)
            .background(BrandColor.cream, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .padding(.horizontal, 18)
            .padding(.bottom, 10)
        }
    }
}

/// #358: the `user_id` on a `read.*` broadcast, or nil when the payload is not
/// the shape we expect. Nil never matches, so an unreadable event is ignored
/// rather than treated as everybody's.
private func readEventUserId(_ payload: JSONValue) -> String? {
    payload["user_id"]?.stringValue
}

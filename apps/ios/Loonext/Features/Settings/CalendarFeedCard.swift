import SwiftUI

/// Your tasks as a calendar that other apps can follow. The API asks for the same
/// permission as reading conversations, so a bookkeeper never sees this card.
@MainActor
struct CalendarFeedCard: View {
    let scope: SettingsScope

    /// The one sheet that is open. The next takes the place of the one before it.
    private enum CalendarSheet: String, Identifiable {
        case link
        case rotate
        case revoke

        var id: String { rawValue }
    }

    @State private var state: LoadState<CalendarFeedStatus> = .loading
    /// The server keeps only a hash, so this is the one time the link can be shown.
    @State private var url: String?
    @State private var sheet: CalendarSheet?
    @State private var working = false
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    var body: some View {
        if MemberRole.canReadConversations(scope.role) {
            card
        }
    }

    private var card: some View {
        SettingsCard(title: t("calendarFeed.sectionTitle"), anchor: "calendar") {
            VStack(alignment: .leading, spacing: 0) {
                switch state {
                case .loading:
                    ItemRow(title: t("calendarFeed.linkTitle"))
                case .failed(let message):
                    LoadError(message: message, variant: .inline) { Task { await load() } }
                case .ready(let status):
                    ItemRow(
                        title: t("calendarFeed.linkTitle"),
                        value: t(isOn(status) ? "account.on" : "account.off"),
                        onOpen: { show(.link) }
                    )
                }
            }
        }
        .task { await load() }
        .sheet(item: $sheet) { current in
            switch current {
            case .link: linkSheet
            case .rotate: confirmation(isRotating: true)
            case .revoke: confirmation(isRotating: false)
            }
        }
    }

    private func isOn(_ status: CalendarFeedStatus) -> Bool {
        url != nil || status.active
    }

    /// The link and what can be done with it.
    @ViewBuilder
    private var linkSheet: some View {
        if let url {
            SettingSheet(title: t("calendarFeed.linkTitle"), message: t("calendarFeed.linkPrivate")) {
                NewCalendarLink(url: url)
                turnOffRow.padding(.top, 8)
            }
        } else if case .ready(let status) = state {
            if status.active {
                SettingSheet(title: t("calendarFeed.linkTitle"), message: lastChecked(status)) {
                    ItemRow(title: t("calendarFeed.rotate"), onOpen: { show(.rotate) })
                    RowDivider()
                    turnOffRow
                }
            } else {
                SettingSheet(title: t("calendarFeed.linkTitle"), message: t("calendarFeed.sectionDescription")) {
                    Button(t("calendarFeed.create")) { Task { await createLink() } }
                        .buttonStyle(.filled)
                        .disabled(working)
                    ErrorLine(error: error)
                }
            }
        }
    }

    private var turnOffRow: some View {
        ItemRow(title: t("calendarFeed.revoke"), onOpen: { show(.revoke) })
    }

    private func lastChecked(_ status: CalendarFeedStatus) -> TimedText {
        timedText(locale: appLocale) { time in
            guard let when = status.last_read_at, !when.isEmpty else {
                return t("calendarFeed.neverRead")
            }
            // A time this app can't read is shown as it came, so the sentence never ends early.
            let stamp = time(when)
            return t("calendarFeed.lastRead", ["when": stamp.isEmpty ? absoluteTime(when) : stamp])
        }
    }

    private func confirmation(isRotating: Bool) -> some View {
        ConfirmSheet(
            title: t(isRotating ? "calendarFeed.rotateTitle" : "calendarFeed.revokeTitle"),
            message: t(isRotating ? "calendarFeed.rotateBody" : "calendarFeed.revokeBody"),
            confirmLabel: t(isRotating ? "calendarFeed.rotate" : "calendarFeed.revoke"),
            destructive: !isRotating,
            pending: working,
            error: error,
            onConfirm: {
                Task {
                    if isRotating {
                        await createLink()
                    } else {
                        await revoke()
                    }
                }
            },
            onDismiss: { sheet = nil }
        )
    }

    private func show(_ next: CalendarSheet) {
        error = nil
        sheet = next
    }

    private func load() async {
        do {
            let status = try await scope.repo.calendarFeed(scope.companyId)
            state = .ready(status)
        } catch is CancellationError {
            return
        } catch {
            state = .failed(error.userMessage(appLocale))
        }
    }

    /// Makes a link, replacing the one before it.
    private func createLink() async {
        working = true
        error = nil
        do {
            let minted = try await scope.repo.createCalendarFeed(scope.companyId)
            url = minted.url
            sheet = .link
        } catch {
            self.error = t("calendarFeed.failed")
        }
        working = false
    }

    private func revoke() async {
        working = true
        error = nil
        do {
            _ = try await scope.repo.revokeCalendarFeed(scope.companyId)
            await load()
            url = nil
            sheet = nil
        } catch {
            self.error = t("calendarFeed.failed")
        }
        working = false
    }
}

// MARK: - The new link

/// Apple Calendar opens on this address and offers to add the calendar.
func appleCalendarAddress(_ link: String) -> String {
    link.replacingOccurrences(of: "https://", with: "webcal://", options: .anchored)
}

enum CalendarLinkAnswer: Equatable {
    case working
    /// It answered, but not with a calendar.
    case broken(status: Int)
    case unreachable
}

/// Asks a new link itself, so a link that doesn't work is noticed here and not in a
/// calendar that stays empty.
func checkCalendarLink(_ link: String, transport: HTTPClient) async -> CalendarLinkAnswer {
    guard let address = URL(string: link) else { return .unreachable }
    let request = URLRequest(url: address, cachePolicy: .reloadIgnoringLocalCacheData)
    do {
        let (body, response) = try await transport.data(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        let isCalendar = String(decoding: body, as: UTF8.self).hasPrefix("BEGIN:VCALENDAR")
        return status == 200 && isCalendar ? .working : .broken(status: status)
    } catch {
        return .unreachable
    }
}

private struct NewCalendarLink: View {
    let url: String

    @State private var copied = false
    @State private var answer = CalendarLinkAnswer.working
    @State private var checks = 0
    @State private var checking = false

    @Environment(\.appLocale) private var appLocale

    private var trouble: String? {
        switch answer {
        case .working: nil
        case .broken(let status): t("calendarFeed.linkBroken", ["status": String(status)])
        case .unreachable: t("calendarFeed.linkUnreachable")
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            WrappingRows(spacing: 8, lineSpacing: 8) {
                Button(t("calendarFeed.addToApple")) { openExternal(appleCalendarAddress(url)) }
                    .buttonStyle(.filled)
                Button(t(copied ? "calendarFeed.copied" : "calendarFeed.copy")) {
                    copyToClipboard(url)
                    copied = true
                    Haptics.confirm()
                }
                .buttonStyle(.secondary)
            }
            if let trouble {
                ErrorLine(error: trouble)
                Button(t("calendarFeed.linkCheckAgain")) { checks += 1 }
                    .buttonStyle(.secondary)
                    .controlSize(.small)
                    .disabled(checking)
            }
        }
        // The button that made the link is gone, so this says that it worked.
        .onAppear {
            AccessibilityNotification.Announcement(t("calendarFeed.linkPrivate")).post()
        }
        .task(id: checks) {
            checking = true
            answer = await checkCalendarLink(url, transport: URLSessionHTTPClient())
            checking = false
        }
    }

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }
}

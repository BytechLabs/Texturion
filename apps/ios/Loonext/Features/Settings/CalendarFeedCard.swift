import SwiftUI

/// Your tasks as a calendar that other apps can follow. The API asks for the same
/// permission as reading conversations, so a bookkeeper never sees this card.
@MainActor
struct CalendarFeedCard: View {
    let scope: SettingsScope

    private enum Question: String, Identifiable {
        case rotate
        case revoke

        var id: String { rawValue }
    }

    @State private var state: LoadState<CalendarFeedStatus> = .loading
    /// The server keeps only a hash, so this is the one time the link can be shown.
    @State private var url: String?
    @State private var asking: Question?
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
        SettingsCard(
            title: t("calendarFeed.sectionTitle"), anchor: "calendar",
            description: t("calendarFeed.sectionDescription")
        ) {
            VStack(alignment: .leading, spacing: 8) {
                if let url {
                    NewCalendarLink(url: url)
                } else {
                    switch state {
                    case .loading:
                        ProgressView().controlSize(.small)
                    case .failed(let message):
                        LoadError(message: message, variant: .inline) { Task { await load() } }
                    case .ready(let status):
                        if status.active {
                            live(status)
                        } else {
                            Button(t("calendarFeed.create")) { Task { await createLink() } }
                                .buttonStyle(.secondary)
                                .disabled(working)
                            ErrorLine(error: error)
                        }
                    }
                }
            }
        }
        .task { await load() }
        .sheet(item: $asking) { question in confirmation(question) }
    }

    private func live(_ status: CalendarFeedStatus) -> some View {
        let checked = lastChecked(status)
        return VStack(alignment: .leading, spacing: 8) {
            ReadOnlyLine(checked.visible)
                .spokenAs(checked)
            WrappingRows(spacing: 8, lineSpacing: 8) {
                Button(t("calendarFeed.rotate")) { ask(.rotate) }
                    .buttonStyle(.secondary)
                Button(t("calendarFeed.revoke")) { ask(.revoke) }
                    .buttonStyle(.secondary(BrandColor.destructive))
            }
            .controlSize(.small)
        }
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

    private func confirmation(_ question: Question) -> some View {
        let isRotating = question == .rotate
        return ConfirmSheet(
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
            onDismiss: { asking = nil }
        )
    }

    private func ask(_ question: Question) {
        error = nil
        asking = question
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
            asking = nil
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
            asking = nil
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
            ReadOnlyLine(t("calendarFeed.linkPrivate"))
                // The button that made the link is gone, so this says that it worked.
                .onAppear {
                    AccessibilityNotification.Announcement(t("calendarFeed.linkPrivate")).post()
                }
            if let trouble {
                ErrorLine(error: trouble)
                Button(t("calendarFeed.linkCheckAgain")) { checks += 1 }
                    .buttonStyle(.secondary)
                    .controlSize(.small)
                    .disabled(checking)
            }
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

import SwiftUI

/// Signed-in devices (#236) — the iOS half of the web's /settings/devices and
/// the Android twin's DevicesSection.
///
/// A phone is the primary device for this product, and phones get lost,
/// stolen, sold, and handed to the next person when a tech quits. This is
/// where somebody answers "what is signed in right now, and how do I kill it".
///
/// Two lists, in the order the two questions get asked: your own devices first
/// (everybody wonders), then the crew's (only an owner or admin can act on
/// that, so only they are shown it).

/// Enough to spot a phone that should not be there; the rest is one press away.
private let devicesShown = 5

/// Both lists, loaded together so the screen paints once.
private struct DevicesData {
    let mine: [DeviceSession]
    /// nil for a plain member: the team's devices are for owners and admins.
    let crew: [WorkspaceSession]?
    /// Empty for a plain member.
    let members: [Member]
}

@MainActor
struct DevicesSectionView: View {
    let scope: SettingsScope

    @State private var state: LoadState<DevicesData> = .loading
    @State private var refreshKey = 0

    private var canManage: Bool { SettingsRoleGate.canManageTeam(scope.role) }

    var body: some View {
        Group {
            switch state {
            case .loading:
                ListSkeleton(rows: 3, lines: 2, inset: 0)
                    .frame(height: 200)
            case .failed(let message):
                LoadError(message: message) { refreshKey += 1 }
                    .frame(height: 200)
            case .ready(let data):
                // What this phone itself does comes before the lists of what is
                // signed in: somebody here for it should not scroll past them.
                ThisPhoneCard(scope: scope)
                MyDevicesCard(scope: scope, sessions: data.mine) { refreshKey += 1 }
                if let crew = data.crew {
                    TeamDevicesCard(scope: scope, sessions: crew, members: data.members) {
                        refreshKey += 1
                    }
                }
            }
        }
        .task(id: "\(scope.companyId)|\(refreshKey)") { await load() }
    }

    private func load() async {
        if case .ready = state {} else { state = .loading }
        let repo = scope.repo
        let companyId = scope.companyId
        let isManaging = canManage
        async let mine = repo.mySessions()
        async let crew: Page<WorkspaceSession>? = try await isManaging ? repo.workspaceSessions(companyId) : nil
        async let members: Page<Member>? = try await isManaging ? repo.members(companyId) : nil
        do {
            state = .ready(
                DevicesData(
                    mine: try await mine.data,
                    crew: try await crew?.data,
                    members: try await members?.data ?? []
                )
            )
        } catch is CancellationError {
            return
        } catch {
            if case .ready = state {
                scope.showMessage(error.userMessage)
            } else {
                state = .failed(error.userMessage)
            }
        }
    }
}

// MARK: - Your devices

@MainActor
private struct MyDevicesCard: View {
    let scope: SettingsScope
    let sessions: [DeviceSession]
    let onChanged: @MainActor () -> Void

    @State private var busy = false
    @State private var confirmingAll = false
    @State private var showsAll = false
    @State private var actionError: String?

    @Environment(\.appLocale) private var appLocale

    private var shown: [DeviceSession] {
        let ordered = orderMyDevices(sessions)
        return showsAll ? ordered : Array(ordered.prefix(devicesShown))
    }
    private var others: Int { sessions.filter { !$0.isCurrent }.count }

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    var body: some View {
        SettingsCard(title: t("settings.devicesMineTitle"), anchor: "my-devices") {
            VStack(alignment: .leading, spacing: 0) {
                if sessions.isEmpty {
                    ReadOnlyLine(t("settings.devicesNoneSignedIn"))
                }
                ForEach(Array(shown.enumerated()), id: \.element.id) { index, session in
                    if index > 0 { Divider() }
                    DeviceRow(
                        client: session.clientKind,
                        location: session.location,
                        lastActiveAt: session.last_active_at,
                        userAgent: session.user_agent,
                        current: session.isCurrent
                    ) {
                        // No confirm on a single device of your own: it is
                        // small and reversible (they sign back in). The pause
                        // is spent on the two actions that are not.
                        if !session.isCurrent {
                            Button(t("settings.devicesSignOut")) { signOut(session.id) }
                                .buttonStyle(.secondary)
                                .controlSize(.small)
                                .disabled(busy)
                        }
                    }
                }

                if others > 0 {
                    WrappingRows(spacing: 8) {
                        if sessions.count > shown.count {
                            Button(
                                AppStrings.translate(
                                    appLocale, "settings.devicesShowAll", ["count": "\(sessions.count)"]
                                )
                            ) { showsAll = true }
                                .buttonStyle(.secondary)
                        }
                        Button(t("settings.devicesSignOutEverywhere")) { confirmingAll = true }
                            .buttonStyle(.secondary)
                            .disabled(busy)
                    }
                    .padding(.top, 12)
                }
            }
        }
        // Ethical friction, once: everything-at-once is not reversible in the
        // way one device is, so it gets a pause and a sentence about what
        // actually happens.
        .sheet(isPresented: $confirmingAll) {
            ConfirmSheet(
                title: t("settings.devicesSignOutEverywhereTitle"),
                // One sentence per count: French agrees the verb and the noun with
                // the number.
                message: others == 1
                    ? t("settings.devicesSignOutEverywhereBodyOne")
                    : AppStrings.translate(
                        appLocale,
                        "settings.devicesSignOutEverywhereBody",
                        ["count": "\(others)"]
                    ),
                confirmLabel: t("settings.devicesSignThemOut"),
                destructive: true,
                pending: busy,
                error: actionError,
                onConfirm: { signOutEverywhereElse() },
                onDismiss: { confirmingAll = false }
            )
        }
    }

    private func signOut(_ sessionId: String) {
        busy = true
        Task {
            do {
                _ = try await scope.repo.revokeMySession(sessionId: sessionId)
                scope.showMessage(t("settings.devicesSignedOutThatOne"))
                onChanged()
            } catch {
                scope.showMessage(error.userMessage)
            }
            busy = false
        }
    }

    private func signOutEverywhereElse() {
        busy = true
        actionError = nil
        Task {
            do {
                let result = try await scope.repo.revokeMyOtherSessions()
                confirmingAll = false
                scope.showMessage(signedOutMessage(result.endedSessions))
                onChanged()
            } catch {
                actionError = error.userMessage
            }
            busy = false
        }
    }

    private func signedOutMessage(_ ended: Int) -> String {
        if ended == 0 { return t("settings.devicesNothingElseSignedIn") }
        if ended == 1 { return t("settings.devicesSignedOutOne") }
        return AppStrings.translate(
            appLocale, "settings.devicesSignedOutMany", ["count": "\(ended)"]
        )
    }
}

// MARK: - The team's devices

@MainActor
private struct TeamDevicesCard: View {
    let scope: SettingsScope
    let sessions: [WorkspaceSession]
    let members: [Member]
    let onChanged: @MainActor () -> Void

    @State private var target: TeammateDevices?
    @State private var busy = false
    @State private var actionError: String?

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    var body: some View {
        let teammates = teammatesToSignOut(members, viewerId: scope.me.user_id)
        VStack(alignment: .leading, spacing: 0) {
            if !teammates.isEmpty {
                SettingsCard(title: t("settings.devicesCrewTitle"), anchor: "crew-devices") {
                    rows(
                        devicesByTeammate(
                            sessions,
                            teammates: teammates,
                            fallbackName: t("settings.devicesCrewMemberFallback")
                        )
                    )
                }
            }
        }
        .sheet(item: $target) { current in
            ConfirmSheet(
                title: AppStrings.translate(
                    appLocale, "settings.devicesSignMemberOutTitle", ["name": current.name]
                ),
                message: t("settings.devicesSignMemberOutBody"),
                confirmLabel: t("settings.devicesSignThemOut"),
                destructive: true,
                pending: busy,
                error: actionError,
                onConfirm: { signOutMember(current.memberId, who: current.name) },
                onDismiss: { target = nil }
            )
        }
    }

    @ViewBuilder
    private func rows(_ teammates: [TeammateDevices]) -> some View {
        if teammates.isEmpty {
            ReadOnlyLine(t("settings.devicesCrewNoneSignedIn"))
        }
        ForEach(Array(teammates.enumerated()), id: \.element.id) { index, teammate in
            if index > 0 { Divider() }
            row(teammate)
        }
    }

    private func row(_ teammate: TeammateDevices) -> some View {
        let summary = timedText(locale: appLocale) { time in
            AppStrings.translate(
                appLocale,
                teammate.count == 1 ? "settings.devicesCrewCountOne" : "settings.devicesCrewCount",
                ["count": "\(teammate.count)", "when": time(teammate.lastActiveAt)]
            )
        }
        return HStack(spacing: 12) {
            InitialsAvatar(name: teammate.name, size: 36)
            VStack(alignment: .leading, spacing: 2) {
                Text(teammate.name)
                    .font(.golos(15))
                    .foregroundStyle(BrandColor.ink)
                Text(summary.visible)
                    .spokenAs(summary)
                    .font(.golos(12))
                    .foregroundStyle(BrandColor.muted600)
            }
            Spacer(minLength: 4)
            Button(t("settings.devicesSignOut")) { target = teammate }
                .buttonStyle(.secondary)
                .controlSize(.small)
                .disabled(busy)
                .accessibilityLabel(
                    AppStrings.translate(
                        appLocale, "settings.devicesSignMemberOutAria", ["name": teammate.name]
                    )
                )
        }
        .padding(.vertical, 10)
    }

    private func signOutMember(_ memberId: String, who: String) {
        busy = true
        actionError = nil
        Task {
            do {
                let result = try await scope.repo.revokeMemberSessions(
                    scope.companyId, memberId: memberId
                )
                target = nil
                scope.showMessage(signedOutMessage(result.endedSessions, who: who))
                onChanged()
            } catch {
                actionError = error.userMessage
            }
            busy = false
        }
    }

    private func signedOutMessage(_ ended: Int, who: String) -> String {
        if ended == 0 { return t("settings.devicesTheyHadNothing") }
        if ended == 1 {
            return AppStrings.translate(
                appLocale, "settings.devicesSignedMemberOutOne", ["name": who]
            )
        }
        return AppStrings.translate(
            appLocale,
            "settings.devicesSignedMemberOutMany",
            ["name": who, "count": "\(ended)"]
        )
    }
}

// MARK: - One row

/// The person reads down the list looking for the one that is not theirs, so which app
/// and roughly where come first. A browser is named from its user agent; the string
/// itself tells nobody anything and never shows.
@MainActor
private struct DeviceRow<Action: View>: View {
    let client: String
    let location: String?
    let lastActiveAt: String
    let userAgent: String?
    let current: Bool
    let action: () -> Action

    @Environment(\.appLocale) private var appLocale

    // Explicit rather than memberwise: the trailing closure is a ViewBuilder,
    // and this file cannot be compiled on the box it was written on (there is
    // no Xcode here — see docs), so nothing is left to inference that can be
    // spelled out.
    init(
        client: String,
        location: String?,
        lastActiveAt: String,
        userAgent: String?,
        current: Bool,
        @ViewBuilder action: @escaping () -> Action
    ) {
        self.client = client
        self.location = location
        self.lastActiveAt = lastActiveAt
        self.userAgent = userAgent
        self.current = current
        self.action = action
    }

    private var browser: String? {
        guard client == SessionClient.web, let userAgent else { return nil }
        return browserOnSystem(userAgent, locale: appLocale)
    }

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: deviceClientSymbol(client))
                .font(.scaled(IconSize.standard))
                .foregroundStyle(current ? BrandColor.olive : BrandColor.muted600)
                .frame(width: 22)
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 8) {
                    Text(browser ?? deviceClientLabel(client, locale: appLocale))
                        .font(.golos(15))
                        .foregroundStyle(BrandColor.ink)
                    if current {
                        StatusPill(
                            label: AppStrings.translate(
                                appLocale, "settings.devicesThisDevice"
                            ),
                            tone: .neutral
                        )
                    }
                }
                if let location {
                    Text(location)
                        .font(.golos(12))
                        .foregroundStyle(BrandColor.muted600)
                        .lineLimit(1)
                }
                if !current {
                    let activity = timedText(locale: appLocale) { time in
                        AppStrings.translate(
                            appLocale, "settings.devicesLastActive", ["when": time(lastActiveAt)]
                        )
                    }
                    Text(activity.visible)
                        .spokenAs(activity)
                        .font(.golos(12))
                        .foregroundStyle(BrandColor.muted600)
                }
            }
            Spacer(minLength: 4)
            action()
        }
        .padding(.vertical, 10)
    }
}

/// What the app does on this phone only. Each is off until somebody turns it on.
private struct ThisPhoneCard: View {
    let scope: SettingsScope

    /// A phone with nothing to unlock it cannot hold the lock, so the switch stays off
    /// and says what to set up first (#330).
    @State private var canLock = true

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    var body: some View {
        let prefs = scope.graph.prefs
        SettingsCard(title: t("settings.devicesThisPhone")) {
            VStack(alignment: .leading, spacing: 8) {
                SettingsRowAnchor(anchor: "app-lock") {
                    LabeledToggleRow(
                        label: t("settings.devicesAppLockLabel"),
                        supporting: canLock
                            ? t("settings.devicesAppLockHelp")
                            : AppLock.cannotEnableNote(locale: appLocale),
                        isOn: prefs.appLockEnabled && canLock,
                        enabled: canLock,
                        onChange: { prefs.appLockEnabled = $0 }
                    )
                }
                SettingsRowAnchor(anchor: "mobile-data") {
                    LabeledToggleRow(
                        label: t(MeteredMedia.settingLabel),
                        supporting: t(MeteredMedia.settingDescription),
                        isOn: prefs.wifiOnlyOriginals,
                        onChange: { prefs.wifiOnlyOriginals = $0 }
                    )
                }
            }
        }
        .onAppear { canLock = deviceCanLock() }
    }
}

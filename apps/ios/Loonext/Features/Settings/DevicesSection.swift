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
    @State private var target: FoldedDevice?
    @State private var actionError: String?

    @Environment(\.appLocale) private var appLocale

    private var devices: [FoldedDevice] { foldDevices(sessions, locale: appLocale) }
    private var others: Int { devices.filter { !$0.isCurrent }.count }

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    var body: some View {
        let devices = devices
        let shown = showsAll ? devices : Array(devices.prefix(devicesShown))
        SettingsCard(title: t("settings.devicesMineTitle"), anchor: "my-devices") {
            VStack(alignment: .leading, spacing: 0) {
                if devices.isEmpty {
                    ReadOnlyLine(t("settings.devicesNoneSignedIn"))
                }
                ForEach(Array(shown.enumerated()), id: \.element.id) { index, device in
                    if index > 0 { Divider() }
                    DeviceRow(device: device, onOpen: opening(device))
                }
                if devices.count > shown.count {
                    Divider()
                    ItemRow(
                        title: AppStrings.translate(
                            appLocale, "settings.devicesShowAll", ["count": "\(devices.count)"]
                        ),
                        isExpanded: false,
                        onOpen: { showsAll = true }
                    )
                }

                if others > 0 {
                    Button(t("settings.devicesSignOutEverywhere")) { confirmingAll = true }
                        .buttonStyle(.secondary)
                        .disabled(busy)
                        .padding(.top, 12)
                        // One presentation per view: this sheet hangs off its button, and
                        // the one for a single device off the card.
                        .sheet(isPresented: $confirmingAll, onDismiss: { actionError = nil }) {
                            signOutAllSheet
                        }
                }
            }
        }
        .sheet(item: $target, onDismiss: { actionError = nil }) { device in
            let detail = lastActive(device, showsPlace: true, locale: appLocale)
            ConfirmSheet(
                title: device.name,
                message: detail.visible,
                messageSpoken: detail.spoken,
                confirmLabel: t("settings.devicesSignOut"),
                destructive: true,
                pending: busy,
                error: actionError,
                onConfirm: { signOut(device) },
                onDismiss: { target = nil }
            )
        }
    }

    /// This device is signed out from the account menu, so its row opens nothing.
    private func opening(_ device: FoldedDevice) -> (@MainActor () -> Void)? {
        guard !device.isCurrent else { return nil }
        return { target = device }
    }

    private var signOutAllSheet: some View {
        ConfirmSheet(
            title: t("settings.devicesSignOutEverywhereTitle"),
            // One sentence per count: French agrees the verb and the noun with the number.
            message: others == 1
                ? t("settings.devicesSignOutEverywhereBodyOne")
                : AppStrings.translate(
                    appLocale, "settings.devicesSignOutEverywhereBody", ["count": "\(others)"]
                ),
            confirmLabel: t("settings.devicesSignThemOut"),
            destructive: true,
            pending: busy,
            error: actionError,
            onConfirm: { signOutEverywhereElse() },
            onDismiss: { confirmingAll = false }
        )
    }

    private func signOut(_ device: FoldedDevice) {
        busy = true
        actionError = nil
        Task {
            do {
                try await scope.repo.revokeMySessions(device.sessionIds)
                target = nil
                scope.showMessage(t("settings.devicesSignedOutThatOne"))
                onChanged()
            } catch {
                actionError = error.userMessage
            }
            busy = false
        }
    }

    private func signOutEverywhereElse() {
        busy = true
        actionError = nil
        // The lines on the list, not the sign-ins folded into them.
        let count = others
        Task {
            do {
                let result = try await scope.repo.revokeMyOtherSessions()
                confirmingAll = false
                scope.showMessage(signedOutMessage(result.endedSessions == 0 ? 0 : count))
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
        let teammates = devicesByTeammate(
            sessions,
            teammates: teammatesToSignOut(members, viewerId: scope.me.user_id),
            locale: appLocale
        )
        VStack(alignment: .leading, spacing: 0) {
            if !teammates.isEmpty {
                SettingsCard(title: t("settings.devicesCrewTitle"), anchor: "crew-devices") {
                    ForEach(Array(teammates.enumerated()), id: \.element.id) { index, teammate in
                        if index > 0 { Divider() }
                        row(teammate)
                    }
                }
            }
        }
        .sheet(item: $target, onDismiss: { actionError = nil }) { current in
            TeammateDevicesSheet(teammate: current, isWorking: busy, error: actionError) {
                signOutMember(current.memberId, who: current.name)
            } onDismiss: {
                actionError = nil
            }
        }
    }

    private func row(_ teammate: TeammateDevices) -> some View {
        ItemRow(
            title: teammate.name,
            detail: lastActive(teammate.devices[0], locale: appLocale),
            onOpen: { target = teammate }
        ) {
            InitialsAvatar(name: teammate.name, size: 36)
        } sign: {
            EmptyView()
        }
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

/// What a teammate is signed in on, and Sign them out, which takes the place of the list to
/// ask first.
struct TeammateDevicesSheet: View {
    let teammate: TeammateDevices
    let isWorking: Bool
    let error: String?
    let onSignOut: @MainActor () -> Void
    let onDismiss: @MainActor () -> Void

    @State private var isAsking = false
    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    var body: some View {
        if isAsking {
            ConfirmSheet(
                title: AppStrings.translate(
                    appLocale, "settings.devicesSignMemberOutTitle", ["name": teammate.name]
                ),
                message: t("settings.devicesSignMemberOutBody"),
                confirmLabel: t("settings.devicesSignThemOut"),
                destructive: true,
                pending: isWorking,
                error: error,
                onConfirm: onSignOut,
                onDismiss: {
                    onDismiss()
                    isAsking = false
                }
            )
        } else {
            SettingSheet(title: teammate.name) {
                ForEach(teammate.devices) { device in
                    if device.id != teammate.devices.first?.id { RowDivider() }
                    DeviceRow(device: device, showsPlace: true)
                }
                Button(t("settings.devicesSignThemOut")) { isAsking = true }
                    .buttonStyle(.secondary)
                    .padding(.top, 12)
            }
        }
    }
}

// MARK: - One row

@MainActor
private func lastActive(_ device: FoldedDevice, showsPlace: Bool = false, locale: String?) -> TimedText {
    timeInWords(locale: locale) { time in
        [
            showsPlace ? device.location : nil,
            AppStrings.translate(locale, "settings.devicesLastActive", ["when": time(device.lastActiveAt)]),
        ].compactMap { $0 }.joined(separator: "\n")
    }
}

/// One device. The place is in what pressing it opens, or with `showsPlace` in the row. The
/// one in the reader's hand is in use now.
@MainActor
private struct DeviceRow: View {
    let device: FoldedDevice
    var showsPlace = false
    var onOpen: (@MainActor () -> Void)?

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        ItemRow(
            title: device.name,
            detail: device.isCurrent ? nil : lastActive(device, showsPlace: showsPlace, locale: appLocale),
            detailLines: 3,
            onOpen: onOpen
        ) {
            Image(systemName: deviceClientSymbol(device.client))
                .font(.scaled(IconSize.standard))
                .foregroundStyle(device.isCurrent ? BrandColor.olive : BrandColor.muted600)
                .frame(width: 22)
        } sign: {
            if device.isCurrent {
                StatusPill(
                    label: AppStrings.translate(appLocale, "settings.devicesThisDevice"),
                    tone: .neutral
                )
            }
        }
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

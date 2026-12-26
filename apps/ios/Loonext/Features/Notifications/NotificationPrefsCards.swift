import SwiftUI
import UIKit
import UserNotifications

/// What somebody on call is about to stop hearing on.
private struct TurningOff {
    let channel: String
    let turnOff: @MainActor () -> Void
}

/// Whether this phone itself may show notifications.
enum PhonePushState: Equatable {
    case checking
    case on
    /// Never asked, so the system's own question can still be shown.
    case off
    /// Refused: only the phone's settings can undo it.
    case blocked
    /// This build has no push service set up.
    case unavailable

    /// What pressing the switch on still has to do. While push is off everywhere ("Never")
    /// one press does both.
    func missing(pushEnabled: Bool) -> (push: Bool, thisPhone: Bool) {
        (push: !pushEnabled, thisPhone: self == .off)
    }
}

/// One person's notification settings: how we reach them, and when push arrives.
/// GET/PUT /v1/notification-prefs, shown at once and put back when a save fails.
@MainActor
struct NotificationPrefsCards: View {
    let scope: SettingsScope

    @State private var state: LoadState<NotificationPrefs> = .loading
    @State private var saveError: String?
    @State private var retryKey = 0
    /// Saves run one after another, so a slow answer never lands on a newer choice.
    @State private var lastSave: Task<Void, Never>?
    @State private var saveCount = 0
    /// #538: customers' urgent texts go to whoever is on call. Switching off then means
    /// nobody hears them, so that one case asks first. A failed read counts as not on
    /// call, and the switches work as usual.
    @State private var onCall = false
    @State private var silencing: TurningOff?

    @Environment(\.appLocale) private var appLocale

    private var feedApi: NotificationsFeedApi {
        NotificationsFeedApi(api: scope.graph.api)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            switch state {
            case .loading:
                HStack {
                    Spacer()
                    ProgressView()
                    Spacer()
                }
                .padding(.vertical, 24)

            case .failed(let message):
                LoadError(message: message, variant: .inline) {
                    Haptics.tap()
                    state = .loading
                    retryKey += 1
                }
                .padding(.horizontal, 20)
                .padding(.vertical, 8)

            case .ready(let prefs):
                reachCard(prefs)
            }
        }
        .task(id: "\(scope.companyId)#\(retryKey)") { await load() }
        .task(id: scope.companyId) { await loadOnCall() }
        .confirmDialog(
            AppStrings.translate(appLocale, "inbox.notifOnCallTitle"),
            isPresented: silencingBinding,
            message: OnCallSilence.warning(
                onCall: true,
                turningOff: true,
                channel: silencing?.channel ?? "push",
                locale: appLocale
            ) ?? "",
            confirmLabel: AppStrings.translate(appLocale, OnCallSilence.confirmKey),
            cancelLabel: AppStrings.translate(appLocale, OnCallSilence.cancelKey)
        ) {
            Haptics.reject()
            let asked = silencing
            silencing = nil
            asked?.turnOff()
        }
    }

    private func reachCard(_ prefs: NotificationPrefs) -> some View {
        let keepsBillingEmails =
            !prefs.email_enabled && SettingsRoleGate.canEditWorkspace(scope.role)
        return SettingsCard(
            title: AppStrings.translate(appLocale, "inbox.notifCardTitle"),
            anchor: "notification-types"
        ) {
            VStack(alignment: .leading, spacing: 8) {
                PushSetting(
                    graph: scope.graph,
                    companyId: scope.companyId,
                    enabled: prefs.push_enabled,
                    onEnable: { set(\.push_enabled, true, in: prefs) },
                    confirmOff: { confirmOff("push", $0) }
                )
                Divider()
                PushTimingRows(
                    prefs: prefs,
                    onSave: { save($0, previous: prefs) },
                    onNever: { confirmOff("push") { set(\.push_enabled, false, in: prefs) } }
                )
                Divider()
                LabeledToggleRow(
                    label: AppStrings.translate(appLocale, "inbox.notifEmailTitle"),
                    supporting: AppStrings.translate(
                        appLocale,
                        keepsBillingEmails
                            ? "inbox.notifEmailOffSupporting"
                            : "inbox.notifEmailSupporting"
                    ),
                    isOn: prefs.email_enabled
                ) { on in
                    Haptics.tap()
                    if on {
                        set(\.email_enabled, true, in: prefs)
                    } else {
                        confirmOff("email") { set(\.email_enabled, false, in: prefs) }
                    }
                }
                InlineError(saveError)
            }
        }
    }

    private func confirmOff(_ channel: String, _ turnOff: @escaping @MainActor () -> Void) {
        if onCall {
            silencing = TurningOff(channel: channel, turnOff: turnOff)
        } else {
            turnOff()
        }
    }

    private func set(_ channel: WritableKeyPath<NotificationPrefs, Bool>, _ on: Bool, in prefs: NotificationPrefs) {
        var next = prefs
        next[keyPath: channel] = on
        save(next, previous: prefs)
    }

    /// The alert needs a Bool, and the channel has to be readable when it is confirmed.
    private var silencingBinding: Binding<Bool> {
        Binding(
            get: { silencing != nil },
            set: { if !$0 { silencing = nil } }
        )
    }

    private func loadOnCall() async {
        do {
            let shifts = try await scope.repo.onCallShifts(scope.companyId).data
            onCall = OnCallSilence.isOnCallNow(
                shifts.map {
                    OnCallSilence.Shift(
                        userId: $0.user_id,
                        startsAt: $0.starts_at,
                        endsAt: $0.ends_at
                    )
                },
                userId: scope.me.user_id
            )
        } catch {
            onCall = false
        }
    }

    private func load() async {
        if case .ready = state {} else { state = .loading }
        do {
            state = .ready(try await feedApi.prefs(companyId: scope.companyId))
        } catch {
            if Task.isCancelled { return }
            state = .failed(error.userMessage)
        }
    }

    private func save(_ next: NotificationPrefs, previous: NotificationPrefs) {
        state = .ready(next)
        saveError = nil
        saveCount += 1
        let thisSave = saveCount
        let earlierSave = lastSave
        lastSave = Task {
            await earlierSave?.value
            do {
                let saved = try await feedApi.updatePrefs(companyId: scope.companyId, prefs: next)
                if thisSave == saveCount { state = .ready(saved) }
            } catch {
                if thisSave == saveCount { state = .ready(previous) }
                saveError = error.userMessage
            }
        }
    }
}

/// Notifications on this phone: one switch that is on only while they arrive here. Where
/// they can't, what is wrong and how to allow it take the switch's place. Turning them off
/// here is done in the phone's own settings, and on all of somebody's devices under "When
/// they arrive". The web twin is `apps/web/src/components/notifications/push-setting.tsx`.
@MainActor
private struct PushSetting: View {
    let graph: AppGraph
    let companyId: String
    /// Push belongs to the person: while it is off, no device gets any.
    let enabled: Bool
    let onEnable: @MainActor () -> Void
    /// Runs what it is given, once whoever is on call has said yes.
    let confirmOff: @MainActor (@escaping @MainActor () -> Void) -> Void

    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.openURL) private var openURL
    @Environment(\.appLocale) private var appLocale
    @State private var phone: PhonePushState = .checking
    @State private var requesting = false

    var body: some View {
        Group {
            if enabled, phone == .unavailable {
                SettingRow(label: t("inbox.notifPushTitle"), hint: t("inbox.notifPushUnavailable")) { EmptyView() }
            } else if enabled, phone == .blocked {
                VStack(alignment: .leading, spacing: 8) {
                    SettingRow(label: t("inbox.notifPushTitle"), hint: t("inbox.notifDeviceBlockedBody")) {
                        StatusPill(
                            label: t("inbox.notifDeviceBlocked"), tone: .warn, systemImage: "exclamationmark.triangle"
                        )
                    }
                    Button(t("inbox.notifOpenSettings")) { openPhoneSettings() }
                        .buttonStyle(.secondary)
                }
            } else {
                LabeledToggleRow(
                    label: t("inbox.notifPushTitle"),
                    supporting: t("inbox.notifPushSupporting"),
                    isOn: enabled && (phone == .on || phone == .checking)
                ) { on in
                    Haptics.tap()
                    guard on else { return confirmOff { openPhoneSettings() } }
                    let missing = phone.missing(pushEnabled: enabled)
                    if missing.push { onEnable() }
                    if missing.thisPhone { turnOnHere() }
                }
            }
        }
        .task(id: companyId) { await readPhone() }
        // The person may be coming back from the phone's settings.
        .onChange(of: scenePhase) { _, phase in
            if phase == .active {
                Task { await readPhone() }
            }
        }
        // #143: the server drops push tokens that stopped working, so this phone sends
        // its own again whenever push is on.
        .task(id: "\(phone)|\(enabled)|\(companyId)") {
            if phone == .on, enabled {
                await PushCoordinator.shared.ensureRegistrar(api: graph.api).register()
            }
        }
    }

    private func t(_ key: String) -> String { AppStrings.translate(appLocale, key) }

    private func readPhone() async {
        guard PushAvailability.isFirebaseConfigured else {
            phone = .unavailable
            return
        }
        let settings = await UNUserNotificationCenter.current().notificationSettings()
        switch settings.authorizationStatus {
        case .authorized, .provisional, .ephemeral:
            phone = .on
        case .denied:
            phone = .blocked
        case .notDetermined:
            phone = .off
        @unknown default:
            // The settings link still works for a state added after this build.
            phone = .blocked
        }
    }

    private func openPhoneSettings() {
        if let url = URL(string: UIApplication.openNotificationSettingsURLString) { openURL(url) }
    }

    private func turnOnHere() {
        guard !requesting else { return }
        requesting = true
        Task {
            _ = try? await UNUserNotificationCenter.current()
                .requestAuthorization(options: [.alert, .badge, .sound])
            await readPhone()
            requesting = false
        }
    }
}

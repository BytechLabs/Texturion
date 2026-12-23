import SwiftUI
import UIKit
import UserNotifications

/// The channel a person on call is about to silence, wrapped so it can drive an alert.
private struct SilencedChannel: Identifiable {
    let id: String
}

/// Whether this phone itself may show notifications.
private enum PhonePushState: Equatable {
    case checking
    case on
    /// Never asked, so the system's own question can still be shown.
    case off
    /// Refused: only the phone's settings can undo it.
    case blocked
    /// This build has no push service set up.
    case unavailable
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
    @State private var silencing: SilencedChannel?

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
                if prefs.push_enabled {
                    PushTimingCard(prefs: prefs) { save($0, previous: prefs) }
                }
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
                channel: silencing?.id ?? "push",
                locale: appLocale
            ) ?? "",
            confirmLabel: AppStrings.translate(appLocale, OnCallSilence.confirmKey),
            cancelLabel: AppStrings.translate(appLocale, OnCallSilence.cancelKey)
        ) {
            Haptics.reject()
            let channel = silencing?.id
            silencing = nil
            guard case .ready(let prefs) = state, let channel else { return }
            var next = prefs
            if channel == "push" { next.push_enabled = false } else { next.email_enabled = false }
            save(next, previous: prefs)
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
                    enabled: prefs.push_enabled
                ) { on in
                    if onCall, !on {
                        silencing = SilencedChannel(id: "push")
                        return false
                    }
                    var next = prefs
                    next.push_enabled = on
                    save(next, previous: prefs)
                    return true
                }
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
                    if onCall, !on {
                        silencing = SilencedChannel(id: "email")
                        return
                    }
                    var next = prefs
                    next.email_enabled = on
                    save(next, previous: prefs)
                }
                InlineError(saveError)
            }
        }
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

/// Push, as one switch. It belongs to the person and covers all their devices, but a
/// phone stays silent until it has been allowed too, so switching push on also asks for
/// this phone. A line appears underneath only when this phone still needs something. The
/// web twin is `apps/web/src/components/notifications/push-setting.tsx`.
@MainActor
private struct PushSetting: View {
    let graph: AppGraph
    let companyId: String
    let enabled: Bool
    /// Answers false when the change has to be confirmed first.
    let onChange: @MainActor (Bool) -> Bool

    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.openURL) private var openURL
    @Environment(\.appLocale) private var appLocale
    @State private var phone: PhonePushState = .checking
    @State private var requesting = false

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            LabeledToggleRow(
                label: AppStrings.translate(appLocale, "inbox.notifPushTitle"),
                supporting: AppStrings.translate(
                    appLocale,
                    enabled ? "inbox.notifPushSupporting" : "inbox.notifPushOffSupporting"
                ),
                isOn: enabled
            ) { on in
                Haptics.tap()
                if onChange(on), on, phone == .off { turnOnHere() }
            }
            if enabled { phoneLine }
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

    @ViewBuilder
    private var phoneLine: some View {
        switch phone {
        case .checking, .on:
            EmptyView()
        case .off:
            HStack(spacing: 12) {
                statusText("inbox.notifDeviceOffBody")
                Spacer(minLength: 0)
                Button(AppStrings.translate(appLocale, "inbox.notifTurnOn")) { turnOnHere() }
                    .buttonStyle(.borderedProminent)
                    .tint(BrandColor.olive)
                    .disabled(requesting)
            }
        case .blocked:
            HStack(spacing: 12) {
                statusText("inbox.notifDeviceBlockedBody")
                Spacer(minLength: 0)
                Button(AppStrings.translate(appLocale, "inbox.notifOpenSettings")) {
                    if let url = URL(string: UIApplication.openNotificationSettingsURLString) {
                        openURL(url)
                    }
                }
                .font(.golos(13.5, weight: .semibold))
            }
        case .unavailable:
            statusText("inbox.notifPushUnavailable")
        }
    }

    private func statusText(_ key: String) -> some View {
        Text(AppStrings.translate(appLocale, key))
            .font(.golos(13.5))
            .foregroundStyle(BrandColor.ink)
            .fixedSize(horizontal: false, vertical: true)
    }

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

import SwiftUI

/// Every event the server sends, in its own order.
private let eventTypes = [
    "message.received",
    "message.sent",
    "message.failed",
    "call.completed",
    "voicemail.received",
    "task.created",
    "task.completed",
    "contact.created",
    "contact.deleted",
    "message.deleted",
    "conversation.deleted",
    "call.deleted",
    "payment.paid",
    "payment.refunded",
    "quote.accepted",
]

private let deliveriesAtFirst = 10

/// Where search opens this page. Two cards carry it, one at a time.
private let connectionsAnchor = "webhook-add"

/// "Paused" is the customer's decision and "stopped" is ours.
enum ConnectionHealth {
    case healthy, never, failing, paused, stopped
}

/// What can be done with a connection, beside its name.
enum ConnectionAction: Hashable {
    case turnOn, changeAddress, edit, pause, forDeveloper, test, deliveries, newKey, delete

    var labelKey: String {
        switch self {
        case .turnOn: "webhooks.resumeAction"
        case .changeAddress: "webhooks.changeAddress"
        case .edit: "webhooks.editAction"
        case .test: "webhooks.testAction"
        case .pause: "webhooks.pauseAction"
        case .forDeveloper: "webhooks.forDeveloper"
        case .deliveries: "webhooks.deliveriesAction"
        case .newKey: "webhooks.rotateAction"
        case .delete: "webhooks.deleteAction"
        }
    }

    /// What the sheet turns into. Nil for what is done at once.
    var panel: ConnectionPanel? {
        switch self {
        case .changeAddress, .edit: .form
        case .deliveries: .deliveries
        case .newKey: .askNewKey
        case .delete: .askDelete
        case .turnOn, .test, .pause, .forDeveloper: nil
        }
    }
}

enum ConnectionPanel {
    case details, form, deliveries, askNewKey, askDelete
}

extension WebhookEndpoint {
    var title: String { description ?? url }

    var health: ConnectionHealth {
        if !active { return disabled_reason == nil ? .paused : .stopped }
        if consecutive_failures > 0 { return .failing }
        return last_success_at == nil ? .never : .healthy
    }

    /// The rule its address broke, when that is why we stopped. Only a new address fixes it.
    var refusedAddressKey: String? {
        guard !active, let reason = disabled_reason, reason.hasPrefix("webhooks.urlError.") else { return nil }
        return reason
    }

    /// The one thing it waits for.
    var neededAction: ConnectionAction? {
        if refusedAddressKey != nil { return .changeAddress }
        return active ? nil : .turnOn
    }

    var otherActions: [ConnectionAction] {
        let isRefused = refusedAddressKey != nil
        return (isRefused ? [] : [.edit]) + (active ? [.pause] : []) + [.forDeveloper, .delete]
    }

    /// Folded under `forDeveloper`.
    var developerActions: [ConnectionAction] {
        (refusedAddressKey == nil ? [.test] : []) + [.deliveries, .newKey]
    }
}

/// Those that wait for somebody first, the rest as the server lists them.
func connectionsInOrder(_ endpoints: [WebhookEndpoint]) -> [WebhookEndpoint] {
    endpoints.filter { $0.health == .stopped }
        + endpoints.filter { $0.health == .failing }
        + endpoints.filter { $0.health != .stopped && $0.health != .failing }
}

/// How much of what happens a connection gets: "Everything" or "3 of 15".
func sentEventsLabel(_ events: [String], locale: String?) -> String {
    let count = eventTypes.count { events.contains($0) }
    if count == eventTypes.count { return AppStrings.translate(locale, "webhooks.everything") }
    return AppStrings.translate(
        locale, "webhooks.eventsSome", ["count": "\(count)", "total": "\(eventTypes.count)"]
    )
}

/// Mirrors `webhookEventLabelKey` in packages/shared.
private func eventLabelKey(_ type: String) -> String {
    let parts = type.split(separator: ".")
    return "webhooks.event.\(parts[0])\(parts.dropFirst().map(\.capitalized).joined())"
}

/// The catalogue key a refused address is answered with, in place of a sentence.
func refusedAddressKey(_ error: Error) -> String? {
    guard let message = (error as? ApiError)?.message, message.hasPrefix("webhooks.") else { return nil }
    return message
}

private func connectionErrorText(_ error: Error, _ locale: String?) -> String {
    refusedAddressKey(error).map { AppStrings.translate(locale, $0) } ?? error.userMessage
}

/// What the page's one sheet is about: a connection, or a new one when there is none.
private struct OpenedConnection: Identifiable {
    let endpoint: WebhookEndpoint?

    var id: String { endpoint?.id ?? "new" }
}

/// #243 — Connections, written for the owner who was told "connect it to the scheduling app"
/// rather than for the developer they hired. Parity with the web's /settings/webhooks and
/// Android's `WebhooksSection.kt`.
@MainActor
struct WebhooksSectionView: View {
    let scope: SettingsScope

    @State private var list: WebhookEndpointList?
    @State private var failed: String?
    @State private var opened: OpenedConnection?
    @State private var newSecret: String?

    @Environment(\.appLocale) private var appLocale

    private func words(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ReadOnlyLine(words("webhooks.intro"))
                .padding(.horizontal, 16)
                .padding(.bottom, 6)

            if let newSecret {
                ShownOnceCard(
                    title: words("webhooks.secretTitle"),
                    explanation: words("webhooks.secretBody"),
                    secret: newSecret,
                    copyLabel: words("webhooks.secretCopy"),
                    copiedLabel: words("webhooks.secretCopied"),
                    doneLabel: words("webhooks.secretDone")
                ) { self.newSecret = nil }
            }

            if let list {
                connections(list)
            } else if let failed {
                LoadError(message: failed, variant: .card) { Task { await load() } }
            } else {
                ListSkeleton(rows: 2, lines: 1, inset: 16)
            }

            DeveloperGuideButton()
        }
        .task { await load() }
        .sheet(item: $opened) { sheet($0.endpoint) }
    }

    @ViewBuilder
    private func connections(_ list: WebhookEndpointList) -> some View {
        let add: @MainActor () -> Void = { opened = OpenedConnection(endpoint: nil) }
        if list.endpoints.isEmpty {
            SettingsCard(title: words("webhooks.empty"), anchor: connectionsAnchor) {
                VStack(alignment: .leading, spacing: 12) {
                    ReadOnlyLine(words("webhooks.emptyBody"))
                    Button(words("webhooks.addAction")) { add() }
                        .buttonStyle(.secondary)
                }
            }
        } else {
            let endpoints = connectionsInOrder(list.endpoints)
            PaperCard {
                SettingsRowAnchor(anchor: connectionsAnchor) {
                    ForEach(endpoints) { endpoint in
                        if endpoint.id != endpoints.first?.id { RowDivider() }
                        row(endpoint)
                    }
                    .padding(.horizontal, 16)
                }
                .padding(.vertical, 4)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 6)

            AddAnotherButton(
                label: words("webhooks.addAction"),
                limit: list.cap > 0 && list.endpoints.count >= list.cap
                    ? AppStrings.translate(appLocale, "webhooks.capReached", ["count": "\(list.cap)"])
                    : nil
            ) { add() }
        }
    }

    private func row(_ endpoint: WebhookEndpoint) -> some View {
        let unused = words("webhooks.statusNeverUsed")
        return ItemRow(
            title: endpoint.title,
            detail: endpoint.health == .never ? TimedText(visible: unused, spoken: unused) : nil,
            onOpen: { opened = OpenedConnection(endpoint: endpoint) }
        ) {
            StateSign(health: endpoint.health)
        }
    }

    @ViewBuilder
    private func sheet(_ endpoint: WebhookEndpoint?) -> some View {
        if let endpoint {
            ConnectionSheet(
                scope: scope,
                endpoint: endpoint,
                onChanged: { changed in
                    guard let index = list?.endpoints.firstIndex(where: { $0.id == changed.id }) else { return }
                    list?.endpoints[index] = changed
                },
                onDone: { finish() },
                onNewKey: { finish(secret: $0) }
            )
        } else {
            ConnectionForm(scope: scope, endpoint: nil, onSaved: { finish(secret: $0) })
        }
    }

    private func finish(secret: String? = nil) {
        opened = nil
        if let secret { newSecret = secret }
        Task { await load() }
    }

    private func load() async {
        do {
            list = try await scope.repo.webhookEndpoints(scope.companyId)
            failed = nil
        } catch is CancellationError {
            return
        } catch {
            if list == nil { failed = error.userMessage } else { scope.showMessage(error.userMessage) }
        }
    }
}

/// The same sign on the row and in what it opens. Only "stopped" waits for somebody.
private struct StateSign: View {
    let health: ConnectionHealth

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        switch health {
        case .stopped: TroublePill(label: words("webhooks.statusStopped"))
        case .failing:
            StatusPill(label: words("webhooks.statusFailing"), tone: .neutral, systemImage: "arrow.clockwise")
        case .paused: StatusPill(label: words("webhooks.statusPaused"), tone: .neutral, systemImage: "pause")
        case .healthy, .never: EmptyView()
        }
    }

    private func words(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }
}

/// On what went wrong, with the sign whatever waits for somebody has.
private struct TroublePill: View {
    let label: String

    var body: some View {
        StatusPill(label: label, tone: .warn, systemImage: "exclamationmark.triangle")
    }
}

// MARK: - One connection

/// How a connection is doing and what can be done with it. What needs more than a press takes the
/// place of the rest, in the same sheet.
@MainActor
struct ConnectionSheet: View {
    let scope: SettingsScope
    let onChanged: @MainActor (WebhookEndpoint) -> Void
    /// Saved or deleted, so the sheet closes.
    let onDone: @MainActor () -> Void
    let onNewKey: @MainActor (String) -> Void

    private struct TestAnswer {
        let isOk: Bool
        let text: String
    }

    @State private var endpoint: WebhookEndpoint
    @State private var panel = ConnectionPanel.details
    @State private var isWorking = false
    @State private var isTesting = false
    @State private var showsDeveloper = false
    @State private var testAnswer: TestAnswer?
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale

    init(
        scope: SettingsScope,
        endpoint: WebhookEndpoint,
        onChanged: @escaping @MainActor (WebhookEndpoint) -> Void,
        onDone: @escaping @MainActor () -> Void,
        onNewKey: @escaping @MainActor (String) -> Void
    ) {
        self.scope = scope
        self.onChanged = onChanged
        self.onDone = onDone
        self.onNewKey = onNewKey
        _endpoint = State(initialValue: endpoint)
    }

    private func words(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    var body: some View {
        switch panel {
        case .details: details
        case .form:
            ConnectionForm(scope: scope, endpoint: endpoint, onBack: { show(.details) }, onSaved: { _ in onDone() })
        case .deliveries:
            DeliveriesView(scope: scope, endpointId: endpoint.id, isOn: endpoint.active, onBack: { show(.details) })
        case .askNewKey: askNewKey
        case .askDelete: askDelete
        }
    }

    private var details: some View {
        SettingSheet(title: endpoint.title) {
            // Elsewhere it is in Edit. Here only when it is what is wrong.
            if endpoint.description != nil, endpoint.refusedAddressKey != nil {
                ReadOnlyLine(endpoint.url).padding(.bottom, 12)
            }
            health
            if let needed = endpoint.neededAction {
                Button(words(needed.labelKey)) { press(needed) }
                    .buttonStyle(.filled)
                    .disabled(isWorking)
                    .padding(.bottom, 12)
            }
            ErrorLine(error: error)
            ForEach(endpoint.otherActions, id: \.self) { action in
                if action != endpoint.otherActions.first { RowDivider() }
                row(action)
                if action == .forDeveloper, showsDeveloper {
                    ForEach(endpoint.developerActions, id: \.self) { inner in
                        RowDivider().padding(.leading, 16)
                        row(inner).padding(.leading, 16)
                    }
                }
            }
            .disabled(isWorking)
        }
        .interactiveDismissDisabled(isWorking)
    }

    @ViewBuilder
    private var health: some View {
        switch endpoint.health {
        case .stopped:
            signed(endpoint.refusedAddressKey ?? "webhooks.stoppedBody")
        case .failing:
            signed("webhooks.failingBody")
        case .healthy:
            let line = timedText(locale: appLocale) { time in
                words("webhooks.lastSuccess", ["when": time(endpoint.last_success_at)])
            }
            sentence(line.visible)
                .spokenAs(line)
                .foregroundStyle(BrandColor.muted600)
                .padding(.bottom, 8)
        case .never:
            sentence(words("webhooks.statusNeverUsed"))
                .foregroundStyle(BrandColor.muted600)
                .padding(.bottom, 8)
        case .paused:
            StateSign(health: .paused).padding(.bottom, 12)
        }
    }

    private func signed(_ key: String) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            StateSign(health: endpoint.health)
            sentence(words(key)).foregroundStyle(BrandColor.ink)
        }
        .padding(.bottom, 12)
    }

    private func sentence(_ text: String) -> some View {
        Text(text)
            .font(.golos(14))
            .fixedSize(horizontal: false, vertical: true)
    }

    @ViewBuilder
    private func row(_ action: ConnectionAction) -> some View {
        if action == .test {
            if isTesting {
                ItemRow(title: words("webhooks.testSending"))
            } else {
                ItemRow(
                    title: words(action.labelKey),
                    detail: testAnswer.map { TimedText(visible: $0.text, spoken: $0.text) },
                    detailLines: 4,
                    onOpen: { press(action) },
                    sign: { if testAnswer?.isOk == false { testFailedSign } }
                )
            }
        } else if action == .forDeveloper {
            ItemRow(
                title: words(action.labelKey),
                isExpanded: showsDeveloper,
                onOpen: { showsDeveloper.toggle() }
            )
        } else {
            ItemRow(title: words(action.labelKey), onOpen: { press(action) })
        }
    }

    /// The line under the row says what went wrong.
    private var testFailedSign: some View {
        Image(systemName: "exclamationmark.triangle")
            .font(.scaled(IconSize.small, weight: .bold))
            .foregroundStyle(BrandColor.overdueAmber)
            .accessibilityHidden(true)
    }

    private var askNewKey: some View {
        ConfirmSheet(
            title: words("webhooks.rotateTitle"),
            message: words("webhooks.rotateBody"),
            confirmLabel: words("webhooks.rotateConfirm"),
            pending: isWorking,
            error: error,
            dismissLabel: words("webhooks.cancelAction"),
            onConfirm: {
                run {
                    let replaced = try await scope.repo.rotateWebhookSecret(scope.companyId, id: endpoint.id)
                    onNewKey(replaced.secret_once)
                }
            },
            onDismiss: { show(.details) }
        )
    }

    private var askDelete: some View {
        ConfirmSheet(
            title: AppStrings.translate(appLocale, "webhooks.deleteTitle", ["name": endpoint.title]),
            message: words("webhooks.deleteBody"),
            confirmLabel: words("webhooks.deleteConfirm"),
            destructive: true,
            pending: isWorking,
            error: error,
            dismissLabel: words("webhooks.keepIt"),
            onConfirm: {
                run {
                    try await scope.repo.deleteWebhookEndpoint(scope.companyId, id: endpoint.id)
                    onDone()
                }
            },
            onDismiss: { show(.details) }
        )
    }

    private func show(_ next: ConnectionPanel) {
        error = nil
        panel = next
    }

    private func press(_ action: ConnectionAction) {
        if let next = action.panel {
            show(next)
            return
        }
        switch action {
        case .turnOn: setActive(true)
        case .pause: setActive(false)
        default: sendTest()
        }
    }

    /// The page's notices are behind this sheet, so what went wrong is said in it.
    private func run(_ work: @MainActor @escaping () async throws -> Void) {
        isWorking = true
        error = nil
        Task {
            do {
                try await work()
            } catch {
                self.error = connectionErrorText(error, appLocale)
            }
            isWorking = false
        }
    }

    private func setActive(_ active: Bool) {
        run {
            endpoint = try await scope.repo.updateWebhookEndpoint(
                scope.companyId,
                id: endpoint.id,
                body: UpdateWebhookEndpointBody(active: active)
            ).endpoint
            onChanged(endpoint)
        }
    }

    private func sendTest() {
        isTesting = true
        testAnswer = nil
        run {
            defer { isTesting = false }
            let result = try await scope.repo.testWebhookEndpoint(scope.companyId, id: endpoint.id)
            let answer = TestAnswer(isOk: result.ok, text: testText(result))
            testAnswer = answer
            AccessibilityNotification.Announcement(answer.text).post()
        }
    }

    private func testText(_ result: WebhookTestResult) -> String {
        if result.ok { return words("webhooks.testOk") }
        if result.reason == "timeout" { return words("webhooks.testTimeout") }
        if let status = result.status { return words("webhooks.testRefused", ["status": "\(status)"]) }
        return words("webhooks.testUnreachable")
    }
}

// MARK: - The form

/// Adds a connection, or edits `endpoint` when there is one. `onSaved` gets a new connection's key.
@MainActor
struct ConnectionForm: View {
    let scope: SettingsScope
    let endpoint: WebhookEndpoint?
    let onBack: (@MainActor () -> Void)?
    let onSaved: @MainActor (_ secret: String?) -> Void

    private let sentEverything: Bool
    @State private var url: String
    @State private var name: String
    @State private var sendsEverything: Bool
    @State private var picked: [String]
    @State private var isChoosing = false
    @State private var isSaving = false
    /// Why this address can't be used, until it is changed.
    @State private var refusedKey: String?
    @State private var error: String?
    @FocusState private var isAddressFocused: Bool

    @Environment(\.appLocale) private var appLocale

    init(
        scope: SettingsScope,
        endpoint: WebhookEndpoint?,
        onBack: (@MainActor () -> Void)? = nil,
        onSaved: @escaping @MainActor (_ secret: String?) -> Void
    ) {
        self.scope = scope
        self.endpoint = endpoint
        self.onBack = onBack
        self.onSaved = onSaved
        let events = endpoint?.events ?? eventTypes
        let isEverything = Set(eventTypes).isSubset(of: events)
        sentEverything = isEverything
        _url = State(initialValue: endpoint?.url ?? "")
        _name = State(initialValue: endpoint?.description ?? "")
        _sendsEverything = State(initialValue: isEverything)
        _picked = State(initialValue: isEverything ? [] : events)
        _refusedKey = State(initialValue: endpoint?.refusedAddressKey)
    }

    private func words(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    private var address: String { url.trimmingCharacters(in: .whitespaces) }

    var body: some View {
        SettingSheet(title: words(endpoint == nil ? "webhooks.addTitle" : "webhooks.editTitle"), onBack: onBack) {
            VStack(alignment: .leading, spacing: 14) {
                addressField
                TextField(words("webhooks.namePlaceholder"), text: $name)
                    .fieldBox(words("webhooks.nameLabel"))
            }
            ItemRow(
                title: words("webhooks.eventsLabel"),
                value: sentEventsLabel(sendsEverything ? eventTypes : picked, locale: appLocale),
                isExpanded: isChoosing,
                onOpen: { isChoosing.toggle() }
            )
            .padding(.top, 8)
            if isChoosing { choices }
            ErrorLine(error: error)
            Button(words(isSaving ? "webhooks.savingAction" : "webhooks.saveAction")) {
                Task { await save() }
            }
            .buttonStyle(.filled)
            .disabled(isSaving || address.isEmpty || (!sendsEverything && picked.isEmpty))
            .padding(.top, 12)
        }
        // A stray swipe would lose the address that was typed.
        .interactiveDismissDisabled(isSaving || url != (endpoint?.url ?? ""))
    }

    private var addressField: some View {
        let refusal = refusedKey.map(words)
        return VStack(alignment: .leading, spacing: 4) {
            TextField("https://", text: $url)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .keyboardType(.URL)
                .focused($isAddressFocused)
                .accessibilityHint(refusal ?? "")
                .fieldBox(words("webhooks.urlLabel"), isRefused: refusal != nil)
                .onChange(of: url) { refusedKey = nil }
            if let refusal {
                RefusedHelp(refusal, systemImage: "exclamationmark.triangle").accessibilityHidden(true)
            }
        }
    }

    @ViewBuilder
    private var choices: some View {
        LabeledToggleRow(label: words("webhooks.sendEverything"), isOn: sendsEverything) {
            sendsEverything = $0
        }
        if !sendsEverything {
            ForEach(eventTypes, id: \.self) { type in
                LabeledToggleRow(label: words(eventLabelKey(type)), isOn: picked.contains(type)) { isOn in
                    if isOn { picked.append(type) } else { picked.removeAll { $0 == type } }
                }
            }
        }
    }

    private func save() async {
        isSaving = true
        error = nil
        defer { isSaving = false }
        do {
            let secret = try await send()
            onSaved(secret)
        } catch {
            if let refused = refusedAddressKey(error) {
                refusedKey = refused
                isAddressFocused = true
            } else {
                self.error = error.userMessage
            }
        }
    }

    private func send() async throws -> String? {
        let events = sendsEverything ? eventTypes : picked
        let label = name.trimmingCharacters(in: .whitespaces)
        guard let endpoint else {
            return try await scope.repo.createWebhookEndpoint(
                scope.companyId,
                body: CreateWebhookEndpointBody(url: address, events: events, description: label)
            ).secret_once
        }
        let after = try await scope.repo.updateWebhookEndpoint(
            scope.companyId,
            id: endpoint.id,
            body: UpdateWebhookEndpointBody(
                url: address,
                // This list can be older than the server's, so sending it back unchanged could drop events.
                events: sentEverything && sendsEverything ? nil : events,
                description: label
            )
        ).endpoint
        scope.showMessage(words(after.active && !endpoint.active ? "webhooks.savedAndOn" : "webhooks.saved"))
        return nil
    }
}

// MARK: - What was sent

@MainActor
struct DeliveriesView: View {
    let scope: SettingsScope
    let endpointId: String
    let isOn: Bool
    let onBack: @MainActor () -> Void

    @State private var deliveries: [WebhookDelivery]?
    @State private var failed: String?
    @State private var showsAll = false

    @Environment(\.appLocale) private var appLocale

    private func words(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    var body: some View {
        SettingSheet(title: words("webhooks.deliveriesTitle"), onBack: onBack) {
            if let deliveries {
                rows(deliveries)
            } else if let failed {
                LoadError(message: failed, variant: .inline) { Task { await load() } }
            } else {
                ListSkeleton(rows: 3, lines: 2, inset: 0)
            }
        }
        .task { await load() }
    }

    @ViewBuilder
    private func rows(_ deliveries: [WebhookDelivery]) -> some View {
        let shown = showsAll ? deliveries : Array(deliveries.prefix(deliveriesAtFirst))
        if shown.isEmpty { ReadOnlyLine(words("webhooks.deliveriesEmpty")) }
        ForEach(shown) { delivery in
            if delivery.id != shown.first?.id { RowDivider() }
            row(delivery)
        }
        if shown.count < deliveries.count {
            Button(words("webhooks.deliveriesMore")) { showsAll = true }
                .buttonStyle(.secondary)
                .controlSize(.small)
                .padding(.top, 8)
        }
    }

    /// One that arrived needs only its time.
    private func row(_ delivery: WebhookDelivery) -> some View {
        let type = delivery.event_type
        let when = timedText(locale: appLocale) { time in time(delivery.created_at) }
        return ItemRow(
            title: eventTypes.contains(type) ? words(eventLabelKey(type)) : type,
            detail: answer(delivery),
            value: when.visible,
            valueSpoken: when.spoken
        ) {
            switch delivery.status {
            case "succeeded":
                EmptyView()
            // Nothing goes out while the connection is off, whatever was still waiting.
            case _ where delivery.status == "failed" || !isOn:
                TroublePill(label: words("webhooks.deliveryFailed"))
            case "pending" where delivery.attempts > 0:
                StateSign(health: .failing)
            default:
                StatusPill(label: words("webhooks.deliveryDelivering"), tone: .neutral)
            }
        }
    }

    private func answer(_ delivery: WebhookDelivery) -> TimedText? {
        guard delivery.status != "succeeded", let status = delivery.response_status else { return nil }
        let sentence = words("webhooks.deliveryAnswered", ["status": "\(status)"])
        return TimedText(visible: sentence, spoken: sentence)
    }

    private func load() async {
        failed = nil
        do {
            deliveries = try await scope.repo.webhookDeliveries(scope.companyId, id: endpointId).deliveries
        } catch is CancellationError {
            return
        } catch {
            failed = error.userMessage
        }
    }
}

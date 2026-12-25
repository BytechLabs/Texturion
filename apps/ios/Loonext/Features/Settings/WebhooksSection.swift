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

private let newConnection = "new"
private let deliveriesAtFirst = 10

/// "Paused" is the customer's decision and "stopped" is ours.
private enum ConnectionHealth {
    case healthy, never, failing, paused, stopped

    init(_ endpoint: WebhookEndpoint) {
        if !endpoint.active {
            self = endpoint.disabled_reason == nil ? .paused : .stopped
        } else if endpoint.consecutive_failures > 0 {
            self = .failing
        } else {
            self = endpoint.last_success_at == nil ? .never : .healthy
        }
    }
}

/// Mirrors `webhookEventLabelKey` in packages/shared.
private func eventLabelKey(_ type: String) -> String {
    let parts = type.split(separator: ".")
    return "webhooks.event.\(parts[0])\(parts.dropFirst().map(\.capitalized).joined())"
}

private func deliveryStatusKey(_ status: String) -> String {
    switch status {
    case "succeeded": "webhooks.deliverySucceeded"
    case "failed": "webhooks.deliveryFailed"
    case "delivering": "webhooks.deliveryDelivering"
    default: "webhooks.deliveryPending"
    }
}

/// The server answers a refused address with the catalogue key of the reason, and `translate`
/// gives any other sentence back as it is.
private func webhookErrorText(_ error: Error, _ locale: String?) -> String {
    AppStrings.translate(locale, error.userMessage)
}

/// #243 — Connections, written for the owner who was told "connect it to the scheduling app"
/// rather than for the developer they hired. Parity with the web's /settings/webhooks and
/// Android's `WebhooksSection.kt`.
@MainActor
struct WebhooksSectionView: View {
    let scope: SettingsScope

    @State private var list: WebhookEndpointList?
    @State private var failed: String?
    /// One form at a time: the id of the connection being edited, or `newConnection`.
    @State private var openForm: String?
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
                ListSkeleton(rows: 2, lines: 2, inset: 16)
            }

            DeveloperGuideButton()
        }
        .task { await load() }
    }

    @ViewBuilder
    private func connections(_ list: WebhookEndpointList) -> some View {
        ForEach(list.endpoints) { endpoint in
            if openForm == endpoint.id {
                form(endpoint)
            } else {
                ConnectionCard(
                    scope: scope,
                    endpoint: endpoint,
                    onEdit: { openForm = endpoint.id },
                    onChanged: { Task { await load() } },
                    onNewSecret: { newSecret = $0 }
                )
            }
        }

        if openForm == newConnection {
            form(nil)
        } else if list.endpoints.isEmpty {
            SettingsCard(title: words("webhooks.empty")) {
                VStack(alignment: .leading, spacing: 12) {
                    ReadOnlyLine(words("webhooks.emptyBody"))
                    Button(words("webhooks.addAction")) { openForm = newConnection }
                        .buttonStyle(.secondary)
                }
            }
        } else if openForm == nil {
            AddAnotherButton(
                label: words("webhooks.addAction"),
                limit: list.cap > 0 && list.endpoints.count >= list.cap
                    ? AppStrings.translate(appLocale, "webhooks.capReached", ["count": "\(list.cap)"])
                    : nil
            ) { openForm = newConnection }
        }
    }

    private func form(_ endpoint: WebhookEndpoint?) -> some View {
        ConnectionForm(
            scope: scope,
            endpoint: endpoint,
            onClose: { openForm = nil },
            onSaved: { secret in
                openForm = nil
                if let secret { newSecret = secret }
                Task { await load() }
            }
        )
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

/// Adds a connection, or edits `endpoint` when there is one. `onSaved` gets a new connection's key.
@MainActor
struct ConnectionForm: View {
    let scope: SettingsScope
    let endpoint: WebhookEndpoint?
    let onClose: () -> Void
    let onSaved: (_ secret: String?) -> Void

    private let sentEverything: Bool
    @State private var url: String
    @State private var name: String
    @State private var sendsEverything: Bool
    @State private var picked: [String]
    @State private var isSaving = false

    @Environment(\.appLocale) private var appLocale

    init(
        scope: SettingsScope,
        endpoint: WebhookEndpoint?,
        onClose: @escaping () -> Void,
        onSaved: @escaping (_ secret: String?) -> Void
    ) {
        self.scope = scope
        self.endpoint = endpoint
        self.onClose = onClose
        self.onSaved = onSaved
        let events = endpoint?.events ?? eventTypes
        let isEverything = Set(eventTypes).isSubset(of: events)
        sentEverything = isEverything
        _url = State(initialValue: endpoint?.url ?? "")
        _name = State(initialValue: endpoint?.description ?? "")
        _sendsEverything = State(initialValue: isEverything)
        _picked = State(initialValue: isEverything ? [] : events)
    }

    private func words(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    private var address: String { url.trimmingCharacters(in: .whitespaces) }

    var body: some View {
        SettingsCard(
            title: words(endpoint == nil ? "webhooks.addTitle" : "webhooks.editTitle"),
            anchor: "webhook-add"
        ) {
            VStack(alignment: .leading, spacing: 14) {
                TextField("https://", text: $url)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .keyboardType(.URL)
                    .fieldBox(words("webhooks.urlLabel"))
                TextField(words("webhooks.namePlaceholder"), text: $name)
                    .fieldBox(words("webhooks.nameLabel"))
                LabeledToggleRow(label: words("webhooks.sendEverything"), isOn: sendsEverything) {
                    sendsEverything = $0
                }
                if !sendsEverything { eventList }

                HStack(spacing: 8) {
                    Button(words(isSaving ? "webhooks.savingAction" : "webhooks.saveAction")) {
                        Task { await save() }
                    }
                    .buttonStyle(.filled)
                    .disabled(isSaving || address.isEmpty || (!sendsEverything && picked.isEmpty))
                    Button(words("webhooks.cancelAction"), action: onClose)
                        .buttonStyle(.secondary)
                }
            }
        }
    }

    private var eventList: some View {
        VStack(alignment: .leading, spacing: 0) {
            FieldLabel(words("webhooks.eventsLabel"))
            ForEach(eventTypes, id: \.self) { type in
                LabeledToggleRow(label: words(eventLabelKey(type)), isOn: picked.contains(type)) { isOn in
                    if isOn { picked.append(type) } else { picked.removeAll { $0 == type } }
                }
            }
        }
    }

    private func save() async {
        isSaving = true
        defer { isSaving = false }
        do {
            let secret = try await send()
            onSaved(secret)
        } catch {
            scope.showMessage(webhookErrorText(error, appLocale))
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

@MainActor
private struct ConnectionCard: View {
    let scope: SettingsScope
    let endpoint: WebhookEndpoint
    let onEdit: () -> Void
    let onChanged: () -> Void
    let onNewSecret: (String) -> Void

    @State private var isRemoving = false
    @State private var isReplacingSecret = false
    @State private var showsDeliveries = false
    @State private var isTesting = false

    @Environment(\.appLocale) private var appLocale

    private var name: String { endpoint.description ?? endpoint.url }

    /// The rule an address broke, when that is why we stopped. Only a new address fixes it.
    private var refusedAddressKey: String? {
        guard !endpoint.active, let reason = endpoint.disabled_reason,
              reason.hasPrefix("webhooks.urlError.") else { return nil }
        return reason
    }

    private func words(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    var body: some View {
        SettingsCard(title: name) {
            VStack(alignment: .leading, spacing: 8) {
                if endpoint.description != nil {
                    Text(endpoint.url)
                        .font(.caption.monospaced())
                        .foregroundStyle(BrandColor.muted600)
                }
                health
                HStack(alignment: .top, spacing: 8) {
                    buttons
                    Spacer(minLength: 0)
                    // 44 points to touch, but only as high as the buttons it sits beside.
                    menu.padding(.vertical, -7)
                }
                if showsDeliveries {
                    DeliveriesView(scope: scope, endpointId: endpoint.id) { showsDeliveries = false }
                }
            }
        }
        .confirmDialog(
            words("webhooks.deleteTitle"),
            isPresented: $isRemoving,
            message: AppStrings.translate(appLocale, "webhooks.deleteBody", ["url": endpoint.url]),
            confirmLabel: words("webhooks.deleteConfirm"),
            cancelLabel: words("webhooks.keepIt")
        ) {
            run {
                try await scope.repo.deleteWebhookEndpoint(scope.companyId, id: endpoint.id)
                onChanged()
            }
        }
        .confirmDialog(
            words("webhooks.rotateTitle"),
            isPresented: $isReplacingSecret,
            message: words("webhooks.rotateBody"),
            confirmLabel: words("webhooks.rotateConfirm"),
            cancelLabel: words("webhooks.cancelAction"),
            tone: .standard
        ) {
            run {
                let replaced = try await scope.repo.rotateWebhookSecret(scope.companyId, id: endpoint.id)
                onNewSecret(replaced.secret_once)
            }
        }
    }

    /// A label only when something is wrong; a working connection says when it last delivered.
    @ViewBuilder
    private var health: some View {
        switch ConnectionHealth(endpoint) {
        case .healthy:
            let line = timedText(locale: appLocale) { time in
                AppStrings.translate(
                    appLocale,
                    "webhooks.lastSuccess",
                    ["when": time(endpoint.last_success_at)]
                )
            }
            ReadOnlyLine(line.visible).spokenAs(line)
        case .never:
            ReadOnlyLine(words("webhooks.statusNeverUsed"))
        case .paused:
            StatusPill(label: words("webhooks.statusPaused"), tone: .neutral)
        case .failing:
            StatusPill(label: words("webhooks.statusFailing"), tone: .warn)
            ReadOnlyLine(words("webhooks.failingBody"))
        case .stopped:
            StatusPill(label: words("webhooks.statusStopped"), tone: .bad)
            ReadOnlyLine(words(refusedAddressKey ?? "webhooks.stoppedBody"))
        }
    }

    private var buttons: some View {
        WrappingRows(spacing: 8) {
            Button(words("webhooks.editAction"), action: onEdit)
                .buttonStyle(.secondary)
                .controlSize(.small)
            if !endpoint.active && refusedAddressKey == nil {
                Button(words("webhooks.resumeAction")) { setActive(true) }
                    .buttonStyle(.secondary)
                    .controlSize(.small)
            }
            if refusedAddressKey == nil {
                Button(words(isTesting ? "webhooks.testSending" : "webhooks.testAction"), action: sendTest)
                    .buttonStyle(.secondary)
                    .controlSize(.small)
                    .disabled(isTesting)
            }
        }
    }

    private var menu: some View {
        Menu {
            RecordMenuContent(
                actions: [
                    RecordAction(id: "deliveries", labelKey: "webhooks.deliveriesAction", group: .primary),
                    RecordAction(
                        id: "pause",
                        labelKey: "webhooks.pauseAction",
                        group: .primary,
                        allowed: endpoint.active
                    ),
                    RecordAction(id: "new-secret", labelKey: "webhooks.rotateAction", group: .primary),
                    RecordAction(
                        id: "delete",
                        labelKey: "webhooks.deleteAction",
                        group: .danger,
                        destructive: true
                    ),
                ],
                onSelect: { action, _ in
                    switch action {
                    case "deliveries": showsDeliveries = true
                    case "pause": setActive(false)
                    case "new-secret": isReplacingSecret = true
                    default: isRemoving = true
                    }
                }
            )
        } label: {
            Image(systemName: "ellipsis")
                .font(.scaled(IconSize.small, weight: .semibold))
                .foregroundStyle(BrandColor.muted600)
                .frame(width: 44, height: 44, alignment: .trailing)
                .contentShape(Rectangle())
        }
        .accessibilityLabel(AppStrings.translate(appLocale, "recordMenu.moreActionsFor", ["name": name]))
    }

    private func run(_ work: @MainActor @escaping () async throws -> Void) {
        Task {
            do {
                try await work()
            } catch {
                scope.showMessage(webhookErrorText(error, appLocale))
            }
        }
    }

    private func setActive(_ active: Bool) {
        run {
            _ = try await scope.repo.updateWebhookEndpoint(
                scope.companyId,
                id: endpoint.id,
                body: UpdateWebhookEndpointBody(active: active)
            )
            onChanged()
        }
    }

    private func sendTest() {
        isTesting = true
        run {
            defer { isTesting = false }
            let answer = try await scope.repo.testWebhookEndpoint(scope.companyId, id: endpoint.id)
            if answer.ok {
                scope.showMessage(words("webhooks.testOk"))
            } else if answer.reason == "timeout" {
                scope.showMessage(words("webhooks.testTimeout"))
            } else if let status = answer.status {
                scope.showMessage(
                    AppStrings.translate(appLocale, "webhooks.testRefused", ["status": "\(status)"])
                )
            } else {
                scope.showMessage(words("webhooks.testUnreachable"))
            }
        }
    }
}

@MainActor
struct DeliveriesView: View {
    let scope: SettingsScope
    let endpointId: String
    let onHide: () -> Void

    @State private var deliveries: [WebhookDelivery]?
    @State private var failed: String?
    @State private var showsAll = false

    @Environment(\.appLocale) private var appLocale

    private func words(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text(words("webhooks.deliveriesTitle"))
                    .font(.golos(14, weight: .semibold))
                    .foregroundStyle(BrandColor.ink)
                Spacer(minLength: 8)
                Button(words("webhooks.deliveriesHide"), action: onHide)
                    .buttonStyle(.secondary)
                    .controlSize(.small)
            }
            .frame(minHeight: 44)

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
        }
    }

    private func row(_ delivery: WebhookDelivery) -> some View {
        let type = delivery.event_type
        return HStack(alignment: .firstTextBaseline, spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(eventTypes.contains(type) ? words(eventLabelKey(type)) : type)
                    .font(.golos(14))
                    .foregroundStyle(BrandColor.ink)
                ReadOnlyLine(outcome(delivery))
            }
            Spacer(minLength: 0)
            if let at = delivery.created_at {
                ReadOnlyLine(relativeTime(at)).exactTime(at)
            }
        }
        .padding(.vertical, 10)
    }

    private func outcome(_ delivery: WebhookDelivery) -> String {
        let status = words(deliveryStatusKey(delivery.status))
        guard delivery.status != "succeeded", let answer = delivery.response_status else { return status }
        return status + ". " + AppStrings.translate(appLocale, "webhooks.deliveryAnswered", ["status": "\(answer)"])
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

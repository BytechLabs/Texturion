package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Pause
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.CreateWebhookEndpointBody
import com.loonext.android.core.model.UpdateWebhookEndpointBody
import com.loonext.android.core.model.WebhookDelivery
import com.loonext.android.core.model.WebhookEndpoint
import com.loonext.android.core.model.WebhookEndpointList
import com.loonext.android.core.net.ApiException
import com.loonext.android.features.tasks.warningInk
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.ItemRow
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadErrorVariant
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.PaperCard
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.SkeletonList
import com.loonext.android.ui.common.TimedText
import com.loonext.android.ui.common.announcesChanges
import com.loonext.android.ui.common.spokenAs
import com.loonext.android.ui.common.timedText
import com.loonext.android.ui.common.userMessage
import com.loonext.android.ui.common.valueOrNull
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

/** Every event the server sends, in its own order. */
private val EVENT_TYPES = listOf(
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
)

private const val DELIVERIES_AT_FIRST = 10
private const val REFUSED_ADDRESS = "webhooks.urlError."

/** "Paused" is the customer's decision and "stopped" is ours. */
private enum class Health { HEALTHY, NEVER, FAILING, PAUSED, STOPPED }

private fun healthOf(endpoint: WebhookEndpoint): Health = when {
    !endpoint.active && endpoint.disabledReason != null -> Health.STOPPED
    !endpoint.active -> Health.PAUSED
    endpoint.consecutiveFailures > 0 -> Health.FAILING
    endpoint.lastSuccessAt != null -> Health.HEALTHY
    else -> Health.NEVER
}

/** The rule an address broke, when that is why we stopped. Only a new address fixes it. */
private fun refusedAddressKey(endpoint: WebhookEndpoint): String? =
    endpoint.disabledReason?.takeIf { !endpoint.active && it.startsWith(REFUSED_ADDRESS) }

private fun nameOf(endpoint: WebhookEndpoint) = endpoint.description?.ifBlank { null } ?: endpoint.url

/** The ones that need somebody come first, the worst before the rest. */
private fun inOrder(endpoints: List<WebhookEndpoint>) = endpoints.sortedBy {
    when (healthOf(it)) {
        Health.STOPPED -> 0
        Health.FAILING -> 1
        else -> 2
    }
}

/** Mirrors `webhookEventLabelKey` in packages/shared. */
private fun eventLabelKey(type: String): String {
    val camel = Regex("""\.(\w)""").replace(type) { it.groupValues[1].uppercase() }
    return "webhooks.event.$camel"
}

/** The server answers a refused address with the catalogue key of the reason. */
private fun refusedAddressKey(cause: Exception): String? =
    (cause as? ApiException)?.message?.takeIf { it.startsWith(REFUSED_ADDRESS) }

private fun problemText(cause: Exception, locale: String): String =
    refusedAddressKey(cause)?.let { AppStrings.translate(locale, it) } ?: cause.userMessage(locale)

/** What is open over the page. One at a time: each takes the place of the one before. */
private enum class ConnectionPanel { Add, Details, Edit, Deliveries, NewSecret, Remove }

private class TestAnswer(val isOk: Boolean, val text: String)

/** The list, what is open over it, and what is being done. An action outlives a sheet swiped away. */
@Stable
private class Connections(
    private val scope: SettingsScope,
    private val locale: String,
    private val coroutines: CoroutineScope,
) {
    var state by mutableStateOf<LoadState<WebhookEndpointList>>(LoadState.Loading)
        private set
    var panel by mutableStateOf<ConnectionPanel?>(null)
        private set
    /** The connection [panel] is about. Null while one is added. */
    var openId by mutableStateOf<String?>(null)
        private set
    var newSecret by mutableStateOf<String?>(null)
    var showsDeveloper by mutableStateOf(false)
    var isBusy by mutableStateOf(false)
        private set
    var error by mutableStateOf<String?>(null)
        private set
    var testingId by mutableStateOf<String?>(null)
        private set
    var testAnswer by mutableStateOf<TestAnswer?>(null)
        private set

    private fun say(key: String, vars: Map<String, String> = emptyMap()) = AppStrings.translate(locale, key, vars)

    suspend fun load() {
        try {
            state = LoadState.Ready(scope.repo.webhookEndpoints(scope.companyId))
        } catch (cause: CancellationException) {
            throw cause
        } catch (cause: Exception) {
            if (state is LoadState.Ready) scope.showMessage(cause.userMessage(locale))
            else state = LoadState.Failed(cause.userMessage(locale))
        }
    }

    fun retry() {
        coroutines.launch { load() }
    }

    fun open(next: ConnectionPanel, id: String? = openId) {
        if (panel == null) {
            testAnswer = null
            showsDeveloper = false
        }
        error = null
        openId = id
        panel = next
    }

    fun close() {
        panel = null
    }

    private fun change(edit: (List<WebhookEndpoint>) -> List<WebhookEndpoint>) {
        val list = state.valueOrNull() ?: return
        state = LoadState.Ready(list.copy(endpoints = edit(list.endpoints)))
    }

    private fun show(changed: WebhookEndpoint) = change { all -> all.map { if (it.id == changed.id) changed else it } }

    /** A failure is said where it was pressed, or on the page once that is closed. */
    private fun act(work: suspend () -> Unit) {
        if (isBusy) return
        isBusy = true
        error = null
        val id = openId
        coroutines.launch {
            try {
                work()
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                val text = problemText(cause, locale)
                if (panel != null && openId == id) error = text else scope.showMessage(text)
            } finally {
                isBusy = false
            }
        }
    }

    fun setActive(endpoint: WebhookEndpoint, active: Boolean) = act {
        val body = UpdateWebhookEndpointBody(active = active)
        show(scope.repo.updateWebhookEndpoint(scope.companyId, endpoint.id, body).endpoint)
    }

    fun replaceSecret(endpoint: WebhookEndpoint) = act {
        newSecret = scope.repo.rotateWebhookSecret(scope.companyId, endpoint.id).secretOnce
        close()
    }

    fun remove(endpoint: WebhookEndpoint) = act {
        scope.repo.deleteWebhookEndpoint(scope.companyId, endpoint.id)
        change { all -> all.filterNot { it.id == endpoint.id } }
        close()
    }

    fun add(body: CreateWebhookEndpointBody, onRefused: (key: String) -> Unit) = save(onRefused) {
        newSecret = scope.repo.createWebhookEndpoint(scope.companyId, body).secretOnce
        close()
        load()
    }

    fun edit(endpoint: WebhookEndpoint, body: UpdateWebhookEndpointBody, onRefused: (key: String) -> Unit) =
        save(onRefused) {
            val (after) = scope.repo.updateWebhookEndpoint(scope.companyId, endpoint.id, body)
            show(after)
            close()
            scope.showMessage(say(if (after.active && !endpoint.active) "webhooks.savedAndOn" else "webhooks.saved"))
        }

    private fun save(onRefused: (key: String) -> Unit, work: suspend () -> Unit) = act {
        try {
            work()
        } catch (cause: ApiException) {
            onRefused(refusedAddressKey(cause) ?: throw cause)
        }
    }

    fun sendTest(endpoint: WebhookEndpoint) {
        testingId = endpoint.id
        testAnswer = null
        coroutines.launch {
            val answer = try {
                val result = scope.repo.testWebhookEndpoint(scope.companyId, endpoint.id)
                val key = when {
                    result.ok -> "webhooks.testOk"
                    result.reason == "timeout" -> "webhooks.testTimeout"
                    result.status == null -> "webhooks.testUnreachable"
                    else -> "webhooks.testRefused"
                }
                TestAnswer(result.ok, say(key, mapOf("status" to result.status.toString())))
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                TestAnswer(false, problemText(cause, locale))
            }
            if (testingId == endpoint.id) testingId = null
            if (panel != null && openId == endpoint.id) testAnswer = answer else scope.showMessage(answer.text)
        }
    }
}

/**
 * #243 — Connections, written for the owner who was told "connect it to the scheduling app"
 * rather than for the developer they hired. Parity with the web's /settings/webhooks.
 */
@Composable
fun WebhooksSection(scope: SettingsScope) {
    val locale = LocalAppLocale.current
    val coroutines = rememberCoroutineScope()
    val connections = remember(scope, locale) { Connections(scope, locale, coroutines) }

    LaunchedEffect(connections) { connections.load() }

    when (val current = connections.state) {
        is LoadState.Loading -> SettingsSectionSkeleton(cards = 1)
        is LoadState.Failed -> LoadError(
            current.message,
            onRetry = connections::retry,
            modifier = Modifier.padding(vertical = 48.dp),
        )

        is LoadState.Ready -> {
            val (endpoints, cap) = current.value
            val limit = t("webhooks.capReached", "count" to cap.toString()).takeIf { cap > 0 && endpoints.size >= cap }
            val add = { connections.open(ConnectionPanel.Add, id = null) }

            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                ReadOnlyLine(t("webhooks.intro"), DeveloperPageMargin.padding(bottom = 4.dp))

                connections.newSecret?.let { secret ->
                    ShownOnceCard(
                        title = t("webhooks.secretTitle"),
                        body = t("webhooks.secretBody"),
                        secret = secret,
                        copyLabel = t("webhooks.secretCopy"),
                        copiedLabel = t("webhooks.secretCopied"),
                        doneLabel = t("webhooks.secretDone"),
                        onDone = { connections.newSecret = null },
                    )
                }

                if (endpoints.isEmpty()) {
                    SettingsCard(title = t("webhooks.empty")) {
                        ReadOnlyLine(t("webhooks.emptyBody"))
                        SecondaryButton(onClick = add, modifier = Modifier.padding(top = 12.dp)) {
                            Text(t("webhooks.addAction"))
                        }
                    }
                } else {
                    PaperCard(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp)) {
                        Column(Modifier.padding(horizontal = 16.dp, vertical = 6.dp)) {
                            inOrder(endpoints).forEachIndexed { index, endpoint ->
                                if (index > 0) RowDivider()
                                ConnectionRow(endpoint) { connections.open(ConnectionPanel.Details, endpoint.id) }
                            }
                        }
                    }
                    AddAnotherButton(t("webhooks.addAction"), limit, add)
                }

                DeveloperGuideButton()
            }

            OpenPanel(scope, connections, endpoints.find { it.id == connections.openId })
        }
    }
}

@Composable
private fun ConnectionRow(endpoint: WebhookEndpoint, onOpen: () -> Unit) {
    val health = healthOf(endpoint)
    ItemRow(
        title = nameOf(endpoint),
        detail = if (health == Health.NEVER) plain(t("webhooks.statusNeverUsed")) else null,
        state = { StateSign(health) },
        onOpen = onOpen,
    )
}

/** The same sign on the row and in what it opens. Only "stopped" waits for somebody. */
@Composable
private fun StateSign(health: Health) = when (health) {
    Health.STOPPED ->
        StatusPill(t("webhooks.statusStopped"), PillTone.Warn, icon = Icons.Outlined.WarningAmber)
    Health.FAILING ->
        StatusPill(t("webhooks.statusFailing"), PillTone.Neutral, icon = Icons.Outlined.Refresh)
    Health.PAUSED ->
        StatusPill(t("webhooks.statusPaused"), PillTone.Neutral, icon = Icons.Outlined.Pause)
    Health.HEALTHY, Health.NEVER -> Unit
}

/** The sheet or question that is open. [endpoint] is null while one is added. */
@Composable
private fun OpenPanel(scope: SettingsScope, connections: Connections, endpoint: WebhookEndpoint?) {
    val panel = connections.panel ?: return
    if (endpoint == null && panel != ConnectionPanel.Add) return
    val back = { connections.open(ConnectionPanel.Details) }

    when (panel) {
        ConnectionPanel.NewSecret -> ConfirmDialog(
            title = t("webhooks.rotateTitle"),
            body = t("webhooks.rotateBody"),
            confirmLabel = t("webhooks.rotateConfirm"),
            dismissLabel = t("webhooks.cancelAction"),
            pending = connections.isBusy,
            error = connections.error,
            onConfirm = { endpoint?.let(connections::replaceSecret) },
            onDismiss = connections::close,
        )
        ConnectionPanel.Remove -> ConfirmDialog(
            title = t("webhooks.deleteTitle", "name" to endpoint?.let(::nameOf).orEmpty()),
            body = t("webhooks.deleteBody"),
            confirmLabel = t("webhooks.deleteConfirm"),
            dismissLabel = t("webhooks.keepIt"),
            destructive = true,
            pending = connections.isBusy,
            error = connections.error,
            onConfirm = { endpoint?.let(connections::remove) },
            onDismiss = connections::close,
        )
        else -> SettingSheet(
            title = when (panel) {
                ConnectionPanel.Add -> t("webhooks.addTitle")
                ConnectionPanel.Edit -> t("webhooks.editTitle")
                ConnectionPanel.Deliveries -> t("webhooks.deliveriesTitle")
                else -> endpoint?.let(::nameOf).orEmpty()
            },
            // Elsewhere it is in Edit. Here only when it is what is wrong.
            body = endpoint
                ?.takeIf { panel == ConnectionPanel.Details && nameOf(it) != it.url && refusedAddressKey(it) != null }
                ?.let { plain(it.url) },
            onDismiss = connections::close,
            onBack = back.takeIf { panel == ConnectionPanel.Edit || panel == ConnectionPanel.Deliveries },
            closesOnTouch = panel != ConnectionPanel.Add && panel != ConnectionPanel.Edit,
        ) {
            when {
                endpoint == null -> ConnectionForm(connections, null, onCancel = connections::close)
                panel == ConnectionPanel.Edit -> ConnectionForm(connections, endpoint, onCancel = back)
                panel == ConnectionPanel.Deliveries -> Deliveries(scope, endpoint, onBack = back)
                else -> ConnectionDetails(connections, endpoint)
            }
        }
    }
}

/** How a connection is doing, the one thing it needs, and the rest it can do. */
@Composable
private fun ConnectionDetails(connections: Connections, endpoint: WebhookEndpoint) {
    val refusedAddress = refusedAddressKey(endpoint)
    val isTesting = connections.testingId == endpoint.id
    val answer = connections.testAnswer

    HealthLine(endpoint, refusedAddress)
    InlineError(connections.error, Modifier.announcesChanges())
    if (!endpoint.active) {
        Button(
            enabled = !connections.isBusy,
            onClick = {
                if (refusedAddress != null) connections.open(ConnectionPanel.Edit)
                else connections.setActive(endpoint, true)
            },
            modifier = Modifier.padding(top = 16.dp),
        ) { Text(t(if (refusedAddress != null) "webhooks.changeAddress" else "webhooks.resumeAction")) }
    }
    Spacer(Modifier.height(12.dp))

    val action = @Composable { key: String, modifier: Modifier, onOpen: () -> Unit ->
        RowDivider(modifier)
        ItemRow(t(key), modifier, enabled = !connections.isBusy, onOpen = onOpen)
    }
    if (refusedAddress == null) action("webhooks.editAction", Modifier) { connections.open(ConnectionPanel.Edit) }
    if (endpoint.active) action("webhooks.pauseAction", Modifier) { connections.setActive(endpoint, false) }
    RowDivider()
    ItemRow(t("webhooks.forDeveloper"), isExpanded = connections.showsDeveloper) {
        connections.showsDeveloper = !connections.showsDeveloper
    }
    if (connections.showsDeveloper) {
        val inset = Modifier.padding(start = 16.dp)
        if (refusedAddress == null) {
            RowDivider(inset)
            ItemRow(
                title = t(if (isTesting) "webhooks.testSending" else "webhooks.testAction"),
                modifier = inset.announcesChanges(),
                detail = answer?.let { plain(it.text) },
                detailLines = Int.MAX_VALUE,
                enabled = !isTesting && !connections.isBusy,
                state = if (answer?.isOk == false) {
                    {
                        Icon(
                            Icons.Outlined.WarningAmber,
                            contentDescription = null,
                            tint = warningInk(),
                            modifier = Modifier.size(IconSize.Small),
                        )
                    }
                } else {
                    null
                },
                onOpen = { connections.sendTest(endpoint) },
            )
        }
        action("webhooks.deliveriesAction", inset) { connections.open(ConnectionPanel.Deliveries) }
        action("webhooks.rotateAction", inset) { connections.open(ConnectionPanel.NewSecret) }
    }
    action("webhooks.deleteAction", Modifier) { connections.open(ConnectionPanel.Remove) }
}

/** Its sign, and one line on how it is doing. A paused one needs only the sign. */
@Composable
private fun HealthLine(endpoint: WebhookEndpoint, refusedAddress: String?) {
    val health = healthOf(endpoint)
    val sentence = @Composable { key: String ->
        Text(
            t(key),
            style = MaterialTheme.typography.bodyMedium,
            modifier = Modifier.padding(top = 8.dp),
        )
    }
    val quiet = @Composable { line: TimedText ->
        Text(
            line.visible,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.spokenAs(line),
        )
    }
    StateSign(health)
    when (health) {
        Health.HEALTHY -> quiet(timedText { time -> t("webhooks.lastSuccess", "when" to time(endpoint.lastSuccessAt)) })
        Health.NEVER -> quiet(plain(t("webhooks.statusNeverUsed")))
        Health.FAILING -> sentence("webhooks.failingBody")
        Health.STOPPED -> sentence(refusedAddress ?: "webhooks.stoppedBody")
        Health.PAUSED -> Unit
    }
}

/** Adds a connection, or edits [endpoint] when there is one. */
@Composable
private fun ConnectionForm(connections: Connections, endpoint: WebhookEndpoint?, onCancel: () -> Unit) {
    val sentEverything = endpoint == null || endpoint.events.containsAll(EVENT_TYPES)
    var url by remember { mutableStateOf(endpoint?.url.orEmpty()) }
    var name by remember { mutableStateOf(endpoint?.description.orEmpty()) }
    var sendsEverything by remember { mutableStateOf(sentEverything) }
    var picked by remember { mutableStateOf(endpoint?.events.orEmpty().takeUnless { sentEverything }.orEmpty()) }
    var showsEvents by remember { mutableStateOf(false) }
    var refusedAddress by remember { mutableStateOf(endpoint?.let { refusedAddressKey(it) }) }
    val addressFocus = remember { FocusRequester() }
    val addressInView = remember { BringIntoViewRequester() }

    LaunchedEffect(refusedAddress) {
        if (refusedAddress == null) return@LaunchedEffect
        addressFocus.requestFocus()
        addressInView.bringIntoView()
    }

    fun save() {
        refusedAddress = null
        val events = if (sendsEverything) EVENT_TYPES else picked
        val onRefused = { key: String -> refusedAddress = key }
        if (endpoint == null) {
            connections.add(CreateWebhookEndpointBody(url.trim(), events, name.trim()), onRefused)
            return
        }
        val body = UpdateWebhookEndpointBody(
            url = url.trim(),
            // This list can be older than the server's, so sending it back unchanged could drop events.
            events = events.takeUnless { sentEverything && sendsEverything },
            description = name.trim(),
        )
        connections.edit(endpoint, body, onRefused)
    }

    OutlinedTextField(
        value = url,
        onValueChange = {
            url = it
            refusedAddress = null
        },
        label = { Text(t("webhooks.urlLabel")) },
        placeholder = { Text("https://") },
        singleLine = true,
        isError = refusedAddress != null,
        supportingText = refusedAddress?.let { key -> { RefusedHelp(t(key), Icons.Outlined.WarningAmber) } },
        keyboardOptions = KeyboardOptions(autoCorrectEnabled = false, keyboardType = KeyboardType.Uri),
        modifier = Modifier.fillMaxWidth().bringIntoViewRequester(addressInView).focusRequester(addressFocus),
    )
    OutlinedTextField(
        value = name,
        onValueChange = { name = it },
        label = { Text(t("webhooks.nameLabel")) },
        placeholder = { Text(t("webhooks.namePlaceholder")) },
        singleLine = true,
        modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
    )
    ItemRow(
        title = t("webhooks.eventsLabel"),
        value = if (sendsEverything) {
            t("webhooks.everything")
        } else {
            val total = EVENT_TYPES.union(picked).size
            t("webhooks.eventsSome", "count" to picked.size.toString(), "total" to total.toString())
        },
        isExpanded = showsEvents,
        onOpen = { showsEvents = !showsEvents },
    )
    if (showsEvents) {
        LabeledSwitchRow(
            label = t("webhooks.sendEverything"),
            checked = sendsEverything,
            onCheckedChange = { sendsEverything = it },
        )
        if (!sendsEverything) {
            EVENT_TYPES.forEach { type ->
                CheckRow(
                    label = t(eventLabelKey(type)),
                    checked = type in picked,
                    onCheckedChange = { on -> picked = if (on) picked + type else picked - type },
                )
            }
        }
    }

    InlineError(connections.error, Modifier.announcesChanges())
    ButtonFlow(Modifier.padding(top = 12.dp)) {
        Button(
            enabled = !connections.isBusy && url.isNotBlank() && (sendsEverything || picked.isNotEmpty()),
            onClick = ::save,
        ) { Text(t(if (connections.isBusy) "webhooks.savingAction" else "webhooks.saveAction")) }
        SecondaryButton(onClick = onCancel) { Text(t("webhooks.cancelAction")) }
    }
}

@Composable
private fun Deliveries(scope: SettingsScope, endpoint: WebhookEndpoint, onBack: () -> Unit) {
    val locale = LocalAppLocale.current
    var refreshKey by remember { mutableIntStateOf(0) }
    var state by remember { mutableStateOf<LoadState<List<WebhookDelivery>>>(LoadState.Loading) }
    var showsAll by remember { mutableStateOf(false) }

    LaunchedEffect(endpoint.id, refreshKey) {
        state = try {
            LoadState.Ready(scope.repo.webhookDeliveries(scope.companyId, endpoint.id).deliveries)
        } catch (cause: CancellationException) {
            throw cause
        } catch (cause: Exception) {
            LoadState.Failed(cause.userMessage(locale))
        }
    }

    var hasMore = false
    when (val current = state) {
        is LoadState.Loading -> SkeletonList(rows = 3, avatar = false, rowPadding = PaddingValues(vertical = 10.dp))
        is LoadState.Failed -> LoadError(
            current.message,
            onRetry = {
                state = LoadState.Loading
                refreshKey++
            },
            variant = LoadErrorVariant.Inline,
        )
        is LoadState.Ready -> {
            val shown = if (showsAll) current.value else current.value.take(DELIVERIES_AT_FIRST)
            if (shown.isEmpty()) ReadOnlyLine(t("webhooks.deliveriesEmpty"))
            shown.forEachIndexed { index, delivery ->
                if (index > 0) RowDivider()
                DeliveryRow(delivery, isOn = endpoint.active)
            }
            hasMore = shown.size < current.value.size
        }
    }
    ButtonFlow(Modifier.padding(top = 12.dp)) {
        if (hasMore) {
            SecondaryButton(onClick = { showsAll = true }, compact = true) { Text(t("webhooks.deliveriesMore")) }
        }
        SecondaryButton(onClick = onBack, compact = true) { Text(t("common.back")) }
    }
}

/** One that arrived needs only its time. The rest say how they stand and what the app answered. */
@Composable
private fun DeliveryRow(delivery: WebhookDelivery, isOn: Boolean) {
    val hasArrived = delivery.status == "succeeded"
    val answer = delivery.responseStatus?.takeUnless { hasArrived }
        ?.let { t("webhooks.deliveryAnswered", "status" to it.toString()) }
    val at = delivery.createdAt?.let { iso -> timedText { time -> time(iso) } }
    ItemRow(
        title = if (delivery.eventType in EVENT_TYPES) t(eventLabelKey(delivery.eventType)) else delivery.eventType,
        modifier = Modifier.semantics(mergeDescendants = true) {},
        detail = answer?.let(::plain),
        value = at?.visible,
        valueSpoken = at?.spoken,
        state = if (hasArrived) null else ({ DeliveryState(delivery, isOn) }),
    )
}

@Composable
private fun DeliveryState(delivery: WebhookDelivery, isOn: Boolean) = when {
    // Nothing goes out while the connection is off, whatever was still waiting.
    delivery.status == "failed" || !isOn ->
        StatusPill(t("webhooks.deliveryFailed"), PillTone.Warn, icon = Icons.Outlined.WarningAmber)
    // One that was never tried has nothing to retry yet.
    delivery.status == "pending" && delivery.attempts > 0 ->
        StateSign(Health.FAILING)
    else -> StatusPill(t("webhooks.deliveryDelivering"), PillTone.Neutral)
}

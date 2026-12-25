package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.MoreHoriz
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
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
import com.loonext.android.ui.common.ActionGroup
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadErrorVariant
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.RecordAction
import com.loonext.android.ui.common.RecordMenu
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.SkeletonList
import com.loonext.android.ui.common.relativeTime
import com.loonext.android.ui.common.spokenAs
import com.loonext.android.ui.common.spokenTimeOf
import com.loonext.android.ui.common.timedText
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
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

private const val NEW_CONNECTION = "new"
private const val DELIVERIES_AT_FIRST = 10

private const val DELIVERIES = "deliveries"
private const val PAUSE = "pause"
private const val NEW_SECRET = "new-secret"
private const val REMOVE = "delete"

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
    endpoint.disabledReason?.takeIf { !endpoint.active && it.startsWith("webhooks.urlError.") }

/** Mirrors `webhookEventLabelKey` in packages/shared. */
private fun eventLabelKey(type: String): String {
    val camel = Regex("""\.(\w)""").replace(type) { it.groupValues[1].uppercase() }
    return "webhooks.event.$camel"
}

private fun deliveryStatusKey(status: String): String = when (status) {
    "succeeded" -> "webhooks.deliverySucceeded"
    "failed" -> "webhooks.deliveryFailed"
    "delivering" -> "webhooks.deliveryDelivering"
    else -> "webhooks.deliveryPending"
}

/** The server answers a refused address with the catalogue key of the reason. */
private fun webhookErrorText(cause: Exception, locale: String): String {
    val message = cause.userMessage(locale)
    return AppStrings.table(locale)[message] ?: message
}

/**
 * #243 — Connections, written for the owner who was told "connect it to the scheduling app"
 * rather than for the developer they hired. Parity with the web's /settings/webhooks.
 */
@Composable
fun WebhooksSection(scope: SettingsScope) {
    val locale = LocalAppLocale.current
    var refreshKey by remember { mutableIntStateOf(0) }
    var state by remember { mutableStateOf<LoadState<WebhookEndpointList>>(LoadState.Loading) }
    // One form at a time: the id of the connection being edited, or NEW_CONNECTION.
    var openForm by remember { mutableStateOf<String?>(null) }
    var newSecret by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(scope.companyId, refreshKey) {
        try {
            state = LoadState.Ready(scope.repo.webhookEndpoints(scope.companyId))
        } catch (cause: CancellationException) {
            throw cause
        } catch (cause: Exception) {
            if (state is LoadState.Ready) scope.showMessage(cause.userMessage(locale))
            else state = LoadState.Failed(cause.userMessage(locale))
        }
    }

    val form = @Composable { endpoint: WebhookEndpoint? ->
        ConnectionForm(
            scope = scope,
            endpoint = endpoint,
            onClose = { openForm = null },
            onSaved = { secret ->
                openForm = null
                secret?.let { newSecret = it }
                refreshKey++
            },
        )
    }

    when (val current = state) {
        is LoadState.Loading -> SettingsSectionSkeleton(cards = 1)
        is LoadState.Failed -> LoadError(
            current.message,
            onRetry = { refreshKey++ },
            modifier = Modifier.padding(vertical = 48.dp),
        )

        is LoadState.Ready -> {
            val (endpoints, cap) = current.value
            val limit = t("webhooks.capReached", "count" to cap.toString()).takeIf { cap > 0 && endpoints.size >= cap }

            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                ReadOnlyLine(t("webhooks.intro"), DeveloperPageMargin.padding(bottom = 4.dp))

                newSecret?.let { secret ->
                    ShownOnceCard(
                        title = t("webhooks.secretTitle"),
                        body = t("webhooks.secretBody"),
                        secret = secret,
                        copyLabel = t("webhooks.secretCopy"),
                        copiedLabel = t("webhooks.secretCopied"),
                        doneLabel = t("webhooks.secretDone"),
                        onDone = { newSecret = null },
                    )
                }

                endpoints.forEach { endpoint ->
                    if (openForm == endpoint.id) {
                        form(endpoint)
                    } else {
                        ConnectionCard(
                            scope = scope,
                            endpoint = endpoint,
                            onEdit = { openForm = endpoint.id },
                            onChanged = { refreshKey++ },
                            onNewSecret = { newSecret = it },
                        )
                    }
                }

                when {
                    openForm == NEW_CONNECTION -> form(null)
                    endpoints.isEmpty() -> SettingsCard(title = t("webhooks.empty")) {
                        ReadOnlyLine(t("webhooks.emptyBody"))
                        SecondaryButton(
                            onClick = { openForm = NEW_CONNECTION },
                            modifier = Modifier.padding(top = 12.dp),
                        ) { Text(t("webhooks.addAction")) }
                    }
                    openForm == null -> AddAnotherButton(t("webhooks.addAction"), limit) { openForm = NEW_CONNECTION }
                }

                DeveloperGuideButton()
            }
        }
    }
}

/** Adds a connection, or edits [endpoint] when there is one. [onSaved] gets a new connection's key. */
@Composable
private fun ConnectionForm(
    scope: SettingsScope,
    endpoint: WebhookEndpoint?,
    onClose: () -> Unit,
    onSaved: (secret: String?) -> Unit,
) {
    val locale = LocalAppLocale.current
    val coroutineScope = rememberCoroutineScope()
    val sentEverything = endpoint == null || endpoint.events.containsAll(EVENT_TYPES)
    var url by remember { mutableStateOf(endpoint?.url.orEmpty()) }
    var name by remember { mutableStateOf(endpoint?.description.orEmpty()) }
    var sendsEverything by remember { mutableStateOf(sentEverything) }
    var picked by remember { mutableStateOf(endpoint?.events.orEmpty().takeUnless { sentEverything }.orEmpty()) }
    var isSaving by remember { mutableStateOf(false) }

    val saved = t("webhooks.saved")
    val savedAndOn = t("webhooks.savedAndOn")

    suspend fun save(): String? {
        val events = if (sendsEverything) EVENT_TYPES else picked
        if (endpoint == null) {
            return scope.repo.createWebhookEndpoint(
                scope.companyId,
                CreateWebhookEndpointBody(url = url.trim(), events = events, description = name.trim()),
            ).secretOnce
        }
        val (after) = scope.repo.updateWebhookEndpoint(
            scope.companyId,
            endpoint.id,
            UpdateWebhookEndpointBody(
                url = url.trim(),
                // This list can be older than the server's, so sending it back unchanged could drop events.
                events = events.takeUnless { sentEverything && sendsEverything },
                description = name.trim(),
            ),
        )
        scope.showMessage(if (after.active && !endpoint.active) savedAndOn else saved)
        return null
    }

    SettingsCard(
        title = t(if (endpoint == null) "webhooks.addTitle" else "webhooks.editTitle"),
        anchor = "webhook-add",
    ) {
        OutlinedTextField(
            value = url,
            onValueChange = { url = it },
            label = { Text(t("webhooks.urlLabel")) },
            placeholder = { Text("https://") },
            singleLine = true,
            keyboardOptions = KeyboardOptions(autoCorrectEnabled = false, keyboardType = KeyboardType.Uri),
            modifier = Modifier.fillMaxWidth(),
        )
        OutlinedTextField(
            value = name,
            onValueChange = { name = it },
            label = { Text(t("webhooks.nameLabel")) },
            placeholder = { Text(t("webhooks.namePlaceholder")) },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
        )
        LabeledSwitchRow(
            label = t("webhooks.sendEverything"),
            checked = sendsEverything,
            onCheckedChange = { sendsEverything = it },
        )
        if (!sendsEverything) {
            Text(
                t("webhooks.eventsLabel"),
                style = MaterialTheme.typography.titleSmall,
                modifier = Modifier.padding(top = 8.dp),
            )
            EVENT_TYPES.forEach { type ->
                CheckRow(
                    label = t(eventLabelKey(type)),
                    checked = type in picked,
                    onCheckedChange = { on -> picked = if (on) picked + type else picked - type },
                )
            }
        }

        Row(Modifier.padding(top = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(
                enabled = !isSaving && url.isNotBlank() && (sendsEverything || picked.isNotEmpty()),
                onClick = {
                    isSaving = true
                    coroutineScope.launch {
                        try {
                            onSaved(save())
                        } catch (cause: CancellationException) {
                            throw cause
                        } catch (cause: Exception) {
                            scope.showMessage(webhookErrorText(cause, locale))
                        } finally {
                            isSaving = false
                        }
                    }
                },
            ) { Text(t(if (isSaving) "webhooks.savingAction" else "webhooks.saveAction")) }
            SecondaryButton(onClick = onClose) { Text(t("webhooks.cancelAction")) }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ConnectionCard(
    scope: SettingsScope,
    endpoint: WebhookEndpoint,
    onEdit: () -> Unit,
    onChanged: () -> Unit,
    onNewSecret: (String) -> Unit,
) {
    val locale = LocalAppLocale.current
    val coroutineScope = rememberCoroutineScope()
    var isRemoving by remember { mutableStateOf(false) }
    var isReplacingSecret by remember { mutableStateOf(false) }
    var showsDeliveries by remember { mutableStateOf(false) }
    var isTesting by remember { mutableStateOf(false) }

    val name = endpoint.description ?: endpoint.url
    val health = healthOf(endpoint)
    val refusedAddress = refusedAddressKey(endpoint)

    fun run(work: suspend () -> Unit) {
        coroutineScope.launch {
            try {
                work()
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                scope.showMessage(webhookErrorText(cause, locale))
            }
        }
    }

    fun setActive(active: Boolean) = run {
        scope.repo.updateWebhookEndpoint(scope.companyId, endpoint.id, UpdateWebhookEndpointBody(active = active))
        onChanged()
    }

    fun sendTest() {
        isTesting = true
        run {
            try {
                val answer = scope.repo.testWebhookEndpoint(scope.companyId, endpoint.id)
                val key = when {
                    answer.ok -> "webhooks.testOk"
                    answer.reason == "timeout" -> "webhooks.testTimeout"
                    answer.status == null -> "webhooks.testUnreachable"
                    else -> "webhooks.testRefused"
                }
                scope.showMessage(AppStrings.translate(locale, key, mapOf("status" to answer.status.toString())))
            } finally {
                isTesting = false
            }
        }
    }

    SettingsCard(title = name) {
        if (endpoint.description != null) {
            Text(
                endpoint.url,
                style = MaterialTheme.typography.bodySmall.copy(fontFamily = FontFamily.Monospace),
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        HealthNote(health, endpoint.lastSuccessAt, refusedAddress)

        Row(Modifier.padding(top = 12.dp), verticalAlignment = Alignment.Top) {
            FlowRow(Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                SecondaryButton(onClick = onEdit, compact = true) { Text(t("webhooks.editAction")) }
                if (!endpoint.active && refusedAddress == null) {
                    SecondaryButton(onClick = { setActive(true) }, compact = true) {
                        Text(t("webhooks.resumeAction"))
                    }
                }
                if (refusedAddress == null) {
                    SecondaryButton(onClick = ::sendTest, enabled = !isTesting, compact = true) {
                        Text(t(if (isTesting) "webhooks.testSending" else "webhooks.testAction"))
                    }
                }
            }
            ConnectionMenu(name = name, isActive = endpoint.active) { action ->
                when (action) {
                    DELIVERIES -> showsDeliveries = true
                    PAUSE -> setActive(false)
                    NEW_SECRET -> isReplacingSecret = true
                    REMOVE -> isRemoving = true
                }
            }
        }

        if (showsDeliveries) Deliveries(scope, endpoint.id, onHide = { showsDeliveries = false })
    }

    if (isRemoving) {
        ConfirmDialog(
            title = t("webhooks.deleteTitle"),
            body = t("webhooks.deleteBody", "url" to endpoint.url),
            confirmLabel = t("webhooks.deleteConfirm"),
            onConfirm = {
                isRemoving = false
                run {
                    scope.repo.deleteWebhookEndpoint(scope.companyId, endpoint.id)
                    onChanged()
                }
            },
            onDismiss = { isRemoving = false },
            dismissLabel = t("webhooks.keepIt"),
        )
    }

    if (isReplacingSecret) {
        ConfirmDialog(
            title = t("webhooks.rotateTitle"),
            body = t("webhooks.rotateBody"),
            confirmLabel = t("webhooks.rotateConfirm"),
            onConfirm = {
                isReplacingSecret = false
                run { onNewSecret(scope.repo.rotateWebhookSecret(scope.companyId, endpoint.id).secretOnce) }
            },
            onDismiss = { isReplacingSecret = false },
            dismissLabel = t("webhooks.cancelAction"),
        )
    }
}

/** A label only when something is wrong; a working connection says when it last delivered. */
@Composable
private fun HealthNote(health: Health, lastSuccessAt: String?, refusedAddress: String?) {
    val below = Modifier.padding(top = 8.dp)
    when (health) {
        Health.HEALTHY -> {
            val line = timedText { time -> t("webhooks.lastSuccess", "when" to time(lastSuccessAt)) }
            ReadOnlyLine(line.visible, Modifier.padding(top = 4.dp).spokenAs(line))
        }
        Health.NEVER -> ReadOnlyLine(t("webhooks.statusNeverUsed"), Modifier.padding(top = 4.dp))
        Health.PAUSED -> StatusPill(t("webhooks.statusPaused"), PillTone.Neutral, below)
        Health.FAILING -> {
            StatusPill(t("webhooks.statusFailing"), PillTone.Warn, below)
            ReadOnlyLine(t("webhooks.failingBody"), below)
        }
        Health.STOPPED -> {
            StatusPill(t("webhooks.statusStopped"), PillTone.Bad, below)
            ReadOnlyLine(t(refusedAddress ?: "webhooks.stoppedBody"), below)
        }
    }
}

@Composable
private fun ConnectionMenu(name: String, isActive: Boolean, onSelect: (String) -> Unit) {
    var isOpen by remember { mutableStateOf(false) }
    Box {
        IconButton(onClick = { isOpen = true }) {
            Icon(
                Icons.Outlined.MoreHoriz,
                contentDescription = t("recordMenu.moreActionsFor", "name" to name),
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(IconSize.Default),
            )
        }
        RecordMenu(
            expanded = isOpen,
            onDismiss = { isOpen = false },
            actions = listOf(
                RecordAction(DELIVERIES, "webhooks.deliveriesAction", ActionGroup.PRIMARY),
                RecordAction(PAUSE, "webhooks.pauseAction", ActionGroup.PRIMARY, allowed = isActive),
                RecordAction(NEW_SECRET, "webhooks.rotateAction", ActionGroup.PRIMARY),
                RecordAction(REMOVE, "webhooks.deleteAction", ActionGroup.DANGER, destructive = true),
            ),
            onSelect = { action, _ -> onSelect(action) },
        )
    }
}

@Composable
private fun Deliveries(scope: SettingsScope, endpointId: String, onHide: () -> Unit) {
    val locale = LocalAppLocale.current
    var refreshKey by remember { mutableIntStateOf(0) }
    var state by remember { mutableStateOf<LoadState<List<WebhookDelivery>>>(LoadState.Loading) }
    var showsAll by remember { mutableStateOf(false) }

    LaunchedEffect(endpointId, refreshKey) {
        state = try {
            LoadState.Ready(scope.repo.webhookDeliveries(scope.companyId, endpointId).deliveries)
        } catch (cause: CancellationException) {
            throw cause
        } catch (cause: Exception) {
            LoadState.Failed(cause.userMessage(locale))
        }
    }

    Row(
        Modifier.fillMaxWidth().padding(top = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Text(t("webhooks.deliveriesTitle"), style = MaterialTheme.typography.titleSmall)
        SecondaryButton(onClick = onHide, compact = true) { Text(t("webhooks.deliveriesHide")) }
    }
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
                if (index > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                DeliveryRow(delivery)
            }
            if (shown.size < current.value.size) {
                SecondaryButton(onClick = { showsAll = true }, compact = true) {
                    Text(t("webhooks.deliveriesMore"))
                }
            }
        }
    }
}

@Composable
private fun DeliveryRow(delivery: WebhookDelivery) {
    val status = t(deliveryStatusKey(delivery.status))
    val answer = delivery.responseStatus?.takeUnless { delivery.status == "succeeded" }
        ?.let { t("webhooks.deliveryAnswered", "status" to it.toString()) }
    Row(Modifier.fillMaxWidth().padding(vertical = 10.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Column(Modifier.weight(1f)) {
            Text(
                if (delivery.eventType in EVENT_TYPES) t(eventLabelKey(delivery.eventType)) else delivery.eventType,
                style = MaterialTheme.typography.bodyMedium,
            )
            ReadOnlyLine(if (answer == null) status else "$status. $answer")
        }
        delivery.createdAt?.let { at -> ReadOnlyLine(relativeTime(at), Modifier.spokenTimeOf(at)) }
    }
}

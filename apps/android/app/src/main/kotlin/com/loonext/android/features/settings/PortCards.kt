package com.loonext.android.features.settings

import com.loonext.android.core.model.allows
import com.loonext.android.ui.common.CopyablePhoneNumber
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.ConfirmDialog
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.RadioButtonUnchecked
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SheetValue
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.RejectionDomain
import com.loonext.android.core.model.needsHumanHelp
import com.loonext.android.core.model.readRejection
import com.loonext.android.core.model.resubmissionWait
import com.loonext.android.ui.common.AppSheet
import com.loonext.android.ui.common.ItemRow
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.assertAboveIme
import com.loonext.android.ui.common.formatPhone
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.util.UUID

/** "(416) 555-0182" → "+14165550182"; null when it isn't a NANP number. */
fun normalizeNanpInput(input: String): String? {
    val digits = input.filter(Char::isDigit)
    return when {
        digits.length == 10 -> "+1$digits"
        digits.length == 11 && digits.startsWith("1") -> "+$digits"
        else -> null
    }
}

/** CANADIAN_LOA_TEMPLATE_URL in apps/web/src/components/porting/copy.ts. */
private const val CANADIAN_LOA_TEMPLATE_URL =
    "https://support.telnyx.com/en/articles/6205951-porting-a-canadian-number"

// ---------------------------------------------------------------------------
// Port form (create phase 2 + fix-and-resubmit share it)
// ---------------------------------------------------------------------------

internal data class PortForm(
    val entityName: String = "",
    val authPersonName: String = "",
    val accountNumber: String = "",
    val pinPasscode: String = "",
    val street: String = "",
    val locality: String = "",
    val adminArea: String = "",
    val postalCode: String = "",
    val billingPhone: String = "",
    val suite: String = "",
) {
    fun hasAccount(onFile: Set<String> = emptySet()): Boolean =
        entityName.isNotBlank() && authPersonName.isNotBlank() &&
            (accountNumber.isNotBlank() || "account_number" in onFile)

    fun hasPin(onFile: Set<String> = emptySet()): Boolean = pinPasscode.isNotBlank() || "pin_passcode" in onFile

    fun hasAddress(): Boolean =
        street.isNotBlank() && locality.isNotBlank() && adminArea.isNotBlank() && postalCode.isNotBlank()

    /** [onFile] is what we already have and never show back, so it may stay blank. */
    fun isComplete(needsPin: Boolean, onFile: Set<String> = emptySet()): Boolean =
        hasAccount(onFile) && hasAddress() && (!needsPin || hasPin(onFile))

    /** The shared fields of POST and PUT /v1/port-requests bodies. One left out stays as it is. */
    fun fieldsJson(asksForPin: Boolean): JsonObject = buildJsonObject {
        put("entity_name", entityName.trim())
        put("auth_person_name", authPersonName.trim())
        if (accountNumber.isNotBlank()) put("account_number", accountNumber.trim())
        if (asksForPin && pinPasscode.isNotBlank()) put("pin_passcode", pinPasscode.trim())
        if (billingPhone.isNotBlank()) put("billing_phone_number", billingPhone.trim())
        put("service_street", street.trim())
        if (suite.isNotBlank()) put("service_extended", suite.trim())
        put("service_locality", locality.trim())
        put("service_admin_area", adminArea.trim())
        put("service_postal_code", postalCode.trim())
    }

    /** The body of POST /v1/port-requests. */
    fun createBody(
        e164: String,
        wireless: Boolean,
        wantsBridgeNumber: Boolean,
        /** The day they'd like it to move, as "2026-12-25". */
        day: String? = null,
    ): JsonObject = buildJsonObject {
        fieldsJson(wireless).forEach { (key, value) -> put(key, value) }
        put("phone_e164", e164)
        put("wants_bridge_number", wantsBridgeNumber)
        if (day != null) put("foc_datetime_requested", "${day}T12:00:00.000Z")
    }
}

/** A carrier turns down an address as a whole, and we only know to point at its first line. */
private val ADDRESS_REST = listOf("service_locality", "service_admin_area", "service_postal_code")

private val DOCUMENT_KINDS = listOf("loa", "invoice")

/**
 * What the form opens on: everything refused or still missing. The rest is right, and waits behind
 * one line. Null when the refusal names nothing in the form, which then shows it all.
 */
internal fun whatToFix(port: PortRequest): Set<String>? {
    val refused = portFixes(port).keys.ifEmpty { return null }
    return buildSet {
        addAll(refused)
        if ("service_street" in refused) addAll(ADDRESS_REST)
        if (!port.has_account_number) add("account_number")
        if (needsTransferPin(port.country, port.is_wireless) && !port.has_pin) add("pin_passcode")
        if (!port.has_loa) add("loa")
        if (!port.has_invoice) add("invoice")
    }
}

/** What to do about each thing the carrier turned down, by the field or file it is about. */
internal fun portFixes(port: PortRequest, locale: String? = null): Map<String, String> =
    readRejection(RejectionDomain.PORT, port.rejection_reason, locale).known
        .mapNotNull { guidance -> guidance.field?.let { it to guidance.fix } }
        .toMap()

@Composable
internal fun PortFormFields(
    form: PortForm,
    onForm: (PortForm) -> Unit,
    asksForPin: Boolean,
    country: String,
    enabled: Boolean,
    /** What to do about a field, by the names the shared catalogue sends a refusal to. */
    fixes: Map<String, String> = emptyMap(),
    onFile: Set<String> = emptySet(),
    focusField: String? = null,
    /** General advice, for whoever has nothing more exact to go on. */
    intro: String? = if (fixes.isEmpty()) t("settingsMore.portFormIntro") else null,
    /** Setting up asks for the two that most people leave empty. */
    asksForExtras: Boolean = false,
    shows: (key: String) -> Boolean = { true },
) {
    val focus = remember { FocusRequester() }

    @Composable
    fun field(value: String, label: String, key: String, help: String? = null, onChange: (String) -> Unit) {
        if (!shows(key)) return
        val fix = fixes[key]
        OutlinedTextField(
            value = value,
            onValueChange = onChange,
            modifier = Modifier
                .fillMaxWidth()
                .padding(vertical = 4.dp)
                .then(if (key == focusField) Modifier.focusRequester(focus) else Modifier),
            singleLine = true,
            enabled = enabled,
            label = { Text(label) },
            isError = fix != null,
            supportingText = when {
                fix != null -> ({ RefusedHelp(fix) })
                key in onFile -> ({ Text(t("settingsMore.portFixAccountOnFile")) })
                help != null -> ({ Text(help) })
                else -> null
            },
        )
    }

    val isWindowFocused = LocalWindowInfo.current.isWindowFocused
    var hasFocused by remember { mutableStateOf(false) }
    LaunchedEffect(focusField, isWindowFocused) {
        if (focusField == null || hasFocused) return@LaunchedEffect
        // Asked again when the dialog gets its own focus, which puts the cursor in the first field.
        hasFocused = isWindowFocused
        // Throws where the target isn't one of these fields: it is one of the files.
        runCatching { focus.requestFocus() }
    }

    if (intro != null) ReadOnlyLine(intro, Modifier.padding(bottom = 8.dp))
    field(form.entityName, t("settingsMore.accountHolder"), key = "entity_name") {
        onForm(form.copy(entityName = it))
    }
    field(form.authPersonName, t("settingsMore.authorizedPerson"), key = "auth_person_name") {
        onForm(form.copy(authPersonName = it))
    }
    field(form.accountNumber, t("settingsMore.accountNumber"), key = "account_number") {
        onForm(form.copy(accountNumber = it))
    }
    if (asksForExtras) {
        field(form.billingPhone, t("setup.moveBillingPhone"), key = "billing_phone_number") {
            onForm(form.copy(billingPhone = it))
        }
    }
    if (asksForPin) {
        field(
            form.pinPasscode,
            t(if (country == "US" || "pin_passcode" in fixes) "settingsMore.transferPin" else "settingsMore.transferPinIfAny"),
            key = "pin_passcode",
            help = if (fixes.isEmpty() && country == "US") t("settingsMore.portWirelessNote") else null,
        ) { onForm(form.copy(pinPasscode = it)) }
    }
    field(form.street, t("settingsMore.streetAddress"), key = "service_street") {
        onForm(form.copy(street = it))
    }
    if (asksForExtras) {
        field(form.suite, t("setup.moveSuite"), key = "service_extended") { onForm(form.copy(suite = it)) }
    }
    field(form.locality, t("settingsMore.city"), key = "service_locality") {
        onForm(form.copy(locality = it))
    }
    field(
        form.adminArea,
        t(if (country == "US") "settingsMore.stateLabel" else "settingsMore.provinceLabel"),
        key = "service_admin_area",
    ) { onForm(form.copy(adminArea = it)) }
    field(
        form.postalCode,
        t(if (country == "US") "settingsMore.zipLabel" else "settingsMore.postalLabel"),
        key = "service_postal_code",
    ) { onForm(form.copy(postalCode = it)) }
}

// ---------------------------------------------------------------------------
// One number on its way from another carrier
// ---------------------------------------------------------------------------

/** PORT_DATED_ADVICE in packages/shared/src/porting.ts. What can lose the number goes first. */
private val PORT_DATED_ADVICE = listOf("settingsMore.cutoverKeepOld", "settingsMore.cutoverTextsTrail")

/** What pressing a transfer opened. One at a time, as for a number. */
private enum class PortPanel { Details, Fix, Cancel, Help }

/** A number on its way here. Pressing it opens where it stands. */
@Composable
internal fun PortRow(
    scope: SettingsScope,
    port: PortRequest,
    /** The app's banner is about this one, so its button opens it. */
    isNamedByBanner: Boolean,
    onChanged: () -> Unit,
) {
    val opensItself = isNamedByBanner && LocalSettingsAnchor.current == NEEDS_YOU_ANCHOR
    var panel by remember { mutableStateOf<PortPanel?>(null) }
    var hasOpenedItself by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(opensItself) {
        if (opensItself && !hasOpenedItself) {
            hasOpenedItself = true
            panel = PortPanel.Details
        }
    }
    // Kept here, so closing the form to look for something doesn't ask for a file twice.
    var sent by remember(port.submission_count) { mutableStateOf(emptyMap<String, String>()) }
    val close = { panel = null }

    ItemRow(
        title = formatPhone(port.phone_e164),
        copyValue = port.phone_e164,
        detail = plain(portRowLine(port, LocalAppLocale.current)),
        detailLines = Int.MAX_VALUE,
        state = {
            if (portNeedsSomebody(port)) {
                ActionNeededPill()
            } else {
                StatusPill(t("settingsMore.portMoving"), PillTone.Neutral)
            }
        },
        onOpen = { panel = PortPanel.Details },
    )

    when (panel) {
        null -> Unit
        PortPanel.Details -> PortSheet(scope, port, onOpen = { panel = it }, onDismiss = close, onChanged = onChanged)
        PortPanel.Fix -> FixPortSheet(
            scope = scope,
            port = port,
            sent = sent,
            onSent = { sent = it },
            onDismiss = close,
            onChanged = onChanged,
        )
        PortPanel.Cancel -> CancelPortDialog(scope, port, onDismiss = close, onChanged = onChanged)
        PortPanel.Help -> SupportMessageSheet(
            graph = scope.graph,
            companyId = scope.companyId,
            title = t("settingsMore.getHelp"),
            about = "port_rejected",
            showMessage = scope.showMessage,
            onDismiss = close,
        )
    }
}

/** Where a transfer stands, what is wrong with it, and what can be done about it. */
@Composable
private fun PortSheet(
    scope: SettingsScope,
    port: PortRequest,
    onOpen: (PortPanel) -> Unit,
    onDismiss: () -> Unit,
    onChanged: () -> Unit,
) {
    val isRejected = port.status == PortStatus.EXCEPTION
    val isDraft = port.status == PortStatus.DRAFT
    // #722: each action also needs the server's list to offer it.
    val canManage = SettingsRoleGate.canManageNumbers(scope.role)
    val canFix = isRejected && canManage && port.allowed_actions.allows("fix_and_resubmit")
    val canSubmit = isDraft && canManage && port.allowed_actions.allows("submit")
    val canCancel = SettingsRoleGate.canCancelPort(scope.role) &&
        port.status != PortStatus.PORTED && port.allowed_actions.allows("cancel")
    // By the second refusal they can't tell what is wrong from what we have shown them.
    val offersHelp = isRejected && needsHumanHelp(port.submission_count)

    AppSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
    ) {
        Column(
            Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(start = 20.dp, end = 20.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            CopyablePhoneNumber(
                port.phone_e164,
                label = formatPhone(port.phone_e164),
                style = MaterialTheme.typography.titleMedium,
            )
            PortStepper(portSteps(port))
            if (isRejected) SignedReason(RejectionDomain.PORT, port.rejection_reason)
            portStateLine(port, LocalAppLocale.current)?.let { line ->
                if (port.assignment_blocked) {
                    WithWarningSign { Text(line, style = MaterialTheme.typography.bodyMedium) }
                } else {
                    Text(line, style = MaterialTheme.typography.bodyMedium)
                }
            }
            if (port.status in PORT_DATED_STATUSES) {
                PORT_DATED_ADVICE.forEach { Text(t(it), style = MaterialTheme.typography.bodyMedium) }
            }
            if (port.bridge_number_e164 != null && port.messaging_port_status != "ported") {
                CopyablePhoneNumber(
                    number = port.bridge_number_e164,
                    label = t("settingsMore.bridgeNumber", "number" to formatPhone(port.bridge_number_e164)),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            if (canSubmit) SubmitPort(scope, port, onChanged)
            if (isDraft && !canManage) ReadOnlyLine(t("settingsMore.portOwnerSubmits"))
            if (isRejected && !canManage) ReadOnlyLine(t("settingsMore.portAskOwnerToFix"))
            if (canFix) {
                Button(onClick = { onOpen(PortPanel.Fix) }) { Text(t("settingsMore.fixResubmit")) }
            }
            if (offersHelp || canCancel) {
                Column {
                    val divider = @Composable { HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant) }
                    if (offersHelp) {
                        divider()
                        ItemRow(t("settingsMore.getHelp"), onOpen = { onOpen(PortPanel.Help) })
                    }
                    if (canCancel) {
                        divider()
                        ItemRow(t("settingsMore.cancelTransfer"), onOpen = { onOpen(PortPanel.Cancel) })
                    }
                }
            }
        }
    }
}

@Composable
private fun CancelPortDialog(
    scope: SettingsScope,
    port: PortRequest,
    onDismiss: () -> Unit,
    onChanged: () -> Unit,
) {
    var pending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val coroutines = rememberCoroutineScope()
    val locale = LocalAppLocale.current
    ConfirmDialog(
        title = t("settingsMore.cancelTransferTitle"),
        body = t("settingsMore.cancelTransferBody"),
        confirmLabel = t("settingsMore.cancelTransfer"),
        destructive = true,
        pending = pending,
        error = error,
        dismissLabel = t("settingsMore.keepItGoing"),
        onDismiss = onDismiss,
        onConfirm = {
            pending = true
            error = null
            coroutines.launch {
                try {
                    scope.repo.cancelPort(scope.companyId, port.id)
                    scope.showMessage(AppStrings.translate(locale, "settingsMore.transferCancelled"))
                    onDismiss()
                    onChanged()
                } catch (cause: Exception) {
                    error = cause.userMessage(locale)
                } finally {
                    pending = false
                }
            }
        },
    )
}

@Composable
private fun PortStepper(steps: List<PortStep>) {
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        steps.forEach { step ->
            val label = t(step.labelKey)
            val spoken = label + t(step.state.spokenKey)
            val isDone = step.state == PortStepState.Done
            Row(
                modifier = Modifier.clearAndSetSemantics { contentDescription = spoken },
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(
                    when (step.state) {
                        PortStepState.Done -> Icons.Outlined.CheckCircle
                        PortStepState.Active -> Icons.Outlined.Schedule
                        PortStepState.Todo -> Icons.Outlined.RadioButtonUnchecked
                    },
                    contentDescription = null,
                    tint = when (step.state) {
                        PortStepState.Done -> MaterialTheme.colorScheme.onSurface
                        PortStepState.Active -> MaterialTheme.colorScheme.onSurfaceVariant
                        PortStepState.Todo -> MaterialTheme.colorScheme.outline
                    },
                    modifier = Modifier.size(IconSize.Default),
                )
                Spacer(Modifier.width(10.dp))
                Text(
                    label,
                    style = MaterialTheme.typography.bodyMedium,
                    color = if (isDone) {
                        MaterialTheme.colorScheme.onSurface
                    } else {
                        MaterialTheme.colorScheme.onSurfaceVariant
                    },
                )
            }
        }
    }
}

/** The two files a transfer needs, and the button that sends them, before it has been sent once. */
@Composable
private fun SubmitPort(scope: SettingsScope, port: PortRequest, onChanged: () -> Unit) {
    var sent by remember { mutableStateOf(emptyMap<String, String>()) }
    var uploading by remember { mutableStateOf(false) }
    var pending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val coroutines = rememberCoroutineScope()
    val locale = LocalAppLocale.current

    Column {
        PortDocuments(
            scope, port, uploading,
            onUploading = { uploading = it },
            sent = sent,
            onSent = { sent = it },
            onChanged = onChanged,
        )
    }
    InlineError(error)
    Button(
        onClick = {
            pending = true
            error = null
            coroutines.launch {
                try {
                    scope.repo.submitPort(scope.companyId, port.id)
                    scope.showMessage(AppStrings.translate(locale, "settingsMore.transferSubmitted"))
                    onChanged()
                } catch (cause: Exception) {
                    error = cause.userMessage(locale)
                } finally {
                    pending = false
                }
            }
        },
        enabled = !pending && !uploading && port.has_loa && port.has_invoice,
    ) { Text(t(if (pending) "settingsMore.submitting" else "settingsMore.submitTransfer")) }
}

/**
 * The signed authorization and the bill. A file is sent as soon as it is chosen, so one can be
 * replaced without touching the rest. The caller holds [uploading], to keep its own button back.
 */
@Composable
private fun PortDocuments(
    scope: SettingsScope,
    port: PortRequest,
    uploading: Boolean,
    onUploading: (Boolean) -> Unit,
    /** The names of the files sent since the page opened, by which one each is. */
    sent: Map<String, String>,
    onSent: (Map<String, String>) -> Unit,
    onChanged: () -> Unit,
    fixes: Map<String, String> = emptyMap(),
    kinds: List<String> = DOCUMENT_KINDS,
) {
    var replacing by remember { mutableStateOf<String?>(null) }
    var sending by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    val coroutines = rememberCoroutineScope()
    val locale = LocalAppLocale.current
    val context = LocalContext.current
    val picker = rememberDocumentPicker(
        accepts = DocumentRules.Transfer,
        onPicked = { upload ->
            onUploading(true)
            sending = upload.fieldName
            error = null
            coroutines.launch {
                try {
                    scope.repo.uploadPortDocuments(scope.companyId, port.id, listOf(upload), locale)
                    onSent(sent + (upload.fieldName to upload.fileName))
                    replacing = null
                    onChanged()
                } catch (cause: Exception) {
                    error = cause.userMessage(locale)
                } finally {
                    sending = null
                    onUploading(false)
                }
            }
        },
        onError = { message -> error = message },
    )

    // One the carrier turned down has to be sent again.
    fun isOnFile(kind: String) =
        (if (kind == "loa") port.has_loa else port.has_invoice) && (kind !in fixes || kind in sent)

    // What a file has to be is for whoever is about to look for one.
    val choosing = kinds.filter { !isOnFile(it) || it == replacing }

    @Composable
    fun file(kind: String, label: String) {
        if (kind !in kinds) return
        val isChoosing = kind in choosing
        val buttonName = t(
            if (isChoosing) "settingsMore.portDocChooseAria" else "settingsMore.portDocReplaceAria",
            "label" to label,
        )
        SettingRow(
            label = label,
            hint = if (kind == sending) {
                t("settingsMore.uploading")
            } else {
                sent[kind] ?: t(if (isOnFile(kind)) "settingsMore.portDocOnFile" else "settingsMore.portDocNoFile")
            },
            control = {
                SecondaryButton(
                    onClick = { if (isChoosing) picker.pick(kind) else replacing = kind },
                    enabled = !uploading,
                    compact = true,
                    modifier = Modifier.semantics { contentDescription = buttonName },
                ) { Text(t(if (isChoosing) "settingsMore.portDocChoose" else "settingsMore.portDocReplace")) }
            },
        ) { fixes[kind].takeIf { kind !in sent }?.let { RefusedHelp(it) } }
        if (kind == choosing.lastOrNull()) ReadOnlyLine(t("settingsMore.portDocsNote"))
        if (kind == "loa" && isChoosing && port.country == "CA") {
            SecondaryButton(
                onClick = { openExternal(context, CANADIAN_LOA_TEMPLATE_URL) },
                compact = true,
                modifier = Modifier.padding(top = 8.dp),
            ) { Text(t("settingsMore.portDocCaTemplate")) }
        }
    }

    file("loa", t("settingsMore.portDocLoaLabel"))
    file("invoice", t("settingsMore.portDocInvoiceLabel"))
    InlineError(error)
}

// ---------------------------------------------------------------------------
// Start-a-port dialog: portability check first, then the full account form
// ---------------------------------------------------------------------------

@Composable
internal fun StartPortDialog(
    scope: SettingsScope,
    company: CompanyView,
    onDismiss: () -> Unit,
    onCreated: () -> Unit,
) {
    var phoneInput by remember { mutableStateOf("") }
    var check by remember { mutableStateOf<PortabilityCheck?>(null) }
    var checkedE164 by remember { mutableStateOf<String?>(null) }
    var form by remember { mutableStateOf(PortForm()) }
    var wantsBridge by remember { mutableStateOf(false) }
    var pending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val idempotencyKey = remember { UUID.randomUUID().toString() }
    val coroutines = rememberCoroutineScope()
    val locale = LocalAppLocale.current

    val verdict = check
    val wireless = verdict?.is_wireless == true

    AlertDialog(
        onDismissRequest = { if (!pending) onDismiss() },
        title = { Text(t("settingsMore.bringNumber")) },
        text = {
            // #199: platform-positioned dialog window + debug guard on the
            // port form fields.
            Column(Modifier.verticalScroll(rememberScrollState()).assertAboveIme("dialog")) {
                if (verdict == null || !verdict.portable) {
                    OutlinedTextField(
                        value = phoneInput,
                        onValueChange = { phoneInput = it },
                        modifier = Modifier.fillMaxWidth(),
                        singleLine = true,
                        enabled = !pending,
                        label = { Text(t("settingsMore.numberToTransfer")) },
                        placeholder = { Text(t("settingsMore.phoneSample")) },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                    )
                    if (verdict != null && !verdict.portable) {
                        Text(
                            portRefusal(verdict.reason, LocalAppLocale.current),
                            style = MaterialTheme.typography.bodySmall,
                            modifier = Modifier.padding(top = 8.dp),
                        )
                    }
                } else {
                    CopyablePhoneNumber(
                        number = checkedE164,
                        label = t(
                            "settingsMore.canBeTransferred",
                            "number" to formatPhone(checkedE164),
                        ),
                        style = MaterialTheme.typography.bodyMedium,
                    )
                    if (!verdict.messaging_capable) {
                        Text(
                            t("settingsMore.mayNotText"),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(top = 4.dp),
                        )
                    }
                    Spacer(Modifier.height(10.dp))
                    PortFormFields(
                        form = form,
                        onForm = { form = it },
                        asksForPin = wireless,
                        country = verdict.country ?: company.country,
                        enabled = !pending,
                    )
                    LabeledSwitchRow(
                        label = t("settingsMore.wantBridge"),
                        supporting = t("settingsMore.wantBridgeSupporting"),
                        checked = wantsBridge,
                        onCheckedChange = { wantsBridge = it },
                        enabled = !pending,
                    )
                }
                InlineError(error)
            }
        },
        confirmButton = {
            if (verdict == null || !verdict.portable) {
                Button(
                    onClick = {
                        val e164 = normalizeNanpInput(phoneInput)
                        if (e164 == null) {
                            error = AppStrings.translate(
                                locale,
                                "settingsMore.enterFullNanp",
                            )
                            return@Button
                        }
                        pending = true
                        error = null
                        coroutines.launch {
                            try {
                                check = scope.repo.checkPortability(scope.companyId, e164)
                                checkedE164 = e164
                            } catch (cause: Exception) {
                                error = cause.userMessage(locale)
                            } finally {
                                pending = false
                            }
                        }
                    },
                    enabled = !pending && phoneInput.isNotBlank(),
                ) {
                    Text(
                        if (pending) {
                            t("settingsMore.checking")
                        } else {
                            t("settingsMore.checkNumber")
                        },
                    )
                }
            } else {
                Button(
                    onClick = {
                        val e164 = checkedE164 ?: return@Button
                        pending = true
                        error = null
                        coroutines.launch {
                            try {
                                scope.repo.createPort(
                                    scope.companyId,
                                    idempotencyKey,
                                    form.createBody(e164, wireless, wantsBridge),
                                )
                                scope.showMessage(
                                    AppStrings.translate(
                                        locale,
                                        "settingsMore.transferCreated",
                                    ),
                                )
                                onCreated()
                            } catch (cause: Exception) {
                                error = cause.userMessage(locale)
                            } finally {
                                pending = false
                            }
                        }
                    },
                    enabled = !pending && form.isComplete(needsTransferPin(verdict.country ?: company.country, wireless)),
                ) {
                    Text(
                        if (pending) {
                            t("settingsMore.creating")
                        } else {
                            t("settingsMore.createTransfer")
                        },
                    )
                }
            }
        },
        dismissButton = {
            SecondaryButton(onClick = onDismiss, enabled = !pending) { Text(t("common.cancel")) }
        },
    )
}

// ---------------------------------------------------------------------------
// Fix-and-resubmit dialog (exception → PUT, then POST /resubmit)
// ---------------------------------------------------------------------------

/** What was refused, open at the first of it, with the rest of the transfer behind one line. */
@Composable
private fun FixPortSheet(
    scope: SettingsScope,
    port: PortRequest,
    sent: Map<String, String>,
    onSent: (Map<String, String>) -> Unit,
    onDismiss: () -> Unit,
    onChanged: () -> Unit,
) {
    val saved = remember {
        PortForm(
            entityName = port.entity_name,
            authPersonName = port.auth_person_name,
            street = port.service_street,
            locality = port.service_locality,
            adminArea = port.service_admin_area,
            postalCode = port.service_postal_code,
        )
    }
    var form by remember { mutableStateOf(saved) }
    var uploading by remember { mutableStateOf(false) }
    var pending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var showsRest by remember { mutableStateOf(false) }
    val coroutines = rememberCoroutineScope()
    val locale = LocalAppLocale.current
    val fixes = portFixes(port, locale)
    // Read once: a missing file that has been added stays where it was.
    val toFix = remember { whatToFix(port) }
    val hasDocuments = port.has_loa && port.has_invoice
    val hasNewDocuments = DOCUMENT_KINDS.all { it !in fixes || it in sent }
    val asksForPin = port.is_wireless || "pin_passcode" in fixes
    val needsPin = needsTransferPin(port.country, port.is_wireless) || "pin_passcode" in fixes
    // One the carrier turned down has to be typed again, or the same wrong one goes out.
    val onFile = setOfNotNull(
        "account_number".takeIf { port.has_account_number },
        "pin_passcode".takeIf { port.has_pin },
    ) - fixes.keys

    @Composable
    fun part(shows: (String) -> Boolean) {
        PortFormFields(
            form = form,
            onForm = { form = it },
            asksForPin = asksForPin,
            country = port.country,
            enabled = !pending,
            fixes = fixes,
            onFile = onFile,
            focusField = fixes.keys.firstOrNull()?.takeIf(shows),
            shows = shows,
        )
        PortDocuments(
            scope, port, uploading,
            onUploading = { uploading = it },
            sent = sent,
            onSent = onSent,
            onChanged = onChanged,
            fixes = fixes,
            kinds = DOCUMENT_KINDS.filter(shows),
        )
    }

    AppSheet(
        onDismissRequest = { if (!pending) onDismiss() },
        sheetState = rememberModalBottomSheetState(
            skipPartiallyExpanded = true,
            confirmValueChange = { it != SheetValue.Hidden || !pending },
        ),
        closesOnTouch = !pending && !uploading && form == saved,
    ) {
        Column(
            Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(start = 20.dp, end = 20.dp, bottom = 24.dp),
        ) {
            Text(
                t("settingsMore.fixResubmit"),
                style = MaterialTheme.typography.titleMedium,
                modifier = Modifier.padding(bottom = 8.dp).semantics { heading() },
            )
            part { toFix == null || it in toFix }
            if (toFix != null) {
                FoldButton(
                    label = t("settingsMore.portOtherDetails"),
                    isOpen = showsRest,
                    onToggle = { showsRest = !showsRest },
                    modifier = Modifier.padding(top = 16.dp),
                    compact = true,
                )
                if (showsRest) part { it !in toFix }
            }
            ReadOnlyLine(
                if (hasDocuments) resubmissionWait(RejectionDomain.PORT, locale) else t("settingsMore.portRowDocuments"),
                Modifier.padding(vertical = 12.dp),
            )
            InlineError(error)
            Button(
                onClick = {
                    pending = true
                    error = null
                    coroutines.launch {
                        try {
                            scope.repo.updatePort(scope.companyId, port.id, form.fieldsJson(asksForPin))
                            scope.repo.resubmitPort(scope.companyId, port.id)
                            scope.showMessage(AppStrings.translate(locale, "settingsMore.transferResubmitted"))
                            onDismiss()
                            onChanged()
                        } catch (cause: Exception) {
                            error = cause.userMessage(locale)
                        } finally {
                            pending = false
                        }
                    }
                },
                enabled = !pending && !uploading && hasDocuments && hasNewDocuments &&
                    form.isComplete(needsPin, onFile),
            ) { Text(t(if (pending) "settingsMore.resubmitting" else "settingsMore.resubmit")) }
        }
    }
}

/** Why a number can't be moved here. Some carriers end theirs with a full stop, and the sentence has its own. */
internal fun portRefusal(reason: String?, locale: String): String {
    val why = reason?.trim()?.trimEnd('.')
    if (why.isNullOrEmpty()) return AppStrings.translate(locale, "settingsMore.notPortable")
    return AppStrings.translate(locale, "settingsMore.notPortableReason", mapOf("reason" to why))
}

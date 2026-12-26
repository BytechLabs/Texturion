package com.loonext.android.features.compose

import com.loonext.android.features.contacts.Nanp as ContactNanp
import com.loonext.android.ui.common.AppSnackbarHost
import com.loonext.android.ui.common.PaperIconButton
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.FieldLabel
import com.loonext.android.ui.common.SelectOption
import com.loonext.android.ui.common.SelectField
import com.loonext.android.ui.common.IconSize
import androidx.activity.compose.BackHandler
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.PaperCard
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ArrowUpward
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.AttachFile
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import com.loonext.android.AppGraph
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Contact
import com.loonext.android.core.model.Me
import com.loonext.android.core.model.NumberStatus
import com.loonext.android.core.model.PhoneNumberSummary
import com.loonext.android.core.net.ApiErrorCode
import com.loonext.android.core.net.ApiException
import com.loonext.android.features.thread.ComposeBody
import com.loonext.android.features.thread.MessagingRepository
import com.loonext.android.features.thread.quietHoursOutcome
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.CenteredLoading
import com.loonext.android.ui.common.CopyablePhoneNumber
import com.loonext.android.ui.common.InitialsAvatar
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.formatPhone
import com.loonext.android.ui.common.userMessage
import com.loonext.android.ui.theme.BrandColor
import com.loonext.android.ui.theme.isDarkTheme
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.core.time.parseServerTime
import java.time.Instant
import java.util.UUID
import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.launch

private fun java.time.LocalTime.clockLabel(): String = TimestampFormat.clock(this)

private data class ComposeIntentKey(
    val recipient: String,
    val body: String,
    val photoIds: List<String>,
    val sendAt: String?,
)

/**
 * Outbound-first compose: pick a contact or type a US/CA number (live NANP
 * formatting), see the destination's local time, write the first message, and
 * send with a client Idempotency-Key. A quiet-hours 409 opens a confirm dialog
 * that resends with quiet_hours_confirmed=true under the SAME key.
 */
@OptIn(FlowPreview::class)
@Composable
fun NewConversationScreen(
    graph: AppGraph,
    companyId: String,
    me: Me,
    prefillContactId: String?,
    onCreated: (conversationId: String) -> Unit,
    onBack: () -> Unit,
    modifier: Modifier = Modifier,
    /** A dialed number or a saved contact's selected number. */
    prefillPhone: String? = null,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val repo = remember(graph) { MessagingRepository(graph.api) }
    val drafts = remember { ComposerDrafts(context.applicationContext) }
    val snackbar = remember { SnackbarHostState() }
    // #228: read in composition — the bootstrap below is a suspend lambda, and
    // the failure sentence it writes is read by the person holding the phone.
    val locale = LocalAppLocale.current

    BackHandler(onBack = onBack)

    // --- Bootstrap: sending numbers + optional contact prefill. ---
    var bootstrap by remember(companyId) {
        mutableStateOf<LoadState<List<PhoneNumberSummary>>>(LoadState.Loading)
    }
    var businessName by remember { mutableStateOf<String?>(null) }
    // #393: the exact signature the server would add, or null when signing is
    // off. Never composed here — see Signature.kt.
    var companySignature by remember { mutableStateOf<String?>(null) }
    var selectedContact by remember { mutableStateOf<Contact?>(null) }
    var bootKey by remember { mutableStateOf(0) }
    LaunchedEffect(companyId, bootKey) {
        bootstrap = try {
            val meView = graph.meRepo.me(companyId)
            businessName = meView.company?.name
            companySignature = meView.company?.first_message_identification_suffix
            val numbers = meView.company?.numbers.orEmpty()
                .filter { it.status == NumberStatus.ACTIVE }
            if (prefillContactId != null && selectedContact == null) {
                runCatching { selectedContact = repo.contact(companyId, prefillContactId) }
            }
            LoadState.Ready(numbers)
        } catch (cause: Exception) {
            LoadState.Failed(cause.userMessage(locale))
        }
    }

    when (val boot = bootstrap) {
        is LoadState.Loading -> {
            CenteredLoading(modifier)
            return
        }

        is LoadState.Failed -> {
            LoadError(boot.message, onRetry = { bootKey++ }, modifier)
            return
        }

        is LoadState.Ready -> NewConversationLoaded(
            repo = repo,
            drafts = drafts,
            snackbar = snackbar,
            companyId = companyId,
            numbers = boot.value,
            businessName = businessName,
            companySignature = companySignature,
            selectedContact = selectedContact,
            onContactChange = { selectedContact = it },
            onCreated = onCreated,
            onBack = onBack,
            modifier = modifier,
            prefillRecipient = prefillPhone?.takeIf { prefillContactId == null },
            prefillContactNumber = prefillPhone?.takeIf { prefillContactId != null && selectedContact?.id == prefillContactId },
        )
    }
}

@OptIn(FlowPreview::class)
@Composable
private fun NewConversationLoaded(
    repo: MessagingRepository,
    drafts: ComposerDrafts,
    snackbar: SnackbarHostState,
    companyId: String,
    numbers: List<PhoneNumberSummary>,
    businessName: String?,
    companySignature: String?,
    selectedContact: Contact?,
    onContactChange: (Contact?) -> Unit,
    onCreated: (String) -> Unit,
    onBack: () -> Unit,
    modifier: Modifier = Modifier,
    prefillRecipient: String? = null,
    prefillContactNumber: String? = null,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val locale = LocalAppLocale.current
    // Read in composition; the picker callback below is a coroutine.
    val attachLimitCopy = t("thread.attachLimitText", "max" to "$MAX_PHOTOS")

    // #183 part 3: a Connected-Apps "Text with Loonext" tap seeds the recipient
    // with the tapped number, formatted; the user can still edit it. Seeded once.
    var recipientInput by remember {
        mutableStateOf(prefillRecipient.orEmpty())
    }
    var contactMatches by remember { mutableStateOf<List<Contact>>(emptyList()) }
    var fromNumberId by remember(numbers) {
        mutableStateOf(numbers.firstOrNull()?.id)
    }
    val composer = rememberComposerState(ComposerDrafts.NEW_CONVERSATION, drafts)
    // #393: the signature THIS send will carry. A picked contact who has already
    // been signed to gets none; a raw number always counts as a first, because
    // either no contact row exists yet or the one that does has never been
    // signed to. Recomputed as the recipient changes.
    val pendingSignature = Signature.pending(
        companySignature,
        selectedContact?.first_identification_sent_at,
    )
    var sending by remember { mutableStateOf(false) }
    var quietHoursPrompt by remember { mutableStateOf<ComposeBody?>(null) }
    var sendLaterOpen by remember { mutableStateOf(false) }
    var pickTimeOpen by remember { mutableStateOf(false) }
    var quietSchedule by remember { mutableStateOf<ScheduleQuietHoursConfirmation?>(null) }
    var templatePickerOpen by remember { mutableStateOf(false) }
    /** #475: which saved reply is in the box, and what it said on arrival. */
    var templateUse by remember { mutableStateOf<TemplateUse?>(null) }
    var lastIntent by remember { mutableStateOf<Pair<ComposeIntentKey, String>?>(null) }

    // Contact search over the recipient input (debounced, ≥2 chars).
    LaunchedEffect(Unit) {
        snapshotFlow { recipientInput }
            .debounce(250)
            .distinctUntilChanged()
            .collect { raw ->
                val q = raw.trim()
                if (q.length < 2) {
                    contactMatches = emptyList()
                    return@collect
                }
                contactMatches = try {
                    repo.contacts(companyId, q = q, limit = 6).data
                } catch (_: Exception) {
                    emptyList()
                }
            }
    }

    val rawDigits = Nanp.nationalDigits(recipientInput)
    val rawE164 = Nanp.toE164(recipientInput)
    var alternateNumber by remember(selectedContact?.id) {
        mutableStateOf(prefillContactNumber)
    }
    LaunchedEffect(selectedContact?.id) {
        val contact = selectedContact ?: return@LaunchedEffect
        runCatching { repo.contact(companyId, contact.id) }.onSuccess(onContactChange)
    }
    val alternate = selectedContact?.phones?.find { it.phone_e164 == alternateNumber }
    val recipientE164 = alternateNumber ?: selectedContact?.phone_e164 ?: rawE164
    val localTime = recipientE164?.let { Nanp.destinationLocalTime(it) }
    val validDestination = recipientE164 != null && ContactNanp.isReachableDestination(recipientE164)

    val canSend = !sending &&
        fromNumberId != null &&
        (selectedContact != null || rawE164 != null) &&
        composer.text.isNotBlank()

    fun handleFailure(cause: Exception, body: ComposeBody) {
        sending = false
        if (cause is ApiException &&
            cause.code == ApiErrorCode.QUIET_HOURS_CONFIRMATION_REQUIRED
        ) {
            // lastIntent keeps its key — the confirmed resend replays under it.
            val at = parseServerTime(body.send_at)
            if (at == null) quietHoursPrompt = body
            else quietSchedule = ScheduleQuietHoursConfirmation(at, quietHoursOutcome(cause)?.localHour)
            return
        }
        scope.launch { snackbar.showSnackbar(cause.userMessage(locale)) }
    }

    fun dispatch(body: ComposeBody, key: String) {
        sending = true
        scope.launch {
            try {
                val result = repo.compose(companyId, body, key)
                sending = false
                lastIntent = null
                composer.clearForSend()
                onCreated(result.conversation.id)
            } catch (cause: Exception) {
                handleFailure(cause, body)
            }
        }
    }

    fun send(confirmedQuietHours: Boolean = false, resend: ComposeBody? = null, at: Instant? = null) {
        if (resend == null && !canSend) return
        val photos = composer.photos
        val bodyText = composer.text.trim()
        val recipientKey = recipientE164 ?: return
        val intentKey = ComposeIntentKey(
            recipientKey, bodyText, photos.map { it.id }, at?.toString() ?: resend?.send_at,
        )
        val existing = lastIntent
        val key = if (existing != null && existing.first == intentKey) existing.second
        else UUID.randomUUID().toString()
        lastIntent = intentKey to key

        // #475/#274: what it came from, and whether the crew changed it.
        // Compared once here rather than watched per keystroke.
        val used = templateUse
        val request = resend?.copy(quiet_hours_confirmed = true) ?: ComposeBody(
            contact_id = selectedContact?.id,
            phone_e164 = if (selectedContact == null) rawE164 else null,
            phone_number_id = fromNumberId ?: return,
            body = bodyText,
            quiet_hours_confirmed = if (confirmedQuietHours) true else null,
            media = photos.takeIf { it.isNotEmpty() }?.map { it.toOutboundMedia() },
            template_id = used?.templateId,
            template_edited = if (used != null) used.body.trim() != bodyText.trim() else null,
            contact_phone_e164 = alternateNumber,
            send_at = at?.toString(),
        )
        dispatch(request, key)
    }

    var attachMenuOpen by remember { mutableStateOf(false) }
    val photoReadFailed = t("thread.photoReadFailed")
    val attachmentPicker = rememberAttachmentPicker(
        mimeTypes = MMS_PICKER_MIME_TYPES,
        onCameraError = { scope.launch { snackbar.showSnackbar(photoReadFailed) } },
    ) { uris ->
        scope.launch {
            var trimmed = false
            for (uri in uris) {
                if (composer.photos.size >= MAX_PHOTOS) {
                    trimmed = true
                    break
                }
                when (val result = stageMmsMedia(context, uri, locale)) {
                    is MmsStageResult.Ready -> {
                        composer.photos = composer.photos + result.media
                        composer.mediaInfo =
                            composer.mediaInfo + (result.media.id to result.info)
                    }

                    is MmsStageResult.Rejected ->
                        snackbar.showSnackbar(result.reason)
                }
            }
            if (trimmed) {
                snackbar.showSnackbar(attachLimitCopy)
            }
        }
    }

    Box(
        modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background),
    ) {
        Column(Modifier.fillMaxSize()) {
            // Header (canvas 3a): paper close circle · centered muted title.
            // No bottom padding — the content column's 18dp top is the gap.
            Box(
                Modifier
                    .fillMaxWidth()
                    .padding(start = 18.dp, end = 18.dp, top = 8.dp),
            ) {
                PaperIconButton(
                    icon = Icons.Outlined.Close,
                    contentDescription = t("common.back"),
                    onClick = onBack,
                    modifier = Modifier.align(Alignment.CenterStart),
                )
                Text(
                    t("thread.newTextTitle"),
                    style = MaterialTheme.typography.labelMedium.copy(
                        fontSize = 13.sp,
                        fontWeight = FontWeight.SemiBold,
                    ),
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.align(Alignment.Center),
                )
            }

            if (numbers.isEmpty()) {
                Column(
                    Modifier
                        .fillMaxSize()
                        .padding(horizontal = 18.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.Center,
                ) {
                    PaperCard(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(horizontal = 18.dp, vertical = 20.dp)) {
                            Text(
                                t("thread.numberNotReady"),
                                style = MaterialTheme.typography.titleSmall,
                            )
                            Text(
                                t("thread.numberNotReadyBody"),
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.padding(top = 6.dp),
                            )
                        }
                    }
                }
                return@Column
            }

            // Canvas 3a: content 20dp sides / 18dp top, 13dp group rhythm.
            Column(
                Modifier
                    .weight(1f)
                    .verticalScroll(rememberScrollState())
                    .padding(start = 20.dp, end = 20.dp, top = 18.dp),
                verticalArrangement = Arrangement.spacedBy(13.dp),
            ) {
                // --- To. ---
                Column {
                    FieldLabel(t("thread.toLabel"), Modifier.padding(start = 4.dp, bottom = 6.dp))
                    if (selectedContact != null) {
                        RecipientChip(
                            contact = if (alternate == null) selectedContact else selectedContact.copy(
                                phone_e164 = alternate.phone_e164, opted_out = alternate.opted_out,
                            ),
                            onClear = { onContactChange(null) },
                        )
                        if (selectedContact.phones.isNotEmpty()) {
                            SelectField(
                                options = listOf(
                                    SelectOption(
                                        selectedContact.phone_e164,
                                        t("contactsTasks.phoneMain") + ", " + formatPhone(selectedContact.phone_e164),
                                        copyValue = selectedContact.phone_e164,
                                    ),
                                ) + selectedContact.phones.map { phone ->
                                    val label = listOfNotNull(
                                        phone.label,
                                        formatPhone(phone.phone_e164),
                                        t("contactsTasks.phoneOptedOut").takeIf { phone.opted_out },
                                    ).joinToString(", ")
                                    SelectOption(phone.phone_e164, label, copyValue = phone.phone_e164)
                                },
                                selected = alternate?.phone_e164 ?: selectedContact.phone_e164,
                                label = t("contactsTasks.numberField"),
                                onSelect = { number -> alternateNumber = number.takeUnless { it == selectedContact.phone_e164 } },
                            )
                        }
                    } else {
                        RecipientField(
                            value = recipientInput,
                            onValueChange = { recipientInput = it },
                        )
                        val hint = when {
                            (rawDigits.length >= 10 || recipientInput.trimStart().startsWith("+")) && rawE164 == null ->
                                t("apiRefusals.outboundDestination")

                            rawE164 != null && contactMatches.isEmpty() ->
                                t("thread.noContactMatch")

                            rawE164 != null ->
                                t("thread.willText", "number" to formatPhone(rawE164))

                            else -> null
                        }
                        if (hint != null) {
                            CopyablePhoneNumber(
                                rawE164?.takeIf { contactMatches.isNotEmpty() },
                                label = hint,
                                style = MaterialTheme.typography.labelSmall.copy(
                                    fontSize = 10.5.sp,
                                ),
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                                    .copy(alpha = 0.75f),
                                modifier = Modifier.padding(start = 4.dp, top = 5.dp),
                            )
                        }
                        if (contactMatches.isNotEmpty()) {
                            PaperCard(
                                Modifier
                                    .fillMaxWidth()
                                    .padding(top = 8.dp),
                            ) {
                                contactMatches.forEachIndexed { index, contact ->
                                    if (index > 0) RowDivider()
                                    ContactMatchRow(
                                        contact = contact,
                                        onClick = {
                                            onContactChange(contact)
                                            recipientInput = ""
                                            contactMatches = emptyList()
                                        },
                                    )
                                }
                            }
                        }
                    }
                }

                // Consent attestation (canvas 3a, D4): the send itself records
                // consent with the sender's name — shown as a statement of
                // fact whenever this compose would start a brand-new contact.
                if (selectedContact == null && rawE164 != null && validDestination) {
                    ConsentCard()
                }

                // From-number picker (only when there's a real choice).
                if (numbers.size > 1) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            t("thread.fromLabel"),
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(end = 8.dp),
                        )
                        SelectField(
                            options = numbers.map { SelectOption(it.id, formatPhone(it.number_e164), copyValue = it.number_e164) },
                            selected = fromNumberId,
                            label = t("thread.fromLabel"),
                            onSelect = { fromNumberId = it },
                        )
                    }
                }

                // --- Message. ---
                Column {
                    FieldLabel(t("thread.messageLabel"), Modifier.padding(start = 4.dp, bottom = 6.dp))
                    MessageBox(
                        value = composer.text,
                        onValueChange = { composer.onTextChange(it.take(4096)) },
                    )
                    // Canvas meta row: parts + character count left, olive
                    // Templates link right.
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .padding(start = 4.dp, end = 4.dp, top = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        // #415: the same string the "Sends as" line below
                        // renders. The meter and the preview must measure one
                        // message. #393 puts the signature in that string too:
                        // merge fields first, then sign, then estimate — the
                        // order apps/api/src/routes/compose.ts uses.
                        val sendsAs = Signature.append(
                            MergeFields.applyMergeFields(
                                composer.text,
                                selectedContact?.name,
                                businessName,
                            ),
                            pendingSignature,
                        )
                        val meter = segmentMeter(
                            sendsAs,
                            composer.photos.isNotEmpty(),
                            locale,
                        )
                        val chars = composer.text.length
                        val meta = when {
                            meter.visible && chars > 0 -> t(
                                "thread.charactersWithMeter",
                                "meter" to meter.label,
                                "count" to "$chars",
                            )

                            meter.visible -> meter.label
                            chars > 0 -> t("thread.characters", "count" to "$chars")
                            else -> null
                        }
                        if (meta != null) {
                            Text(
                                meta,
                                style = MaterialTheme.typography.labelSmall.copy(
                                    fontSize = 10.5.sp,
                                ),
                                color = if (meter.warn) NoteAmber.ink()
                                else MaterialTheme.colorScheme.onSurfaceVariant
                                    .copy(alpha = 0.75f),
                            )
                        }
                        Spacer(Modifier.weight(1f))
                        SecondaryButton(onClick = { templatePickerOpen = true }, compact = true) {
                            Text(t("thread.templates"))
                        }
                    }
                    // #393: a plain draft about to be SIGNED needs the preview
                    // too, or the one case where the sent text differs from the
                    // typed text with no {token} to hint at it shows nothing.
                    if (MergeFields.hasMergeFields(composer.text) ||
                        (pendingSignature != null && composer.text.isNotBlank())
                    ) {
                        Text(
                            t("thread.sendsAs") + Signature.append(
                                MergeFields.applyMergeFields(
                                    composer.text,
                                    selectedContact?.name,
                                    businessName,
                                ),
                                pendingSignature,
                            ),
                            style = MaterialTheme.typography.labelSmall.copy(
                                fontSize = 10.5.sp,
                            ),
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                                .copy(alpha = 0.75f),
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.padding(horizontal = 4.dp),
                        )
                    }
                }

                // --- Attachments (#189: the full MMS deliverable set). ---
                if (composer.photos.isNotEmpty()) {
                    PhotoChipsRow(
                        photos = composer.photos,
                        onRemove = { id ->
                            composer.photos = composer.photos.filterNot { it.id == id }
                        },
                        info = composer.mediaInfo,
                    )
                }
                Box {
                    PaperIconButton(
                        icon = Icons.Outlined.AttachFile,
                        contentDescription = t("thread.addToMessage"),
                        onClick = { attachMenuOpen = true },
                        enabled = composer.photos.size < MAX_PHOTOS,
                    )
                    AttachmentMenu(
                        picker = attachmentPicker,
                        enabled = composer.photos.size < MAX_PHOTOS,
                        expanded = attachMenuOpen,
                        dismiss = { attachMenuOpen = false },
                    )
                }

                // Destination local time (canvas order: after the message,
                // before the send pill): cream quiet-hours notice, else a
                // quiet muted hint.
                if (localTime != null) {
                    // #225: the boundary lives in Nanp so a test can pin it
                    // against the Swift and TypeScript twins.
                    val inQuietHours = Nanp.isQuietHour(localTime.hour)
                    if (inQuietHours) {
                        QuietHoursNotice(
                            text = t(
                                "thread.theirTimeAskFirst",
                                "time" to localTime.clockLabel(),
                            ),
                        )
                    } else {
                        Text(
                            t(
                                "thread.theirTime",
                                "time" to localTime.clockLabel(),
                            ),
                            style = MaterialTheme.typography.labelSmall.copy(
                                fontSize = 10.5.sp,
                            ),
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                                .copy(alpha = 0.75f),
                            modifier = Modifier.padding(start = 4.dp),
                        )
                    }
                }

                Spacer(Modifier.height(4.dp))
            }

            // --- Send bar: full-width ink pill with a lime send mark. ---
            SendPill(
                label = if (sending) t("thread.sending") else t("thread.sendText"),
                enabled = canSend,
                onClick = { send() },
                // Keyboard clearance comes from the route host's central
                // imePadding (#187) — no local ime handling here. Canvas
                // clearance: 20dp sides, 16dp off the bottom edge.
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(start = 20.dp, end = 20.dp, top = 10.dp),
            )
            SecondaryButton(
                onClick = { sendLaterOpen = true },
                enabled = canSend,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(start = 20.dp, end = 20.dp, top = 8.dp, bottom = 16.dp),
            ) {
                Icon(Icons.Outlined.Schedule, contentDescription = null, modifier = Modifier.size(IconSize.Small))
                Text(t("thread.sendLater"), Modifier.padding(start = 8.dp))
            }
        }
        AppSnackbarHost(snackbar, modifier = Modifier.align(Alignment.BottomCenter))
    }

    if (templatePickerOpen) {
        TemplatePickerSheet(
            // #274: most-used first — see the thread picker.
            loadTemplates = { repo.templates(companyId, byUse = true).data },
            onPick = { body, templateId ->
                templatePickerOpen = false
                val current = composer.text
                val next =
                    if (current.isEmpty()) body
                    else current + (if (current.endsWith(" ")) "" else " ") + body
                // #475: what the box holds AFTER the insert, so an append onto
                // existing words is not later read as an edit.
                templateUse = TemplateUse(templateId, next)
                composer.onTextChange(next)
            },
            onDismiss = { templatePickerOpen = false },
        )
    }

    val sendLaterClock = recipientE164?.let { Nanp.sendLaterClock(it, selectedContact?.timezone) }
    if (sendLaterOpen) {
        SendLaterSheet(
            clock = sendLaterClock,
            onPick = { at ->
                sendLaterOpen = false
                send(at = at)
            },
            onPickCustom = {
                sendLaterOpen = false
                pickTimeOpen = true
            },
            onDismiss = { sendLaterOpen = false },
        )
    }
    if (pickTimeOpen) {
        SendLaterPicker(
            clock = sendLaterClock,
            onConfirm = { at ->
                pickTimeOpen = false
                send(at = at)
            },
            onDismiss = { pickTimeOpen = false },
        )
    }
    quietSchedule?.let { pending ->
        QuietHoursScheduleDialog(
            localHour = pending.localHour,
            onConfirm = {
                quietSchedule = null
                send(confirmedQuietHours = true, at = pending.sendAt)
            },
            onDismiss = {
                quietSchedule = null
                pickTimeOpen = true
            },
        )
    }

    quietHoursPrompt?.let { pendingBody ->
        ConfirmDialog(
            title = t("thread.lateThereTitle"),
            body = t(
                        "thread.lateThereBody",
                        "time" to (
                            localTime?.clockLabel()
                                ?: t("thread.lateThereUnknown")
                            ),
                    ),
            confirmLabel = t("thread.sendAnyway"),
            onConfirm = {
                quietHoursPrompt = null
                send(confirmedQuietHours = true, resend = pendingBody)
            },
            onDismiss = {
                quietHoursPrompt = null
            },
            dismissLabel = t("thread.wait"),
        )
    }
}

/**
 * Consent attestation card (canvas 3a). Not a control: D4 records the
 * attestation implicitly on every gate-passing compose, so the card states
 * what sending does — a lime check mark and the recorded-with-your-name copy.
 */
@Composable
private fun ConsentCard(modifier: Modifier = Modifier) {
    Surface(
        shape = RoundedCornerShape(16.dp),
        color = MaterialTheme.colorScheme.surface,
        modifier = modifier.fillMaxWidth(),
    ) {
        Row(
            Modifier.padding(horizontal = 14.dp, vertical = 12.dp),
            verticalAlignment = Alignment.Top,
        ) {
            Surface(
                shape = RoundedCornerShape(7.dp),
                color = MaterialTheme.colorScheme.tertiary,
                modifier = Modifier
                    .padding(top = 1.dp)
                    .size(21.dp),
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(
                        Icons.Outlined.Check,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.onTertiary,
                        modifier = Modifier.size(IconSize.Small),
                    )
                }
            }
            Spacer(Modifier.width(10.dp))
            Column {
                Text(
                    t("thread.consentAsked"),
                    style = MaterialTheme.typography.bodySmall.copy(
                        fontSize = 12.5.sp,
                        lineHeight = 19.sp,
                    ),
                    color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.85f),
                )
                Text(
                    t("thread.consentRecorded"),
                    style = MaterialTheme.typography.labelSmall.copy(
                        fontSize = 10.5.sp,
                    ),
                    color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.75f),
                    modifier = Modifier.padding(top = 2.dp),
                )
            }
        }
    }
}

/** The To entry: paper pill, ink focus ring, tabular numerals. */
@Composable
private fun RecipientField(
    value: String,
    onValueChange: (String) -> Unit,
) {
    var focused by remember { mutableStateOf(false) }
    val ring = if (focused) MaterialTheme.colorScheme.primary
    else MaterialTheme.colorScheme.surfaceContainerHigh
    val ringWidth = if (focused) 2.dp else 1.5.dp
    Surface(
        shape = RoundedCornerShape(16.dp),
        color = MaterialTheme.colorScheme.surface,
        modifier = Modifier
            .fillMaxWidth()
            .border(ringWidth, ring, RoundedCornerShape(16.dp)),
    ) {
        BasicTextField(
            value = value,
            onValueChange = onValueChange,
            singleLine = true,
            textStyle = MaterialTheme.typography.bodyLarge.copy(
                fontSize = 15.sp,
                fontWeight = FontWeight.SemiBold,
                fontFeatureSettings = "tnum",
                color = MaterialTheme.colorScheme.onSurface,
            ),
            cursorBrush = SolidColor(MaterialTheme.colorScheme.primary),
            modifier = Modifier
                .fillMaxWidth()
                .onFocusChanged { focused = it.isFocused }
                .padding(horizontal = 15.dp, vertical = 13.dp),
            decorationBox = { inner ->
                Box {
                    if (value.isEmpty()) {
                        Text(
                            t("thread.recipientPlaceholder"),
                            style = MaterialTheme.typography.bodyLarge.copy(fontSize = 15.sp),
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                                .copy(alpha = 0.7f),
                        )
                    }
                    inner()
                }
            },
        )
    }
}

/** The chosen recipient as a paper pill with a clear affordance. */
@Composable
private fun RecipientChip(
    contact: Contact,
    onClear: () -> Unit,
) {
    Surface(
        shape = RoundedCornerShape(16.dp),
        color = MaterialTheme.colorScheme.surface,
        modifier = Modifier
            .fillMaxWidth()
            .border(2.dp, MaterialTheme.colorScheme.primary, RoundedCornerShape(16.dp)),
    ) {
        Row(
            Modifier.padding(horizontal = 12.dp, vertical = 9.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            InitialsAvatar(contact.name ?: formatPhone(contact.phone_e164), size = 28.dp)
            Spacer(Modifier.width(10.dp))
            CopyablePhoneNumber(
                contact.phone_e164.takeIf { contact.name == null },
                label = (contact.name ?: formatPhone(contact.phone_e164)) +
                    if (contact.opted_out) ", " + t("thread.optedOut") else "",
                style = MaterialTheme.typography.bodyLarge.copy(
                    fontSize = 15.sp,
                    fontWeight = FontWeight.SemiBold,
                ),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            Icon(
                Icons.Outlined.Close,
                contentDescription = t("thread.clearRecipient"),
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier
                    .size(IconSize.Default)
                    .clickable(onClick = onClear),
            )
        }
    }
}

@Composable
private fun ContactMatchRow(
    contact: Contact,
    onClick: () -> Unit,
) {
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 11.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        InitialsAvatar(contact.name ?: formatPhone(contact.phone_e164), size = 32.dp)
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f)) {
            Text(
                contact.name ?: formatPhone(contact.phone_e164),
                style = MaterialTheme.typography.bodyMedium.copy(
                    fontSize = 13.5.sp,
                    fontWeight = FontWeight.SemiBold,
                ),
            )
            CopyablePhoneNumber(
                contact.phone_e164,
                label = formatPhone(contact.phone_e164) +
                    if (contact.opted_out) ", " + t("thread.optedOut") else "",
                style = MaterialTheme.typography.labelSmall.copy(fontSize = 11.5.sp),
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

/** The message body well: paper, soft inset ring, roomy min height. */
@Composable
private fun MessageBox(
    value: String,
    onValueChange: (String) -> Unit,
) {
    Surface(
        shape = RoundedCornerShape(18.dp),
        color = MaterialTheme.colorScheme.surface,
        modifier = Modifier
            .fillMaxWidth()
            .border(
                1.5.dp,
                MaterialTheme.colorScheme.surfaceContainerHigh,
                RoundedCornerShape(18.dp),
            ),
    ) {
        BasicTextField(
            value = value,
            onValueChange = onValueChange,
            textStyle = MaterialTheme.typography.bodyMedium.copy(
                fontSize = 14.sp,
                lineHeight = 21.sp,
                color = MaterialTheme.colorScheme.onSurface,
            ),
            cursorBrush = SolidColor(MaterialTheme.colorScheme.primary),
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 96.dp)
                .padding(horizontal = 15.dp, vertical = 14.dp),
            decorationBox = { inner ->
                Box {
                    if (value.isEmpty()) {
                        Text(
                            t("thread.textPlaceholder"),
                            style = MaterialTheme.typography.bodyMedium.copy(
                                fontSize = 14.sp,
                            ),
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                                .copy(alpha = 0.7f),
                        )
                    }
                    inner()
                }
            },
        )
    }
}

/** Cream quiet-hours notice — informational, never an error. */
@Composable
private fun QuietHoursNotice(text: String) {
    val dark = isDarkTheme()
    val bg = if (dark) NoteAmber.DarkBg else BrandColor.Cream
    val ink = NoteAmber.ink()
    Row(
        Modifier
            .fillMaxWidth()
            .background(bg, RoundedCornerShape(14.dp))
            .padding(horizontal = 13.dp, vertical = 10.dp),
        verticalAlignment = Alignment.Top,
    ) {
        Icon(
            Icons.Outlined.Schedule,
            contentDescription = null,
            tint = ink,
            modifier = Modifier
                .padding(top = 2.dp)
                .size(IconSize.Small),
        )
        Spacer(Modifier.width(8.dp))
        Text(
            text,
            style = MaterialTheme.typography.labelSmall.copy(
                fontSize = 11.5.sp,
                lineHeight = 17.sp,
            ),
            color = ink,
        )
    }
}

/** Full-width ink send pill with the lime action mark. */
@Composable
private fun SendPill(
    label: String,
    enabled: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    // Disabled = the whole pill washes together (container AND lime mark),
    // so the resting state reads as one quiet object, not a lit button on a
    // faded bar.
    val alpha = if (enabled) 1f else 0.5f
    Surface(
        onClick = onClick,
        enabled = enabled,
        shape = CircleShape,
        color = MaterialTheme.colorScheme.primary.copy(alpha = alpha),
        modifier = modifier,
    ) {
        Row(
            Modifier.padding(start = 22.dp, top = 8.dp, bottom = 8.dp, end = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                label,
                style = MaterialTheme.typography.bodyLarge.copy(
                    fontSize = 15.sp,
                    fontWeight = FontWeight.SemiBold,
                ),
                color = MaterialTheme.colorScheme.onPrimary,
                modifier = Modifier.weight(1f),
            )
            Surface(
                shape = CircleShape,
                color = MaterialTheme.colorScheme.tertiary.copy(alpha = alpha),
                modifier = Modifier.size(42.dp),
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(
                        Icons.Outlined.ArrowUpward,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.onTertiary.copy(alpha = alpha),
                        modifier = Modifier.size(IconSize.Default),
                    )
                }
            }
        }
    }
}

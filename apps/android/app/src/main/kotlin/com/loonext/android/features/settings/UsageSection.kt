package com.loonext.android.features.settings

import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Slider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.unit.dp
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.AiFeatureUsage
import com.loonext.android.core.model.Capability
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.MemberRole
import com.loonext.android.core.model.Usage
import com.loonext.android.core.model.UsageMonth
import com.loonext.android.core.model.UsageStatus
import com.loonext.android.core.model.UsageStorage
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.core.time.parseServerTime
import com.loonext.android.features.compose.NoteAmber
import com.loonext.android.features.tasks.warningInk
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.ItemRow
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.rememberCacheFirst
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.userMessage
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneId
import kotlin.math.roundToInt
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** The settings the search finds behind "Show the numbers", so arriving at one unfolds them. */
private val NUMBER_ANCHORS = setOf("usage-this-period", "usage-lou", "usage-history", "usage-counting")

private const val MIN_CAP_MULTIPLIER = 1.0

@Composable
private fun digits(value: Long): String = groupDigits(value, LocalAppLocale.current)

private fun shortDay(iso: String?, locale: String?): String? =
    parseServerTime(iso)?.atZone(ZoneId.systemDefault())?.let { TimestampFormat.shortDate(it.toLocalDate(), locale) }

/** "2026-03" → "Mar". */
private fun monthLabel(month: String, locale: String?): String =
    runCatching { TimestampFormat.shortMonth(YearMonth.parse(month), locale) }.getOrDefault(month)

/**
 * Usage: whether the period is within fair use, whether texts are landing, and where sending
 * pauses. #178: usage is never a wall, so there are no meters, and the raw numbers stay folded
 * away for the owner.
 */
@Composable
fun UsageSection(
    scope: SettingsScope,
    company: CompanyView,
    onCompanyUpdated: (CompanyView) -> Unit,
) {
    var refreshKey by remember { mutableIntStateOf(0) }
    val locale = LocalAppLocale.current
    val state = rememberCacheFirst(
        cache = scope.graph.storeCache,
        key = CacheKeys.usage(scope.companyId) + "/$locale",
        refreshKey = refreshKey,
    ) { scope.repo.usage(scope.companyId, locale) }

    when (val current = state) {
        is LoadState.Loading -> SettingsSectionSkeleton(cards = 2)
        is LoadState.Failed -> LoadError(
            current.message,
            onRetry = { refreshKey++ },
            modifier = Modifier.padding(vertical = 48.dp),
        )

        is LoadState.Ready -> {
            val usage = current.value
            if (company.plan == null || usage.included_segments == 0L) {
                SettingsCard {
                    Text(
                        t("settingsMore.usageNone"),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(vertical = 10.dp),
                    )
                }
            } else {
                PeriodUsage(scope, company, usage) { updated ->
                    onCompanyUpdated(updated)
                    // The pause point is on the usage reading too.
                    refreshKey++
                }
            }
        }
    }
}

@Composable
private fun PeriodUsage(
    scope: SettingsScope,
    company: CompanyView,
    usage: Usage,
    onCompanyUpdated: (CompanyView) -> Unit,
) {
    val context = LocalContext.current
    val isOwner = SettingsRoleGate.canChangeOverageCap(scope.role)
    val multiplier = normalizeCapMultiplier(company.overageCapMultiplier)
    var isCapOpen by rememberSaveable { mutableStateOf(false) }
    val openCap = { isCapOpen = true }.takeIf { isOwner }

    if (usage.status == UsageStatus.CAPPED) {
        CapNotice(usage, onRaise = openCap.takeIf { multiplier < MAX_CAP_MULTIPLIER })
    }

    SettingsCard {
        FairUseRow(usage) { openExternal(context, FAIR_USE_URL) }
        DeliveryRow(usage)
        HorizontalDivider()
        SettingsRowAnchor("spending-cap") {
            ItemRow(
                title = t("settingsMore.usagePausesAt"),
                detail = if (isOwner) null else plain(t("settingsMore.usageOnlyOwnerCap")),
                value = t("settingsMore.usageMessagesCount", "count" to digits(messageCap(usage).cap)),
                onOpen = openCap,
            )
        }
    }

    if (MemberRole.has(scope.role, Capability.BILLING_MANAGE)) {
        SettingsCard {
            SettingsRowAnchor("usage-export") { UsageExportRow(scope) }
            if (isOwner) {
                HorizontalDivider()
                UsageNumbers(usage)
            }
        }
    }

    if (isCapOpen) {
        CapSheet(
            scope = scope,
            company = company,
            usage = usage,
            onDismiss = { isCapOpen = false },
            onSaved = {
                isCapOpen = false
                onCompanyUpdated(it)
            },
        )
    }
}

/**
 * #178: where this period stands, in words and never as a meter. Figures show only once usage
 * runs past what the plan covers.
 */
@Composable
private fun FairUseRow(usage: Usage, onOpen: () -> Unit) {
    if (usage.status != UsageStatus.PACING && usage.status != UsageStatus.CAPPED) {
        ItemRow(title = t("settingsMore.usageWithinFairUse"), onOpen = onOpen)
        return
    }
    val voice = usage.voice
    val isPast = usage.used_segments > usage.included_segments ||
        (voice.included_minutes > 0 && voice.used_minutes > voice.included_minutes)
    val amount = usage.overage_projection.projected_overage_cents
    val detail = buildList {
        for (meter in hotMeters(usage)) {
            add(
                when (meter) {
                    UsageMeter.MESSAGES -> t(
                        "settingsMore.usageMessagesUsed",
                        "used" to digits(usage.used_segments),
                        "included" to digits(usage.included_segments),
                    )

                    UsageMeter.CALLING -> t(
                        "settingsMore.usageMinutesUsed",
                        "used" to digits(voice.used_minutes),
                        "included" to digits(voice.included_minutes),
                    )
                },
            )
        }
        if (amount > 0) {
            add(t("settingsMore.usageExtraByEnd", "amount" to formatCents(amount, LocalAppLocale.current)))
        }
    }
    // The notice above a paused period already has the triangle.
    val triangle: (@Composable () -> Unit)? = if (usage.status == UsageStatus.PACING) {
        {
            Icon(
                Icons.Outlined.WarningAmber,
                contentDescription = null,
                tint = warningInk(),
                modifier = Modifier.size(IconSize.Default),
            )
        }
    } else {
        null
    }
    ItemRow(
        title = t(if (isPast) "settingsMore.usagePastPlan" else "settingsMore.usageOnPacePast"),
        detail = plain(detail.joinToString(" ")),
        detailLines = 4,
        leading = triangle,
        onOpen = onOpen,
    )
}

/** What stopped at the spending cap, or is about to, and the one thing to do. */
@Composable
private fun CapNotice(usage: Usage, onRaise: (() -> Unit)?) {
    val messages = messageCap(usage)
    val minutes = minuteCap(usage)
    val areTextsPaused = messages.isReached
    val areCallsPaused = minutes?.isReached == true
    val isPaused = areTextsPaused || areCallsPaused

    val text = if (isPaused) {
        val date = parseServerTime(usage.period_end)?.atZone(ZoneId.systemDefault())?.toLocalDate() ?: LocalDate.now()
        t(
            when {
                !areCallsPaused -> "settingsMore.usagePausedTexts"
                !areTextsPaused -> "settingsMore.usagePausedCalls"
                else -> "settingsMore.usagePausedBoth"
            },
            "date" to TimestampFormat.monthAndDay(date, LocalAppLocale.current),
        )
    } else {
        val isCalling = minutes != null && minutes.share > messages.share
        val near = if (isCalling) minutes else messages
        t(
            if (isCalling) "settingsMore.usageNearCapMinutes" else "settingsMore.usageNearCapMessages",
            "used" to digits(near.used),
            "cap" to digits(near.cap),
        )
    }
    val button: (@Composable () -> Unit)? = onRaise?.let { raise ->
        {
            val label = t("settingsMore.usageRaiseCap")
            if (isPaused) Button(onClick = raise) { Text(label) } else SecondaryButton(onClick = raise) { Text(label) }
        }
    }
    AttentionNotice(text, button)
}

/**
 * #426: whether texts are landing. Counts, not a rate: a few texts a week make one disconnected
 * number look like a problem. Unfolds per country only when there is more than one.
 */
@Composable
private fun DeliveryRow(usage: Usage) {
    val delivery = usage.delivery ?: return
    if (delivery.delivered + delivery.failed + delivery.pending == 0L) return
    var isOpen by rememberSaveable { mutableStateOf(false) }
    val countries = delivery.by_country.filter { it.delivered + it.failed + it.pending > 0L }
    val unfolds = countries.size > 1
    val detail = listOfNotNull(
        if (delivery.failed > 0) {
            t("settingsMore.usageNotDelivered", "count" to digits(delivery.failed))
        } else {
            null
        },
        if (delivery.pending > 0) {
            t("settingsMore.usageOnTheWay", "count" to digits(delivery.pending))
        } else {
            null
        },
    ).joinToString(", ")

    HorizontalDivider()
    SettingsRowAnchor("usage-delivery") {
        ItemRow(
            title = t("settingsMore.usageDelivered"),
            detail = if (detail.isEmpty()) null else plain(detail),
            value = digits(delivery.delivered),
            isExpanded = if (unfolds) isOpen else null,
            onOpen = if (unfolds) ({ isOpen = !isOpen }) else null,
        )
        if (isOpen) {
            Column(Modifier.padding(bottom = 10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                for (row in countries) {
                    val rate = row.rate
                    FigureLine(
                        countryLabel(row.country),
                        if (rate == null) {
                            t(
                                "settingsMore.deliveryCounts",
                                "delivered" to digits(row.delivered),
                                "total" to digits(row.delivered + row.failed),
                            )
                        } else {
                            t("settingsMore.deliveryPercent", "percent" to "${(rate * 100).roundToInt()}")
                        },
                    )
                }
            }
        }
    }
}

/** A small label and its figure, for the lines under an open row. */
@Composable
private fun FigureLine(label: String, figure: String) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        ReadOnlyLine(label, Modifier.weight(1f))
        ReadOnlyLine(figure)
    }
}

/** Human name for a destination bucket. */
@Composable
private fun countryLabel(code: String): String = when (code) {
    "US" -> t("settingsMore.countryUs")
    "CA" -> t("settingsMore.countryCa")
    else -> t("settingsMore.countryElsewhere")
}

/**
 * The spending cap, opened from its row. Moving the slider shows where sending would pause;
 * nothing is saved until "Save cap", because this is money.
 */
@Composable
private fun CapSheet(
    scope: SettingsScope,
    company: CompanyView,
    usage: Usage,
    onDismiss: () -> Unit,
    onSaved: (CompanyView) -> Unit,
) {
    val current = normalizeCapMultiplier(company.overageCapMultiplier)
    var proposed by rememberSaveable { mutableDoubleStateOf(current) }
    var isSaving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val coroutines = rememberCoroutineScope()
    val haptics = rememberHaptics()
    val locale = LocalAppLocale.current

    fun digitsAt(multiplier: Double) = groupDigits(capSegments(usage.included_segments, multiplier), locale)
    val pausesAt = t("settingsMore.usageMessagesCount", "count" to digitsAt(proposed))

    fun save() {
        haptics.tap()
        error = null
        isSaving = true
        coroutines.launch {
            try {
                val updated = scope.repo.updateCompany(
                    scope.companyId,
                    buildJsonObject { put("overage_cap_multiplier", proposed) },
                )
                haptics.confirm()
                scope.showMessage(
                    AppStrings.translate(
                        locale,
                        "settingsMore.usageCapSaved",
                        mapOf("count" to digitsAt(proposed)),
                    ),
                )
                onSaved(updated)
            } catch (cause: Exception) {
                error = cause.userMessage(locale)
            } finally {
                isSaving = false
            }
        }
    }

    SettingSheet(
        title = t("settingsMore.spendingCap"),
        body = plain(t("settingsMore.usageCapNote")),
        onDismiss = onDismiss,
    ) {
        ReadOnlyLine(t("settingsMore.usagePausesAt"))
        Text(pausesAt, style = MaterialTheme.typography.headlineSmall)
        if (usage.voice.cap_minutes != null) {
            ReadOnlyLine(
                t(
                    "settingsMore.usageCallsPauseAt",
                    "count" to digits(capSegments(usage.voice.included_minutes, proposed)),
                ),
            )
        }

        val label = t("settingsMore.usagePausesAt")
        Slider(
            value = proposed.toFloat(),
            onValueChange = { value -> proposed = Math.round(value * 2.0) / 2.0 },
            valueRange = MIN_CAP_MULTIPLIER.toFloat()..MAX_CAP_MULTIPLIER.toFloat(),
            // Half steps: fine enough to land where you want, coarse enough for a thumb.
            steps = ((MAX_CAP_MULTIPLIER - MIN_CAP_MULTIPLIER) * 2).toInt() - 1,
            enabled = !isSaving,
            modifier = Modifier.padding(top = 8.dp).semantics {
                contentDescription = label
                stateDescription = pausesAt
            },
        )
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            ReadOnlyLine(digitsAt(MIN_CAP_MULTIPLIER))
            ReadOnlyLine(digitsAt(MAX_CAP_MULTIPLIER))
        }

        val summary = describeCapChange(current, proposed, usage.included_segments, locale).summary
        if (summary.isNotEmpty()) {
            Text(
                summary,
                style = MaterialTheme.typography.bodyMedium,
                modifier = Modifier.padding(top = 12.dp),
            )
        }
        SettingChoiceNote(
            scope,
            "overage_cap_multiplier",
            company.overage_cap_multiplier ?: JsonNull,
            t("settingsMore.usageMessagesCount", "count" to digitsAt(3.0)),
        )
        CallEffectNote(scope, "over_cap")
        InlineError(error)
        Spacer(Modifier.height(16.dp))
        Button(onClick = ::save, enabled = !isSaving && proposed != current) {
            Text(if (isSaving) t("common.saving") else t("settingsMore.saveCap"))
        }
    }
}

/** #178: every raw number lives here, for the owner, folded away on arrival. */
@Composable
private fun UsageNumbers(usage: Usage) {
    val anchor = LocalSettingsAnchor.current
    var isOpen by rememberSaveable { mutableStateOf(anchor in NUMBER_ANCHORS) }
    ItemRow(
        title = t("settingsMore.showNumbers"),
        isExpanded = isOpen,
        onOpen = { isOpen = !isOpen },
    )
    if (!isOpen) return

    val locale = LocalAppLocale.current
    val start = shortDay(usage.period_start, locale)
    val end = shortDay(usage.period_end, locale)
    NumbersSection(
        "usage-this-period",
        if (start != null && end != null) {
            t("settingsMore.usagePeriodRange", "start" to start, "end" to end)
        } else {
            t("settingsMore.usageThisPeriod")
        },
    ) {
        PeriodNumbers(usage)
        Spacer(Modifier.height(10.dp))
        StorageBreakdown(usage.storage)
    }
    if (usage.ai.isNotEmpty()) {
        NumbersSection("usage-lou", t("settingsMore.louThisMonth")) { AiUsageBars(usage.ai) }
    }
    if (usage.history.isNotEmpty()) {
        NumbersSection("usage-history", t("settingsMore.lastSixMonths")) { HistoryBars(usage.history) }
    }
    NumbersSection("usage-counting", t("settingsMore.howCounted")) {
        ReadOnlyLine(t("settingsMore.usageCounting"))
    }
}

@Composable
private fun NumbersSection(anchor: String, title: String, content: @Composable () -> Unit) {
    SettingsRowAnchor(anchor) {
        Text(
            title,
            style = MaterialTheme.typography.titleSmall,
            modifier = Modifier.padding(top = 14.dp, bottom = 6.dp).semantics { heading() },
        )
        content()
    }
    Spacer(Modifier.height(10.dp))
}

@Composable
private fun PeriodNumbers(usage: Usage) {
    val locale = LocalAppLocale.current
    val voice = usage.voice
    ItemRow(
        title = t("settingsMore.usageSent"),
        value = t(
            "settingsMore.usageOfIncluded",
            "used" to digits(usage.used_segments),
            "included" to digits(usage.included_segments),
        ),
    )
    if (usage.overage_segments > 0) {
        HorizontalDivider()
        ItemRow(
            title = t("settingsMore.usageExtraMessages"),
            detail = plain(digits(usage.overage_segments)),
            value = formatCents(usage.projected_overage_cents, locale),
        )
    }
    if (usage.inbound_segments > 0) {
        HorizontalDivider()
        ItemRow(
            title = t("settingsMore.usageReceived"),
            detail = plain(t("settingsMore.usageAlwaysFree")),
            value = digits(usage.inbound_segments),
        )
    }
    if (voice.included_minutes > 0) {
        HorizontalDivider()
        ItemRow(
            title = t("settingsMore.usageCallingMinutes"),
            detail = if (voice.overage_billed) plain(t("settingsMore.usageExtraMinutesRate")) else null,
            value = t(
                "settingsMore.usageOfIncluded",
                "used" to digits(voice.used_minutes),
                "included" to digits(voice.included_minutes),
            ),
        )
    }
    if (voice.overage_billed && voice.overage_minutes > 0) {
        HorizontalDivider()
        ItemRow(
            title = t("settingsMore.usageExtraMinutes"),
            detail = plain(digits(voice.overage_minutes)),
            value = formatCents(voice.projected_overage_cents, locale),
        )
    }
    voice.cap_minutes?.let { cap ->
        HorizontalDivider()
        ItemRow(
            title = t("settingsMore.usageCallingPausesAt"),
            value = t("settingsMore.usageMinutesCount", "count" to digits(cap)),
        )
    }
}

@Composable
private fun AiUsageBars(features: List<AiFeatureUsage>) {
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        for (feature in features) {
            val pct =
                if (feature.cap > 0) {
                    ((feature.used.toDouble() / feature.cap) * 100).toInt().coerceIn(0, 100)
                } else {
                    0
                }
            // Say it before it bites, where the number already lives.
            val nearCap = feature.enabled && pct >= 80
            Column {
                Row(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Text(
                        LOU_SKILLS[feature.key]?.let { t(it.name) } ?: feature.label.replaceFirstChar { it.uppercase() },
                        modifier = Modifier.weight(1f),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurface,
                    )
                    Text(
                        if (feature.enabled) {
                            t(
                                "settingsMore.usedOfCap",
                                "used" to digits(feature.used),
                                "cap" to digits(feature.cap),
                            )
                        } else {
                            t("settingsMore.off")
                        },
                        softWrap = false,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                Spacer(Modifier.height(6.dp))
                Box(
                    Modifier
                        .fillMaxWidth()
                        .height(6.dp)
                        .clip(RoundedCornerShape(3.dp))
                        .background(MaterialTheme.colorScheme.surfaceContainerHighest),
                ) {
                    Box(
                        Modifier
                            .fillMaxWidth(if (feature.enabled) pct / 100f else 0f)
                            .fillMaxHeight()
                            .clip(RoundedCornerShape(3.dp))
                            .background(
                                if (nearCap) {
                                    NoteAmber.ink()
                                } else {
                                    MaterialTheme.colorScheme.primary
                                },
                            ),
                    )
                }
                if (nearCap) {
                    Spacer(Modifier.height(4.dp))
                    Text(
                        t("settingsMore.aiNearLimit"),
                        style = MaterialTheme.typography.bodySmall,
                        color = NoteAmber.ink(),
                    )
                }
                // Left out rather than shown as zeroes: a skill used 40 times with nothing
                // recorded says nothing about how good its work was.
                if (feature.enabled && feature.outcomesRecorded > 0) {
                    Spacer(Modifier.height(4.dp))
                    Text(
                        feature.outcomes.joinToString(", ") { "${it.count} ${it.label}" },
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }
    }
}

@Composable
private fun StorageBreakdown(storage: UsageStorage) {
    // The CATCH-ALL is filtered on its key rather than on its words: comparing
    // two translated labels is a test that quietly stops matching in French.
    val rows = listOf(
        "settingsMore.storageReceived" to storage.received_media_bytes,
        "settingsMore.storageSent" to storage.sent_media_bytes,
        "settingsMore.storageNotes" to storage.attachments_bytes,
        "settingsMore.storageVoicemail" to storage.voicemail_bytes,
        "settingsMore.storageOther" to storage.other_bytes,
    ).filter { (key, bytes) -> bytes > 0 || key != "settingsMore.storageOther" }

    ReadOnlyLine(t("settingsMore.storedFree", "size" to formatBytes(storage.totalStored)))
    Spacer(Modifier.height(6.dp))
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        for ((key, bytes) in rows) FigureLine(t(key), formatBytes(bytes))
    }
}

@Composable
private fun HistoryBars(history: List<UsageMonth>) {
    val locale = LocalAppLocale.current
    val months = history.takeLast(6)
    val max = months.maxOf { it.segments }.coerceAtLeast(1)

    Row(
        Modifier
            .fillMaxWidth()
            .height(120.dp)
            .horizontalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(14.dp),
        verticalAlignment = Alignment.Bottom,
    ) {
        months.forEach { month ->
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Bottom,
                modifier = Modifier.fillMaxHeight(),
            ) {
                Text(
                    digits(month.segments),
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Spacer(Modifier.height(2.dp))
                val fraction = (month.segments.toFloat() / max).coerceIn(0.02f, 1f)
                Box(
                    Modifier
                        .width(30.dp)
                        .fillMaxHeight(fraction * 0.7f)
                        .background(
                            MaterialTheme.colorScheme.primary.copy(
                                alpha = if (month == months.last()) 1f else 0.45f,
                            ),
                            RoundedCornerShape(topStart = 4.dp, topEnd = 4.dp),
                        ),
                )
                Spacer(Modifier.height(4.dp))
                Text(
                    monthLabel(month.month, locale),
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

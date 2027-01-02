package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Column
import com.loonext.android.core.model.allows
import com.loonext.android.ui.common.Choice
import com.loonext.android.ui.common.ChoiceCards
import com.loonext.android.ui.common.LoadErrorVariant
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.ConfirmDialog
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Pause
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.IconButton
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.unit.dp
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.NumberAccessExplanation
import com.loonext.android.core.model.numberAccessLevelLabel
import com.loonext.android.core.model.numberAccessReason
import com.loonext.android.core.model.numberAccessSelfNote
import com.loonext.android.core.model.sortedForOwner
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.HeldNumbers
import com.loonext.android.core.model.Member
import com.loonext.android.core.model.MemberRole
import com.loonext.android.core.model.NumberHealth
import com.loonext.android.core.model.NumberStatus
import com.loonext.android.core.ownership.HandoverConfirmation
import com.loonext.android.core.model.PhoneNumberSummary
import com.loonext.android.core.model.Capability
import com.loonext.android.ui.common.AppSheet
import com.loonext.android.ui.common.ItemRow
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.PaperCard
import com.loonext.android.ui.common.ResyncOnResume
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.formatPhone
import com.loonext.android.ui.common.CopyablePhoneNumber
import com.loonext.android.ui.common.rememberCacheFirst
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.rememberSaves
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import java.util.UUID

/** `source` of a landline that only texts through Loonext. */
private const val HOSTED_SOURCE = "hosted"

/** The number the app's banner names, for the link that leads here. */
const val NEEDS_YOU_ANCHOR = "needs-you"

/** Everything the numbers screen shows, loaded together. */
private data class NumbersData(
    val numbers: List<PhoneNumberSummary>,
    val ports: List<PortRequest>,
    val textEnablements: List<TextEnablementOrder>,
    val registration: RegistrationDetailPair,
)

/**
 * Numbers (#157): one list of the workspace's numbers and the ones moving here, then whatever
 * else is under way (landlines, US registration), then one card to add another.
 * Realtime `number.updated` / `registration.updated` / `port.updated` events
 * refetch (payloads are ID-only by design).
 */
@Composable
fun NumbersSection(
    scope: SettingsScope,
    company: CompanyView,
    onRefreshCompany: () -> Unit,
    onOpenPlans: () -> Unit,
    onOpenHelp: () -> Unit,
) {
    var refreshKey by remember { mutableIntStateOf(0) }
    val sources = rememberLeadSources(scope)
    // #176 cache-first: the whole numbers surface paints instantly from
    // StoreCache after the first in-process fetch; realtime and mutation
    // refreshKey bumps revalidate silently.
    val state = rememberCacheFirst(
        cache = scope.graph.storeCache,
        key = CacheKeys.numbers(scope.companyId),
        refreshKey = refreshKey,
    ) {
        coroutineScope {
            val numbers = async { scope.repo.numbers(scope.companyId).data }
            val ports = async { scope.repo.ports(scope.companyId).data }
            val textEnablements = async { scope.repo.textEnablements(scope.companyId).data }
            val registration = async { scope.repo.registration(scope.companyId) }
            NumbersData(numbers.await(), ports.await(), textEnablements.await(), registration.await())
        }
    }
    LaunchedEffect(scope.companyId) {
        scope.graph.realtime.events.collect { event ->
            if (event.event == "number.updated" ||
                event.event == "registration.updated" ||
                event.event == "port.updated"
            ) {
                refreshKey++
            }
        }
    }
    // #215: this section had no reconnect subscriber — an in-foreground socket
    // re-JOIN must also refetch (a provisioning/10DLC frame may have been
    // skipped while the channel was down).
    LaunchedEffect(scope.companyId) {
        scope.graph.realtime.reconnected.collect { refreshKey++ }
    }
    // ...and a frame missed while backgrounded/blurred heals on return to the
    // foreground.
    ResyncOnResume(scope.companyId) { refreshKey++ }

    // #523: which numbers this workspace holds that its plan does not cover, and
    // both ways back. Owner/admin only — every /v1/billing route is behind
    // `billing.manage` — which is why [suspendedNumberNote] explains the hold
    // from `subscription_status` for everybody else and needs no read at all.
    //
    // ASKED ONLY WHEN THE ANSWER COULD BE ANYTHING BUT EMPTY. The company view
    // already carries every number's status, so "is anything suspended" is free,
    // and a workspace holding nothing must never pay for the round trip. Same
    // discipline as `missed-while-off` and the pause read on the billing screen.
    //
    // The COUNT is the re-ask key rather than a boolean: an upgrade to Pro
    // reinstates what the bigger allowance fits and can leave a third number
    // held, and a boolean would still read `true` afterwards while this screen
    // went on quoting the Starter allowance over a Pro subscription.
    val suspendedCount = company.numbers.count { it.status == NumberStatus.SUSPENDED }
    val canManageBilling = SettingsRoleGate.canManageBilling(scope.role)
    var held by remember(scope.companyId) { mutableStateOf<HeldNumbers?>(null) }
    LaunchedEffect(suspendedCount, canManageBilling, refreshKey, scope.companyId) {
        // A FAILED READ DRAWS NOTHING, and that is not the PauseRead hazard: the
        // note under the number still says it is on hold and still says it has
        // not been given up. Silence here claims nothing — it is the state that
        // existed before this route did.
        held = if (suspendedCount == 0 || !canManageBilling) {
            null
        } else {
            runCatching { scope.repo.heldNumbers(scope.companyId) }.getOrNull()
        }
    }

    // #525: is the plan paused? Asked here because the enable-US card charges a
    // one-time fee for a capability the pause defers, and the card has to say so
    // before somebody presses it.
    //
    // ASKED ONLY WHERE THE ANSWER COULD CHANGE A SENTENCE, the same discipline
    // the hold read above follows. The pause is a Stripe round trip; the only
    // reader whose words it changes is an owner looking at the enable-US card,
    // which is drawn for a CA workspace without US texting and nothing else. An
    // owner holds `billing.manage` (Capability.ALL), so this is never a 403.
    //
    // NOT KEYED ON `refreshKey`. Every realtime number, port and registration
    // frame bumps that, and none of them can change whether a plan is paused —
    // keying on it would spend a Stripe call per event for an answer that cannot
    // have moved. Pausing and resuming both happen on the billing screen, which
    // does its own read.
    val mayEnableUs = company.country == "CA" && !company.us_texting_enabled
    val mayPressEnableUs = SettingsRoleGate.canEnableUsTexting(scope.role)
    var pause by remember(scope.companyId) { mutableStateOf<PauseRead>(PauseRead.Unasked) }
    LaunchedEffect(mayEnableUs, mayPressEnableUs, scope.companyId) {
        // Unasked, and staying that way. Nobody is drawing a sentence that
        // depends on the answer, so there is nothing here to be wrong about.
        if (!mayEnableUs || !mayPressEnableUs) return@LaunchedEffect
        pause = PauseRead.Loading
        pause = runCatching { PauseRead.Answered(scope.repo.pauseState(scope.companyId)) }
            // A FAILED READ IS NOT "NOT PAUSED". [PauseRead.isPaused] is false
            // for it either way, which leaves the card saying exactly what it
            // said before this feature existed — the honest fallback, and the
            // reason the paused wording is additive rather than a rewrite.
            .getOrElse { PauseRead.Failed }
    }

    when (val current = state) {
        is LoadState.Loading -> SettingsSectionSkeleton(cards = 3)
        is LoadState.Failed -> LoadError(
            current.message,
            onRetry = { refreshKey++ },
            modifier = Modifier.padding(vertical = 48.dp),
        )

        is LoadState.Ready -> {
            val data = current.value
            val refresh: () -> Unit = {
                refreshKey++
                onRefreshCompany()
            }
            val inUse = data.numbers.filter { it.status != NumberStatus.RELEASED }
            val canAdd = SettingsRoleGate.canManageNumbers(scope.role) && company.subscriptionActive
            if (inUse.isEmpty() && !canAdd) {
                SettingsCard(title = t("settingsMore.yourNumber")) {
                    ReadOnlyLine(t("settingsMore.noNumberYet"))
                }
            }
            val need = company.needs_you
            val isUnfinished = isRegistrationUnfinished(company, data.registration)
            val isRegistrationStuck = isUnfinished && need?.kind?.startsWith("registration_") == true
            if (isRegistrationStuck) {
                RegistrationCard(scope, company, data.registration, onChanged = refresh)
            }
            val (stuckPorts, movingPorts) = bannerNumberFirst(data.ports, need) { it.phone_e164 }
                .filter { isTransferOpen(it, inUse) }
                .partition(::portNeedsSomebody)
            val (stuckLandlines, movingLandlines) = bannerNumberFirst(data.textEnablements, need) { it.phone_e164 }
                .filter(::isLandlineOrderOpen)
                .partition(::landlineNeedsSomebody)
            // What waits for somebody comes before the numbers that work, and the one the
            // app's banner names first of all. One on its way in goes last.
            val activeCount = inUse.count { it.status == NumberStatus.ACTIVE }
            val (unpicked, working) = numbersWithCard(inUse).partition(::needsNumberChoice)
            val rows = stuckLandlines + stuckPorts + unpicked + working + movingPorts + movingLandlines
            if (rows.isNotEmpty()) {
                PaperCard(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp)) {
                    Column(Modifier.padding(horizontal = 16.dp, vertical = 6.dp)) {
                        rows.forEachIndexed { index, row ->
                            if (index > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                            when (row) {
                                // Keyed: what is open stays open when a transfer moves in the list.
                                is PortRequest -> key(row.id) {
                                    PortRow(scope, row, row.phone_e164 == need?.number, onChanged = refresh)
                                }
                                is TextEnablementOrder -> key(row.id) {
                                    LandlineRow(scope, row, row.phone_e164 == need?.number, onChanged = refresh)
                                }
                                is PhoneNumberSummary -> NumberRow(
                                    scope = scope,
                                    company = company,
                                    number = row,
                                    held = held,
                                    offersOwnSettings = inUse.size > 1 || row.has_own_settings ?: true,
                                    sources = sources?.takeIf { it.asksAboutNumbers(activeCount) },
                                    onOpenPlans = onOpenPlans,
                                    onOpenHelp = onOpenHelp,
                                    onChanged = refresh,
                                )
                            }
                        }
                    }
                }
            }
            // Directly under the numbers while it is what stops them texting,
            // and out of the way once it is done.
            if (isUnfinished && !isRegistrationStuck) {
                RegistrationCard(scope, company, data.registration, onChanged = refresh)
            }
            // #286: what this member cannot reach, and why. Draws nothing for
            // anyone who reaches everything.
            MyAccessCard(scope)
            if (canAdd) {
                AddNumberCard(scope, company, inUse.size, onOpenPlans, onChanged = refresh)
            }
            val reachable = inUse.filter { it.status == NumberStatus.ACTIVE && !it.number_e164.isNullOrBlank() }
            RowsCard(
                if (reachable.isEmpty()) null else ({ TextCodeRow(company, reachable) }),
                if (MemberRole.has(scope.role, Capability.SETTINGS_MANAGE)) {
                    { WebsiteWidgetRow(scope, company, data.numbers, onCompanyUpdated = { onRefreshCompany() }) }
                } else {
                    null
                },
                sources?.takeIf { it.all != null }?.let { loaded -> { LeadSourcesRow(loaded) } },
                if (isUnfinished || mayEnableUs) null else ({ ApprovedRegistrationRow(data.registration) }),
            )
            if (mayEnableUs) EnableUsCard(scope, company, pause, onChanged = refresh)
        }
    }
}

// ---------------------------------------------------------------------------
// One number the workspace has
// ---------------------------------------------------------------------------

/** What pressing a number opened. One at a time: opening the next closes the one before. */
private enum class NumberPanel { Actions, Access, Identity, Hours, Source, Release, BringBack, Choose }

/** One number. Pressing it opens what can be done with it. */
@Composable
private fun NumberRow(
    scope: SettingsScope,
    company: CompanyView,
    number: PhoneNumberSummary,
    /** #523: null for a member, for a failed read, and for nothing on hold. */
    held: HeldNumbers?,
    /**
     * Whether to offer this number's own greeting, hours and replies. With one
     * number they are the workspace's settings a second time.
     */
    offersOwnSettings: Boolean,
    /** Null when nobody is asked where this number's customers come from. */
    sources: LeadSourceList?,
    onOpenPlans: () -> Unit,
    onOpenHelp: () -> Unit,
    onChanged: () -> Unit,
) {
    val locale = LocalAppLocale.current
    // #523: the hold this row may be about, worked out once. The control and
    // the confirmation both read it, so they are about the same state.
    val heldOverAllowance =
        number.status == NumberStatus.SUSPENDED && company.subscriptionActive
    // #722: and the server's list must offer the remediation.
    val choosable = SettingsRoleGate.canManageNumbers(scope.role) && needsNumberChoice(number) &&
        number.allowed_actions.allows("remediate")
    var panel by remember { mutableStateOf<NumberPanel?>(null) }
    val close = { panel = null }

    ItemRow(
        title = number.number_e164?.let(::formatPhone)
            ?: number.requested_area_code?.let { t("settingsMore.areaCodeIs", "areaCode" to it) }
            ?: t("settingsMore.yourNumber"),
        copyValue = number.number_e164,
        detail = when (number.status) {
            NumberStatus.ACTIVE -> number.health?.let { t("settingsMore.numberUnreliable") }
            NumberStatus.PROVISIONING ->
                provisioningWaitCopy(number.created_at, System.currentTimeMillis(), locale)
            NumberStatus.PROVISION_FAILED -> failedNumberCopy(number, locale)
            else -> null
        }?.let(::plain),
        detailLines = Int.MAX_VALUE,
        state = { NumberStatusPill(number) },
        onOpen = when {
            choosable -> ({ panel = NumberPanel.Choose })
            number.number_e164 != null -> ({ panel = NumberPanel.Actions })
            else -> null
        },
    )

    when (panel) {
        null -> Unit
        NumberPanel.Actions -> NumberSheet(
            scope = scope,
            company = company,
            number = number,
            held = held,
            offersOwnSettings = offersOwnSettings,
            sources = sources,
            onOpen = { panel = it },
            onOpenPlans = {
                close()
                onOpenPlans()
            },
            onOpenHelp = {
                close()
                onOpenHelp()
            },
            onDismiss = close,
        )
        NumberPanel.Access -> NumberAccessDialog(scope = scope, number = number, onDismiss = close)
        NumberPanel.Identity ->
            NumberIdentitySheet(scope, company, number, onDismiss = close, onChanged = onChanged)
        NumberPanel.Hours ->
            NumberHoursDialog(scope = scope, number = number, onDismiss = close, onChanged = onChanged)
        NumberPanel.Source -> sources?.let {
            NumberSourceSheet(number.id, it, onChosen = { panel = NumberPanel.Actions }, onDismiss = close)
        }
        NumberPanel.Release -> ReleaseNumberDialog(
            scope = scope,
            number = number,
            heldOverAllowance = heldOverAllowance,
            onDismiss = close,
            onReleased = {
                close()
                onChanged()
            },
        )
        NumberPanel.BringBack -> held?.let { heldNumberPrice(it, company, locale) }?.let { price ->
            BringBackNumberDialog(scope, number, price, onDismiss = close, onChanged = onChanged)
        }
        NumberPanel.Choose -> RemediateNumberFlow(
            scope = scope,
            company = company,
            number = number,
            onDismiss = close,
            onDone = {
                close()
                onChanged()
            },
        )
    }
}

/** What a number's row opens: what is worth knowing about it, and what can be done with it. */
@Composable
private fun NumberSheet(
    scope: SettingsScope,
    company: CompanyView,
    number: PhoneNumberSummary,
    held: HeldNumbers?,
    offersOwnSettings: Boolean,
    sources: LeadSourceList?,
    onOpen: (NumberPanel) -> Unit,
    onOpenPlans: () -> Unit,
    onOpenHelp: () -> Unit,
    onDismiss: () -> Unit,
) {
    val locale = LocalAppLocale.current
    // Who may use it, how it answers and when it is open all describe a number
    // that is answering, and one on hold is not.
    val configurable = SettingsRoleGate.canManageNumbers(scope.role) && number.status == NumberStatus.ACTIVE
    // #523: a held number can be given up too, or its owner is stuck with a line
    // they can neither use nor end. Not while the payment is the problem: the
    // answer there is the card.
    val releasable =
        mayReleaseNumber(number.status, number.number_e164, company.subscriptionActive)
    val canRelease = SettingsRoleGate.canReleaseNumber(scope.role)
    val divider = @Composable { HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant) }

    AppSheet(onDismissRequest = onDismiss) {
        Column(
            Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(start = 20.dp, end = 20.dp, bottom = 24.dp),
        ) {
            CopyablePhoneNumber(
                number.number_e164,
                label = formatPhone(number.number_e164),
                style = MaterialTheme.typography.titleMedium,
            )
            if (number.status == NumberStatus.ACTIVE) {
                // #235: a carrier is filtering this line.
                if (number.health != null) {
                    Text(t("settingsMore.numberUnreliable"), style = MaterialTheme.typography.bodyMedium)
                    ReadOnlyLine(numberHealthCopy(number.health, locale))
                }
                if (number.source == HOSTED_SOURCE) ReadOnlyLine(t("settingsMore.addNumberLandlineNote"))
            }
            // #523: why it is on hold, for every role. The ways back need
            // `billing.manage` and the server's answer.
            val isOnHold = number.status == NumberStatus.SUSPENDED
            val canManageBilling = SettingsRoleGate.canManageBilling(scope.role)
            if (isOnHold) {
                ReadOnlyLine(suspendedNumberNote(company.subscription_status, canManageBilling, locale))
            }
            if (isOnHold && canManageBilling) {
                HeldNumberActions(
                    company,
                    number,
                    held,
                    onBringBack = { onOpen(NumberPanel.BringBack) },
                    onOpenPlans = onOpenPlans,
                    onOpenHelp = onOpenHelp,
                )
            }
            // #366: a crew bigger than one call can ring. Shown to EVERY member,
            // because the person who most needs it is the one wondering why their
            // phone rings less than a colleague's.
            ringCeilingLine(number)?.let { ReadOnlyLine(it) }
            Spacer(Modifier.height(4.dp))
            val price = held?.let { heldNumberPrice(it, company, locale) }
            if (isOnHold && mayUpgradeInstead(company, held, number.id, price)) {
                ItemRow(t("settings.planUpgradeToPro"), onOpen = onOpenPlans)
                divider()
            }
            if (configurable) {
                ItemRow(t("settingsMore.whoCanUse"), onOpen = { onOpen(NumberPanel.Access) })
                if (offersOwnSettings) {
                    divider()
                    ItemRow(t("settingsMore.numberIdentityTitle"), onOpen = { onOpen(NumberPanel.Identity) })
                    divider()
                    ItemRow(t("settingsMore.numberHoursTitle"), onOpen = { onOpen(NumberPanel.Hours) })
                }
            }
            if (sources != null && number.status == NumberStatus.ACTIVE) {
                if (configurable) divider()
                ItemRow(
                    t("settings.numberSourceTitle"),
                    value = sources.active.sourceOf(number.id)?.name ?: t("settings.leadSourceNotTracked"),
                    onOpen = { onOpen(NumberPanel.Source) },
                )
            }
            if (releasable && canRelease) {
                if (configurable) divider()
                ItemRow(
                    t(
                        if (number.source == HOSTED_SOURCE) {
                            "settingsMore.hostedRemoveTexting"
                        } else {
                            "settingsMore.release"
                        },
                    ),
                    onOpen = { onOpen(NumberPanel.Release) },
                )
            }
        }
    }
}

/** Says something only when the number isn't simply working. */
@Composable
private fun NumberStatusPill(number: PhoneNumberSummary) {
    when (number.status) {
        NumberStatus.ACTIVE -> return
        NumberStatus.SUSPENDED ->
            StatusPill(t("settingsMore.statusOnHold"), PillTone.Neutral, icon = Icons.Outlined.Pause)
        NumberStatus.PROVISION_FAILED ->
            if (!needsNumberChoice(number)) {
                StatusPill(t("settingsMore.statusSettingUp"), PillTone.Neutral)
            } else if (number.failure_reason == "timeout") {
                ActionNeededPill()
            } else {
                StatusPill(t("settingsMore.statusFailed"), PillTone.Bad)
            }

        else -> StatusPill(t("settingsMore.statusSettingUp"), PillTone.Neutral)
    }
}

// ---------------------------------------------------------------------------
// Release (owner-only, type-the-number confirmation)
// ---------------------------------------------------------------------------

/**
 * Giving a number up, with the words that are true of THIS number.
 *
 * #523 SPLIT THE BODY IN TWO, because the one that shipped is false in both
 * directions for a held line. "A number is included, so you can set up a new one
 * here afterward" is the worst of it: a workspace on hold is over its allowance
 * by definition, so releasing brings it back TO the allowance — somebody who
 * followed that sentence would try to add a number and be charged for an extra
 * or refused at the Starter cap, having given up the number they already had.
 *
 * The held branch also says the thing the reader most needs to hear before an
 * irreversible press: this is not the only way out. Bringing it back leaves the
 * line working, and it is one screen tap away on the same card. Naming the
 * alternative in front of the destructive control is the honest shape of
 * *Ethical Friction* — the type-to-confirm below is the pause, this is the
 * reason somebody might use it.
 */
@Composable
private fun ReleaseNumberDialog(
    scope: SettingsScope,
    number: PhoneNumberSummary,
    /** #523: this number is on hold because the plan does not cover it. */
    heldOverAllowance: Boolean,
    onDismiss: () -> Unit,
    onReleased: () -> Unit,
) {
    val display = formatPhone(number.number_e164)
    val locale = LocalAppLocale.current
    // A landline stays with its own carrier: releasing it only takes texting off.
    val isLandline = number.source == HOSTED_SOURCE
    var typed by remember { mutableStateOf("") }
    var pending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val coroutines = rememberCoroutineScope()
    val haptics = rememberHaptics()

    val expectedDigits = number.number_e164.orEmpty().filter(Char::isDigit)
    val typedDigits = typed.filter(Char::isDigit)
    val matches = expectedDigits.isNotEmpty() &&
        (typedDigits == expectedDigits || "1$typedDigits" == expectedDigits)

    // #537 audit: permanent, and whoever holds this number next receives the texts
    // this business's customers send it. Typing the number guards against a slip; it
    // is no guard at all against somebody who is not the owner.
    var proof by remember { mutableStateOf<HandoverProof?>(null) }
    var codeRejected by remember { mutableStateOf(false) }

    /** One attempt. The number is closed over, so a retry releases the same one. */
    fun attempt(code: String?) {
        pending = true
        error = null
        coroutines.launch {
            // The kind is carried FORWARD from the demand we are answering, not left at
            // the default. This screen rebuilds its proof on every press — the other two
            // hand the held one back — and the funnel now reads the kind to decide who
            // checks the six digits. Rebuilding it as `EMAIL` sends a stale-factor code
            // to us, where nothing reads it; the funnel recovers from that on the way
            // back, but only after a wasted round trip that puts a live single-use code
            // in one of our own request bodies.
            val request = HandoverProof(
                action = "release_number",
                label = AppStrings.translate(
                    locale,
                    if (isLandline) "settingsMore.hostedTextingRemoved" else "settingsMore.numberReleased",
                    mapOf("number" to display),
                ),
                kind = proof?.kind ?: HandoverConfirmation.Kind.EMAIL,
            ) { digits -> scope.repo.releaseNumber(scope.companyId, number.id, digits) }
            when (val outcome = attemptHandover(scope, request, code, proof != null, locale)) {
                is HandoverOutcome.Done -> {
                    proof = null
                    codeRejected = false
                    scope.showMessage(request.label)
                    onReleased()
                }

                is HandoverOutcome.NeedsCode -> {
                    codeRejected = outcome.refused
                    proof = request.copy(kind = outcome.kind)
                }

                is HandoverOutcome.Failed -> {
                    proof = null
                    error = outcome.message
                }
            }
            pending = false
        }
    }

    ConfirmDialog(
        title = t(
            if (isLandline) "settingsMore.hostedRemoveTitle" else "settingsMore.releaseTitle",
            "number" to display,
        ),
        body = if (isLandline) t("settingsMore.hostedRemoveBody") else releaseNumberBody(heldOverAllowance, locale),
        confirmLabel = t(if (isLandline) "settingsMore.hostedRemoveTexting" else "settingsMore.releaseConfirm"),
        destructive = true,
        pending = pending,
        error = error,
        confirmEnabled = matches,
        dismissLabel = t(if (isLandline) "settingsMore.hostedKeepTexting" else "settingsMore.keepNumber"),
        onDismiss = onDismiss,
        onConfirm = {
            haptics.reject()
            attempt(null)
        },
        extraContent = {
            OutlinedTextField(
                value = typed,
                onValueChange = { typed = it },
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 10.dp),
                singleLine = true,
                enabled = !pending,
                label = { Text(t("settingsMore.typeToConfirm", "text" to display)) },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
            )
        },
    )

    // #537 audit: the proof the server asks for before the number is gone for good.
    proof?.let { pendingProof ->
        HandoverConfirmDialog(
            graph = scope.graph,
            kind = pendingProof.kind,
            pending = pending,
            rejected = codeRejected,
            onConfirm = { code -> attempt(code) },
            onResend = {
                coroutines.launch {
                    runCatching {
                        scope.repo.requestHandoverCode(scope.companyId, pendingProof.action)
                    }
                    // Said either way. Whether an address exists is not ours to leak.
                    scope.showMessage(
                        AppStrings.translate(locale, "settingsMore.codeSent"),
                    )
                }
            },
            onDismiss = {
                proof = null
                codeRejected = false
            },
        )
    }
}

// ---------------------------------------------------------------------------
// #106 access dialog
// ---------------------------------------------------------------------------

private enum class AccessMode { Everyone, MembersView, Admins, Users }

private fun accessModeOf(access: NumberAccess): AccessMode = when (access.access) {
    NumberAccessKind.EVERYONE -> AccessMode.Everyone
    NumberAccessKind.ROLE -> if (access.role == MemberRole.ADMIN) AccessMode.Admins else AccessMode.MembersView
    else -> AccessMode.Users
}

@Composable
private fun NumberAccessDialog(
    scope: SettingsScope,
    number: PhoneNumberSummary,
    onDismiss: () -> Unit,
) {
    var loaded by remember { mutableStateOf<LoadState<Pair<NumberAccess, List<Member>>>>(LoadState.Loading) }
    var retryKey by remember { mutableIntStateOf(0) }
    var mode by remember { mutableStateOf(AccessMode.Everyone) }
    var level by remember { mutableStateOf(NumberAccessLevel.TEXT) }
    var pickedUserIds by remember { mutableStateOf(setOf<String>()) }
    var differs by remember { mutableStateOf("") }
    var pending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val saves = rememberSaves(scope.graph)
    val haptics = rememberHaptics()
    val locale = LocalAppLocale.current

    LaunchedEffect(number.id, retryKey) {
        loaded = LoadState.Loading
        loaded = try {
            val access = scope.repo.numberAccess(scope.companyId, number.id)
            val active = scope.repo.members(scope.companyId).data.filter { it.deactivated_at == null }
            // Whoever was given a level of their own from the Team page.
            differs = active.filter { person -> access.people.any { it.user_id == person.user_id } }
                .joinToString(", ") { it.display_name.ifBlank { AppStrings.translate(locale, "settingsMore.teammate") } }
            val members = active.filter { it.role == MemberRole.MEMBER }
            mode = accessModeOf(access)
            level = access.level ?: NumberAccessLevel.TEXT
            pickedUserIds = access.user_ids.toSet()
            LoadState.Ready(access to members)
        } catch (cause: Exception) {
            LoadState.Failed(cause.userMessage(locale))
        }
    }

    val display = number.number_e164?.let(::formatPhone) ?: t("settingsMore.thisNumber")

    AlertDialog(
        onDismissRequest = { if (!pending) onDismiss() },
        title = { Text(t("settingsMore.whoCanUseNumber", "number" to display)) },
        text = {
            // #180: option rows stay reachable at any viewport height; the
            // member list keeps its own bounded scroll inside.
            Column(Modifier.verticalScroll(rememberScrollState())) {
                Text(
                    t("settingsMore.adminsAlwaysUse"),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Spacer(Modifier.height(8.dp))
                when (val current = loaded) {
                    is LoadState.Loading -> LoadingIndicator()
                    is LoadState.Failed -> LoadError(
                        current.message,
                        onRetry = { retryKey++ },
                        variant = LoadErrorVariant.Inline,
                    )

                    is LoadState.Ready -> {
                        val members = current.value.second
                        AccessModeOptions(
                            mode = mode,
                            saved = accessModeOf(current.value.first),
                            differs = differs,
                            onMode = { mode = it },
                            enabled = !pending,
                        )
                        if (mode == AccessMode.Users) {
                            Spacer(Modifier.height(8.dp))
                            if (members.isEmpty()) {
                                Text(
                                    t("settingsMore.noMembersToPick"),
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            } else {
                                val teammate = t("settingsMore.teammate")
                                LazyColumn(Modifier.heightIn(max = 180.dp)) {
                                    items(members, key = { it.id }) { member ->
                                        val checked = member.user_id in pickedUserIds
                                        Row(
                                            Modifier
                                                .fillMaxWidth()
                                                .toggleable(
                                                    value = checked,
                                                    enabled = !pending,
                                                    onValueChange = { on ->
                                                        pickedUserIds =
                                                            if (on) pickedUserIds + member.user_id
                                                            else pickedUserIds - member.user_id
                                                    },
                                                )
                                                .padding(vertical = 4.dp),
                                            verticalAlignment = Alignment.CenterVertically,
                                        ) {
                                            Checkbox(checked = checked, onCheckedChange = null)
                                            Spacer(Modifier.width(8.dp))
                                            Text(
                                                member.display_name.ifBlank { teammate },
                                                style = MaterialTheme.typography.bodyMedium,
                                            )
                                        }
                                    }
                                }
                                Spacer(Modifier.height(6.dp))
                                ChoiceCards(
                                    choices = listOf(
                                        Choice(NumberAccessLevel.TEXT, t("settingsMore.levelText")),
                                        Choice(NumberAccessLevel.NOTE, t("settingsMore.levelNote")),
                                    ),
                                    selected = level,
                                    enabled = !pending,
                                    onSelect = { level = it },
                                )
                            }
                        }
                    }
                }
                InlineError(error)
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    val ready = loaded as? LoadState.Ready ?: return@Button
                    val activeMemberIds =
                        ready.value.second.map { it.user_id }.toSet()
                    // Stale/deactivated selections are silently dropped (web parity).
                    val picked = pickedUserIds.intersect(activeMemberIds).toList()
                    if (mode == AccessMode.Users && picked.isEmpty()) {
                        error = AppStrings.translate(locale, "settingsMore.pickAtLeastOne")
                        return@Button
                    }
                    // Saving who it already was would undo what was chosen for somebody on their own.
                    val saved = ready.value.first
                    val isSame = mode == accessModeOf(saved) &&
                        (mode != AccessMode.Users || (level == saved.level && picked.toSet() == saved.user_ids.toSet()))
                    if (isSame) {
                        onDismiss()
                        return@Button
                    }
                    pending = true
                    error = null
                    saves.launch {
                        try {
                            scope.repo.setNumberAccess(
                                scope.companyId,
                                number.id,
                                buildAccessBody(mode, level, picked),
                            )
                            haptics.confirm()
                            scope.showMessage(
                                AppStrings.translate(
                                    locale,
                                    "settingsMore.accessUpdated",
                                    mapOf("number" to display),
                                ),
                            )
                            onDismiss()
                        } catch (cause: Exception) {
                            saves.say(cause.userMessage(locale)) { error = it }
                        } finally {
                            pending = false
                        }
                    }
                },
                enabled = loaded is LoadState.Ready && !pending,
            ) { Text(if (pending) t("common.saving") else t("common.save")) }
        },
        dismissButton = {
            SecondaryButton(onClick = onDismiss, enabled = !pending) { Text(t("common.cancel")) }
        },
    )
}

private fun buildAccessBody(
    mode: AccessMode,
    level: String,
    pickedUserIds: List<String>,
): kotlinx.serialization.json.JsonObject = kotlinx.serialization.json.buildJsonObject {
    when (mode) {
        AccessMode.Everyone -> put(
            "access",
            kotlinx.serialization.json.JsonPrimitive(NumberAccessKind.EVERYONE),
        )

        AccessMode.MembersView -> {
            put("access", kotlinx.serialization.json.JsonPrimitive(NumberAccessKind.ROLE))
            put("role", kotlinx.serialization.json.JsonPrimitive(MemberRole.MEMBER))
            put("level", kotlinx.serialization.json.JsonPrimitive(NumberAccessLevel.NOTE))
        }

        AccessMode.Admins -> {
            // Admins always have full access; the level is moot — send 'text'.
            put("access", kotlinx.serialization.json.JsonPrimitive(NumberAccessKind.ROLE))
            put("role", kotlinx.serialization.json.JsonPrimitive(MemberRole.ADMIN))
            put("level", kotlinx.serialization.json.JsonPrimitive(NumberAccessLevel.TEXT))
        }

        AccessMode.Users -> {
            put("access", kotlinx.serialization.json.JsonPrimitive(NumberAccessKind.USERS))
            put(
                "user_ids",
                kotlinx.serialization.json.JsonArray(
                    pickedUserIds.map { kotlinx.serialization.json.JsonPrimitive(it) },
                ),
            )
            put("level", kotlinx.serialization.json.JsonPrimitive(level))
        }
    }
}

@Composable
private fun AccessModeOptions(
    mode: AccessMode,
    /** The one in force, which is where [differs] is said. */
    saved: AccessMode,
    differs: String,
    onMode: (AccessMode) -> Unit,
    enabled: Boolean,
) {
    val but = if (differs.isEmpty() || saved == AccessMode.Users) "" else " " + t("settingsMore.numberAccessDiffers", "names" to differs)
    fun detail(of: AccessMode, hint: String) = if (of == saved) hint + but else hint
    ChoiceCards(
        choices = listOf(
            Choice(
                AccessMode.Everyone,
                t("settingsMore.accessEveryone"),
                detail(AccessMode.Everyone, t("settingsMore.accessEveryoneDetail")),
            ),
            Choice(
                AccessMode.MembersView,
                t("settingsMore.accessMembersView"),
                detail(AccessMode.MembersView, t("settingsMore.accessMembersViewDetail")),
            ),
            Choice(
                AccessMode.Admins,
                t("settingsMore.accessAdmins"),
                detail(AccessMode.Admins, t("settingsMore.accessAdminsDetail")),
            ),
            Choice(
                AccessMode.Users,
                t("settingsMore.accessUsers"),
                t("settingsMore.accessUsersDetail"),
            ),
        ),
        selected = mode,
        enabled = enabled,
        onSelect = onMode,
    )
}

// ---------------------------------------------------------------------------
// Add a number (buy) + remediation
// ---------------------------------------------------------------------------

private enum class NumberWay { New, Transfer, Landline }

/**
 * The three ways to get another number. A transfer and a landline need a number
 * the plan already includes, so they are offered only while one is free: the
 * server refuses them otherwise, and that came after a long form. Same as
 * apps/web/src/components/settings/add-number-card.tsx.
 */
@Composable
internal fun AddNumberCard(
    scope: SettingsScope,
    company: CompanyView,
    numbersInUse: Int,
    onOpenPlans: () -> Unit,
    onChanged: () -> Unit,
) {
    val locale = LocalAppLocale.current
    val facts = planFacts(company.plan, company.billing_currency, company.country, locale) ?: return
    val hasFreeNumber = numbersInUse < facts.numbers
    if (!hasFreeNumber && !company.billing_writes_enabled) return
    val blockedReason = if (hasFreeNumber) {
        null
    } else {
        extraNumberBlockedReason(
            plan = company.plan,
            numbersInUse = numbersInUse,
            country = company.country,
            usTextingEnabled = company.us_texting_enabled,
            billingCurrency = company.billing_currency,
            locale = locale,
        )
    }
    val extraPrice = if (hasFreeNumber) {
        null
    } else {
        extraNumberMonthly(company.plan, company.billing_currency, company.country, locale) ?: return
    }
    var open by remember { mutableStateOf<NumberWay?>(null) }
    val close = { open = null }

    SettingsCard(title = t("settingsMore.addNumber"), anchor = "add-number") {
        if (blockedReason == null) {
            ItemRow(
                title = t("settingsMore.addNumberNew"),
                detail = plain(
                    if (extraPrice == null) {
                        t("settingsMore.addNumberNewIncluded")
                    } else {
                        t("settingsMore.addNumberNewPrice", "price" to extraPrice)
                    },
                ),
                onOpen = { open = NumberWay.New },
            )
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
        }
        if (hasFreeNumber) {
            SettingsRowAnchor(anchor = "port-number") {
                ItemRow(
                    title = t("settingsMore.bringNumber"),
                    detail = plain(t("settingsMore.addNumberBringNote")),
                    onOpen = { open = NumberWay.Transfer },
                )
            }
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            SettingsRowAnchor(anchor = "text-enable") {
                ItemRow(
                    title = t("settingsMore.addNumberLandline"),
                    detail = plain(t("settingsMore.addNumberLandlineNote")),
                    onOpen = { open = NumberWay.Landline },
                )
            }
        } else {
            ReadOnlyLine(
                if (blockedReason == null) {
                    t("settingsMore.addNumberNeedsRoom")
                } else {
                    t("settingsMore.addNumberAllInUse", "reason" to blockedReason)
                },
                Modifier.padding(top = if (blockedReason == null) 12.dp else 0.dp),
            )
            if (company.plan == "starter") {
                SecondaryButton(onClick = onOpenPlans, compact = true, modifier = Modifier.padding(top = 4.dp)) {
                    Text(t("settingsMore.seePlans"))
                }
            }
        }
    }

    when (open) {
        NumberWay.New -> NewNumberFlow(scope, company, extraPrice, onDismiss = close, onChanged = onChanged)
        NumberWay.Transfer -> StartPortDialog(
            scope = scope,
            company = company,
            onDismiss = close,
            onCreated = {
                close()
                onChanged()
            },
        )
        NumberWay.Landline -> StartTextEnableDialog(
            scope = scope,
            onDismiss = close,
            onCreated = {
                close()
                onChanged()
            },
        )
        null -> Unit
    }
}

@Composable
private fun NewNumberFlow(
    scope: SettingsScope,
    company: CompanyView,
    /** What the number adds to the bill each month, or null for one the plan includes. */
    extraPrice: String?,
    onDismiss: () -> Unit,
    onChanged: () -> Unit,
) {
    // One key per time this opens, kept across retries.
    val idempotencyKey = remember { UUID.randomUUID().toString() }
    var pending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val coroutines = rememberCoroutineScope()
    val haptics = rememberHaptics()
    val locale = LocalAppLocale.current

    NumberPickerDialog(
        scope = scope,
        country = company.country,
        initialAreaCode = company.requested_area_code.takeIf { it.isNotBlank() },
        title = t("settingsMore.chooseNumber"),
        note = extraPrice?.let { t("settingsMore.addNumberPaidNote", "price" to it) },
        pending = pending,
        error = error,
        onDismiss = { if (!pending) onDismiss() },
        onPick = { pick ->
            pending = true
            error = null
            coroutines.launch {
                try {
                    scope.repo.provisionNumber(scope.companyId, idempotencyKey, pick)
                    haptics.confirm()
                    scope.showMessage(
                        AppStrings.translate(locale, "settingsMore.numberBeingSetUp"),
                    )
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
private fun RemediateNumberFlow(
    scope: SettingsScope,
    company: CompanyView,
    number: PhoneNumberSummary,
    onDismiss: () -> Unit,
    onDone: () -> Unit,
) {
    var pending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val coroutines = rememberCoroutineScope()
    val haptics = rememberHaptics()
    val locale = LocalAppLocale.current

    NumberPickerDialog(
        scope = scope,
        country = number.country,
        initialAreaCode = number.requested_area_code,
        title = t("settingsMore.chooseNumberFinish"),
        pending = pending,
        error = error,
        onDismiss = { if (!pending) onDismiss() },
        onPick = { pick ->
            pending = true
            error = null
            coroutines.launch {
                try {
                    scope.repo.remediateNumber(scope.companyId, number.id, pick)
                    haptics.confirm()
                    scope.showMessage(
                        AppStrings.translate(locale, "settingsMore.setupRestarted"),
                    )
                    onDone()
                } catch (cause: Exception) {
                    error = cause.userMessage(locale)
                } finally {
                    pending = false
                }
            }
        },
    )
}

/**
 * #235 — what a degraded number is told to its owner.
 *
 * Ported 1:1 from web's `number-health-notice.tsx` and iOS's
 * `NumberHealthNotice`, because a crew with two devices must not read two
 * different accounts of the same problem.
 *
 * It never says "spam" or "flagged": we know delivery fell, we do not know
 * which vendor labelled it or whether one did, and naming a cause we have not
 * established would be a guess dressed as a diagnosis. It also promises no
 * self-serve fix — remediation is registry paperwork that takes days.
 */
internal fun numberHealthCopy(health: NumberHealth, locale: String? = null): String {
    val opening = health.delivery_rate?.let {
        AppStrings.translate(
            locale,
            "settingsMore.numberHealthRate",
            mapOf("percent" to Math.round(it * 100).toString()),
        )
    } ?: AppStrings.translate(locale, "settingsMore.numberHealthNoRate")
    return opening + " " + AppStrings.translate(locale, "settingsMore.numberHealthCause")
}

/**
 * #523 — may this number be given up right now?
 *
 * ── THIS IS THE AGREED RULE FOR ALL THREE CLIENTS ──────────────────────────
 *
 * It was written here first and the other two adopted it, so the argument is
 * recorded here in full for whoever reads their copy next. One irreversible
 * control must not answer differently depending on which device is in the
 * owner's hand: web offered Release on ANY unreleased row with digits (a
 * past-due suspension included), iOS offered it on active-or-suspended with no
 * subscription term, and Android on the three terms below. The strictest of the
 * three is the one with a reason, so it won:
 *
 *   status is ACTIVE                          — a working line can be given up
 *   or status is SUSPENDED and the
 *     subscription is live                    — the #523 hold, and only that
 *   and the row has digits to type back       — the confirmation demands them
 *
 * Everything else — a released row, one still provisioning, one whose
 * provisioning failed — is refused, and each of those has its own control: a
 * released number is already gone, and a failed one is answered by "Choose a
 * number", which keeps the slot rather than burning it.
 *
 * ACTIVE, or ON HOLD WHILE THE SUBSCRIPTION IS LIVE. The second half is the fix:
 * this was gated on `active` alone, so a held number could not be released from
 * the phone at all — and releasing it is the only way to stop us paying its
 * carrier rent, the only way to free the Starter slot, and the only way to
 * satisfy the Pro-to-Starter downgrade gate. A mobile-only owner had a line they
 * could neither use nor end. `DELETE /v1/numbers/:id` has always allowed it; it
 * refuses only a row that is already released.
 *
 * AND NOT WHILE THE PAYMENT IS THE PROBLEM. `subscriptionActive` is the same
 * field the server splits `over_plan_allowance` from `subscription_inactive` on,
 * so this admits exactly the #523 hold. A past-due workspace has every number
 * suspended and the answer is the card — putting an irreversible "give it up for
 * good" in front of somebody whose real problem is a declined payment is a press
 * made in a panic that nothing can undo.
 *
 * A NUMBER WITH NO DIGITS IS NOT RELEASABLE either, and that is not only a
 * cosmetic point about the confirmation box: the dialog asks the reader to type
 * the number back, which nobody can do for a row that has none.
 */
internal fun mayReleaseNumber(
    status: String?,
    numberE164: String?,
    subscriptionActive: Boolean,
): Boolean {
    if (numberE164 == null) return false
    return when (status) {
        NumberStatus.ACTIVE -> true
        NumberStatus.SUSPENDED -> subscriptionActive
        else -> false
    }
}

/**
 * #523 — what giving this number up actually does, which is not the same
 * sentence for a working line and a held one.
 *
 * THE SHIPPED COPY IS FALSE FOR A HOLD, and the last clause is the expensive
 * part: "a number is included, so you can set up a new one here afterward". A
 * workspace on hold is over its allowance by definition, so releasing brings it
 * back TO the allowance and no further — somebody who believed that sentence
 * would give up the number they had and then be charged for an extra, or refused
 * outright at the Starter cap.
 *
 * THE HELD BRANCH NAMES THE ALTERNATIVE FIRST. Bringing the number back leaves
 * the line working and the control for it is on the same card, so a reader who
 * has arrived at the irreversible button by process of elimination should be
 * told there was no elimination to do. That is what the friction is for; the
 * type-the-number box below is the pause, this is the reason to use it.
 */
internal fun releaseNumberBody(
    heldOverAllowance: Boolean,
    locale: String? = null,
): String = AppStrings.translate(
    locale,
    if (heldOverAllowance) "settingsMore.releaseBodyHeld" else "settingsMore.releaseBody",
)

/**
 * #464: why this workspace cannot buy one more number, or null when it can.
 *
 * Hand-ported from packages/shared/src/extra-numbers.ts and covered by the
 * same vectors, because a client that disagrees with the server here either
 * hides a purchase the server would allow or offers one it would refuse.
 *
 */
internal fun extraNumberBlockedReason(
    plan: String?,
    numbersInUse: Int,
    country: String,
    usTextingEnabled: Boolean,
    billingCurrency: String?,
    locale: String? = null,
): String? {
    if (country != "US" && country != "CA") {
        return AppStrings.translate(locale, "settingsMore.extraNumberCountry")
    }
    // US only: the carriers must approve the brand before a US number can text.
    if (country == "US" && !usTextingEnabled) {
        return AppStrings.translate(locale, "settingsMore.extraNumberUsTexting")
    }
    if (plan == "starter" && numbersInUse >= STARTER_MAX_TOTAL_NUMBERS) {
        return AppStrings.translate(
            locale,
            "settingsMore.extraNumberStarterCap",
            mapOf("max" to STARTER_MAX_TOTAL_NUMBERS.toString()),
        )
    }
    // #522: a Stripe subscription bills in ONE currency and every item on it has
    // to carry an amount in that currency. The extra-number prices are filed in
    // USD only, so a subscription billed in anything else is refused outright by
    // Stripe. Better a sentence here than a tap that becomes an error.
    //
    // A NULL or unrecognised value reads as USD, matching `billingCurrencyOf`
    // on the server: this gate must never refuse a sale because a field was
    // missing from an older response.
    val currency = billingCurrency?.trim()?.lowercase()
    if (currency != null && currency.isNotEmpty() && currency != EXTRA_NUMBER_CURRENCY) {
        return AppStrings.translate(locale, "settingsMore.extraNumberCurrency")
    }
    return null
}

/**
 * #522: the currency the extra-number prices are filed in. Mirror of
 * EXTRA_NUMBER_CURRENCY in packages/shared/src/extra-numbers.ts.
 */
internal const val EXTRA_NUMBER_CURRENCY = "usd"

/** Mirror of STARTER_MAX_TOTAL_NUMBERS in packages/shared/src/extra-numbers.ts. */
private const val STARTER_MAX_TOTAL_NUMBERS = 2

/**
 * #286 — what this member cannot reach, and why.
 *
 * Hand-port of `apps/web/src/components/settings/my-access-card.tsx`.
 *
 * Only the RESTRICTED rows: the numbers they can fully use are the cards above
 * this one, and repeating them would make this a second copy of that list
 * rather than an answer to the question the reader actually has.
 *
 * Renders nothing for anybody who reaches everything — every owner and admin,
 * and most members. A panel reassuring somebody about a problem they do not
 * have is furniture, and furniture is not read.
 */
@Composable
private fun MyAccessCard(scope: SettingsScope) {
    var rows by remember { mutableStateOf<List<NumberAccessExplanation>>(emptyList()) }

    LaunchedEffect(scope.companyId) {
        // A read that fails hides the card rather than showing an error about
        // a screen the member did not ask for.
        rows = runCatching { scope.repo.myNumberAccess(scope.companyId).numbers }
            .getOrDefault(emptyList())
    }

    // #228: the note, the level and the reason are all built by plain functions
    // in core/model, which read the English table when nobody names a language.
    // This card is composition, so the reader's own is to hand.
    val locale = LocalAppLocale.current
    val note = numberAccessSelfNote(rows, locale) ?: return
    val restricted = rows.sortedForOwner().filter { it.level != "text" }

    SettingsCard(
        anchor = "my-access",
        title = t("settingsMore.whatYouReach"),
        description = t("settingsMore.whatYouReachDesc"),
    ) {
        Text(note, style = MaterialTheme.typography.bodyMedium)
        val aNumber = t("settingsMore.aNumber")
        restricted.forEach { row ->
            Column(Modifier.fillMaxWidth().padding(top = 10.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    CopyablePhoneNumber(
                        number = row.number_e164,
                        label = row.number_e164?.let { formatPhone(it) } ?: aNumber,
                        style = MaterialTheme.typography.bodyMedium,
                    )
                    Spacer(Modifier.width(10.dp))
                    Text(
                        numberAccessLevelLabel(row.level, locale),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                Text(
                    numberAccessReason(
                        row.decided_by,
                        row.principal,
                        self = true,
                        locale = locale,
                    ),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

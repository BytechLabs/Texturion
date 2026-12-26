package com.loonext.android.features.settings

import com.loonext.android.ui.common.AppSnackbarHost
import com.loonext.android.core.time.parseServerTime
import com.loonext.android.ui.common.IconSize
import android.content.ClipData
import com.loonext.android.ui.common.SearchField
import com.loonext.android.ui.common.PaperCard
import com.loonext.android.ui.common.SectionLabel
import com.loonext.android.ui.common.SkeletonList
import com.loonext.android.ui.common.ConfirmDialog
import android.content.ClipboardManager
import android.content.Context
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.Campaign
import androidx.compose.material.icons.outlined.Block
import androidx.compose.material.icons.outlined.Call
import androidx.compose.material.icons.outlined.CreditCard
import androidx.compose.material.icons.outlined.DataUsage
import androidx.compose.material.icons.outlined.Devices
import androidx.compose.material.icons.outlined.Group
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.outlined.Sms
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.Quickreply
import androidx.compose.material.icons.outlined.ReceiptLong
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material.icons.outlined.Storefront
import androidx.compose.material.icons.outlined.SupportAgent
import androidx.compose.material.icons.outlined.History
import androidx.compose.material.icons.outlined.Key
import androidx.compose.material.icons.outlined.Power
import androidx.compose.material.icons.outlined.Tag
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import com.loonext.android.AppGraph
import com.loonext.android.BuildConfig
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Capability
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.Me
import com.loonext.android.core.model.MemberRole
import com.loonext.android.core.model.NumberStatus
import com.loonext.android.core.model.Usage
import com.loonext.android.core.model.UsageStatus
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LouIcon
import com.loonext.android.ui.common.InitialsAvatar
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.PreviewHarness
import com.loonext.android.ui.common.ResponsivePreviews
import com.loonext.android.ui.common.ResyncOnResume
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.SectionHeader
import com.loonext.android.ui.common.contentMaxWidth
import com.loonext.android.ui.common.isCompactHeight
import com.loonext.android.ui.common.previewCompany
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.common.previewUsage
import com.loonext.android.ui.common.SkeletonBlock
import com.loonext.android.ui.common.CopyablePhoneNumber
import com.loonext.android.ui.common.loonextWordmark
import com.loonext.android.ui.common.pressScale
import com.loonext.android.ui.common.rememberCacheFirst
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.rememberShimmerBrush
import com.loonext.android.ui.theme.BrandColor
import com.loonext.android.ui.theme.isDarkTheme
import java.time.Duration
import java.time.Instant
import kotlinx.coroutines.launch
import com.loonext.android.core.security.HandOverPhone
import androidx.compose.material.icons.automirrored.outlined.Logout
import androidx.compose.ui.draw.clip

/** The stacked settings index (#157) — mirrors the web's mobile section list. */
/**
 * #461/#315: the capability a settings section is SHOWN to.
 *
 * Hand-ported from packages/shared/src/settings-visibility.ts and covered by
 * the same vectors. It began as a personal/business boolean, which stopped
 * being expressible the moment a role existed that is neither above nor below
 * a member: a bookkeeper holds billing and nothing else, so "is this the
 * business's?" no longer answers "may they see it?".
 *
 * Visibility, not authorization — the API's gates are what protect anything,
 * and they are unchanged. Hiding a row is a courtesy.
 */
enum class SettingsSection(
    /**
     * #228: the CATALOGUE KEY, not the words.
     *
     * An enum constant is built once, at class-init, long before anybody has a
     * locale — so a section that stored its own sentence could only ever store
     * one language's. The key is stable, and [title] below resolves it for the
     * one caller that cannot reach the reader's language from where it stands.
     */
    val titleKey: String,
    val blurbKey: String,
    val needs: String = Capability.SETTINGS_MANAGE,
) {
    Workspace("settingsMore.sectionWorkspace", "settingsMore.sectionWorkspaceBlurb"),
    Hours("settingsMore.sectionHours", "settingsMore.sectionHoursBlurb"),
    // #689: every text we send for the workspace.
    AutomaticTexts("domain.autoTextsTitle", "domain.autoTextsBlurb"),
    Calling("settingsMore.sectionCalling", "settingsMore.sectionCallingBlurb"),
    Templates(
        "settingsMore.sectionTemplates",
        "settingsMore.sectionTemplatesBlurb",
    ),
    // #286: WORKSPACE_ACCESS, not TEAM_MANAGE. Reading who is in the crew and
    // changing who is in it are different rights, and a new member could do
    // neither — "identify the owner and the rest of the crew without asking"
    // had no screen behind it. Every control on the section still asks
    // SettingsRoleGate.canManageTeam, and the API still refuses each write.
    Team(
        "settingsMore.sectionTeam",
        "settingsMore.sectionTeamBlurb",
        Capability.WORKSPACE_ACCESS,
    ),
    Numbers(
        "settingsMore.sectionNumbers",
        "settingsMore.sectionNumbersBlurb",
        Capability.NUMBERS_MANAGE,
    ),
    BlockedNumbers(
        "settingsMore.sectionBlockedNumbers",
        "settingsMore.sectionBlockedNumbersBlurb",
        Capability.CONVERSATIONS_NOTE,
    ),
    Usage(
        "settingsMore.sectionUsage",
        "settingsMore.sectionUsageBlurb",
        Capability.BILLING_MANAGE,
    ),
    Billing(
        "settingsMore.sectionBilling",
        "settingsMore.sectionBillingBlurb",
        Capability.BILLING_MANAGE,
    ),

    /**
     * #224: taking money FROM a customer, which is a different subject from the
     * Billing row directly above it — that one is what we charge the business,
     * this is what the business charges the homeowner. Kept apart deliberately:
     * one screen holding both would put "your plan renews" beside "your bank
     * account" and make neither legible.
     *
     * BILLING_MANAGE, and not owner-only, even though CONNECTING the account is
     * owner-only on the server. The two answer different questions. Setting it
     * up binds a legal entity and a bank account, which is the owner's alone.
     * Opening the screen is how the bookkeeper reaches the Stripe dashboard to
     * issue a refund, which is the whole reason that role exists (#315) — hiding
     * the section from them would send them back to sharing the owner's login
     * for the one task the role was created to make unnecessary.
     */
    Payments(
        "settingsMore.sectionPayments",
        "settingsMore.sectionPaymentsBlurb",
        Capability.BILLING_MANAGE,
    ),
    Notifications(
        "settingsMore.sectionNotifications",
        "settingsMore.sectionNotificationsBlurb",
        Capability.WORKSPACE_ACCESS,
    ),
    Ai("settingsMore.sectionAi", "settingsMore.sectionAiBlurb"),
    Account(
        "account.title",
        "account.blurb",
        Capability.WORKSPACE_ACCESS,
    ),

    /**
     * #236: what is signed in right now. Directly after Account
     * because they are one question in two halves — how you get in, and what
     * is currently in.
     */
    Devices(
        "settingsMore.sectionDevices",
        "settingsMore.sectionDevicesBlurb",
        Capability.WORKSPACE_ACCESS,
    ),

    /** Who changed what. In Support, because it is opened to find out what happened. */
    AuditLog(
        "settingsMore.sectionAuditLog",
        "settingsMore.sectionAuditLogBlurb",
        Capability.HISTORY_READ,
    ),

    /**
     * #382: the route to a human. Last because it is what you go looking for
     * when something is wrong, not a screen you pass through.
     */
    Help(
        "settingsMore.sectionHelp",
        "settingsMore.sectionHelpBlurb",
        Capability.WORKSPACE_ACCESS,
    ),

    /**
     * #321: improvement was invisible. The product ships almost daily and a
     * customer who signed up in June would never encounter reply drafting,
     * voicemail transcripts or saved views, because nothing pointed at them.
     * Beside Help because both are what you go looking for.
     */
    WhatsNew(
        "settingsMore.sectionWhatsNew",
        "settingsMore.sectionWhatsNewBlurb",
        Capability.WORKSPACE_ACCESS,
    ),

    /**
     * #243: where this workspace's own systems get told what happened. Last,
     * beside Help and What's new, because all three are things a person goes
     * LOOKING for rather than passes through — and because a row that sends
     * customer messages to a third party should not sit in the middle of the
     * list somebody scans while trying to change their hours.
     *
     * SETTINGS_MANAGE on the READ as well as the writes, matching the API: the
     * endpoint list names the third parties this workspace's messages flow to,
     * and those URLs routinely carry a per-tenant token in the path.
     */
    Webhooks(
        "webhooks.navWebhooks",
        "webhooks.navWebhooksDesc",
        Capability.SETTINGS_MANAGE,
    ),

    /**
     * #243: the other half of the integration story — what may reach IN.
     * Directly after Connections because the two are one subject seen from
     * opposite ends, and somebody setting up an integration needs both.
     */
    ApiKeys(
        "apiKeys.navApiKeys",
        "apiKeys.navApiKeysDesc",
        Capability.SETTINGS_MANAGE,
    ),
    ;

    /**
     * The English title, for the ONE reader of it that is not in composition:
     * `MainActivity` sets the hosted header from here (#200 gives the route a
     * single header slot), and it stands outside this file's slice.
     *
     * Resolved from the catalogue rather than stored beside the key, so there
     * is still exactly one place the words live. Passing `null` asks for the
     * English table by the same rule a missing locale always has.
     */
    val title: String get() = AppStrings.translate(null, titleKey)
}

/** Everything a section needs, threaded once instead of eight parameters. */
class SettingsScope(
    val graph: AppGraph,
    val repo: SettingsRepository,
    val companyId: String,
    val me: Me,
    val role: String?,
    /** Reads the signed-in person again, after changing something about them. */
    val reloadMe: suspend () -> Unit = {},
    val showMessage: (String) -> Unit,
)

/**
 * Settings entry (#157): the workspace hub (screen 28) and its sections.
 * The company view loads once here and refreshes on `number.updated` /
 * `registration.updated` realtime events; sections patch it back via
 * [onCompanyUpdated]-style merges.
 *
 * #200 header contract: the [section] state is HOSTED (MainActivity's
 * Overlay.Settings branch), because the host owns the route's ONE header
 * slot: its title tracks the active section and its single back affordance
 * returns a section to the hub before popping the route. This composable
 * therefore renders content only: no title, no back button, no top bar
 * (HostHeaderLintTest pins that).
 */
@Composable
fun SettingsHome(
    graph: AppGraph,
    companyId: String,
    me: Me,
    modifier: Modifier = Modifier,
    section: SettingsSection?,
    onOpenSection: (SettingsSection) -> Unit,
    onSignOut: () -> Unit,
    /** #719: the setting a search result opened [section] for, when it did. */
    anchor: String? = null,
    /** #719: a search result: the section, and the setting to scroll to. */
    onOpenSetting: (SettingsSection, String) -> Unit = { target, _ -> onOpenSection(target) },
    reloadMe: suspend () -> Unit = {},
) {
    val repo = remember(graph) { SettingsRepository(graph.api) }
    val role = me.memberships.firstOrNull { it.company_id == companyId }?.role
    var refreshKey by remember(companyId) { mutableStateOf(0) }
    val snackbar = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    // Every sentence below that a coroutine writes — a snackbar, a clipboard
    // label — is read from here, because `t` is a composable read and none of
    // them happen during one.
    val locale = LocalAppLocale.current
    val settingsScope = remember(graph, companyId, me, role) {
        SettingsScope(
            graph = graph,
            repo = repo,
            companyId = companyId,
            me = me,
            role = role,
            reloadMe = reloadMe,
            showMessage = { message -> scope.launch { snackbar.showSnackbar(message) } },
        )
    }

    // #176 cache-first: the company view paints instantly from StoreCache on
    // every visit after the first in-process fetch; refreshKey bumps
    // (realtime, retry) are silent revalidation.
    val companyState = rememberCacheFirst(
        cache = graph.storeCache,
        key = CacheKeys.settingsHome(companyId),
        refreshKey = refreshKey,
    ) { repo.company(companyId) }
    // The hub's fair-use whisper (#178) shares the Usage section's key; the
    // card stays hidden until the first value ever resolves, then keeps the
    // last good value across background misses.
    val usageState = rememberCacheFirst(
        cache = graph.storeCache,
        key = CacheKeys.usage(companyId),
        refreshKey = refreshKey,
    ) { repo.usage(companyId) }
    val usage = (usageState as? LoadState.Ready)?.value
    // Provisioning completion / 10DLC approval appear live (SPEC §8: payloads
    // are ID-only, so refetch — never patch from the event).
    LaunchedEffect(companyId) {
        graph.realtime.events.collect { event ->
            if (event.event == "number.updated" || event.event == "registration.updated") {
                refreshKey++
            }
        }
    }
    // #215: no reconnect subscriber here either — an in-foreground socket
    // re-JOIN must refetch the hub (numbers + usage) too.
    LaunchedEffect(companyId) {
        graph.realtime.reconnected.collect { refreshKey++ }
    }
    // ...and a frame missed while backgrounded/blurred self-heals on return to
    // the foreground.
    ResyncOnResume(companyId) { refreshKey++ }

    Box(modifier.fillMaxSize()) {
        when (val current = companyState) {
            is LoadState.Loading -> SettingsHubSkeleton()
            is LoadState.Failed -> LoadError(current.message, onRetry = { refreshKey++ })
            is LoadState.Ready -> {
                val company = current.value
                val onCompanyUpdated: (CompanyView) -> Unit = { patched ->
                    // PATCH /v1/company returns scalar columns only — keep the
                    // embedded numbers/registration/modules from the last GET.
                    // Written straight into the cache so every visit sees it.
                    graph.storeCache.put(
                        CacheKeys.settingsHome(companyId),
                        patched.copy(
                            numbers = company.numbers,
                            enabled_modules = company.enabled_modules,
                            registration = company.registration,
                        ),
                    )
                }
                val openHours = { onOpenSetting(SettingsSection.Hours, "business-hours") }
                when (val active = section) {
                    null -> SettingsIndex(
                        company = company,
                        me = me,
                        role = role,
                        // #330: the truck-phone handover, on the one screen every
                        // role lands on. Buried in Account it lost to the fast
                        // path, which was to hand the phone over still signed in.
                        onHandOver = onSignOut,
                        unsentCount = {
                            com.loonext.android.features.thread.Outbox(context)
                                .all().size
                        },
                        usage = usage,
                        onOpen = onOpenSection,
                        onOpenSetting = onOpenSetting,
                        // #515: the handover addressed to the reader. A slot
                        // rather than a scope parameter so the index stays a
                        // pure layout that previews without an AppGraph.
                        ownershipPrompt = {
                            OwnershipPrompt(
                                settingsScope,
                                onChanged = { refreshKey++ },
                            )
                        },
                    )

                    // The host header already carries the section title and
                    // the one back affordance (#200); a section is only its
                    // scrolling content.
                    else -> SectionContainer(anchor) {
                        when (active) {
                            SettingsSection.Workspace -> WorkspaceSection(
                                settingsScope, company, onCompanyUpdated,
                                onOpenNumbers = { onOpenSection(SettingsSection.Numbers) },
                                onClosed = onSignOut,
                            )

                            SettingsSection.Hours -> HoursSection(
                                settingsScope, company, onCompanyUpdated,
                            )

                            SettingsSection.AutomaticTexts -> AutomaticTextsSection(
                                settingsScope, company, onCompanyUpdated,
                                onOpenHours = openHours,
                            )

                            SettingsSection.Calling -> CallingSection(
                                settingsScope, company, onCompanyUpdated,
                                onOpenHours = openHours,
                            )

                            SettingsSection.Templates -> TemplatesSection(
                                settingsScope, company, onCompanyUpdated,
                            )

                            SettingsSection.Team -> TeamSection(
                                settingsScope, company, onRefreshCompany = { refreshKey++ },
                                onOpenPlans = { onOpenSection(SettingsSection.Billing) },
                            )

                            SettingsSection.Numbers -> NumbersSection(
                                settingsScope,
                                company,
                                onRefreshCompany = { refreshKey++ },
                                onOpenPlans = { onOpenSection(SettingsSection.Billing) },
                                onOpenHelp = { onOpenSection(SettingsSection.Help) },
                            )

                            SettingsSection.Usage -> UsageSection(
                                settingsScope, company, onCompanyUpdated,
                            )

                            SettingsSection.Billing -> BillingSection(
                                settingsScope, company, onRefreshCompany = { refreshKey++ },
                                // #277 follow-up: the answer to "missing
                                // something I need" is the help screen, and
                                // only the host can move between sections.
                                onOpenHelp = { onOpenSection(SettingsSection.Help) },
                                // #523: the plan card explains a held number;
                                // the controls that end the hold live on the
                                // number's own card. Same contract as help —
                                // only the host moves between sections.
                                onOpenNumbers = { onOpenSection(SettingsSection.Numbers) },
                            )

                            // #224: no `company` and no patch-back — the whole
                            // of this section's state lives at Stripe, and the
                            // company view has no column that mirrors it.
                            SettingsSection.Payments -> PaymentsSection(settingsScope)

                            SettingsSection.Notifications -> NotificationsSection(
                                settingsScope, company, onCompanyUpdated,
                            )

                            SettingsSection.Ai -> LouSection(graph, companyId, settingsScope.role)

                            SettingsSection.Account -> AccountSection(
                                settingsScope,
                                workspaceName = company.name,
                                onSignOut = onSignOut,
                                onOpenSetting = onOpenSetting,
                            )

                            SettingsSection.BlockedNumbers -> BlockedNumbersSection(settingsScope)
                            SettingsSection.Devices -> DevicesSection(settingsScope)
                            SettingsSection.AuditLog -> AuditLogSection(settingsScope)
                            SettingsSection.Help -> HelpSection(settingsScope)

                            SettingsSection.WhatsNew -> WhatsNewSection(
                                settingsScope,
                                joinedAt = company.created_at,
                            )

                            SettingsSection.Webhooks ->
                                WebhooksSection(settingsScope)

                            SettingsSection.ApiKeys ->
                                ApiKeysSection(settingsScope)
                        }
                    }
                }
            }
        }
        AppSnackbarHost(
            state = snackbar,
            modifier = Modifier.align(Alignment.BottomCenter),
        )
    }
}

@Composable
internal fun SettingsIndex(
    company: CompanyView,
    me: Me,
    role: String?,
    /** #330: ends the session, and lands exactly where signing out lands. */
    onHandOver: () -> Unit,
    /** How many messages are still waiting for signal, read when the sheet opens. */
    unsentCount: suspend () -> Int,
    usage: Usage?,
    onOpen: (SettingsSection) -> Unit,
    ownershipPrompt: @Composable () -> Unit = {},
    onOpenSetting: (SettingsSection, String) -> Unit = { target, _ -> onOpen(target) },
) {
    var query by rememberSaveable { mutableStateOf("") }
    // #180: the hub already scrolls at any height; condense the inter-card
    // rhythm on short/landscape viewports so more of the list clears the fold.
    val compact = isCompactHeight()
    Column(Modifier.fillMaxSize()) {
        // #719: finds a setting by what it does ("time zone"), not by guessing
        // which section holds it. It stays in place while the list scrolls, and
        // the results replace the list while there is a query.
        SearchField(
            value = query,
            onValueChange = { query = it },
            placeholder = t("settingsMore.searchPlaceholder"),
            clearLabel = t("settingsMore.searchClear"),
            maxLength = SETTINGS_SEARCH_MAX,
            modifier = Modifier.padding(horizontal = 18.dp, vertical = 6.dp),
        )
        Column(
            Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 18.dp)
                .padding(top = 6.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(if (compact) 9.dp else 13.dp),
        ) {
            if (query.isNotBlank()) {
                SettingsSearchResults(query, role, onOpen = onOpenSetting)
                return@Column
            }
            IdentityCard(company, me, role)
            // Directly under the identity card and above everything else: tight
            // spacing because it belongs to "you are signed in as this person", which
            // is the thought somebody is having when they hand the phone on.
            HandOverPhoneRow(onHandOver = onHandOver, unsentCount = unsentCount)
            // #515: a handover addressed to the reader, above the section list
            // they may not be able to use. The index is the one surface every role
            // reaches — it is the whole app for a bookkeeper — and the named
            // backup owner is routinely a plain member with no Team row. Draws
            // nothing when nothing is theirs.
            ownershipPrompt()
            usage?.let { UsageStatusCard(it, onOpen = { onOpen(SettingsSection.Usage) }) }
            // #461: a member saw every section and could act on almost none of
            // them. The list is now what is theirs.
            // #727: under group headings, and a group with nothing they can open
            // is left out.
            // #321: computed once for the list. Read from prefs rather than the
            // server — a marker is a courtesy, and the failure mode of the local
            // version is one extra dot on a second device.
            val rowContext = LocalContext.current
            val whatsNewMarker = remember(company.created_at) {
                hasUnseenWhatsNew(readWhatsNewSeen(rowContext), company.created_at)
            }
            groupedSettingsSections(role).forEach { (group, sections) ->
                Column {
                    SectionHeader(t(group.titleKey))
                    PaperCard(Modifier.fillMaxWidth()) {
                        sections.forEachIndexed { index, section ->
                            if (index > 0) RowDivider()
                            SettingsIndexRow(
                                section,
                                onOpen,
                                showMarker = whatsNewMarker,
                            )
                        }
                    }
                }
            }
            VersionFooter()
        }
    }
}

/** The quiet version line at the hub's foot. */
@Composable
private fun VersionFooter() {
    Text(
        loonextWordmark(suffix = " ${BuildConfig.VERSION_NAME}"),
        style = MaterialTheme.typography.labelSmall.copy(fontSize = 11.sp),
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        textAlign = TextAlign.Center,
        modifier = Modifier
            .fillMaxWidth()
            .padding(top = 12.dp, bottom = 4.dp),
    )
}

/** First-fetch stand-in for the hub: identity block + index rows, no avatars. */
@Composable
private fun SettingsHubSkeleton() {
    Column(
        Modifier
            .fillMaxSize()
            .padding(horizontal = 18.dp)
            .padding(top = 6.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(13.dp),
    ) {
        Box(
            Modifier
                .fillMaxWidth()
                .height(78.dp)
                .background(rememberShimmerBrush(), MaterialTheme.shapes.large),
        )
        PaperCard(Modifier.fillMaxWidth()) {
            SkeletonList(rows = 7, avatar = false)
        }
    }
}

/**
 * First-fetch stand-in for a settings section: shimmering lines inside the
 * section's own hairline card grammar (settings skeletons carry no avatars).
 */
@Composable
internal fun SettingsSectionSkeleton(cards: Int = 2) {
    repeat(cards) {
        Column(
            Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 6.dp)
                .border(
                    width = 1.dp,
                    color = MaterialTheme.colorScheme.outlineVariant,
                    shape = RoundedCornerShape(12.dp),
                )
                .padding(16.dp),
        ) {
            SkeletonBlock(132.dp, 14.dp)
            Spacer(Modifier.height(14.dp))
            SkeletonBlock(224.dp, 11.dp)
            Spacer(Modifier.height(8.dp))
            SkeletonBlock(176.dp, 11.dp)
        }
    }
}

/** The ink identity tile: avatar, who you are, and the workspace number. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun IdentityCard(
    company: CompanyView,
    me: Me,
    role: String?,
) {
    val number = company.numbers
        .firstOrNull { it.status == NumberStatus.ACTIVE && it.number_e164 != null }
        ?.number_e164
    Surface(
        shape = MaterialTheme.shapes.large,
        color = MaterialTheme.colorScheme.primary,
        contentColor = MaterialTheme.colorScheme.onPrimary,
        modifier = Modifier.fillMaxWidth(),
    ) {
        BoxWithConstraints(Modifier.padding(horizontal = 18.dp, vertical = 16.dp)) {
            val stackNumber = maxWidth < 300.dp || LocalDensity.current.fontScale >= 1.3f
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
                itemVerticalAlignment = Alignment.CenterVertically,
                maxItemsInEachRow = if (stackNumber) 1 else 2,
            ) {
                IdentitySummary(
                    name = me.display_name.ifBlank { company.name },
                    workspace = company.name,
                    role = role,
                    modifier = Modifier.weight(1f),
                )
                if (number != null) {
                    Surface(
                        shape = CircleShape,
                        color = MaterialTheme.colorScheme.onPrimary.copy(alpha = 0.1f),
                        contentColor = MaterialTheme.colorScheme.onPrimary,
                    ) {
                        CopyablePhoneNumber(
                            number = number,
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp),
                            style = MaterialTheme.typography.labelSmall.copy(
                                fontSize = 11.sp,
                                fontWeight = FontWeight.SemiBold,
                            ),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun IdentitySummary(name: String, workspace: String, role: String?, modifier: Modifier) {
    val locale = LocalAppLocale.current
    Row(modifier, verticalAlignment = Alignment.CenterVertically) {
        InitialsAvatar(
            name,
            46.dp,
            glyph = 14.sp,
            container = MaterialTheme.colorScheme.onPrimary.copy(alpha = 0.14f),
            content = LocalContentColor.current,
        )
        Spacer(Modifier.width(13.dp))
        Column(Modifier.weight(1f)) {
            Text(
                name,
                style = MaterialTheme.typography.titleMedium.copy(fontSize = 15.sp),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                listOfNotNull(role?.let { roleLabelIn(locale, it) }, workspace).joinToString(", "),
                style = MaterialTheme.typography.labelSmall.copy(fontSize = 11.5.sp),
                color = MaterialTheme.colorScheme.onPrimary.copy(alpha = 0.55f),
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.padding(top = 2.dp),
            )
        }
    }
}

/**
 * #330 — the handover, on the screen every role lands on.
 *
 * ## Evaluation
 *
 * D12's customer is a crew texting from personal handsets, and a spare phone lives in
 * the truck. Handing it to whoever is covering the evening meant Settings, Account,
 * a scroll and "Sign out" — four steps against a fast path of just
 * passing the phone over still signed in, which attributes every reply to the wrong
 * person and gives them permissions that are not theirs.
 *
 * ## What binds it
 *
 * *Prioritize Intent* — the label is the sentence already in somebody's head. "Sign
 * out on this device" describes the mechanism; this describes the act.
 *
 * *Relationship Strength* — directly under the identity card and tight against it,
 * because it belongs to "you are signed in as this person", which is exactly the
 * thought somebody is having when they hand the phone on.
 *
 * *Zen of Clarity* — one quiet row, not a card. It must be findable in a second and
 * must not compete with the workspace settings that fill this screen.
 *
 * *Ethical Friction, and only as much as it earns* — one confirmation, because a
 * mis-tap on a job site costs a full sign-in. The confirmation says what leaves the
 * phone, and counts anything that would be discarded with it.
 */
@Composable
private fun HandOverPhoneRow(
    onHandOver: () -> Unit,
    unsentCount: suspend () -> Int,
) {
    val locale = LocalAppLocale.current
    var asking by remember { mutableStateOf(false) }
    // Read when the sheet opens rather than on every recomposition of the hub: this
    // touches disk, and the number is only ever shown inside the confirmation.
    var unsent by remember { mutableStateOf(0) }
    val coroutines = rememberCoroutineScope()
    val haptics = rememberHaptics()

    Row(
        Modifier
            .fillMaxWidth()
            .clip(MaterialTheme.shapes.medium)
            .clickable {
                haptics.tap()
                coroutines.launch {
                    unsent = runCatching { unsentCount() }.getOrDefault(0)
                    asking = true
                }
            }
            .padding(horizontal = 6.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(
            Icons.AutoMirrored.Outlined.Logout,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.size(IconSize.Default),
        )
        Spacer(Modifier.width(9.dp))
        Text(
            HandOverPhone.action(locale),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }

    if (asking) {
        ConfirmDialog(
            title = HandOverPhone.title(locale),
            body = HandOverPhone.body(unsent, locale),
            confirmLabel = HandOverPhone.confirm(locale),
            // Destructive only when something would actually be lost. Colouring a
            // clean handover as a danger teaches people to ignore the colour on the
            // day it means something.
            destructive = HandOverPhone.costs(unsent),
            dismissLabel = HandOverPhone.cancel(locale),
            onDismiss = { asking = false },
            onConfirm = {
                asking = false
                onHandOver()
            },
        )
    }
}

/**
 * The hub's usage whisper (#178): one calm line driven by the server's
 * `status`, never a meter or an "X of Y". 'quiet' is the overwhelming
 * default; 'pacing' and 'capped' surface the early warning here too. Tapping
 * opens the Usage section, where the specifics and the owner details live.
 */
@Composable
private fun UsageStatusCard(usage: Usage, onOpen: () -> Unit) {
    // Pre-checkout there is nothing truthful to whisper about yet.
    if (usage.included_segments <= 0L) return
    val haptics = rememberHaptics()
    val interaction = remember { MutableInteractionSource() }
    val caption = when (usage.status) {
        UsageStatus.CAPPED -> t("settingsMore.captionSpendingCap")
        UsageStatus.PACING -> t("settingsMore.captionPacing")
        else -> t("settingsMore.captionFairUse")
    }
    val captionColor = when (usage.status) {
        UsageStatus.CAPPED -> MaterialTheme.colorScheme.error
        UsageStatus.PACING ->
            if (isDarkTheme()) BrandColor.DarkAmber else BrandColor.Amber

        else -> MaterialTheme.colorScheme.onSurfaceVariant
    }
    Surface(
        onClick = {
            haptics.tap()
            onOpen()
        },
        shape = MaterialTheme.shapes.large,
        color = MaterialTheme.colorScheme.surface,
        interactionSource = interaction,
        modifier = Modifier
            .fillMaxWidth()
            .pressScale(interaction),
    ) {
        Column(Modifier.padding(horizontal = 18.dp, vertical = 15.dp)) {
            SectionLabel(caption, color = captionColor)
            // The line swaps with a quiet fade when the status changes.
            AnimatedContent(
                targetState = usage.status,
                transitionSpec = {
                    fadeIn(tween(durationMillis = 180)) togetherWith
                        fadeOut(tween(durationMillis = 120))
                },
                label = USAGE_TRANSITION_LABEL,
            ) { status ->
                Text(
                    hubUsageLine(status, usage),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurface,
                    modifier = Modifier.padding(top = 8.dp),
                )
            }
            resetsIn(usage.period_end)?.let {
                Text(
                    it,
                    style = MaterialTheme.typography.labelSmall.copy(fontSize = 11.sp),
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 4.dp),
                )
            }
        }
    }
}

/**
 * The name Compose gives this transition in its own tooling. NOT copy: nobody
 * reads it, and #228's ledger otherwise counts `label =` as a reader-facing
 * argument — which it is everywhere else on this screen.
 */
private const val USAGE_TRANSITION_LABEL = "hubUsageStatus"

/** The one calm sentence per status (#178); the section holds the rest. */
@Composable
private fun hubUsageLine(status: String, usage: Usage): String = when (status) {
    UsageStatus.CAPPED ->
        if (capUseRatio(usage) >= 1.0) {
            t("settingsMore.hubCapReached")
        } else {
            t("settingsMore.hubCapPercent", "percent" to "${capUsePercent(usage)}")
        }

    UsageStatus.PACING -> {
        val projected = usage.overage_projection.projected_overage_cents
        t("settingsMore.hubPacing", "subject" to t(pacingSubjectKey(usage))) +
            if (projected > 0) {
                t("settingsMore.hubPacingExtra", "amount" to formatCents(projected, LocalAppLocale.current))
            } else {
                ""
            }
    }

    else -> t("settingsMore.hubQuiet")
}

/** "resets in 18 days" from the usage period end; null when unknowable. */
@Composable
private fun resetsIn(periodEnd: String?): String? {
    val end = parseServerTime(periodEnd) ?: return null
    val days = Duration.between(Instant.now(), end).toDays()
    return when {
        days < 0 -> null
        days == 0L -> t("settingsMore.resetsToday")
        days == 1L -> t("settingsMore.resetsTomorrow")
        else -> t("settingsMore.resetsInDays", "days" to "$days")
    }
}

/** #731: a row's title, which a group heading (10.5sp, upper case) must stay clearly smaller than. */
internal val SETTINGS_ROW_TITLE_SIZE = 13.5.sp

@Composable
private fun SettingsIndexRow(
    section: SettingsSection,
    onOpen: (SettingsSection) -> Unit,
    /** #321: true only for the What's new row, and only when unseen. */
    showMarker: Boolean = false,
) {
    Row(
        Modifier
            .fillMaxWidth()
            .clickable { onOpen(section) }
            .padding(horizontal = 15.dp, vertical = 11.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            Modifier
                .size(36.dp)
                .background(MaterialTheme.colorScheme.surfaceContainer, RoundedCornerShape(12.dp)),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                iconFor(section),
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(IconSize.Default),
            )
        }
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(
                t(section.titleKey),
                style = MaterialTheme.typography.titleSmall.copy(fontSize = SETTINGS_ROW_TITLE_SIZE),
            )
            Text(
                t(section.blurbKey),
                style = MaterialTheme.typography.labelSmall.copy(fontSize = 11.sp),
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.padding(top = 1.dp),
            )
        }
        Spacer(Modifier.width(8.dp))
        // #321: a dot, and nothing else. The audience is holding a phone on a
        // job site, so this marks that there is something behind a row they
        // choose to open, never anything that arrives over the top.
        if (section == SettingsSection.WhatsNew && showMarker) {
            WhatsNewDot()
            Spacer(Modifier.width(8.dp))
        }
        Icon(
            Icons.AutoMirrored.Outlined.KeyboardArrowRight,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.outline,
            modifier = Modifier.size(IconSize.Default),
        )
    }
}

private fun iconFor(section: SettingsSection): ImageVector = when (section) {
    SettingsSection.Workspace -> Icons.Outlined.Storefront
    SettingsSection.Hours -> Icons.Outlined.Schedule
    SettingsSection.AutomaticTexts -> Icons.Outlined.Sms
    SettingsSection.Calling -> Icons.Outlined.Call
    SettingsSection.Templates -> Icons.Outlined.Quickreply
    SettingsSection.Team -> Icons.Outlined.Group
    SettingsSection.Numbers -> Icons.Outlined.Tag
    SettingsSection.Usage -> Icons.Outlined.DataUsage
    SettingsSection.Billing -> Icons.Outlined.CreditCard
    // #224: a receipt rather than a card. The card is what the business PAYS
    // with, one row up; this is what it charges with, and two card glyphs in
    // adjacent rows would make the pair unreadable at a glance.
    SettingsSection.Payments -> Icons.Outlined.ReceiptLong
    SettingsSection.Notifications -> Icons.Outlined.Notifications
    SettingsSection.Ai -> LouIcon
    SettingsSection.Account -> Icons.Outlined.Person
    SettingsSection.BlockedNumbers -> Icons.Outlined.Block
    SettingsSection.Devices -> Icons.Outlined.Devices
    SettingsSection.AuditLog -> Icons.Outlined.History
    SettingsSection.Help -> Icons.Outlined.SupportAgent
    SettingsSection.WhatsNew -> Icons.Outlined.Campaign
    SettingsSection.Webhooks -> Icons.Outlined.Power
    SettingsSection.ApiKeys -> Icons.Outlined.Key
}

/**
 * A section's scrolling body, with deliberately NO title and NO back button
 * (#200): both live in the host's one header slot. This container is layout
 * only, so a settings section physically has nowhere to grow a second bar.
 */
@Composable
private fun SectionContainer(anchor: String?, content: @Composable () -> Unit) {
    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(vertical = 10.dp),
    ) {
        CompositionLocalProvider(LocalSettingsAnchor provides anchor) { content() }
    }
}

// The clipboard helper this used to keep to itself now lives in SettingsUi as
// `copyToClipboard(context, label, text)` — one copy, and the label is a word
// somebody reads on Android 13's clipboard preview rather than a constant.

/**
 * #180 responsive proof: the settings hub index laid out at every ratio. The
 * scroll keeps Account / the version footer reachable on the shortest viewport;
 * [contentMaxWidth] mirrors the route host's cap on wide screens.
 */
@ResponsivePreviews
@Composable
private fun SettingsIndexPreview() {
    PreviewHarness {
        Box(Modifier.fillMaxSize().contentMaxWidth()) {
            SettingsIndex(
                company = previewCompany(),
                me = previewMe(),
                role = "owner",
                usage = previewUsage(),
                onHandOver = {},
                unsentCount = { 0 },
                onOpen = {},
            )
        }
    }
}

/**
 * #461/#315: the sections this role sees, in nav order.
 *
 * A section that needs only [Capability.WORKSPACE_ACCESS] is shown to ANY
 * role, including one this build has never heard of. That is not a hole:
 * reaching this screen means the server already authorized a session in this
 * workspace, and these rows are the reader's own — their login, their
 * notifications, their devices. The alternative is an empty settings index,
 * which reads as a broken app. Every row that belongs to the BUSINESS still
 * asks the capability table, so an unrecognized role sees nothing of it.
 */
internal fun visibleSettingsSections(role: String?): List<SettingsSection> =
    SettingsSection.entries.filter {
        it.needs == Capability.WORKSPACE_ACCESS || MemberRole.has(role, it.needs)
    }

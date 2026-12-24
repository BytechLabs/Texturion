package com.loonext.android.features.compose

import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.isCarrierEnforcedOptOut
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.SubscriptionStatus
import com.loonext.android.core.model.Usage
import com.loonext.android.features.settings.MAX_CAP_MULTIPLIER
import com.loonext.android.features.settings.SettingsRoleGate
import com.loonext.android.features.settings.normalizeCapMultiplier
import com.loonext.android.ui.common.LinkButton
import com.loonext.android.ui.common.OutlinedButton
import kotlin.math.floor

private val PAYMENT_FAILED = setOf(SubscriptionStatus.PAST_DUE, SubscriptionStatus.UNPAID)

/**
 * Banner states that REPLACE the text composer — a pure precedence selector
 * (port of apps/web thread/composer-banner.ts) so the rule is unit-testable.
 * Order, most permanent first:
 *
 *   1. OptedOut            — per-contact, never unblocked by paying
 *   2. Subscription        — past_due / canceled blocks every send
 *   3. RegistrationPending — US destination before campaign approval
 *   4. UsageCap            — recoverable by the owner
 *
 * null = composer enabled. The API enforces each gate independently; this
 * selector only decides what the user sees. Notes stay available under every
 * banner.
 */
sealed interface ComposerBanner {
    /**
     * [carrierBlocked] tells the two opt-outs apart, because only one of them
     * has anything the reader can do about it: a STOP the customer sent is a
     * carrier block only they can lift, while an opt-out someone recorded by
     * hand comes off in a tap on the contact.
     */
    data class OptedOut(val carrierBlocked: Boolean) : ComposerBanner
    data class Subscription(val status: String) : ComposerBanner
    data object RegistrationPending : ComposerBanner

    /**
     * A US destination in a workspace that does not do US texting at all: a
     * Canadian company that never added it. Split out of RegistrationPending
     * because no registration exists to approve, so the wait copy promised an
     * outcome that could not arrive however long the reader waited.
     */
    data object UsTextingOff : ComposerBanner

    /**
     * #423: the carrier suspended a registration that WAS approved.
     *
     * Its own case for the same reason UsTextingOff is: the
     * RegistrationPending copy promises approval is coming, and for a
     * suspended workspace that is false — they were approved, nothing is under
     * review, and waiting achieves nothing.
     */
    data object RegistrationSuspended : ComposerBanner
    data object UsageCap : ComposerBanner

    /**
     * #396: an inbound message on this thread READ as a plain-English opt-out.
     *
     * The only banner here that does not describe a block — every other one
     * says why a message cannot go. This one says a message SHOULD not, and
     * leaves the decision with the person: an opt-out cannot be lifted by us
     * (#331), so acting on a guess would silence a real lead for good.
     */
    data object OptOutHint : ComposerBanner

    /**
     * #363: this member may read the thread and write internal notes, but may
     * not text the customer on this number (number_access.level = 'note').
     *
     * The one send-blocking condition that had no banner. Every other blocked
     * send says why on screen; this one just quietly had no text composer,
     * which reads as the product being broken rather than as a permission —
     * and the worse version is a tech who believes they replied and did not.
     */
    data object NumberAccess : ComposerBanner

    /**
     * #315: this person may READ the workspace and change nothing in it — the
     * view-only observer (an owner's partner, an accountant, a consultant).
     *
     * Its own case rather than reusing [NumberAccess], because the two are
     * different facts with different remedies: number access is about ONE
     * number and an owner can widen it; this is about the role and only a role
     * change fixes it. Telling an accountant to "ask for access to this number"
     * would send them to the wrong conversation.
     */
    data object ReadOnly : ComposerBanner
}

/** What this reader can do about a blocked text, right from the banner. */
enum class BannerFix(val labelKey: String) {
    RemoveOptOut("recordMenu.optIn"),
    UpdatePayment("thread.updatePayment"),
    OpenBilling("thread.openBilling"),
    AddUsTexting("thread.addUsTexting"),
    RaiseCap("thread.raiseCap"),
}

class BannerAction(val labelKey: String, val enabled: Boolean = true, val onClick: () -> Unit)

fun bannerFix(banner: ComposerBanner, role: String?, capMultiplier: Double?): BannerFix? =
    when (banner) {
        is ComposerBanner.OptedOut -> BannerFix.RemoveOptOut.takeIf { !banner.carrierBlocked }

        is ComposerBanner.Subscription -> when {
            !SettingsRoleGate.canManageBilling(role) -> null
            banner.status in PAYMENT_FAILED -> BannerFix.UpdatePayment
            else -> BannerFix.OpenBilling
        }

        ComposerBanner.UsTextingOff ->
            BannerFix.AddUsTexting.takeIf { SettingsRoleGate.canEnableUsTexting(role) }

        ComposerBanner.UsageCap -> BannerFix.RaiseCap.takeIf {
            SettingsRoleGate.canChangeOverageCap(role) && nextCap(capMultiplier) != null
        }

        else -> null
    }

/** One more month's worth of messages, or null at the most a cap can be. */
fun nextCap(current: Double?): Double? =
    (floor(normalizeCapMultiplier(current)) + 1).takeIf { it <= MAX_CAP_MULTIPLIER }

fun selectComposerBanner(
    contactOptedOut: Boolean,
    contactOptOutSource: String?,
    subscriptionStatus: String,
    destinationCountry: String?,
    usApproved: Boolean,
    usTextingOff: Boolean,
    usage: Usage?,
    optOutHint: Boolean = false,
    usSuspended: Boolean = false,
    /** #106/#363: this caller's level on THIS conversation's number. */
    viewerLevel: String = "text",
    /**
     * #315: the viewer holds `conversations.read` and nothing else. Checked
     * before the per-number level for the same reason that one is checked
     * before everything else — it is the fact about the reader that is true in
     * every conversation, on every number.
     */
    viewerReadOnly: Boolean = false,
): ComposerBanner? {
    // #363 FIRST, and the reason is worth stating: every other banner
    // describes a fact about the CONVERSATION or the workspace, and this one
    // describes a fact about the READER. A note-only member told "your
    // subscription is past due" learns something true, irrelevant and
    // unfixable by them — they could not text on this number either way, and
    // they cannot pay the bill. "Ask an owner" is the only line they can act
    // on, and it stays true in every other conversation on this number.
    if (viewerReadOnly) return ComposerBanner.ReadOnly
    if (viewerLevel == "note") return ComposerBanner.NumberAccess
    if (contactOptedOut) {
        return ComposerBanner.OptedOut(isCarrierEnforcedOptOut(contactOptOutSource))
    }
    if (subscriptionStatus != SubscriptionStatus.ACTIVE) {
        return ComposerBanner.Subscription(subscriptionStatus)
    }
    if (destinationCountry == "US" && !usApproved) {
        // Most-specific-to-this-reader first: a workspace that never turned US
        // texting on has no live registration to discuss; then the #423
        // suspension, which is a state they WERE out of; then the ordinary
        // pre-approval wait.
        return when {
            usTextingOff -> ComposerBanner.UsTextingOff
            usSuspended -> ComposerBanner.RegistrationSuspended
            else -> ComposerBanner.RegistrationPending
        }
    }
    val capped = usage?.sending_capped ?: (usage?.cap_segments?.let { usage.used_segments >= it } == true)
    if (capped) {
        return ComposerBanner.UsageCap
    }
    // #396 LAST, deliberately: every banner above says a message CANNOT go, and
    // where nothing can be sent no obligation can be breached. This one matters
    // exactly when the composer is otherwise open — the moment somebody is
    // about to reply to a person who asked them not to.
    if (optOutHint) return ComposerBanner.OptOutHint
    return null
}

/**
 * The US-send gate exactly as the API computes it: campaign approved, not
 * deactivated, and the company does US texting at all.
 */
fun usSendApproved(company: CompanyView): Boolean {
    val campaign = company.registration.campaign
    return (company.country == "US" || company.us_texting_enabled) &&
        campaign != null &&
        campaign.status == "approved" &&
        campaign.deactivated_at == null
}

/**
 * #423: the carrier suspended a registration that had been approved. Read off
 * the same campaign row [usSendApproved] reads, so the two can never disagree
 * about which state the workspace is in.
 */
fun usSuspended(company: CompanyView): Boolean =
    company.registration.campaign?.status == "suspended"

/**
 * The workspace does not do US texting at all, so [usSendApproved] is false for
 * a reason no amount of waiting fixes. Only Canadian companies can be in this
 * state: US texting is inherent to a US company.
 */
fun usTextingOff(company: CompanyView): Boolean =
    company.country == "CA" && !company.us_texting_enabled

/**
 * Which two sentences a banner says, as CATALOGUE KEYS.
 *
 * #228: keys rather than sentences because this `when` is not composable and
 * two of its callers are not either — the pattern this repo already uses for
 * `AuthError`. [bannerCopy] resolves them.
 */
fun bannerCopyKeys(banner: ComposerBanner): Pair<String, String> = when (banner) {
    // Say what can actually be done about it, rather than covering both cases
    // at once and leaving the reader to guess which one they are in.
    is ComposerBanner.OptedOut ->
        if (banner.carrierBlocked) {
            "thread.bannerOptedOutTitle" to "thread.bannerOptedOutCarrierBody"
        } else {
            "thread.bannerOptedOutTitle" to "thread.bannerOptedOutManualBody"
        }

    // #363: what is true, and what to do. No call offer either — whether a
    // note-only member may call is a separate access question, and a banner
    // that pointed at a second thing they also cannot do would be a second
    // dead end. `offersCallInstead` is an allow-list, so this gets it right by
    // not being on the list.
    // #315: names the ROLE, not the number — an accountant sent to "ask for
    // access to this number" would go looking in the wrong place.
    ComposerBanner.ReadOnly ->
        "thread.bannerReadOnlyTitle" to "thread.bannerReadOnlyBody"

    ComposerBanner.NumberAccess ->
        "thread.bannerNumberAccessTitle" to "thread.bannerNumberAccessBody"

    is ComposerBanner.Subscription ->
        "thread.bannerSubscriptionTitle" to "thread.bannerSubscriptionBody"

    ComposerBanner.RegistrationPending ->
        "thread.bannerRegistrationPendingTitle" to
            "thread.bannerRegistrationPendingBody"

    ComposerBanner.UsTextingOff ->
        "thread.bannerUsTextingOffTitle" to "thread.bannerUsTextingOffBody"

    // #423. Deliberately NOT the pending copy: promising approval to a
    // workspace that WAS approved is a wait that never ends, and it sends them
    // hunting for a form to fill in. Say what happened, who is acting on it,
    // and what still works — the same three things the email says, so the two
    // never contradict each other.
    ComposerBanner.RegistrationSuspended ->
        "thread.bannerRegistrationSuspendedTitle" to
            "thread.bannerRegistrationSuspendedBody"

    ComposerBanner.UsageCap ->
        "thread.bannerUsageCapTitle" to "thread.bannerUsageCapBody"

    // #396: says what was seen and who decides. It does NOT opt anyone out —
    // only the customer can, and only they can lift it, so a wrong guess would
    // silence a real lead for good. `isCarrierEnforcedOptOut` above decides
    // which opt-out body is said, and the carrier one names START.
    ComposerBanner.OptOutHint ->
        "thread.bannerOptOutHintTitle" to "thread.bannerOptOutHintBody"
}

/** What the banner says to somebody who can end the block themselves. */
private fun bannerFixCopyKeys(fix: BannerFix): Pair<String, String>? = when (fix) {
    BannerFix.RemoveOptOut -> null
    BannerFix.UpdatePayment -> "thread.bannerSubscriptionTitle" to "thread.bannerPastDueFixBody"
    BannerFix.OpenBilling -> "thread.bannerSubscriptionTitle" to "thread.bannerSubscriptionFixBody"
    BannerFix.AddUsTexting -> "thread.bannerUsTextingOffTitle" to "thread.bannerUsTextingOffFixBody"
    BannerFix.RaiseCap -> "thread.bannerUsageCapTitle" to "thread.bannerUsageCapFixBody"
}

/**
 * Honest, calm one-liner copy per banner (Loonext voice — no hype).
 *
 * [locale] defaults to English so the existing pure callers, and the tests that
 * pin this wording, read exactly as they did.
 */
fun bannerCopy(
    banner: ComposerBanner,
    locale: String? = null,
    fix: BannerFix? = null,
): Pair<String, String> {
    val (titleKey, bodyKey) = fix?.let(::bannerFixCopyKeys) ?: bannerCopyKeys(banner)
    return AppStrings.translate(locale, titleKey) to
        AppStrings.translate(locale, bodyKey)
}

/**
 * Whether this banner should offer the call as a way forward.
 *
 * Carrier registration gates TEXTING only, so a call to the same customer
 * connects today, on every plan. An opted-out contact is deliberately excluded:
 * a STOP revokes consent for the business to reach out, not only to text, so
 * the phone must never be offered as a way around it.
 */
fun offersCallInstead(banner: ComposerBanner): Boolean =
    banner is ComposerBanner.RegistrationPending ||
        banner is ComposerBanner.UsTextingOff ||
        // #423: registration gates TEXTING only, so the call still connects —
        // and during a suspension it is the only thing the reader can do now.
        banner is ComposerBanner.RegistrationSuspended

/** The card that stands in for the text composer (notes remain below it). */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ComposerBannerCard(
    banner: ComposerBanner,
    modifier: Modifier = Modifier,
    fix: BannerFix? = null,
    /** What the reader can do here, the best one first. */
    actions: List<BannerAction> = emptyList(),
    /**
     * #253: tell us about THIS failure. Null withholds the offer — used where
     * no workspace context is loaded yet, because a report with no workspace in
     * it costs a round trip before anyone can act on it.
     *
     * Every kind gets it, including the ones the reader can fix themselves:
     * deciding which failures deserve a voice is exactly the asymmetry #253 is
     * about. A report we did not need costs one read; one we never got costs a
     * customer we then record as churn.
     */
    onReport: (() -> Unit)? = null,
) {
    val (title, body) = bannerCopy(banner, LocalAppLocale.current, fix)
    Column(
        modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 8.dp)
            .border(
                1.dp,
                MaterialTheme.colorScheme.outlineVariant,
                RoundedCornerShape(12.dp),
            )
            .padding(start = 14.dp, end = 14.dp, top = 12.dp, bottom = 4.dp),
    ) {
        Text(title, style = MaterialTheme.typography.titleSmall)
        Text(
            body,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(top = 2.dp),
        )
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(16.dp),
            itemVerticalAlignment = Alignment.CenterVertically,
        ) {
            actions.forEachIndexed { index, action ->
                if (index == 0) {
                    OutlinedButton(onClick = action.onClick, enabled = action.enabled) {
                        Text(t(action.labelKey))
                    }
                } else {
                    LinkButton(onClick = action.onClick, enabled = action.enabled, flush = true) {
                        Text(t(action.labelKey))
                    }
                }
            }
            if (onReport != null) {
                LinkButton(onClick = onReport, flush = true) {
                    Text(t("thread.reportThis"), color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
    }
}

/**
 * #253 — the stable key for a banner, so one failure reported from three
 * platforms lands in the support inbox under one name.
 *
 * Mirrors the shared `ComposerBanner` kind strings exactly (web's discriminant,
 * `supportSituation`'s keys). A key invented here would make the pattern that
 * matters most — five reports of the same carrier suspension in one morning —
 * invisible.
 */
fun bannerKind(banner: ComposerBanner): String = when (banner) {
    is ComposerBanner.OptedOut -> "opted_out"
    is ComposerBanner.Subscription -> "subscription"
    ComposerBanner.RegistrationPending -> "registration_pending"
    ComposerBanner.RegistrationSuspended -> "registration_suspended"
    ComposerBanner.UsTextingOff -> "us_texting_off"
    ComposerBanner.UsageCap -> "usage_cap"
    ComposerBanner.OptOutHint -> "opt_out_hint"
    ComposerBanner.NumberAccess -> "number_access"
    ComposerBanner.ReadOnly -> "read_only"
}

package com.loonext.android.features.inbox

import android.content.Context
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.loonext.android.core.data.MeRepository
import com.loonext.android.core.model.Me
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.MemberFirsts
import com.loonext.android.features.thread.MessagingRepository
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.ItemRow
import com.loonext.android.ui.common.PaperCard
import com.loonext.android.ui.common.TimedText
import com.loonext.android.ui.common.asButton
import com.loonext.android.ui.common.rememberHaptics
import kotlinx.coroutines.CancellationException

/**
 * #476 — first-run guidance, on the client the crew actually uses.
 *
 * # Why the phone needed this more than the web did
 *
 * Plans allow 3 seats on Starter and 15 on Pro, so most people in this product
 * are members rather than owners, and a member did not choose the tool — they
 * were told to use it. That person is in a truck, not at a desk. The only
 * client that had first-run guidance was the one serving the owner who had
 * just walked a five-step wizard and picked the product deliberately.
 *
 * The derivations and the copy live in `GettingStartedLogic.kt`; this file is
 * only the surface.
 *
 * *Applying: Zen of Clarity — one line with the next step until somebody asks
 * for the list, and no card at all once there is nothing left to say.*
 */

private const val PREFS = "loonext.getting-started"

/**
 * Dismissal is per company AND per card kind: dismissing one must not hide the
 * other, exactly as on web. SharedPreferences rather than DataStore on
 * purpose — the read is synchronous, so the card never paints and then
 * vanishes, and the write does not need a scope that outlives a composable
 * which removes itself the instant it is dismissed.
 */
internal fun dismissKey(companyId: String, kind: StartedAudience): String =
    when (kind) {
        StartedAudience.SETUP -> "getting-started-dismissed:$companyId"
        else -> "member-started-dismissed:$companyId"
    }

internal fun readDismissed(context: Context, companyId: String, kind: StartedAudience): Boolean =
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        .getBoolean(dismissKey(companyId, kind), false)

internal fun markDismissed(context: Context, companyId: String, kind: StartedAudience) {
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        .edit()
        .putBoolean(dismissKey(companyId, kind), true)
        .apply()
}

private fun lastKey(audience: StartedAudience, companyId: String, me: Me) =
    "getting-started-last:$audience:$companyId:${me.user_id}"

/** Keeps what was done, for [rememberedSteps]. */
internal fun keepSteps(context: Context, audience: StartedAudience, companyId: String, me: Me, steps: List<StartedStep>) {
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        .edit()
        .putStringSet(lastKey(audience, companyId, me), steps.filter { it.done }.map { it.key }.toSet())
        .apply()
}

/**
 * The list as it was last read, so the card stands there from the start. Coming in after the
 * conversations, it pushed them down under somebody's thumb.
 */
internal fun rememberedSteps(
    context: Context,
    audience: StartedAudience,
    companyId: String,
    me: Me,
    locale: String,
): List<StartedStep> {
    val done = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        .getStringSet(lastKey(audience, companyId, me), null) ?: return emptyList()
    return when (audience) {
        StartedAudience.NONE -> emptyList()
        StartedAudience.DOING_THE_JOB -> memberSteps(
            MemberFirsts(replied = "reply" in done, noted = "note" in done, marked_done = "done" in done), locale,
        )
        StartedAudience.SETUP -> me.company?.takeIf { hasPaidStatus(it.subscription_status) }?.let {
            ownerSteps(it.numbers, "inbound" in done, "reply" in done, if ("teammate" in done) 2 else 1, locale)
        }.orEmpty()
    }
}

/**
 * Fetch whatever this audience's list is derived from.
 *
 * Returns an empty list for every "say nothing" case — not this audience, not
 * paid yet, company not hydrated — and null for any failure at all. A checklist
 * nobody asked for must never become an error somebody has to dismiss, which is
 * the same posture the duplicate-contacts card takes.
 */
suspend fun loadStartedSteps(
    audience: StartedAudience,
    companyId: String,
    me: Me,
    meRepo: MeRepository,
    repo: MessagingRepository,
    /**
     * #228: the reader's language, read from `LocalAppLocale` by the tab. No
     * default — an omitted locale would be an English checklist on a French
     * phone rather than a compile error.
     */
    locale: String,
): List<StartedStep>? = try {
    when (audience) {
        StartedAudience.NONE -> emptyList()
        StartedAudience.DOING_THE_JOB -> memberSteps(meRepo.firsts(companyId), locale)
        StartedAudience.SETUP -> {
            val company = me.company
            // G7 step 7 is the POST-payment first inbox visit. Before that,
            // "Get your business number, it's on its way" would be a lie.
            if (company == null || !hasPaidStatus(company.subscription_status)) {
                emptyList()
            } else {
                // Unfiltered page 1: the controller's rows are scoped to the
                // active tab and chips, so deriving "any conversation exists"
                // from them would flip false on the Closed tab or any filter.
                val hasConversation =
                    repo.conversations(companyId, limit = 1).data.isNotEmpty()
                ownerSteps(
                    numbers = company.numbers,
                    hasConversation = hasConversation,
                    // The count starts again each month, and their own first reply stays sent.
                    hasReplied = repo.usage(companyId).used_segments > 0 || meRepo.firsts(companyId).replied,
                    activeMemberCount = countActiveMembers(repo.members(companyId).data),
                    locale = locale,
                )
            }
        }
    }
} catch (cause: CancellationException) {
    throw cause
} catch (_: Exception) {
    null
}

/**
 * The checklist itself. Given already-derived steps, so the composable has no
 * opinion about where the data came from and the logic stays testable.
 *
 * Renders nothing when [steps] is empty or every step is done — the caller
 * decides "still loading" by passing an empty list.
 */
@Composable
fun GettingStartedCard(
    title: String,
    steps: List<StartedStep>,
    companyId: String,
    kind: StartedAudience,
    /** Where an unfinished step is done, or null where there is nothing to open. */
    actionFor: (StartedStep) -> (() -> Unit)?,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val haptics = rememberHaptics()
    // Read once, synchronously: a suspending read would let the card paint
    // before it knows it was dismissed.
    var dismissed by remember(companyId, kind) {
        mutableStateOf(readDismissed(context, companyId, kind))
    }
    var isOpen by rememberSaveable(companyId, kind) { mutableStateOf(false) }

    if (dismissed || steps.isEmpty() || stepsComplete(steps)) return

    val next = steps.first { !it.done }
    // Read out here: `semantics { }` is not composition, so it can't reach the catalogue.
    val stepDone = t("inbox.startedStepDone")
    val stepNotDone = t("inbox.startedStepNotDone")

    val putAway = {
        haptics.tap()
        markDismissed(context, companyId, kind)
        dismissed = true
    }
    // Only inviting somebody is left. Whoever works alone has nobody to invite, so it can be put away at once.
    val last = next.takeIf { step -> step.hint == null && steps.count { !it.done } == 1 }?.let(actionFor)
    if (last != null) {
        PaperCard(modifier.fillMaxWidth()) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Row(
                    Modifier
                        .weight(1f)
                        .clickable(role = Role.Button, onClick = last)
                        .heightIn(min = 48.dp)
                        .padding(start = 14.dp, top = 8.dp, bottom = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(next.label, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f, fill = false))
                    Icon(
                        Icons.AutoMirrored.Outlined.KeyboardArrowRight,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.size(IconSize.Default),
                    )
                }
                PutAway(title, putAway)
            }
        }
        return
    }

    PaperCard(modifier.fillMaxWidth()) {
        Row(Modifier.padding(start = 14.dp), verticalAlignment = Alignment.CenterVertically) {
            ItemRow(
                title = if (isOpen) title else t("inbox.startedNext", "step" to next.label),
                modifier = Modifier.weight(1f).padding(end = if (isOpen) 0.dp else 14.dp),
                isExpanded = isOpen,
            ) {
                haptics.tap()
                isOpen = !isOpen
            }
            if (isOpen) PutAway(title, putAway)
        }
        if (isOpen) {
            Column(Modifier.padding(start = 14.dp, end = 14.dp, bottom = 6.dp)) {
                steps.forEach { step ->
                    val hint = step.hint.takeIf { step == next }
                    val spoken = step.label + (if (step.done) stepDone else stepNotDone) +
                        hint?.let { ". $it" }.orEmpty()
                    ItemRow(
                        title = step.label,
                        modifier = Modifier.semantics(mergeDescendants = true) { contentDescription = spoken },
                        detail = hint?.let { TimedText(it, it) },
                        detailLines = Int.MAX_VALUE,
                        leading = { StepMark(step.done) },
                        onOpen = if (step.done) null else actionFor(step),
                    )
                }
            }
        }
    }
}

/** Puts the list away for good. */
@Composable
private fun PutAway(title: String, onPress: () -> Unit) {
    IconButton(onClick = onPress, modifier = Modifier.asButton()) {
        Icon(
            Icons.Outlined.Close,
            contentDescription = t("inbox.startedDismissAria", "title" to title.lowercase()),
            modifier = Modifier.size(IconSize.Default),
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

@Composable
private fun StepMark(isDone: Boolean) {
    Surface(
        color = if (isDone) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surface,
        border = if (isDone) null else BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
        shape = CircleShape,
        modifier = Modifier.size(16.dp),
    ) {
        if (isDone) {
            Icon(
                Icons.Filled.Check,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onPrimary,
                modifier = Modifier.padding(3.dp),
            )
        }
    }
}

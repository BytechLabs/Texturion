package com.loonext.android.features.settings

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import com.loonext.android.ui.common.ConfirmDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.ChangePlanResult
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.HeldNumberReason
import com.loonext.android.core.model.HeldNumbers
import com.loonext.android.core.model.NumberStatus
import com.loonext.android.core.model.PhoneNumberSummary
import com.loonext.android.core.model.SubscriptionStatus
import com.loonext.android.ui.common.formatPhone
import com.loonext.android.ui.common.userMessage
import java.util.UUID
import kotlinx.coroutines.launch

/**
 * #523 — a number this workspace holds that its plan does not cover: what that
 * means, and how to end it.
 *
 * ── THE DEFECT BEHIND THIS FILE ────────────────────────────────────────────
 *
 * `POST /v1/billing/checkout` does not refuse a workspace for holding more
 * NUMBERS than its new plan covers (it does now refuse one over the plan's
 * SEATS — no seat can be held, so that one has no other answer), and its
 * completion handler used to un-suspend EVERY suspended number with one
 * statement carrying no plan term. During the 30-day grace window `change-plan`
 * refuses a cancelled subscription outright, so checkout is the only route back
 * — and the #277 win-back puts a "Come back on Starter" button on exactly that
 * path. A Pro workspace holding two numbers pressed it and came back holding
 * two, on a plan that includes one, with nobody billed for the second and
 * $1.10/mo of carrier rent accruing against it forever.
 *
 * The API's answer is NOT a gate on coming back — that is #277's decision and it
 * stands — it is that the plan they bought is respected AFTERWARDS and the owner
 * is told. The surplus stays `suspended`: nothing released, still receiving,
 * history intact. This file is the "and the owner is told" half on Android.
 *
 * ── WHY A HOLD HAS TO BE EXPLAINED OR IT IS A DEFECT ───────────────────────
 *
 * A held number is half alive. It takes texts and answers calls only to say it
 * cannot take them, so the customer's customers keep reaching a line that no
 * longer works and they find out before the owner does. That state is defensible
 * only while the owner can see it and act on it — which is the whole argument
 * for these words existing rather than a grey "Suspended" pill left to be
 * interpreted.
 *
 * ── WHY THIS LIVES ON THE NUMBERS SCREEN AND NOT ON BILLING ────────────────
 *
 * Three reasons, in order of weight. The billing screen has a standing rule that
 * nothing new renders between landing on it and the button that leaves
 * (`PauseOfferTest`), and a card carrying "move to Pro" and "buy an extra
 * number" is precisely the shape that rule forbids. The numbers screen is where
 * somebody goes when a line is not working, so the explanation meets the
 * question where it is asked. And `GET /v1/billing/held-numbers` is behind
 * `billing.manage`, so only the numbers screen can explain this to the tech who
 * noticed — [suspendedNumberNote] needs no billing read at all.
 *
 * ── EVERY FIGURE HERE IS THE SERVER'S ──────────────────────────────────────
 *
 * The allowance, the plan's hard cap and the price of un-holding one all arrive
 * on [HeldNumbers]. Nothing here is computed from a Kotlin literal, and the
 * price renders through [formatMoney] with the WORKSPACE's currency as the
 * audience: the extra-number book is filed in USD only, so a Canadian owner
 * reads "US$5/mo" and is charged US$5. A bare "$5" at that reader means CA$5 and
 * is #522 with a different figure.
 */

// ---------------------------------------------------------------------------
// Copy — pure, so it can be tested without rendering anything
// ---------------------------------------------------------------------------

/**
 * The half of a hold somebody could plan a business around being wrong about,
 * in the one place both screens read it from.
 *
 * WHY IT IS SHARED RATHER THAN TYPED TWICE. This clause is the difference
 * between a hold and a release, and it is the sentence a reader stops on. Two
 * copies of it are two chances for one of them to lose the "texts still arrive"
 * half in an edit — after which one screen says the line is dead and the other
 * says it is fine, and the owner believes whichever they read first. The numbers
 * screen says it under the number ([suspendedNumberNote]); the billing screen
 * says it under the plan ([heldNumbersPlanNote]); neither writes it.
 *
 * BOTH FORMS LIVE HERE for the same reason. The numbers screen is always about
 * one number and the billing screen may be about three, so a shared singular
 * string would have forced the plural to be written somewhere else — which is
 * the duplication this exists to prevent, arrived at by grammar.
 */
internal fun heldNumberKept(many: Boolean, locale: String? = null): String =
    AppStrings.translate(
        locale,
        if (many) "settings.heldKeptMany" else "settings.heldKeptOne",
    )

/**
 * The numbers a sentence is about: named where we can spell them, counted where
 * we cannot.
 *
 * A row whose `number_e164` is null is still a number that is on hold, so it is
 * counted either way; what changes is whether the sentence can name it. Naming
 * only the spellable ones would under-report the state to the one person who has
 * to act on it.
 *
 * @param fallback what to call a single number we have no digits for. Each
 *   caller supplies its own because the two sentences are addressed differently
 *   — one reports what an upgrade just did, the other describes what is true now.
 */
internal fun heldNumberSubject(
    e164s: List<String?>,
    fallback: String,
    locale: String? = null,
): String {
    val named = e164s.filterNotNull().map(::formatPhone)
    return when {
        e164s.size == 1 -> named.singleOrNull() ?: fallback
        // The joiner is a WORD, so it is a catalogue entry like any other: a
        // French list joined with "and" is the one place a sentence would stop
        // being French halfway through.
        named.size == e164s.size ->
            named.joinToString(AppStrings.translate(locale, "settings.heldAndJoiner"))
        else -> AppStrings.translate(
            locale,
            "settings.heldCounted",
            mapOf("count" to e164s.size.toString()),
        )
    }
}

/**
 * #523 — what the BILLING screen says about a number the plan does not cover.
 *
 * ── WHY THIS SCREEN SAYS ANYTHING AT ALL ───────────────────────────────────
 *
 * Because the notice sends people here. `noticeHeldNumbers` mails and pushes
 * `/settings/billing`, and the push body is "Open Loonext to see which number,
 * and how to bring it back" — so this is the screen an owner arrives on holding
 * exactly one question. It used to have nothing to say: the hold lived only on
 * the numbers screen, and the tap landed on a plan card that cheerfully listed
 * an allowance without mentioning that the workspace was over it.
 *
 * ── WHY IT IS A LINE ON THE PLAN CARD AND NOT A CARD ───────────────────────
 *
 * The rule on [CancelCard] is that nothing new renders between landing on this
 * screen and the button that leaves, and `PauseOfferTest` pins the list of what
 * does. #277 met the same rule with the same answer: the paused state rides ON
 * the plan card because being paused IS a plan fact. So is this one, and more
 * literally — the card prints "· 1 phone number" three lines above, and this
 * finishes that sentence with "and you have more than that". iOS gives exactly
 * that reason for putting its own card directly under the plan card; a line
 * inside it is that argument carried one step further.
 *
 * ── WHY IT SELLS NOTHING ───────────────────────────────────────────────────
 *
 * The buy-back is a per-number consent surface with a price on the button, and
 * it already exists on the number's own card ([HeldNumberActions]). A second one
 * here would be a money control above the exit — the exact shape the layout rule
 * forbids — and a second copy of a charge to keep in step with the first. The
 * upgrade needs no words either: "Upgrade to Pro" is the control on this card,
 * directly under this sentence, and web refuses a second one for the same reason
 * ("two doors onto one room").
 *
 * So this names no price and no plan. It says which line is down, why, what is
 * still true of it, and where the controls are. Everything it declines to say is
 * something the server has to be asked about, and this screen has not asked.
 *
 * @return null when nothing is held, which is the answer on almost every load.
 */
fun heldNumbersPlanNote(heldE164s: List<String?>, locale: String? = null): String? {
    if (heldE164s.isEmpty()) return null
    val many = heldE164s.size > 1
    val subject = heldNumberSubject(
        heldE164s,
        fallback = AppStrings.translate(locale, "settings.heldOneOfYours"),
        locale = locale,
    )
    // WHOLE SENTENCES, one per grammar, rather than a stem with "is"/"are" and
    // "it"/"them" dropped into it. French agrees a verb, an article and a
    // possessive at once, so a shared stem would have pushed three more
    // fragments into the catalogue for a translator to reassemble blind — the
    // same reason the devices card spells both counts out.
    return AppStrings.translate(
        locale,
        if (many) "settings.heldPlanNoteMany" else "settings.heldPlanNoteOne",
        mapOf("subject" to subject, "kept" to heldNumberKept(many, locale)),
    )
}

/**
 * Why a number is on hold, in two short sentences, on the one screen a member sees it on.
 * The cause is read from the subscription, which every role can see: the routes under
 * /v1/billing would refuse a member. A status we don't know names no cause, and somebody
 * who can't change billing reads who can instead.
 */
fun suspendedNumberNote(
    subscriptionStatus: String?,
    canManageBilling: Boolean,
    locale: String? = null,
): String {
    val cause = when (subscriptionStatus) {
        SubscriptionStatus.ACTIVE -> "settingsMore.numberHoldAllowance"
        SubscriptionStatus.PAST_DUE, SubscriptionStatus.UNPAID -> "settingsMore.numberHoldPastDue"
        SubscriptionStatus.CANCELED -> "settingsMore.numberHoldCanceled"
        else -> null
    }
    val stillGets = "settingsMore.numberHoldStillGets"
    val keys =
        if (canManageBilling) listOf(cause, stillGets) else listOf(stillGets, "settingsMore.numberHoldAskOwner")
    return keys.filterNotNull().joinToString(" ") { AppStrings.translate(locale, it) }
}

/** What the first button of a number on hold does. */
enum class WayBack {
    /** Pays for one more number, here. */
    BuyHere,

    /** The plan can't take another number, and the bigger one can. */
    Upgrade,

    /** The billing page says what stands in the way. */
    SeeBilling,

    /** Buying is switched off in the apps. */
    AskUs,
}

/**
 * The way to get [numberId] back. There is always one, also when the server couldn't be
 * asked ([held] is null). Every figure is the server's: the plan's cap is read, not assumed.
 */
fun wayBack(company: CompanyView, held: HeldNumbers?, numberId: String, price: String?): WayBack {
    if (!company.subscriptionActive) return WayBack.SeeBilling
    if (!company.billing_writes_enabled) return WayBack.AskUs
    if (held == null || held.reason != HeldNumberReason.OVER_PLAN_ALLOWANCE) return WayBack.SeeBilling
    if (canBringBack(held, numberId, price)) return WayBack.BuyHere
    val included = held.included
    val cap = held.max_total
    val isAtCap = included != null && cap != null && included + held.paid_extras >= cap
    // Below the cap the refusal has a reason this app can't see, such as a pause, and the
    // plan change would be refused too.
    return if (isAtCap && held.can_upgrade) WayBack.Upgrade else WayBack.SeeBilling
}

/**
 * May this number be bought back right now, at a price we can print?
 *
 * BOTH HALVES ARE REQUIRED. `can_reinstate` is the server's answer and is the
 * authority on whether the route would accept the call; a printable price is
 * what makes the button a purchase rather than a blank cheque.
 */
fun canBringBack(state: HeldNumbers, numberId: String, price: String?): Boolean =
    state.reason == HeldNumberReason.OVER_PLAN_ALLOWANCE &&
        state.can_reinstate &&
        price != null &&
        state.held.any { it.id == numberId }

/**
 * The served extra-number price, formatted for THIS workspace, or null.
 *
 * Three nulls collapse into one on purpose: buying switched off in the apps, a
 * missing amount and a currency we do not bill in all get the same answer from
 * the caller — offer no paid route. Guessing a currency for a figure on
 * a consent button is the failure #522 documents.
 */
fun heldNumberPrice(state: HeldNumbers, company: CompanyView, locale: String? = null): String? {
    if (!company.billing_writes_enabled) return null
    val cents = state.extra_number_cents ?: return null
    val priced = billingCurrencyOrNull(state.extra_number_currency) ?: return null
    val audience = billingCurrencyOrNull(company.billing_currency)
        ?: currencyForCountry(company.country)
    return formatMoney(cents, priced, audience, locale) + if (locale == "fr-CA") "/mois" else "/mo"
}

/**
 * What to say after a plan change — including, since #523, what the bigger
 * allowance brought back with it.
 *
 * AN UPGRADE IS ONE OF THE TWO ROUTES OUT OF A HOLD, and until the API returned
 * `reinstated` there was no way to say so. An owner who pays the Pro difference
 * specifically to get their second line working read "You're on Pro now." and
 * had to go to another screen to find out whether it had worked. Naming the
 * number closes the loop on the decision they just made.
 *
 * COUNTS COME FROM THE LIST, NAMES ONLY WHEN THEY ARE THERE. A reinstated row
 * whose `number_e164` is null is still a number that came back, so it is counted
 * either way; what changes is whether the sentence can name it.
 */
fun changePlanMessage(result: ChangePlanResult, locale: String? = null): String {
    if (result.effective != "now") {
        return AppStrings.translate(locale, "settings.changePlanScheduled")
    }
    val count = result.reinstated.size
    if (count == 0) return AppStrings.translate(locale, "settings.changePlanOnPro")

    // Some rows can come back unnamed. Counting is still true; picking out only
    // the ones we can spell would under-report what the upgrade did — which is
    // why [heldNumberSubject] owns that judgement for both sentences that make it.
    val subject = heldNumberSubject(
        result.reinstated.map { it.number_e164 },
        fallback = AppStrings.translate(locale, "settings.heldYourHeldNumber"),
        locale = locale,
    )
    return AppStrings.translate(
        locale,
        if (count == 1) "settings.changePlanBackOne" else "settings.changePlanBackMany",
        mapOf("subject" to subject),
    )
}

// ---------------------------------------------------------------------------
// The surface
// ---------------------------------------------------------------------------

/** The way to get a number on hold back, before anything else that can be done with it. */
@Composable
fun HeldNumberActions(
    company: CompanyView,
    number: PhoneNumberSummary,
    held: HeldNumbers?,
    onBringBack: () -> Unit,
    onOpenPlans: () -> Unit,
    onOpenHelp: () -> Unit,
) {
    val price = held?.let { heldNumberPrice(it, company, LocalAppLocale.current) }
    val way = wayBack(company, held, number.id, price)
    val (label, onClick) = when (way) {
        // The price is on the button, so nobody learns of it after pressing.
        WayBack.BuyHere -> t("settings.heldBringBackPriced", "price" to price.orEmpty()) to onBringBack
        WayBack.Upgrade -> t("settings.planUpgradeToPro") to onOpenPlans
        WayBack.SeeBilling -> t("settingsMore.numberHoldSeeHow") to onOpenPlans
        WayBack.AskUs -> t("settings.heldGetInTouch") to onOpenHelp
    }
    Button(onClick, Modifier.fillMaxWidth().padding(top = 12.dp)) { Text(label) }
}

/** Whether the bigger plan is a second way to get the number back, beside paying for one more. */
internal fun mayUpgradeInstead(company: CompanyView, held: HeldNumbers?, numberId: String, price: String?): Boolean =
    held?.can_upgrade == true && wayBack(company, held, numberId, price) == WayBack.BuyHere

/**
 * Buys one held number back. Confirmed first, because the charge lands the
 * moment this is pressed rather than on some later statement.
 */
@Composable
internal fun BringBackNumberDialog(
    scope: SettingsScope,
    number: PhoneNumberSummary,
    price: String,
    onDismiss: () -> Unit,
    onChanged: () -> Unit,
) {
    var pending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    // One key per time this opens, kept across retries: a fresh one for the
    // same decision would be a second charge.
    val idempotencyKey = remember { UUID.randomUUID().toString() }
    val coroutines = rememberCoroutineScope()
    val locale = LocalAppLocale.current

    val display = number.number_e164?.let(::formatPhone) ?: t("settings.heldThisNumber")
    val alreadyBack = t("settings.heldAlreadyBack", "number" to display)
    val backNow = t("settings.heldBackNow", "number" to display)

    ConfirmDialog(
        title = t("settings.heldBringBackTitle", "number" to display),
        body = t("settings.heldBringBackBody", "price" to price),
        confirmLabel = t("settings.heldBringBack"),
        pending = pending,
        error = error,
        onDismiss = { if (!pending) onDismiss() },
        onConfirm = {
            pending = true
            error = null
            coroutines.launch {
                try {
                    val result = scope.repo.reinstateHeldNumber(scope.companyId, number.id, idempotencyKey)
                    // `already_active` is a SUCCESS with nothing billed: an
                    // upgrade, or a double press, got there first.
                    scope.showMessage(if (result.already_active) alreadyBack else backNow)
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

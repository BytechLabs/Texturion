package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Arrangement
import com.loonext.android.core.model.allows
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.core.time.parseServerTime
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.ConfirmDialog
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.RejectionDomain
import com.loonext.android.core.model.readRejection
import com.loonext.android.ui.common.ItemRow
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.formatPhone
import com.loonext.android.ui.common.timedText
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import java.time.ZoneId

private const val REGISTRATION_ANCHOR = "us-registration"

/** The registration while carriers have yet to approve it. One line while only their answer is missing. */
@Composable
internal fun RegistrationCard(
    scope: SettingsScope,
    company: CompanyView,
    registration: RegistrationDetailPair,
    onChanged: () -> Unit,
) {
    if (isInReview(scope, company, registration)) {
        RowsCard({ RegistrationLine(inReviewLine(registration)) })
        return
    }
    SettingsCard(
        title = t("settingsMore.regSectionTitle"),
        description = t("settingsMore.textingRegistrationDesc").takeIf { showsRegistrationIntro(scope, company, registration) },
        anchor = REGISTRATION_ANCHOR,
    ) { RegistrationSteps(scope, company, registration, onChanged) }
}

/** The registration once there is nothing left to do about it: one line (D211). */
@Composable
internal fun ApprovedRegistrationRow(registration: RegistrationDetailPair) {
    val approvedAt = parseServerTime(registration.campaign?.approved_at)
    val line = if (approvedAt == null) {
        t("settingsMore.regLive")
    } else {
        val day = approvedAt.atZone(ZoneId.systemDefault()).toLocalDate()
        t(
            "settingsMore.regApprovedOn",
            "date" to TimestampFormat.shortDate(day, LocalAppLocale.current, includeYear = true),
        )
    }
    RegistrationLine(line)
}

@Composable
private fun RegistrationLine(line: String) = SettingsRowAnchor(REGISTRATION_ANCHOR) {
    ItemRow(t("settingsMore.regSectionTitle"), detail = plain(line))
}

/** Since when, and how long carriers usually take. */
@Composable
private fun inReviewLine(registration: RegistrationDetailPair): String {
    val sentAt = parseServerTime(registration.brand?.submitted_at) ?: return t("settingsMore.regInReview")
    val day = sentAt.atZone(ZoneId.systemDefault()).toLocalDate()
    return t("settingsMore.regInReviewSince", "date" to TimestampFormat.shortDate(day, LocalAppLocale.current))
}

/**
 * Whether a sole proprietor still has to enter the code carriers texted them. It is all the
 * registration waits for then, so it is all there is to see.
 */
internal fun isWaitingForCode(scope: SettingsScope, registration: RegistrationDetailPair): Boolean {
    val brand = registration.brand ?: return false
    return SettingsRoleGate.canManageNumbers(scope.role) && brand.sole_proprietor &&
        (brand.status == RegistrationStatus.SUBMITTED || brand.status == RegistrationStatus.PENDING)
}

private val SENT = setOf(RegistrationStatus.SUBMITTED, RegistrationStatus.PENDING)

/**
 * Whether everything is sent and only the carriers' answer is missing. The texts stay a draft
 * until the business is approved, and then the server sends them by itself.
 */
internal fun isInReview(scope: SettingsScope, company: CompanyView, registration: RegistrationDetailPair): Boolean {
    val brand = registration.brand ?: return false
    val campaign = registration.campaign ?: return false
    return !isWaitingForCode(scope, registration) &&
        brand.status in SENT + RegistrationStatus.APPROVED &&
        campaign.status in SENT + RegistrationStatus.DRAFT &&
        campaign.deactivated_at == null &&
        company.registration?.completion_step == null
}

/** Why there is a registration at all, for somebody who still has something to send. */
internal fun showsRegistrationIntro(
    scope: SettingsScope,
    company: CompanyView,
    registration: RegistrationDetailPair,
): Boolean = !registration.isStopped && !isWaitingForCode(scope, registration) &&
    !isInReview(scope, company, registration)

/** Where the registration stands, and whatever it needs from the business next. */
@Composable
internal fun RegistrationSteps(
    scope: SettingsScope,
    company: CompanyView,
    registration: RegistrationDetailPair,
    onChanged: () -> Unit,
    /** Shows the form straight away, instead of a button that opens it. */
    startsOpen: Boolean = false,
) {
    if (isWaitingForCode(scope, registration)) {
        CodeForm(scope, phone = (registration.brand?.data?.get("mobilePhone") as? JsonPrimitive)?.contentOrNull, onChanged)
        return
    }
    if (isInReview(scope, company, registration)) {
        Text(inReviewLine(registration), style = MaterialTheme.typography.bodyMedium)
        return
    }
    val (brand, campaign) = registration
    val canManage = SettingsRoleGate.canManageNumbers(scope.role)
    var submitting by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    // #352: which field the rejection notice asked the form to focus.
    var focusField by remember { mutableStateOf<String?>(null) }
    val coroutines = rememberCoroutineScope()
    val locale = LocalAppLocale.current

    val wasSent = listOfNotNull(brand, campaign).any { it.status != RegistrationStatus.DRAFT }
    if (wasSent) {
        RegistrationRow(t("settingsMore.businessIdentity"), brand)
        RegistrationRow(t("settingsMore.messagingCampaign"), campaign)
    }

    val rejected = listOfNotNull(brand, campaign)
        .firstOrNull { it.status == RegistrationStatus.REJECTED }
    if (rejected != null) {
        Spacer(Modifier.height(8.dp))
        RejectionNotice(
            scope = scope,
            reason = rejected.rejection_reason,
            submissionCount = rejected.submission_count,
            onGoToField = { focusField = it },
        )
    } else if (campaign?.status == RegistrationStatus.SUSPENDED) {
        ReadOnlyLine(t("settingsMore.regSuspendedDetail"))
        val (known, said) = readRejection(
            RejectionDomain.REGISTRATION,
            campaign.rejection_reason,
            LocalAppLocale.current,
        )
        (known.joinToString(" ") { it.what }.ifEmpty { said })?.let {
            ReadOnlyLine(t("settingsMore.regSuspendedReason", "reason" to it), Modifier.padding(top = 6.dp))
        }
    } else if (campaign?.deactivated_at != null) {
        ReadOnlyLine(t("settingsMore.regDeactivated"), Modifier.padding(top = 8.dp))
    }

    if (canManage && (registrationEditable(brand) || registrationEditable(campaign))) {
        RegistrationForm(
            scope = scope,
            company = company,
            registration = registration,
            onSubmitted = onChanged,
            startsOpen = startsOpen && (!wasSent || rejected != null),
            focusField = focusField,
            onFocusHandled = { focusField = null },
        )
        InlineError(error)
        if (rejected != null && rejected.allowed_actions.allows("submit")) {
            SecondaryButton(
                onClick = {
                    submitting = true
                    error = null
                    coroutines.launch {
                        try {
                            scope.repo.submitRegistration(scope.companyId)
                            scope.showMessage(
                                AppStrings.translate(
                                    locale,
                                    "settingsMore.registrationResubmitted",
                                ),
                            )
                            onChanged()
                        } catch (cause: Exception) {
                            error = cause.userMessage(locale)
                        } finally {
                            submitting = false
                        }
                    }
                },
                enabled = !submitting,
                modifier = Modifier.padding(top = 8.dp),
            ) {
                Text(
                    if (submitting) {
                        t("settingsMore.resubmitting")
                    } else {
                        t("settingsMore.resubmitNoChanges")
                    },
                )
            }
        }
    }

    if (!canManage) ReadOnlyLine(t("settingsMore.onlyAdminsRegistration"), Modifier.padding(top = 6.dp))
}

/**
 * A Canadian workspace turning US texting on: a one-time carrier registration,
 * owner only. Everyone else gets the honest read-only line.
 *
 * #522 — THE FEE IS QUOTED IN THE MONEY THE CARD IS CHARGED. This surface used
 * to say "$29", which is `US_REGISTRATION_FEE_CENTS.usd`, to a reader who is
 * Canadian by construction: the card is only drawn for `country == "CA"`, and
 * `api_create_company` sets `billing_currency` to 'cad' for a Canadian
 * workspace against a `not null default 'usd'` column. So the button asking for
 * consent to a charge named a figure ten dollars under the one the invoice
 * carried, and the dialog above the confirm button repeated it.
 *
 * It takes the whole [CompanyView] rather than a pre-formatted string because
 * the currency question has exactly one right answer per workspace, and
 * [usRegistrationFee] is where it is answered — the same resolution the plan
 * card on the next screen uses.
 */
@Composable
internal fun EnableUsCard(
    scope: SettingsScope,
    company: CompanyView,
    pause: PauseRead,
    onChanged: () -> Unit,
) {
    var confirming by remember { mutableStateOf(false) }
    var pending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val coroutines = rememberCoroutineScope()
    // #228: the same reader [enableUsCopy] is written for, kept for the failure
    // the confirm coroutine reports — outside composition, where `t` cannot go.
    val locale = LocalAppLocale.current
    val fee = usRegistrationFee(company.billing_currency, company.country, locale)
    // #525: the WORDS come from the fact, and there is no control to withhold —
    // see [enableUsCopy]. `isPaused` is true only on an ANSWERED read, so a read
    // in flight or one that failed leaves every sentence exactly as it was
    // before the pause existed rather than guessing in either direction.
    val copy = enableUsCopy(fee, pause.isPaused, locale)

    SettingsCard(title = t("settingsMore.usTexting"), description = copy.description, anchor = "us-texting") {
        if (SettingsRoleGate.canEnableUsTexting(scope.role)) {
            // ABOVE THE BUTTON, because it is what pressing the button gets you
            // and when. Under it, the disclosure would be read after the press.
            copy.pausedNote?.let { note ->
                ReadOnlyLine(note)
                Spacer(Modifier.height(8.dp))
            }
            Button(onClick = { confirming = true }) {
                Text(copy.buttonLabel)
            }
        } else {
            ReadOnlyLine(copy.readOnlyLine)
        }
    }

    if (confirming) {
        ConfirmDialog(
            title = copy.confirmTitle,
            body = copy.confirmBody,
            confirmLabel = if (pending) t("settingsMore.starting") else copy.confirmLabel,
            confirmEnabled = !pending,
            pending = pending,
            error = error,
            dismissLabel = t("settingsMore.notNow"),
            onDismiss = {
                if (!pending) {
                    confirming = false
                    error = null
                }
            },
            onConfirm = {
                pending = true
                error = null
                coroutines.launch {
                    try {
                        scope.repo.enableUsTexting(scope.companyId)
                        confirming = false
                        scope.showMessage(copy.startedMessage)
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
}

// ---------------------------------------------------------------------------
// #525 — what the enable-US card says while the plan is paused
// ---------------------------------------------------------------------------

/**
 * How long the carriers take, written once.
 *
 * Two branches quote it and they may not disagree: a paused reader deciding
 * whether the wait fits inside their winter is doing arithmetic on this number,
 * and a card that says "3 to 7 business days" in the dialog and something else
 * in the note above the button is asking them which of us to believe.
 *
 * It is OURS rather than the server's, and that is the honest shape: nothing in
 * the API knows how long a carrier will take. It is the estimate the product has
 * always given, kept in one place instead of two.
 */
const val US_APPROVAL_WINDOW = "3 to 7 business days"

/**
 * The same window, as the catalogue holds it — the key [enableUsCopy] quotes.
 *
 * TWO NAMES FOR ONE FIGURE, deliberately and narrowly. The constant above is
 * the ENGLISH, and it is what `EnableUsPausedTest` reads: that guard counts the
 * spellings of `business days` in THIS file and allows exactly one, so a
 * constant that resolved itself out of the catalogue would leave zero and the
 * guard would pass on an empty set. The catalogue's English for this key is
 * byte-identical to it; the French is web's own ("3 à 7 jours ouvrables").
 */
const val US_APPROVAL_WINDOW_KEY = "settings.usApprovalWindow"

/** Every sentence the enable-US card can render, decided in one place. */
data class EnableUsCopy(
    /** Under the card title. */
    val description: String,
    /** The control. Carries the fee in both branches — see [enableUsCopy]. */
    val buttonLabel: String,
    /** What somebody who cannot press it reads instead. */
    val readOnlyLine: String,
    /** The extra line a PAUSED workspace reads, above the button. Else null. */
    val pausedNote: String?,
    val confirmTitle: String,
    val confirmBody: String,
    val confirmLabel: String,
    /** Said once the POST lands, and it has to survive the pause too. */
    val startedMessage: String,
)

/**
 * The enable-US card's words, branched on one fact: is the plan paused?
 *
 * WHAT WAS WRONG. `POST /v1/registration/enable-us` never reads `paused_at` and
 * is not going to start: the carrier registration genuinely runs to completion
 * while a workspace is paused — the brand goes out, the campaign is built, the
 * numbers are assigned — and refusing the purchase would mean a seasonal crew
 * resumes in spring and THEN waits a week before they can text a US customer.
 * That is the worst possible week to spend on paperwork. So the fee is allowed
 * during a pause, and it is better value there than in spring.
 *
 * What was NOT allowed is what this card used to say to a paused owner: "We
 * handle it and email you when it's live." Approval lands; texting does not.
 * `runPreSendGates` refuses every send with `workspace_paused` for as long as
 * the pause holds, so "live" was a description of a thing that would not
 * happen on the day it was promised. Somebody paid for a capability and was
 * told the wrong date for it.
 *
 * WHAT THE PAUSED BRANCH HAS TO CARRY, and each clause is here because leaving
 * it out is a different wrong impression:
 *
 *   the review runs anyway    without it, the reader assumes the fee buys a
 *                             queue position that starts in spring, and the
 *                             sensible thing to do is wait — which is the one
 *                             conclusion the facts do not support.
 *   texting waits for resume  without it, this is the old promise again.
 *   the timing is the point   the wait is spent on a quiet week instead of a
 *                             busy one. Said plainly, once, as a fact about
 *                             when rather than a reason to hurry.
 *   once per workspace, ever  `registration_fee_paid_at` is stamped once and
 *                             checkout only adds the line when it is null, so
 *                             waiting until spring cannot make this cheaper.
 *                             Somebody weighing "buy it now or later" is owed
 *                             that, because the alternative they are imagining
 *                             does not exist.
 *
 * NOTHING IS WITHHELD. The button is the same button with the same label and
 * the same fee on it, and no branch here returns a disabled control or a null
 * one. A pause is not a reason to refuse a purchase that works.
 *
 * THE FEE IS THE CALLER'S, resolved through [usRegistrationFee] from the
 * workspace's own billing currency (#522). This function never names an amount.
 */
fun enableUsCopy(fee: String, paused: Boolean, locale: String? = null): EnableUsCopy {
    fun say(key: String, vararg vars: Pair<String, String>) =
        AppStrings.translate(locale, key, vars.toMap())

    // The approval window is quoted rather than spelled out, in every sentence
    // that mentions it — `EnableUsPausedTest` counts the spellings and allows
    // exactly one. [US_APPROVAL_WINDOW] stays the English figure that guard
    // reads; the catalogue holds the same words for English and the French
    // web already uses ("3 à 7 jours ouvrables").
    val window = say(US_APPROVAL_WINDOW_KEY)
    // One sentence, both branches, because it is the sentence somebody agrees
    // to a charge on and two copies of it are two chances to reprice one of
    // them. It is also the phrase `RegistrationFeeTest` pins.
    val charge = say("settings.enableUsCharge", "fee" to fee)

    return EnableUsCopy(
        description = say("settings.enableUsDescription"),
        buttonLabel = say("settings.enableUsButton", "fee" to fee),
        readOnlyLine = say("settings.enableUsReadOnly", "fee" to fee),
        pausedNote = if (paused) {
            say("settings.enableUsPausedNote", "window" to window)
        } else {
            null
        },
        confirmTitle = say("settings.enableUsConfirmTitle"),
        confirmBody = if (paused) {
            say(
                "settings.enableUsConfirmBodyPaused",
                "charge" to charge,
                "window" to window,
            )
        } else {
            say("settings.enableUsConfirmBody", "charge" to charge, "window" to window)
        },
        confirmLabel = say("settings.enableUsConfirmLabel"),
        startedMessage = if (paused) {
            say("settings.enableUsStartedPaused")
        } else {
            say("settings.enableUsStarted")
        },
    )
}

@Composable
private fun RegistrationRow(label: String, detail: RegistrationDetail?) {
    // The status word and the "how long ago" clause are separate keys: the
    // clause is optional on every branch, and a language that puts its time
    // expression somewhere else can move it without rewriting the status words.
    val line = timedText { time ->
        @Composable
        fun ago(key: String, at: String?) = at?.let { t(key, "ago" to time(it)) }.orEmpty()
        when (detail?.status) {
            null -> t("settingsMore.regNotStarted")
            RegistrationStatus.APPROVED -> t("settingsMore.regApproved") + ago("settingsMore.agoSuffix", detail.approved_at)
            RegistrationStatus.REJECTED -> t("settingsMore.regRejected") + ago("settingsMore.agoSuffix", detail.rejected_at)
            RegistrationStatus.SUSPENDED -> t("settingsMore.regSuspended")
            RegistrationStatus.SUBMITTED, RegistrationStatus.PENDING ->
                t("settingsMore.regInReview") + ago("settingsMore.submittedSuffix", detail.submitted_at)
            else -> t("settingsMore.regDraftLine")
        }
    }
    val isStopped = detail?.status == RegistrationStatus.SUSPENDED
    ItemRow(
        title = label,
        detail = line.takeUnless { isStopped },
        state = { if (isStopped) StatusPill(line.visible, PillTone.Warn, icon = Icons.Outlined.WarningAmber) },
    )
}

/** The code that proves the mobile number is theirs. */
@Composable
private fun CodeForm(scope: SettingsScope, phone: String?, onChanged: () -> Unit) {
    var code by remember { mutableStateOf("") }
    var isVerifying by remember { mutableStateOf(false) }
    var isResending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val coroutines = rememberCoroutineScope()
    val locale = LocalAppLocale.current
    val isBusy = isVerifying || isResending
    val lead = if (phone.isNullOrBlank()) {
        t("settingsMore.regOtpCodeInvalid")
    } else {
        t("settingsMore.regOtpLead", "phone" to formatPhone(phone).replace(" ", "\u00a0"))
    }

    fun send(setBusy: (Boolean) -> Unit, doneKey: String, ask: suspend () -> Unit) {
        setBusy(true)
        error = null
        coroutines.launch {
            try {
                ask()
                scope.showMessage(AppStrings.translate(locale, doneKey))
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                error = cause.userMessage(locale)
            } finally {
                setBusy(false)
            }
        }
    }

    Text(lead, style = MaterialTheme.typography.bodyMedium)
    Row(
        modifier = Modifier.padding(top = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        OutlinedTextField(
            value = code,
            onValueChange = { next -> if (next.length <= 6 && next.all(Char::isDigit)) code = next },
            modifier = Modifier.weight(1f).semantics {
                contentDescription = lead
                contentType = ContentType.SmsOtpCode
            },
            singleLine = true,
            enabled = !isBusy,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
        )
        Button(
            onClick = {
                send({ isVerifying = it }, "settingsMore.otpVerified") {
                    scope.repo.verifyRegistrationOtp(scope.companyId, code)
                    onChanged()
                }
            },
            enabled = !isBusy && code.length == 6,
        ) { Text(t(if (isVerifying) "settingsMore.checking" else "settingsMore.verify")) }
    }
    InlineError(error)
    SecondaryButton(
        onClick = {
            send({ isResending = it }, "settingsMore.regOtpResent") {
                scope.repo.resendRegistrationOtp(scope.companyId)
            }
        },
        enabled = !isBusy,
        compact = true,
        modifier = Modifier.padding(top = 4.dp),
    ) { Text(t(if (isResending) "settingsMore.sending" else "settingsMore.regOtpResend")) }
}

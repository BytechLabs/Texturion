package com.loonext.android.features.settings

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Link
import androidx.compose.material.icons.outlined.MailOutline
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Invite
import com.loonext.android.core.model.MemberRole
import com.loonext.android.core.model.NumberAccessExplanation
import com.loonext.android.core.model.allows
import com.loonext.android.core.model.numberAccessIsChosen
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.core.time.parseServerTime
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.ItemRow
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.Segment
import com.loonext.android.ui.common.SegmentedControl
import com.loonext.android.ui.common.relativeTime
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.shareText
import com.loonext.android.ui.common.timedText
import com.loonext.android.ui.common.userMessage
import java.time.Instant
import kotlinx.coroutines.launch

private fun isExpired(invite: Invite, now: Instant = Instant.now()): Boolean =
    parseServerTime(invite.expires_at)?.isBefore(now) != false

private fun inviteShareText(locale: String?, company: String, link: String): String =
    AppStrings.translate(locale, "settingsMore.inviteShareText", mapOf("company" to company, "link" to link))

/** Somebody invited who hasn't joined yet. Pressing them opens what can still be changed. */
@Composable
internal fun InviteRow(scope: SettingsScope, companyName: String, invite: Invite, onChanged: () -> Unit) {
    val name = if (invite.isLink) t("settingsMore.inviteLinkClipLabel") else invite.email
    val role = roleLabel(invite.role)
    val locale = LocalAppLocale.current
    var isOpen by remember { mutableStateOf(false) }

    ItemRow(
        name,
        detail = if (invite.isLink) {
            // Tells two links apart.
            timedText(label = { relativeTime(it.orEmpty(), style = TimestampFormat.Style.CLOCK, locale = locale) }) { time ->
                t("settingsMore.linkMadeAt", "role" to role, "when" to time(invite.created_at))
            }
        } else {
            plain(role)
        },
        leading = {
            Box(
                Modifier.size(36.dp).background(MaterialTheme.colorScheme.surfaceContainerHigh, CircleShape),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    if (invite.isLink) Icons.Outlined.Link else Icons.Outlined.MailOutline,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.size(IconSize.Default),
                )
            }
        },
        state = {
            if (isExpired(invite)) {
                StatusPill(t("settingsMore.inviteExpired"), PillTone.Warn, icon = Icons.Outlined.WarningAmber)
            } else {
                StatusPill(t("settingsMore.inviteWaiting"), PillTone.Neutral)
            }
        },
        onOpen = { isOpen = true },
    )
    if (isOpen) InviteSheet(scope, companyName, invite, name, onChanged, onDismiss = { isOpen = false })
}

@Composable
private fun InviteSheet(
    scope: SettingsScope,
    companyName: String,
    invite: Invite,
    name: String,
    onChanged: () -> Unit,
    onDismiss: () -> Unit,
) {
    val context = LocalContext.current
    val coroutines = rememberCoroutineScope()
    val haptics = rememberHaptics()
    val locale = LocalAppLocale.current
    val clipLabel = t("settingsMore.inviteLinkClipLabel")
    val expired = isExpired(invite)
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    fun change(save: suspend () -> Unit) {
        busy = true
        error = null
        coroutines.launch {
            try {
                save()
            } catch (cause: Exception) {
                error = cause.userMessage(locale)
            } finally {
                busy = false
            }
        }
    }

    fun close(saying: String? = null) {
        if (saying != null) scope.showMessage(AppStrings.translate(locale, saying))
        onDismiss()
    }

    val howLong = when {
        expired -> "settingsMore.inviteExpiredOn"
        invite.isLink -> "settingsMore.linkWorksUntil"
        else -> "settingsMore.inviteWorksUntil"
    }
    SettingSheet(
        title = name,
        body = plain(t(howLong, "when" to TimestampFormat.calendarDate(invite.expires_at, locale))),
        onDismiss = onDismiss,
    ) {
        RoleField(
            invite.role,
            enabled = !busy,
            roles = if (invite.isLink) LINK_ROLES else ASSIGNABLE_ROLES,
        ) { role ->
            haptics.tap()
            change {
                scope.repo.changeInviteRole(scope.companyId, invite.id, role)
                onChanged()
            }
        }
        if (!expired) InviteNumbers(scope, invite, onChanged)
        // #521: a note can't be changed once it is sent, so this is where its writer reads it again.
        inviteNoteOrNull(invite.note)?.let { note ->
            Spacer(Modifier.height(20.dp))
            Text(t("settingsMore.inviteNoteLabel"), style = MaterialTheme.typography.labelLarge)
            Text(
                note,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 4.dp),
            )
        }
        Spacer(Modifier.height(20.dp))
        ButtonFlow {
            if (invite.allowed_actions?.contains("resend") == true) {
                Button(
                    onClick = {
                        haptics.tap()
                        change {
                            val link = scope.repo.resendInvite(scope.companyId, invite.id).link
                            onChanged()
                            if (link != null) context.shareText(inviteShareText(locale, companyName, link))
                            close("settingsMore.inviteResent".takeIf { link == null })
                        }
                    },
                    enabled = !busy,
                ) { Text(t(if (invite.isLink) "settingsMore.shareNewLink" else "settingsMore.resendInvite")) }
            }
            if (!expired && !invite.isLink) {
                SecondaryButton(
                    onClick = {
                        haptics.tap()
                        copyToClipboard(context, clipLabel, inviteLink(invite.id))
                        close("settingsMore.inviteLinkCopied")
                    },
                    enabled = !busy,
                ) { Text(t("settingsMore.copyLink")) }
            }
            // #722: no cancelling where the server will not take it.
            if (invite.allowed_actions.allows("revoke")) {
                SecondaryButton(
                    onClick = {
                        haptics.reject()
                        change {
                            scope.repo.revokeInvite(scope.companyId, invite.id)
                            close("settingsMore.inviteRevoked")
                            onChanged()
                        }
                    },
                    enabled = !busy,
                    color = MaterialTheme.colorScheme.error,
                ) { Text(t("settingsMore.revoke")) }
            }
        }
        InlineError(error)
    }
}

/** The one way to add somebody: a link to text them, or an email. */
@Composable
internal fun InviteTeammate(scope: SettingsScope, companyName: String, onChanged: () -> Unit) {
    var isOpen by remember { mutableStateOf(false) }
    Button(onClick = { isOpen = true }) { Text(t("settingsMore.inviteTeammate")) }
    if (isOpen) {
        SettingSheet(title = t("settingsMore.inviteTeammate"), onDismiss = { isOpen = false }) {
            InviteForm(scope, companyName, onDone = {
                isOpen = false
                onChanged()
            })
        }
    }
}

@Composable
internal fun InviteForm(scope: SettingsScope, companyName: String, onDone: () -> Unit) {
    val context = LocalContext.current
    val coroutines = rememberCoroutineScope()
    val haptics = rememberHaptics()
    val locale = LocalAppLocale.current
    val clipLabel = t("settingsMore.inviteLinkClipLabel")
    var role by remember { mutableStateOf(MemberRole.MEMBER) }
    var prefersEmail by remember { mutableStateOf(false) }
    var email by remember { mutableStateOf("") }
    var note by remember { mutableStateOf("") }
    var newcomer by remember { mutableStateOf(emptyList<NumberAccessExplanation>()) }
    var chosenNumbers by remember { mutableStateOf(emptyMap<String, String>()) }
    var sending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val canBeLink = role in LINK_ROLES
    val isEmail = prefersEmail || !canBeLink
    // One number is nothing to choose from. It can still be changed on the invite.
    val hasNumbersToChoose = numberAccessIsChosen(role) && newcomer.size > 1

    LaunchedEffect(role) {
        // Without them the invite still goes, and its numbers can be chosen afterwards.
        newcomer = if (numberAccessIsChosen(role)) {
            runCatching { scope.repo.newcomerNumbers(scope.companyId, role) }.getOrDefault(emptyList())
        } else {
            emptyList()
        }
    }

    fun send() {
        val address = email.trim()
        if (isEmail && (!address.contains('@') || address.length < 3)) {
            error = AppStrings.translate(locale, "settingsMore.enterTeammateEmail")
            return
        }
        sending = true
        error = null
        coroutines.launch {
            try {
                val invite = scope.repo.createInvite(
                    scope.companyId,
                    address.takeIf { isEmail },
                    role,
                    inviteNoteOrNull(note).takeIf { isEmail },
                    numbers = if (hasNumbersToChoose) chosenNumbers else emptyMap(),
                )
                haptics.confirm()
                val link = invite.link
                if (link != null) {
                    context.shareText(inviteShareText(locale, companyName, link))
                } else {
                    val notEmailed = invite.email_sent == false
                    if (notEmailed) copyToClipboard(context, clipLabel, inviteLink(invite.id))
                    val said = if (notEmailed) "settingsMore.inviteEmailFailed" else "settingsMore.inviteSentTo"
                    scope.showMessage(AppStrings.translate(locale, said, mapOf("email" to address)))
                }
                onDone()
            } catch (cause: Exception) {
                error = cause.userMessage(locale)
            } finally {
                sending = false
            }
        }
    }

    RoleField(role, enabled = !sending) { role = it }
    if (canBeLink) {
        Spacer(Modifier.height(16.dp))
        SegmentedControl(
            segments = listOf(
                Segment(false, t("settingsMore.inviteByLink")),
                Segment(true, t("settingsMore.email")),
            ),
            selected = prefersEmail,
            onSelect = { prefersEmail = it },
            fill = true,
        )
    }
    if (isEmail) {
        Spacer(Modifier.height(8.dp))
        OutlinedTextField(
            value = email,
            onValueChange = { email = it },
            modifier = Modifier.fillMaxWidth(),
            singleLine = true,
            enabled = !sending,
            label = { Text(t("settingsMore.email")) },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
        )
    } else {
        ReadOnlyLine(t("settingsMore.linkRules"), Modifier.padding(top = 8.dp))
    }
    if (hasNumbersToChoose) {
        Reveal(t("settingsMore.numbersLink")) {
            Text(t("settingsMore.numbersLink"), style = MaterialTheme.typography.labelLarge)
            NumberLevels(newcomer.withChosen(chosenNumbers), role, enabled = !sending) { numberId, level ->
                chosenNumbers = chosenNumbers + (numberId to level)
            }
        }
    }
    if (isEmail) Reveal(t("settingsMore.inviteAddNote")) { NoteField(note, enabled = !sending) { note = it } }
    Spacer(Modifier.height(20.dp))
    Button(onClick = ::send, modifier = Modifier.fillMaxWidth(), enabled = !sending) {
        Text(t(if (isEmail) "settingsMore.sendInvite" else "settingsMore.shareInviteLink"))
    }
    InlineError(error)
}

@Composable
private fun NoteField(note: String, enabled: Boolean, onChange: (String) -> Unit) {
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { focus.requestFocus() }
    OutlinedTextField(
        value = note,
        // Keeps the first 500 characters of a long paste rather than refusing all of it with nothing said.
        onValueChange = { onChange(it.take(INVITE_NOTE_MAX)) },
        modifier = Modifier.fillMaxWidth().focusRequester(focus),
        minLines = 2,
        enabled = enabled,
        label = { Text(t("settingsMore.inviteNoteLabel")) },
        placeholder = { Text(t("settingsMore.inviteNotePlaceholder")) },
        supportingText = { Text(t("settingsMore.inviteNoteOneShot")) },
    )
}

/** Something most invites leave alone, one press away. It stays open, so nothing chosen is ever hidden. */
@Composable
private fun Reveal(label: String, content: @Composable () -> Unit) {
    var isOpen by remember { mutableStateOf(false) }
    Spacer(Modifier.height(16.dp))
    if (isOpen) content() else FoldButton(label, isOpen = false, onToggle = { isOpen = true }, compact = true)
}

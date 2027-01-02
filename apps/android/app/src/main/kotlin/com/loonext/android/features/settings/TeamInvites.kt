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
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardCapitalization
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
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.rememberSaves
import com.loonext.android.ui.common.shareText
import com.loonext.android.ui.common.userMessage
import java.time.Instant

/** As long as the server lets a name be. */
private const val INVITE_NAME_MAX = 80

private fun isExpired(invite: Invite, now: Instant = Instant.now()): Boolean =
    parseServerTime(invite.expires_at)?.isBefore(now) != false

private fun inviteShareText(locale: String?, company: String, link: String): String =
    AppStrings.translate(locale, "settingsMore.inviteShareText", mapOf("company" to company, "link" to link))

/** Somebody invited who hasn't joined yet. Pressing them opens what can still be changed. */
@Composable
internal fun InviteRow(scope: SettingsScope, companyName: String, invite: Invite, onChanged: () -> Unit) {
    val name = invite.name ?: invite.email
    var isOpen by remember { mutableStateOf(false) }

    ItemRow(
        name,
        detail = plain(roleLabel(invite.role)),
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
    val saves = rememberSaves(scope.graph)
    val haptics = rememberHaptics()
    val locale = LocalAppLocale.current
    val clipLabel = t("settingsMore.inviteLinkClipLabel")
    val expired = isExpired(invite)
    val canResend = invite.allowed_actions?.contains("resend") == true
    val replacesLiveLink = invite.isLink && !expired
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    fun change(save: suspend () -> Unit) {
        busy = true
        error = null
        saves.launch {
            try {
                save()
            } catch (cause: Exception) {
                saves.say(cause.userMessage(locale)) { error = it }
            } finally {
                busy = false
            }
        }
    }

    fun close(saying: String? = null) {
        if (saying != null) scope.showMessage(AppStrings.translate(locale, saying))
        onDismiss()
    }

    fun sendAgain() {
        haptics.tap()
        change {
            val link = scope.repo.resendInvite(scope.companyId, invite.id).link
            onChanged()
            if (link != null) context.shareText(inviteShareText(locale, companyName, link))
            close("settingsMore.inviteResent".takeIf { link == null })
        }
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
        if (canResend && replacesLiveLink) {
            ReadOnlyLine(t("settingsMore.newLinkStops"), Modifier.padding(bottom = 8.dp))
        }
        ButtonFlow {
            if (canResend) {
                val label = t(if (invite.isLink) "settingsMore.shareNewLink" else "settingsMore.resendInvite")
                // Filled, it reads as "save", and pressing it stops a link that is already texted.
                if (replacesLiveLink) {
                    SecondaryButton(onClick = ::sendAgain, enabled = !busy) { Text(label) }
                } else {
                    Button(onClick = ::sendAgain, enabled = !busy) { Text(label) }
                }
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
    // Read before the sheet opens, so its rows are all there from the start.
    var newcomer by remember { mutableStateOf(emptyList<NumberAccessExplanation>()) }
    LaunchedEffect(Unit) { newcomer = scope.newcomerNumbers(MemberRole.MEMBER) ?: newcomer }
    Button(onClick = { isOpen = true }) { Text(t("settingsMore.inviteTeammate")) }
    if (isOpen) {
        var isTyped by remember { mutableStateOf(false) }
        SettingSheet(title = t("settingsMore.inviteTeammate"), onDismiss = { isOpen = false }, closesOnTouch = !isTyped) {
            InviteForm(scope, companyName, newcomer, onTyped = { isTyped = it }, onDone = {
                isOpen = false
                onChanged()
            })
        }
    }
}

/** Null when they couldn't be read: the invite still goes, and its numbers can be chosen afterwards. */
private suspend fun SettingsScope.newcomerNumbers(role: String): List<NumberAccessExplanation>? =
    runCatching { repo.newcomerNumbers(companyId, role) }.getOrNull()

@Composable
internal fun InviteForm(
    scope: SettingsScope,
    companyName: String,
    /** The numbers and what a new member can do on them, as far as they are known when the form opens. */
    newcomerNumbers: List<NumberAccessExplanation>,
    onTyped: (Boolean) -> Unit = {},
    onDone: () -> Unit,
) {
    val context = LocalContext.current
    val saves = rememberSaves(scope.graph)
    val haptics = rememberHaptics()
    val locale = LocalAppLocale.current
    val clipLabel = t("settingsMore.inviteLinkClipLabel")
    var role by remember { mutableStateOf(MemberRole.MEMBER) }
    var prefersEmail by remember { mutableStateOf(false) }
    var name by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var note by remember { mutableStateOf("") }
    var isAddingNote by remember { mutableStateOf(false) }
    var newcomer by remember { mutableStateOf(newcomerNumbers) }
    var chosenNumbers by remember { mutableStateOf(emptyMap<String, String>()) }
    var sending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var isWhoMissing by remember { mutableStateOf(false) }
    val canBeLink = role in LINK_ROLES
    val isEmail = prefersEmail || !canBeLink
    // One number is nothing to choose from. It can still be changed on the invite.
    val hasNumbersToChoose = numberAccessIsChosen(role) && newcomer.size > 1

    LaunchedEffect(name, email, note) { onTyped(listOf(name, email, note).any { it.isNotBlank() }) }
    LaunchedEffect(role) {
        if (numberAccessIsChosen(role)) newcomer = scope.newcomerNumbers(role) ?: newcomer
    }

    fun send() {
        val address = email.trim()
        val called = name.trim()
        isWhoMissing = if (isEmail) !address.contains('@') || address.length < 3 else called.isEmpty()
        if (isWhoMissing) return
        sending = true
        error = null
        saves.launch {
            try {
                val invite = scope.repo.createInvite(
                    scope.companyId,
                    address.takeIf { isEmail },
                    called.takeIf { !isEmail },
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
                saves.say(cause.userMessage(locale)) { error = it }
            } finally {
                sending = false
            }
        }
    }

    // Who first, in whichever way they are reached.
    if (isEmail) {
        OutlinedTextField(
            value = email,
            onValueChange = {
                email = it
                isWhoMissing = false
            },
            modifier = Modifier.fillMaxWidth(),
            singleLine = true,
            enabled = !sending,
            isError = isWhoMissing,
            supportingText = if (isWhoMissing) ({ Text(t("settingsMore.enterTeammateEmail")) }) else null,
            label = { Text(t("settingsMore.email")) },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
        )
    } else {
        OutlinedTextField(
            value = name,
            onValueChange = {
                name = it.take(INVITE_NAME_MAX)
                isWhoMissing = false
            },
            modifier = Modifier.fillMaxWidth(),
            singleLine = true,
            enabled = !sending,
            isError = isWhoMissing,
            supportingText = if (isWhoMissing) ({ Text(t("settingsMore.inviteNameRequired")) }) else null,
            label = { Text(t("settingsMore.inviteName")) },
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words),
        )
    }
    Spacer(Modifier.height(16.dp))
    RoleField(role, enabled = !sending) { role = it }
    if (hasNumbersToChoose) {
        Spacer(Modifier.height(16.dp))
        Text(t("settingsMore.numbersLink"), style = MaterialTheme.typography.labelLarge)
        NumberLevels(newcomer.withChosen(chosenNumbers), role, enabled = !sending) { numberId, level ->
            chosenNumbers = chosenNumbers + (numberId to level)
        }
    }
    if (isEmail) {
        Spacer(Modifier.height(16.dp))
        if (isAddingNote) {
            NoteField(note, enabled = !sending) { note = it }
        } else {
            FoldButton(t("settingsMore.inviteAddNote"), isOpen = false, onToggle = { isAddingNote = true }, compact = true)
        }
    }
    Spacer(Modifier.height(20.dp))
    if (!isEmail) ReadOnlyLine(t("settingsMore.linkRules"), Modifier.padding(bottom = 8.dp))
    Button(onClick = ::send, modifier = Modifier.fillMaxWidth(), enabled = !sending) {
        Text(t(if (isEmail) "settingsMore.sendInvite" else "settingsMore.shareInviteLink"))
    }
    if (canBeLink) {
        Spacer(Modifier.height(8.dp))
        SecondaryButton(
            onClick = {
                error = null
                isWhoMissing = false
                prefersEmail = !prefersEmail
            },
            modifier = Modifier.fillMaxWidth(),
            enabled = !sending,
        ) { Text(t(if (isEmail) "settingsMore.useLinkInstead" else "settingsMore.inviteByEmail")) }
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
        supportingText = { Text(t("settingsMore.inviteNoteOneShot")) },
    )
}

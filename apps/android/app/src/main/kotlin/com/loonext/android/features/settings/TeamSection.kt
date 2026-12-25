package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import com.loonext.android.core.model.allows
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.core.time.parseServerTime
import com.loonext.android.ui.common.SelectField
import com.loonext.android.ui.common.SelectOption
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.CopyablePhoneNumber
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import com.loonext.android.core.roles.SelfDowngrade
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.MoreHoriz
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.runtime.key
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import com.loonext.android.ui.common.ActionGroup
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.RecordAction
import com.loonext.android.ui.common.RecordMenu
import com.loonext.android.ui.common.visible
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.unit.dp
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.Invite
import com.loonext.android.core.model.Member
import com.loonext.android.core.model.MemberRole
import com.loonext.android.core.model.NumberAccessExplanation
import com.loonext.android.core.model.numberAccessIsRestricted
import com.loonext.android.core.model.numberAccessLevelLabel
import com.loonext.android.core.model.numberAccessReason
import com.loonext.android.core.model.sortedForOwner
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.InitialsAvatar
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.spokenAs
import com.loonext.android.ui.common.timedText
import com.loonext.android.ui.common.rememberCacheFirst
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.shareText
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.launch
import java.time.Instant

private const val NUMBERS = "numbers"
private const val REMOVE = "remove"
private const val COPY_LINK = "copy-link"
private const val RESEND = "resend"
private const val CANCEL_INVITE = "cancel-invite"

private val ASSIGNABLE_ROLES =
    listOf(MemberRole.MEMBER, MemberRole.ADMIN, MemberRole.READ_ONLY, MemberRole.BOOKKEEPER)

/** A link is passed around, so it never makes an admin. */
private val LINK_ROLES = ASSIGNABLE_ROLES - MemberRole.ADMIN

/** Everything the team screen shows, loaded together. */
private data class TeamData(
    val members: List<Member>,
    /** null when the caller is a plain member (the invites list is admin+). */
    val invites: List<Invite>?,
    /** #332: who owns it, and any handover in flight. Everyone sees this. */
    val ownership: Ownership,
)

private fun isExpired(invite: Invite, now: Instant = Instant.now()): Boolean =
    parseServerTime(invite.expires_at)?.isBefore(now) != false

/**
 * #315: every role names itself. The `else -> "Member"` this replaced was a
 * catch-all, so a view-only teammate rendered as "Member" — the app telling
 * the owner the opposite of what they had set. An unknown role from a newer
 * server now reads as itself rather than as a role it is not.
 */
private fun roleLabelKey(role: String): String? = when (role) {
    MemberRole.OWNER -> "settingsMore.roleOwner"
    MemberRole.ADMIN -> "settingsMore.roleAdmin"
    MemberRole.MEMBER -> "settingsMore.roleMember"
    MemberRole.READ_ONLY -> "settingsMore.roleReadOnly"
    MemberRole.BOOKKEEPER -> "settingsMore.roleBookkeeper"
    else -> null
}

/**
 * One role, in one language. Written as a function of the locale rather than
 * only as a composable, because the confirmation a role change writes ("Sam is
 * now admin.") is composed inside a coroutine, where there is no composition to
 * read from — and the two must never be able to name the role differently.
 *
 * A role this build has never heard of reads as ITSELF, the server's own word.
 * Never a catch-all "Member": that is the app telling an owner the opposite of
 * what they set.
 */
internal fun roleLabelIn(locale: String?, role: String): String =
    roleLabelKey(role)?.let { AppStrings.translate(locale, it) }
        ?: role.replace('_', ' ').replaceFirstChar { it.uppercase() }

@Composable
private fun roleLabel(role: String): String = roleLabelIn(LocalAppLocale.current, role)

/** What each assignable role is FOR, in the words an owner picking one uses. */
@Composable
private fun roleBlurb(role: String): String = when (role) {
    MemberRole.ADMIN -> t("settingsMore.roleAdminBlurb")
    MemberRole.READ_ONLY -> t("settingsMore.roleReadOnlyBlurb")
    MemberRole.BOOKKEEPER -> t("settingsMore.roleBookkeeperBlurb")
    else -> t("settingsMore.roleMemberBlurb")
}

/**
 * #746: the one role control, in the members list and in the invite form. The
 * closed field shows the role's name; its description is in the open list.
 */
@Composable
private fun RoleField(
    role: String,
    enabled: Boolean,
    label: String,
    onSelect: (String) -> Unit,
    fillWidth: Boolean = false,
    roles: List<String> = ASSIGNABLE_ROLES,
) {
    SelectField(
        options = roles.map { SelectOption(it, roleLabel(it), roleBlurb(it)) },
        selected = role,
        onSelect = onSelect,
        enabled = enabled,
        label = label,
        fillWidth = fillWidth,
    )
}

/**
 * Team (#157): who can see and answer your customers' texts. Members list with
 * inline role change + removal (admin+), the invite form gated by the
 * seat formula, and the pending-invite list with the Copy-link fallback.
 */
@Composable
fun TeamSection(
    scope: SettingsScope,
    company: CompanyView,
    onRefreshCompany: () -> Unit,
    onOpenPlans: () -> Unit,
) {
    val canManage = SettingsRoleGate.canManageTeam(scope.role)
    var refreshKey by remember { mutableIntStateOf(0) }
    // #176 cache-first: members + invites paint instantly from StoreCache
    // after the first in-process fetch; mutation-driven refreshKey bumps
    // revalidate silently.
    val state = rememberCacheFirst(
        cache = scope.graph.storeCache,
        key = CacheKeys.team(scope.companyId),
        refreshKey = refreshKey,
    ) {
        coroutineScope {
            val members = async { scope.repo.members(scope.companyId).data }
            val invites = async { if (canManage) scope.repo.invites(scope.companyId).data else null }
            val ownership = async { scope.repo.ownership(scope.companyId) }
            TeamData(members.await(), invites.await(), ownership.await())
        }
    }

    when (val current = state) {
        is LoadState.Loading -> SettingsSectionSkeleton(cards = 2)
        is LoadState.Failed -> LoadError(
            current.message,
            onRetry = { refreshKey++ },
            modifier = Modifier.padding(vertical = 48.dp),
        )

        is LoadState.Ready -> {
            val data = current.value
            // Shown to everybody, a plain member included: a colleague is often
            // the first to notice a handover that is wrong (#332).
            val ownership = @Composable {
                OwnershipCard(scope, data.ownership, data.members, onChanged = { refreshKey++ })
            }
            val isChangingHands = data.ownership.pending != null
            if (isChangingHands) ownership()
            MembersCard(scope, data.members, onChanged = { refreshKey++ })
            if (canManage && data.invites != null) {
                InvitesCard(
                    scope = scope,
                    company = company,
                    members = data.members,
                    invites = data.invites,
                    onChanged = { refreshKey++ },
                    onOpenPlans = onOpenPlans,
                )
            } else {
                ReadOnlyLine(
                    t("settingsMore.onlyAdminsInvite"),
                    Modifier.padding(horizontal = 32.dp, vertical = 6.dp),
                )
            }
            if (!isChangingHands) ownership()
            if (scope.role == MemberRole.OWNER) {
                RequireTwoFactorCard(scope, company, onChanged = onRefreshCompany)
            }
        }
    }
}

@Composable
private fun MembersCard(scope: SettingsScope, members: List<Member>, onChanged: () -> Unit) {
    val active = members.filter { it.deactivated_at == null }
    val removed = members.filter { it.deactivated_at != null }

    var showsRemoved by remember { mutableStateOf(false) }

    SettingsCard(anchor = "team-members", title = t("settingsMore.members")) {
        active.forEachIndexed { index, member ->
            if (index > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            MemberRow(scope, member, active, onChanged)
        }
        if (removed.isNotEmpty()) {
            Spacer(Modifier.height(8.dp))
            FoldButton(
                label = t("settingsMore.removedHeading"),
                isOpen = showsRemoved,
                onToggle = { showsRemoved = !showsRemoved },
                compact = true,
            )
            if (showsRemoved) removed.forEach { RemovedMemberRow(it) }
        }
    }
}

/** Somebody who left. Nothing can be done to them from here. */
@Composable
private fun RemovedMemberRow(member: Member) {
    val name = member.display_name.ifBlank { t("settingsMore.teammate") }
    val deactivatedAt = member.deactivated_at ?: return
    val removed = timedText { time -> t("settingsMore.removedAgo", "ago" to time(deactivatedAt)) }
    Row(
        Modifier.fillMaxWidth().padding(vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        InitialsAvatar(name, size = 36.dp)
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(name, style = MaterialTheme.typography.bodyLarge)
            Text(
                removed.visible,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.spokenAs(removed),
            )
        }
    }
}

@Composable
private fun MemberRow(scope: SettingsScope, member: Member, active: List<Member>, onChanged: () -> Unit) {
    val isSelf = member.user_id == scope.me.user_id
    // #538: the role this person has asked to give themselves, held until they
    // confirm. Null the rest of the time, which is almost always.
    var givingUp by remember { mutableStateOf<String?>(null) }

    val name = member.display_name.ifBlank { t("settingsMore.teammate") }
    val canChangeRole = SettingsRoleGate.canChangeRoleOf(scope.role, member)
    val canRemove = SettingsRoleGate.canRemove(scope.role, member, scope.me.user_id)
    var busy by remember { mutableStateOf(false) }
    var removing by remember { mutableStateOf(false) }
    // #348: what this person actually reaches, on demand.
    var showingAccess by remember { mutableStateOf(false) }
    if (showingAccess) {
        MemberAccessDialog(scope, member, name) { showingAccess = false }
    }
    val coroutines = rememberCoroutineScope()
    val haptics = rememberHaptics()
    val locale = LocalAppLocale.current
    /**
     * #538: one path for both the menu and the confirmation, so the acknowledged
     * change cannot drift from the ordinary one.
     */
    fun changeRole(role: String, acknowledged: Boolean = false) {
        busy = true
        coroutines.launch {
            try {
                scope.repo.setMemberRole(
                    scope.companyId, member.id, role,
                    confirmLosingAccess = acknowledged,
                )
                haptics.confirm()
                scope.showMessage(
                    AppStrings.translate(
                        locale,
                        "settingsMore.roleChanged",
                        mapOf(
                            "name" to name,
                            "role" to roleLabelIn(locale, role).lowercase(),
                        ),
                    ),
                )
                onChanged()
            } catch (cause: Exception) {
                scope.showMessage(cause.userMessage(locale))
            } finally {
                busy = false
            }
        }
    }

    // #538: before you take powers off yourself.
    //
    // Ethical friction, and only here: this is the one role change the person
    // making it cannot reverse. Not a typed confirmation — nothing is destroyed
    // and an owner restores a role in a tap, so making somebody type their
    // workspace name would be theatre, and theatre is what teaches people to
    // dismiss the dialogs that matter.
    givingUp?.let { role ->
        ConfirmDialog(
            title = t("settingsMore.giveUpAccessTitle"),
            // The sentence comes from the shared rule, so the phone, the laptop
            // and the server agree about what a role costs.
            body = SelfDowngrade.warning(member.role, role) ?: "",
            // Says what happens rather than "OK", so somebody skimming the
            // buttons still reads the decision.
            confirmLabel = t(
                "settingsMore.makeMeRole",
                "role" to roleLabel(role).lowercase(),
            ),
            dismissLabel = t("settingsMore.keepMyAccess"),
            onDismiss = { givingUp = null },
            onConfirm = {
                givingUp = null
                changeRole(role, acknowledged = true)
            },
        )
    }

    // The role goes under the name: side by side on a phone, the name was
    // squeezed to one letter per line.
    Row(
        Modifier.fillMaxWidth().padding(vertical = 10.dp),
        verticalAlignment = Alignment.Top,
    ) {
        InitialsAvatar(name, size = 36.dp)
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(
                if (isSelf) t("settingsMore.nameYou", "name" to name) else name,
                style = MaterialTheme.typography.bodyLarge,
            )
            if (canChangeRole) {
                Spacer(Modifier.height(4.dp))
                RoleField(
                    role = member.role,
                    enabled = !busy,
                    label = t("settingsMore.roleLabel"),
                    onSelect = { role ->
                        // #538: a lesser role for your own row takes away the power
                        // to change it back, so only that change asks first.
                        if (isSelf && SelfDowngrade.isDowngrade(member.role, role)) {
                            givingUp = role
                        } else {
                            changeRole(role)
                        }
                    },
                )
            } else {
                Text(
                    roleLabel(member.role),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        // The server tells only owners and admins who reaches which number.
        if (SettingsRoleGate.canManageTeam(scope.role)) {
            RowMenu(
                name = name,
                enabled = !busy,
                actions = listOf(
                    RecordAction(NUMBERS, "settingsMore.numbersLink", ActionGroup.PRIMARY),
                    RecordAction(
                        REMOVE, "settingsMore.removeFromTeam", ActionGroup.DANGER,
                        allowed = canRemove, destructive = true,
                    ),
                ),
                onSelect = { if (it == REMOVE) removing = true else showingAccess = true },
            )
        }
    }

    if (removing) {
        RemoveMemberDialog(
            scope = scope,
            member = member,
            name = name,
            teammates = active - member,
            onDismiss = { removing = false },
            onRemoved = {
                removing = false
                scope.showMessage(AppStrings.translate(locale, "settingsMore.memberRemoved", mapOf("name" to name)))
                onChanged()
            },
        )
    }
}

@Composable
internal fun InvitesCard(
    scope: SettingsScope,
    company: CompanyView,
    members: List<Member>,
    invites: List<Invite>,
    onChanged: () -> Unit,
    onOpenPlans: () -> Unit,
) {
    val context = LocalContext.current
    val coroutines = rememberCoroutineScope()
    val haptics = rememberHaptics()
    val locale = LocalAppLocale.current
    val inviteClipLabel = t("settingsMore.inviteLinkClipLabel")
    val seat = seatUsage(
        activeMembers = countActiveMembers(members),
        pendingInvites = pendingInviteCount(invites),
        plan = company.plan,
        // #392: the server's number wins. A client copy higher than the API's
        // tells an owner they have room and then the invite is refused.
        servedLimit = company.seat_limit,
    )
    var email by remember { mutableStateOf("") }
    var isAddingNote by remember { mutableStateOf(false) }
    var note by remember { mutableStateOf("") }
    var role by remember { mutableStateOf(MemberRole.MEMBER) }
    var sending by remember { mutableStateOf(false) }
    var formError by remember { mutableStateOf<String?>(null) }

    val pending = invites.filter { it.accepted_at == null && it.revoked_at == null }

    fun send() {
        val trimmed = email.trim()
        val problem = when {
            trimmed.isEmpty() -> "settingsMore.adminNeedsEmail".takeIf { role == MemberRole.ADMIN }
            !trimmed.contains('@') || trimmed.length < 3 -> "settingsMore.enterTeammateEmail"
            else -> null
        }
        if (problem != null) {
            formError = AppStrings.translate(locale, problem)
            return
        }
        sending = true
        formError = null
        coroutines.launch {
            try {
                val invite = scope.repo.createInvite(
                    scope.companyId, trimmed.ifEmpty { null }, role, inviteNoteOrNull(note),
                )
                // The note goes with the email: the next invite is for somebody
                // else, who should not get these words by accident.
                email = ""
                note = ""
                isAddingNote = false
                haptics.confirm()
                val link = invite.link
                if (link != null) {
                    context.shareText(inviteShareText(locale, company.name, link))
                    onChanged()
                    return@launch
                }
                val notEmailed = invite.email_sent == false
                if (notEmailed) copyToClipboard(context, inviteClipLabel, inviteLink(invite.id))
                scope.showMessage(
                    AppStrings.translate(
                        locale,
                        if (notEmailed) "settingsMore.inviteEmailFailed" else "settingsMore.inviteSentTo",
                        mapOf("email" to trimmed),
                    ),
                )
                onChanged()
            } catch (cause: Exception) {
                formError = cause.userMessage(locale)
            } finally {
                sending = false
            }
        }
    }

    SettingsCard(title = t("settingsMore.inviteTeammate"), anchor = "team-invites") {
        if (seat.full) {
            Text(
                t(
                    if (seat.canUpgrade) "settingsMore.seatsFull" else "settingsMore.seatsFullTopPlan",
                    "limit" to seat.limit.toString(),
                ),
                style = MaterialTheme.typography.bodyMedium,
            )
            if (seat.canUpgrade) {
                Spacer(Modifier.height(8.dp))
                SecondaryButton(onClick = onOpenPlans) { Text(t("settingsMore.seePlans")) }
            }
        } else {
            OutlinedTextField(
                value = email,
                onValueChange = { email = it },
                modifier = Modifier.fillMaxWidth(),
                singleLine = true,
                enabled = !sending,
                label = { Text(t("settingsMore.email")) },
                supportingText = { Text(t("settingsMore.emailOrLink")) },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
            )
            Spacer(Modifier.height(12.dp))
            Text(t("settingsMore.roleLabel"), style = MaterialTheme.typography.labelLarge)
            Spacer(Modifier.height(4.dp))
            RoleField(
                role = role,
                enabled = !sending,
                label = t("settingsMore.roleLabel"),
                fillWidth = true,
                onSelect = { role = it },
            )
            if (isAddingNote) {
                val noteFocus = remember { FocusRequester() }
                LaunchedEffect(Unit) { noteFocus.requestFocus() }
                Spacer(Modifier.height(8.dp))
                OutlinedTextField(
                    value = note,
                    // Keeps the first 500 characters of a long paste rather than
                    // refusing all of it with nothing said.
                    onValueChange = { note = it.take(INVITE_NOTE_MAX) },
                    modifier = Modifier.fillMaxWidth().focusRequester(noteFocus),
                    minLines = 2,
                    enabled = !sending,
                    label = { Text(t("settingsMore.inviteNoteLabel")) },
                    placeholder = { Text(t("settingsMore.inviteNotePlaceholder")) },
                    supportingText = { Text(t("settingsMore.inviteNoteOneShot")) },
                )
            }
            Spacer(Modifier.height(12.dp))
            FlowRow(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End),
            ) {
                if (!isAddingNote) {
                    SecondaryButton(onClick = { isAddingNote = true }, enabled = !sending) {
                        Text(t("settingsMore.inviteAddNote"))
                    }
                }
                Button(onClick = ::send, enabled = !sending) {
                    val label = when {
                        sending -> "settingsMore.inviting"
                        email.isBlank() -> "settingsMore.shareInviteLink"
                        else -> "settingsMore.invite"
                    }
                    Text(t(label))
                }
            }
            InlineError(formError)
        }

        if (pending.isNotEmpty()) {
            Spacer(Modifier.height(16.dp))
            Text(
                t("settingsMore.pendingInvites"),
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            pending.forEachIndexed { index, invite ->
                if (index > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                key(invite.id) { InviteRow(scope, company.name, invite, onChanged) }
            }
        }
    }
}

@Composable
private fun InviteRow(scope: SettingsScope, companyName: String, invite: Invite, onChanged: () -> Unit) {
    val context = LocalContext.current
    val coroutines = rememberCoroutineScope()
    val haptics = rememberHaptics()
    val locale = LocalAppLocale.current
    val clipLabel = t("settingsMore.inviteLinkClipLabel")
    val expired = isExpired(invite)
    val canResend = invite.allowed_actions?.contains("resend") == true
    var busy by remember { mutableStateOf(false) }

    val name = if (invite.isLink) t("settingsMore.inviteLinkClipLabel") else invite.email
    val resendKey = if (invite.isLink) "settingsMore.newInviteLink" else "settingsMore.resendInvite"

    /** [save] answers with what to say, or null when the screen already shows it. */
    fun change(save: suspend () -> String?) {
        busy = true
        coroutines.launch {
            try {
                save()?.let { scope.showMessage(AppStrings.translate(locale, it)) }
                onChanged()
            } catch (cause: Exception) {
                scope.showMessage(cause.userMessage(locale))
            } finally {
                busy = false
            }
        }
    }

    fun resend() {
        haptics.tap()
        change {
            val link = scope.repo.resendInvite(scope.companyId, invite.id).link
            if (link == null) return@change "settingsMore.inviteResent"
            context.shareText(inviteShareText(locale, companyName, link))
            null
        }
    }

    Row(Modifier.fillMaxWidth().padding(vertical = 8.dp), verticalAlignment = Alignment.Top) {
        Column(Modifier.weight(1f)) {
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                itemVerticalAlignment = Alignment.CenterVertically,
            ) {
                Text(name, style = MaterialTheme.typography.bodyMedium)
                if (expired) StatusPill(t("settingsMore.inviteExpired"), PillTone.Neutral)
            }
            Spacer(Modifier.height(4.dp))
            RoleField(
                role = invite.role,
                enabled = !busy,
                label = t("settingsMore.roleLabel"),
                roles = if (invite.isLink) LINK_ROLES else ASSIGNABLE_ROLES,
                onSelect = { role ->
                    if (role != invite.role) {
                        haptics.tap()
                        change {
                            scope.repo.changeInviteRole(scope.companyId, invite.id, role)
                            null
                        }
                    }
                },
            )
            // #521: a note cannot be changed once it is sent, so this is the only
            // place the person who wrote it can read it again.
            inviteNoteOrNull(invite.note)?.let { note ->
                Text(
                    note,
                    style = MaterialTheme.typography.bodyMedium,
                    maxLines = 3,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(top = 4.dp),
                )
            }
        }
        if (expired && canResend) {
            Spacer(Modifier.width(8.dp))
            SecondaryButton(onClick = ::resend, enabled = !busy, compact = true) {
                Text(t(resendKey))
            }
        }
        RowMenu(
            name = name,
            enabled = !busy,
            actions = listOf(
                RecordAction(COPY_LINK, "settingsMore.copyLink", ActionGroup.PRIMARY, allowed = !expired && !invite.isLink),
                RecordAction(
                    RESEND, resendKey, ActionGroup.PRIMARY,
                    allowed = canResend && !expired,
                ),
                // #722: no cancelling where the server will not take it.
                RecordAction(
                    CANCEL_INVITE, "settingsMore.revoke", ActionGroup.DANGER,
                    allowed = invite.allowed_actions.allows("revoke"), destructive = true,
                ),
            ),
            onSelect = { action ->
                when (action) {
                    COPY_LINK -> {
                        haptics.tap()
                        copyToClipboard(context, clipLabel, inviteLink(invite.id))
                        scope.showMessage(AppStrings.translate(locale, "settingsMore.inviteLinkCopied"))
                    }

                    RESEND -> resend()
                    CANCEL_INVITE -> {
                        haptics.reject()
                        change {
                            scope.repo.revokeInvite(scope.companyId, invite.id)
                            "settingsMore.inviteRevoked"
                        }
                    }
                }
            },
        )
    }
}

private fun inviteShareText(locale: String?, company: String, link: String): String =
    AppStrings.translate(locale, "settingsMore.inviteShareText", mapOf("company" to company, "link" to link))

/** The "⋯" at the end of a person's or an invite's row. */
@Composable
private fun RowMenu(
    name: String,
    enabled: Boolean,
    actions: List<RecordAction>,
    onSelect: (String) -> Unit,
) {
    var isOpen by remember { mutableStateOf(false) }
    if (actions.visible().isEmpty()) return
    Box {
        IconButton(onClick = { isOpen = true }, enabled = enabled) {
            Icon(
                Icons.Outlined.MoreHoriz,
                contentDescription = t("recordMenu.moreActionsFor", "name" to name),
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(IconSize.Default),
            )
        }
        RecordMenu(
            expanded = isOpen,
            onDismiss = { isOpen = false },
            actions = actions,
            onSelect = { action, _ -> onSelect(action) },
        )
    }
}


/**
 * #348 — what this person reaches on every number, and why.
 *
 * A DIALOG, not a section on the team list. Most workspaces have one to three
 * numbers and several people; inlining this would put a paragraph under every
 * row to answer a question an owner asks about one person, occasionally.
 *
 * RESTRICTED ROWS FIRST. Somebody opening this is checking a suspicion, not
 * reading a report, and a list that opens with unrestricted rows buries the one
 * that answers them.
 *
 * The reason line is the feature rather than decoration: PORTAL-UX section 3.1
 * asks a card to name the signal that placed it, and here the signal is the
 * whole screen. It also has to tell apart two states that read alike and are
 * not — nobody has restricted this number, versus somebody did and left this
 * person out.
 */
@Composable
private fun MemberAccessDialog(
    scope: SettingsScope,
    member: Member,
    name: String,
    onDismiss: () -> Unit,
) {
    var rows by remember { mutableStateOf<List<NumberAccessExplanation>?>(null) }
    var failed by remember { mutableStateOf(false) }
    // #228: the level pill and the reason clause are built by plain functions in
    // core/model, which default to English when nobody names a language. This
    // dialog is composition, so the reader's own is to hand.
    val locale = LocalAppLocale.current

    LaunchedEffect(member.user_id) {
        runCatching { scope.repo.memberNumberAccess(scope.companyId, member.user_id) }
            .onSuccess { rows = it.numbers.sortedForOwner() }
            .onFailure { failed = true }
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        confirmButton = { SecondaryButton(onClick = onDismiss) { Text(t("settingsMore.done")) } },
        title = { Text(t("settingsMore.memberNumbersTitle", "name" to name)) },
        text = {
            Column {
                Text(
                    t("settingsMore.memberNumbersDesc"),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Spacer(Modifier.height(10.dp))
                val current = rows
                when {
                    failed -> Text(
                        t("settingsMore.memberAccessFailed"),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )

                    current == null -> Text(
                        t("settingsMore.checking"),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )

                    current.isEmpty() -> Text(
                        t("settingsMore.noNumbersInWorkspace"),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )

                    else -> current.forEachIndexed { index, row ->
                        if (index > 0) RowDivider()
                        Row(
                            Modifier.fillMaxWidth().padding(vertical = 9.dp),
                            verticalAlignment = Alignment.Top,
                        ) {
                            Column(Modifier.weight(1f)) {
                                CopyablePhoneNumber(
                                    number = row.number_e164,
                                    label = row.number_e164 ?: t("settingsMore.aNumber"),
                                    style = MaterialTheme.typography.bodyMedium,
                                )
                                Text(
                                    numberAccessReason(
                                        row.decided_by,
                                        row.principal,
                                        locale = locale,
                                    ),
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                            Spacer(Modifier.width(10.dp))
                            // Muted rather than red for a restriction: this is a
                            // settings readout, not an alarm, and most
                            // restrictions are somebody's deliberate choice.
                            StatusPill(
                                numberAccessLevelLabel(row.level, locale),
                                if (numberAccessIsRestricted(row.level)) {
                                    PillTone.Neutral
                                } else {
                                    PillTone.Positive
                                },
                            )
                        }
                    }
                }
            }
        },
    )
}

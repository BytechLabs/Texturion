package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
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
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Invite
import com.loonext.android.core.model.Member
import com.loonext.android.core.model.MemberRole
import com.loonext.android.core.model.NumberAccessExplanation
import com.loonext.android.core.model.numberAccessChoices
import com.loonext.android.core.model.numberAccessLevelLabel
import com.loonext.android.core.model.numberAccessReason
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadErrorVariant
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.SelectField
import com.loonext.android.ui.common.SelectOption
import com.loonext.android.ui.common.formatPhone
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** D237: every number, and what one person can do on it. */
@Composable
internal fun NumberLevels(
    numbers: List<NumberAccessExplanation>,
    role: String,
    enabled: Boolean = true,
    onChange: (numberId: String, level: String) -> Unit,
) {
    val locale = LocalAppLocale.current
    val choices = numberAccessChoices(role)
    Column {
        // Never by level, or a row would move away as it is changed.
        numbers.sortedBy { it.number_e164.orEmpty() }.forEachIndexed { index, number ->
            if (index > 0) RowDivider()
            val digits = number.number_e164?.let { formatPhone(it) } ?: t("settingsMore.aNumber")
            FlowRow(
                Modifier.fillMaxWidth().padding(vertical = 8.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalArrangement = Arrangement.spacedBy(4.dp),
                itemVerticalAlignment = Alignment.CenterVertically,
            ) {
                Column(Modifier.padding(end = 12.dp)) {
                    Text(
                        number.label ?: digits,
                        style = MaterialTheme.typography.bodyLarge,
                        color = MaterialTheme.colorScheme.onSurface,
                    )
                    if (number.label != null) {
                        Text(
                            digits,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
                SelectField(
                    options = choices.map { SelectOption(it, numberAccessLevelLabel(it, locale, role)) },
                    // Somebody who can't write notes sees "Can read" either way.
                    selected = number.level.takeIf { it in choices } ?: NumberAccessLevel.TEXT,
                    onSelect = { onChange(number.phone_number_id, it) },
                    enabled = enabled,
                    label = number.label?.let { "$it, $digits" } ?: digits,
                )
            }
        }
    }
}

/** D237: which numbers somebody on the team can use. A change is saved as it is made. */
@Composable
internal fun MemberNumbersDialog(scope: SettingsScope, member: Member, name: String, onDismiss: () -> Unit) {
    if (member.role == MemberRole.OWNER || member.role == MemberRole.ADMIN) {
        NumbersDialog(name, numberAccessReason("role-override", member.role, locale = LocalAppLocale.current), onDismiss) {}
        return
    }
    SavedNumbersDialog(
        name = name,
        role = member.role,
        load = { scope.repo.memberNumberAccess(scope.companyId, member.user_id).numbers },
        save = { numberId, level -> scope.repo.setMemberNumber(scope.companyId, member.user_id, numberId, level) },
        onDismiss = onDismiss,
    )
}

/** The same for somebody who has not joined yet. */
@Composable
internal fun InviteNumbersDialog(scope: SettingsScope, invite: Invite, name: String, onChanged: () -> Unit, onDismiss: () -> Unit) {
    var chosen by remember(invite.id) { mutableStateOf(invite.numbers) }
    SavedNumbersDialog(
        name = name,
        role = invite.role,
        load = { scope.repo.newcomerNumbers(scope.companyId, invite.role).withChosen(chosen) },
        save = { numberId, level ->
            chosen = scope.repo.changeInviteNumbers(scope.companyId, invite.id, chosen + (numberId to level)).numbers
            onChanged()
        },
        onDismiss = onDismiss,
    )
}

internal fun List<NumberAccessExplanation>.withChosen(chosen: Map<String, String>): List<NumberAccessExplanation> =
    map { it.copy(level = chosen[it.phone_number_id] ?: it.level) }

@Composable
private fun SavedNumbersDialog(
    name: String,
    role: String,
    load: suspend () -> List<NumberAccessExplanation>,
    save: suspend (numberId: String, level: String) -> Unit,
    onDismiss: () -> Unit,
) {
    var state by remember { mutableStateOf<LoadState<List<NumberAccessExplanation>>>(LoadState.Loading) }
    var tries by remember { mutableIntStateOf(0) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val locale = LocalAppLocale.current
    val haptics = rememberHaptics()
    val coroutines = rememberCoroutineScope()

    LaunchedEffect(tries) {
        state = LoadState.Loading
        state = try {
            LoadState.Ready(load())
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (cause: Exception) {
            LoadState.Failed(cause.userMessage(locale))
        }
    }

    fun change(numbers: List<NumberAccessExplanation>, numberId: String, level: String) {
        haptics.tap()
        error = null
        saving = true
        state = LoadState.Ready(numbers.withChosen(mapOf(numberId to level)))
        coroutines.launch {
            try {
                save(numberId, level)
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (cause: Exception) {
                state = LoadState.Ready(numbers)
                error = cause.userMessage(locale)
            } finally {
                saving = false
            }
        }
    }

    // Closed halfway, a change could be lost with nobody told.
    NumbersDialog(name, t("settingsMore.memberNumbersDesc"), onDismiss = { if (!saving) onDismiss() }) {
        when (val current = state) {
            is LoadState.Loading -> LoadingIndicator()
            is LoadState.Failed -> LoadError(current.message, onRetry = { tries++ }, variant = LoadErrorVariant.Inline)
            is LoadState.Ready ->
                if (current.value.isEmpty()) {
                    Text(t("settingsMore.noNumbersInWorkspace"), style = MaterialTheme.typography.bodyMedium)
                } else {
                    NumberLevels(current.value, role, enabled = !saving) { numberId, level -> change(current.value, numberId, level) }
                }
        }
        InlineError(error)
    }
}

@Composable
private fun NumbersDialog(name: String, hint: String, onDismiss: () -> Unit, content: @Composable () -> Unit) {
    AlertDialog(
        onDismissRequest = onDismiss,
        confirmButton = { SecondaryButton(onClick = onDismiss) { Text(t("settingsMore.done")) } },
        title = { Text(t("settingsMore.memberNumbersTitle", "name" to name)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                Text(
                    hint,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(bottom = 8.dp),
                )
                content()
            }
        },
    )
}

package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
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
import com.loonext.android.core.model.NumberAccessExplanation
import com.loonext.android.core.model.numberAccessChoices
import com.loonext.android.core.model.numberAccessIsChosen
import com.loonext.android.core.model.numberAccessLevelLabel
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadErrorVariant
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.SelectField
import com.loonext.android.ui.common.SelectOption
import com.loonext.android.ui.common.SkeletonList
import com.loonext.android.ui.common.formatPhone
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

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

/**
 * D237: the numbers somebody on the team can use. A change is saved as it is made.
 * Draws nothing for a role that reaches every number, or none.
 */
@Composable
internal fun MemberNumbers(scope: SettingsScope, member: Member) {
    if (!numberAccessIsChosen(member.role)) return
    Spacer(Modifier.height(20.dp))
    SavedNumbers(
        role = member.role,
        load = { scope.repo.memberNumberAccess(scope.companyId, member.user_id).numbers },
        save = { numberId, level -> scope.repo.setMemberNumber(scope.companyId, member.user_id, numberId, level) },
        onLateFailure = scope.showMessage,
    )
}

/** The same for somebody who has not joined yet. */
@Composable
internal fun InviteNumbers(scope: SettingsScope, invite: Invite, onChanged: () -> Unit) {
    if (!numberAccessIsChosen(invite.role)) return
    Spacer(Modifier.height(20.dp))
    var chosen by remember(invite.id) { mutableStateOf(invite.numbers) }
    SavedNumbers(
        role = invite.role,
        load = { scope.repo.newcomerNumbers(scope.companyId, invite.role).withChosen(chosen) },
        save = { numberId, level ->
            chosen = scope.repo.changeInviteNumbers(scope.companyId, invite.id, chosen + (numberId to level)).numbers
            onChanged()
        },
        onLateFailure = scope.showMessage,
    )
}

internal fun List<NumberAccessExplanation>.withChosen(chosen: Map<String, String>): List<NumberAccessExplanation> =
    map { it.copy(level = chosen[it.phone_number_id] ?: it.level) }

@Composable
private fun SavedNumbers(
    role: String,
    load: suspend () -> List<NumberAccessExplanation>,
    save: suspend (numberId: String, level: String) -> Unit,
    /** Told when the sheet was closed before a change came back refused. */
    onLateFailure: (String) -> Unit,
) {
    var state by remember { mutableStateOf<LoadState<List<NumberAccessExplanation>>>(LoadState.Loading) }
    var tries by remember { mutableIntStateOf(0) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val locale = LocalAppLocale.current
    val haptics = rememberHaptics()
    val coroutines = rememberCoroutineScope()

    LaunchedEffect(role, tries) {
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
            val sheet = coroutineContext.job
            // Closing the sheet halfway neither loses the change nor hides that it failed.
            withContext(NonCancellable) {
                try {
                    save(numberId, level)
                } catch (cause: Exception) {
                    state = LoadState.Ready(numbers)
                    error = cause.userMessage(locale)
                    if (!sheet.isActive) onLateFailure(cause.userMessage(locale))
                } finally {
                    saving = false
                }
            }
        }
    }

    Text(t("settingsMore.numbersLink"), style = MaterialTheme.typography.labelLarge)
    when (val current = state) {
        is LoadState.Loading -> SkeletonList(
            rows = 2,
            avatar = false,
            rowPadding = PaddingValues(vertical = 14.dp),
        )
        is LoadState.Failed -> LoadError(current.message, onRetry = { tries++ }, variant = LoadErrorVariant.Inline)
        is LoadState.Ready -> if (current.value.isEmpty()) {
            ReadOnlyLine(t("settingsMore.noNumbersInWorkspace"), Modifier.padding(top = 4.dp))
        } else {
            NumberLevels(current.value, role, enabled = !saving) { numberId, level ->
                change(current.value, numberId, level)
            }
        }
    }
    InlineError(error)
}

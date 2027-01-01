package com.loonext.android.ui.common

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp

/** One option in [ChoiceCards]. [description] says what choosing it means. */
data class Choice<T>(
    val value: T,
    val label: String,
    val description: String? = null,
    /** At the end of the row, such as a price. */
    val trailing: String? = null,
    /** Set when [label] is a phone number, so holding the row copies it. */
    val phoneNumber: String? = null,
)

/**
 * #746: the one described choice, for a few options that each have a consequence
 * worth reading before choosing: who rings, what happens after hours, who may use
 * a number. A radio row for each option with its description under the label, in
 * one selectable group so a screen reader says "2 of 3". Three or four words with
 * no consequence are a [SegmentedControl]; a longer list is a [SelectField].
 *
 * Tapping the chosen option again does nothing. The web twin is
 * `apps/web/src/components/ui/choice-cards.tsx`; `ChoiceCardsGuardTest` fails on
 * a hand-built radio row elsewhere.
 */
@Composable
fun <T> ChoiceCards(
    choices: List<Choice<T>>,
    selected: T?,
    onSelect: (T) -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    Column(modifier.selectableGroup()) {
        choices.forEach { choice ->
            val chosen = choice.value == selected
            val choose = { if (enabled && !chosen) onSelect(choice.value) }
            Row(
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp)
                    .then(
                        if (choice.phoneNumber == null) {
                            Modifier.selectable(chosen, enabled = enabled, role = Role.RadioButton, onClick = choose)
                        } else {
                            Modifier
                                .semantics {
                                    role = Role.RadioButton
                                    this.selected = chosen
                                }
                                .copyPhoneNumberOnHold(choice.phoneNumber, choose)
                        },
                    )
                    .padding(vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                RadioButton(selected = chosen, onClick = null, enabled = enabled)
                Spacer(Modifier.width(10.dp))
                Column(Modifier.weight(1f)) {
                    // A dialog's own words are grey, which reads as switched off.
                    Text(choice.label, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurface)
                    if (choice.description != null) {
                        Text(
                            choice.description,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
                if (choice.trailing != null) {
                    Text(
                        choice.trailing,
                        style = MaterialTheme.typography.bodyLarge,
                        color = MaterialTheme.colorScheme.onSurface,
                        modifier = Modifier.padding(start = 12.dp),
                    )
                }
            }
        }
    }
}

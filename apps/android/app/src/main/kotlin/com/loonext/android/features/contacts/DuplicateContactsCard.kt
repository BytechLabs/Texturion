package com.loonext.android.features.contacts

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Contact
import com.loonext.android.core.model.ContactMergeResult
import com.loonext.android.core.model.DuplicatePair
import com.loonext.android.features.settings.plain
import com.loonext.android.ui.common.Choice
import com.loonext.android.ui.common.ChoiceCards
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.ItemRow
import com.loonext.android.ui.common.PaperCard
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.formatPhone
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.timedText
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/**
 * #246 - two contacts that look like one person: one row over the list, only while there is
 * something to act on. Somebody who doesn't know there are any would never look for them.
 */
@Composable
internal fun DuplicateContacts(
    pairs: List<DuplicatePair>,
    onOpen: (DuplicatePair) -> Unit,
    modifier: Modifier = Modifier,
) {
    var showAll by rememberSaveable { mutableStateOf(false) }
    Column(modifier.fillMaxWidth().padding(bottom = 12.dp)) {
        PaperCard(Modifier.fillMaxWidth()) {
            (if (showAll) pairs else pairs.take(1)).forEachIndexed { index, pair ->
                if (index > 0) RowDivider(Modifier.padding(horizontal = 15.dp))
                ItemRow(
                    title = sharedName(pair)
                        ?.let { t("contactsTasks.isHereTwice", "name" to it) }
                        ?: t("contactsTasks.twoLookLikeOne"),
                    modifier = Modifier.padding(horizontal = 15.dp),
                    detail = plain(
                        t(
                            "contactsTasks.twoNumbers",
                            "first" to formatPhone(pair.phone_a),
                            "second" to formatPhone(pair.phone_b),
                        ),
                    ),
                    onOpen = { onOpen(pair) },
                )
            }
        }
        if (!showAll && pairs.size > 1) {
            SecondaryButton(onClick = { showAll = true }, compact = true) {
                Text(t("contactsTasks.showMorePairs", "count" to "${pairs.size - 1}"))
            }
        }
    }
}

/** The name both have, as the first one writes it, or null when they differ or one has none. */
internal fun sharedName(pair: DuplicatePair): String? {
    val name = pair.name_a?.trim().orEmpty()
    return name.takeIf { it.isNotEmpty() && it.equals(pair.name_b?.trim(), ignoreCase = true) }
}

/** A contact as somebody recognises it: the name if there is one, else the number. */
internal fun describeContact(name: String?, phone: String): String {
    val trimmed = name?.trim()
    return if (trimmed.isNullOrEmpty()) formatPhone(phone)
    else "$trimmed (${formatPhone(phone)})"
}

/** Which of the two stays. Everything of the other moves to it. */
@Composable
internal fun MergeContactsDialog(
    repo: ContactMutations,
    companyId: String,
    pair: DuplicatePair,
    /** One of the two as the list has it, which knows when they were last active. */
    find: suspend (id: String, phone: String) -> Contact?,
    onDismiss: () -> Unit,
    onMerged: (ContactMergeResult, String) -> Unit,
) {
    var keptId by remember(pair) { mutableStateOf(pair.contact_a) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val coroutines = rememberCoroutineScope()
    val haptics = rememberHaptics()
    val locale = LocalAppLocale.current
    var found by remember(pair) { mutableStateOf(emptyMap<String, Contact?>()) }
    LaunchedEffect(pair) {
        for ((id, phone) in listOf(pair.contact_a to pair.phone_a, pair.contact_b to pair.phone_b)) {
            try {
                found = found + (id to find(id, phone))
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (_: Exception) {
                // Choosing works without it.
            }
        }
    }

    @Composable
    fun choice(id: String, name: String?, phone: String): Choice<String> {
        val number = formatPhone(phone)
        val title = name?.trim()?.ifEmpty { null }
        val contact = found[id]
        val lastActive = when {
            contact == null -> "\u00A0" // Holds the line while it loads.
            contact.last_activity_at == null -> t("contactsTasks.noTextingActivity")
            else -> timedText { time ->
                t("contactsTasks.lastActiveWhen", "when" to time(contact.last_activity_at))
            }.visible
        }
        return Choice(
            value = id,
            label = title ?: number,
            description = listOfNotNull(number.takeIf { title != null }, lastActive).joinToString("\n"),
            phoneNumber = phone.takeIf { title == null },
        )
    }

    AlertDialog(
        onDismissRequest = { if (!saving) onDismiss() },
        title = { Text(t("contactsTasks.mergeKeepWhich")) },
        text = {
            Column {
                // A dialog greys its text, and these two are the question.
                CompositionLocalProvider(LocalContentColor provides MaterialTheme.colorScheme.onSurface) {
                    ChoiceCards(
                        choices = listOf(
                            choice(pair.contact_a, pair.name_a, pair.phone_a),
                            choice(pair.contact_b, pair.name_b, pair.phone_b),
                        ),
                        selected = keptId,
                        onSelect = { keptId = it },
                        enabled = !saving,
                    )
                }
                Text(
                    t("contactsTasks.mergeEverythingMoves"),
                    style = MaterialTheme.typography.bodyMedium,
                    modifier = Modifier.padding(top = 10.dp),
                )
                InlineError(error, Modifier.padding(top = 6.dp))
            }
        },
        confirmButton = {
            Button(
                enabled = !saving,
                onClick = {
                    haptics.confirm()
                    error = null
                    saving = true
                    val foldedId = if (keptId == pair.contact_a) pair.contact_b else pair.contact_a
                    coroutines.launch {
                        try {
                            onMerged(repo.merge(companyId, foldedId, keptId), foldedId)
                        } catch (cause: Exception) {
                            error = cause.userMessage(locale)
                        } finally {
                            saving = false
                        }
                    }
                },
            ) {
                Text(t(if (saving) "contactsTasks.merging" else "contactsTasks.merge"))
            }
        },
        dismissButton = {
            SecondaryButton(enabled = !saving, onClick = onDismiss) { Text(t("common.cancel")) }
        },
    )
}

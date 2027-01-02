package com.loonext.android.features.thread

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Group
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.model.AlsoTo
import com.loonext.android.core.model.Message
import com.loonext.android.core.model.MessageDirection
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.formatPhone

/**
 * The texts that say who else got them (D339): the last of a run that went to
 * the same people, so it is said once, nearest to where the answer is typed.
 * [messages] are newest first.
 */
internal fun lastToSameOthers(messages: List<Message>): Set<String> {
    val last = mutableSetOf<String>()
    var after = emptySet<String>()
    for (message in messages) {
        if (message.direction != MessageDirection.INBOUND) continue
        val others = message.also_to.orEmpty().map { it.phone_e164 }.toSet()
        if (others.isNotEmpty() && others != after) last += message.id
        after = others
    }
    return last
}

/** A number never breaks across two lines. */
private fun nameOf(person: AlsoTo): String = person.name ?: formatPhone(person.phone_e164).replace(' ', '\u00A0')

/** More than this many are folded behind "6 others". */
private const val NAMED = 2

/** Each of them by name, or the first and how many more. */
private fun namesOf(others: List<AlsoTo>, all: Boolean, locale: String): List<String> =
    if (all || others.size <= NAMED) {
        others.map(::nameOf)
    } else {
        listOf(nameOf(others.first()), AppStrings.translate(locale, "thread.othersFolded", mapOf("count" to (others.size - 1).toString())))
    }

/** "Also sent to Dana Sample and (415) 555-0103". */
internal fun alsoSentTo(others: List<AlsoTo>, locale: String, all: Boolean = false): String =
    AppStrings.translate(locale, "thread.alsoSentTo", mapOf("names" to joinNames(namesOf(others, all, locale), locale).orEmpty()))

/** Who else the customer sent it to. Without it a text to two people reads like one to us. */
@Composable
internal fun OthersLine(
    others: List<AlsoTo>,
    /** Null for somebody who can't reply. */
    replyGoesTo: String?,
    onOpenContact: ((contactId: String) -> Unit)?,
    onSelectPhone: ((String) -> Unit)?,
) {
    val locale = LocalAppLocale.current
    var all by remember(others) { mutableStateOf(false) }

    fun press(person: AlsoTo): (() -> Unit)? = when {
        person.contact_id != null -> onOpenContact?.let { open -> { open(person.contact_id) } }
        messagePhones(person.phone_e164).isEmpty() -> null
        else -> onSelectPhone?.let { open -> { open(person.phone_e164) } }
    }

    val names = namesOf(others, all, locale)
    val said = buildAnnotatedString {
        val sentence = alsoSentTo(others, locale, all)
        append(sentence)
        // "Acme Inc." brings its own.
        if (!sentence.endsWith(".")) append(".")
        if (replyGoesTo != null) append(" " + AppStrings.translate(locale, "thread.onlyCustomerGetsReply", mapOf("name" to replyGoesTo)))
        var from = sentence.indexOf(joinNames(names, locale).orEmpty()).coerceAtLeast(0)
        names.forEachIndexed { at, name ->
            val start = sentence.indexOf(name, from)
            if (start < 0) return@forEachIndexed
            from = start + name.length
            val isRest = names.size < others.size && at == names.lastIndex
            val open = if (isRest) ({ all = true }) else press(others[at])
            if (open != null) addLink(pressable(name) { open() }, start, from)
        }
    }
    Row(Modifier.padding(horizontal = 4.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Icon(
            Icons.Outlined.Group,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(top = 2.dp).size(IconSize.Small),
        )
        Text(said, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

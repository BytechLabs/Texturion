package com.loonext.android.features.contacts

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ArrowOutward
import androidx.compose.material.icons.outlined.MoreHoriz
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Contact
import com.loonext.android.core.model.ContactAddress
import com.loonext.android.core.model.ContactFieldDef
import com.loonext.android.core.model.ContactTag
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.core.time.TwoClocks
import com.loonext.android.core.time.zoneOf
import com.loonext.android.ui.common.ActionMenu
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.LineAction
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.asHeading
import com.loonext.android.ui.common.formatPhone
import com.loonext.android.ui.common.phoneNumberCopyAction
import java.time.Instant
import java.time.ZoneId

/** From the edge of the contact page to its words. */
internal val CONTACT_SIDE = 18.dp

internal enum class DetailKind { WORDS, ADDRESS, EMAIL, PHONE }

/** One thing written down about a customer. [value] is what is read, [target] what pressing it uses. */
internal data class ContactDetail(
    val label: String,
    val value: String,
    val kind: DetailKind = DetailKind.WORDS,
    val target: String = value,
    val optedOut: Boolean = false,
)

/** The addresses that aren't the one the customer is already listed with. */
internal fun otherAddresses(contact: Contact): List<ContactAddress> = contact.addresses.filter {
    it.address.isNotBlank() && !it.address.trim().equals(contact.address?.trim(), ignoreCase = true)
}

/** What there is to read, in order. Nothing that isn't filled in has a row. */
internal fun contactDetails(
    contact: Contact,
    fields: List<ContactFieldDef>,
    locale: String?,
): List<ContactDetail> = buildList {
    fun say(key: String) = AppStrings.translate(locale, key)
    fun row(label: String, value: String?, kind: DetailKind = DetailKind.WORDS) {
        if (!value.isNullOrBlank()) add(ContactDetail(label, value.trim(), kind))
    }

    row(say("contactsTasks.businessField"), contact.business_name)
    contact.phones.forEach {
        add(
            ContactDetail(
                label = it.label?.ifBlank { null } ?: say("contactsTasks.phoneField"),
                value = formatPhone(it.phone_e164),
                kind = DetailKind.PHONE,
                target = it.phone_e164,
                optedOut = it.opted_out,
            ),
        )
    }
    row(say("contactsTasks.address"), contact.address, DetailKind.ADDRESS)
    otherAddresses(contact).forEach {
        row(it.label?.ifBlank { null } ?: say("contactsTasks.address"), it.address, DetailKind.ADDRESS)
    }
    row(say("contactsTasks.emailField"), contact.email, DetailKind.EMAIL)
    row(say("contactsTasks.notesField"), contact.notes)
    fields.forEach { row(it.label, customFieldAnswer(it, contact.custom_fields[it.key], locale)) }
}

/** "2:12 PM there", when their clock doesn't say the same as ours. */
internal fun theirClock(
    contact: Contact,
    locale: String?,
    now: Instant = Instant.now(),
    zone: ZoneId = ZoneId.systemDefault(),
): String? {
    val theirs = zoneOf(contact.timezone_resolved) ?: return null
    val clock = TimestampFormat.clock(now, theirs, locale)
    if (TwoClocks.sameClock(clock, TimestampFormat.clock(now, zone, locale))) return null
    return AppStrings.translate(locale, "contactsTasks.timeThere", mapOf("time" to clock))
}

internal fun mapUri(address: String): Uri = Uri.parse("geo:0,0?q=${Uri.encode(address)}")

internal fun mailUri(email: String): Uri = Uri.fromParts("mailto", email, null)

private fun Context.open(uri: Uri) {
    val action = if (uri.scheme == "mailto") Intent.ACTION_SENDTO else Intent.ACTION_VIEW
    runCatching { startActivity(Intent(action, uri)) }
}

/** What the workspace knows about a customer, to read. Changing any of it is behind Edit. */
@Composable
internal fun ContactDetailsSection(
    details: List<ContactDetail>,
    tags: List<ContactTag>,
    /** Null for somebody who can only read. */
    onEdit: (() -> Unit)?,
    onText: ((String) -> Unit)?,
    onCall: ((String) -> Unit)?,
) {
    if (onEdit == null && details.isEmpty() && tags.isEmpty()) return
    val context = LocalContext.current
    Column(Modifier.fillMaxWidth()) {
        ContactHeading(t("contactsTasks.tabDetails")) {
            if (onEdit != null) SecondaryButton(onEdit, compact = true) { Text(t("contactsTasks.edit")) }
        }
        details.forEach { detail ->
            when (detail.kind) {
                DetailKind.WORDS -> LabelledText(detail.label, detail.value, Modifier.padding(horizontal = CONTACT_SIDE, vertical = 8.dp))
                DetailKind.ADDRESS -> PressableDetail(detail) { context.open(mapUri(detail.target)) }
                DetailKind.EMAIL -> PressableDetail(detail) { context.open(mailUri(detail.target)) }
                DetailKind.PHONE -> NumberDetail(detail, onText, onCall)
            }
        }
        if (tags.isNotEmpty()) TagsDetail(tags)
    }
}

/** A part of the contact page, and the one thing to press beside its name. */
@Composable
internal fun ContactHeading(text: String, trailing: @Composable () -> Unit = {}) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp).padding(horizontal = CONTACT_SIDE),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(text, Modifier.weight(1f).asHeading(), style = MaterialTheme.typography.titleSmall)
        trailing()
    }
}

/** A small grey label over what it names. */
@Composable
internal fun LabelledText(label: String, value: String, modifier: Modifier = Modifier, note: String? = null) {
    Column(modifier.fillMaxWidth()) {
        Text(label, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(value, style = MaterialTheme.typography.bodyMedium)
        if (note != null) {
            Text(note, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
private fun PressableDetail(
    detail: ContactDetail,
    icon: ImageVector = Icons.Outlined.ArrowOutward,
    note: String? = null,
    onClick: () -> Unit,
) {
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(role = Role.Button, onClick = onClick)
            .heightIn(min = 48.dp)
            .padding(horizontal = CONTACT_SIDE, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        LabelledText(detail.label, detail.value, Modifier.weight(1f), note)
        Icon(
            icon,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.size(IconSize.Default),
        )
    }
}

@Composable
private fun NumberDetail(detail: ContactDetail, onText: ((String) -> Unit)?, onCall: ((String) -> Unit)?) {
    var open by remember { mutableStateOf(false) }
    val copy = phoneNumberCopyAction(detail.target, t("contactsTasks.copyNumber"))
    Box {
        PressableDetail(
            detail,
            Icons.Outlined.MoreHoriz,
            note = if (detail.optedOut) t("contactsTasks.phoneOptedOut") else null,
        ) { open = true }
        ActionMenu(
            open,
            onDismiss = { open = false },
            listOfNotNull(
                onText?.takeUnless { detail.optedOut }?.let { LineAction(t("contactsTasks.textAction")) { it(detail.target) } },
                onCall?.takeUnless { detail.optedOut }?.let { LineAction(t("contactsTasks.phoneCall")) { it(detail.target) } },
                LineAction(t("contactsTasks.copyNumber"), onSelect = copy),
            ),
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun TagsDetail(tags: List<ContactTag>) {
    Column(Modifier.padding(horizontal = CONTACT_SIDE, vertical = 8.dp)) {
        Text(
            t("contactsTasks.tagsHeading"),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        FlowRow(
            Modifier.padding(top = 4.dp),
            horizontalArrangement = Arrangement.spacedBy(4.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) { tags.forEach { TagPill(it.name) } }
    }
}

@Composable
private fun TagPill(name: String) {
    Surface(shape = CircleShape, color = MaterialTheme.colorScheme.surfaceContainerHigh) {
        Text(name, Modifier.padding(horizontal = 10.dp, vertical = 4.dp), style = MaterialTheme.typography.bodySmall)
    }
}

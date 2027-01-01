package com.loonext.android.features.contacts

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Contact
import com.loonext.android.core.model.ContactAddressBody
import com.loonext.android.core.model.ContactFieldDef
import com.loonext.android.core.model.ContactPhoneBody
import com.loonext.android.core.model.MessageLocale
import com.loonext.android.core.model.Tag
import com.loonext.android.features.settings.TimezoneSelect
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.SelectField
import com.loonext.android.ui.common.SelectOption
import com.loonext.android.ui.common.asHeading
import com.loonext.android.ui.common.choicesBesideDefault
import com.loonext.android.ui.common.formatPhone
import com.loonext.android.ui.common.rememberFormSaves
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.launch

/** Everything about a customer that can be changed, in one form. Each field saves by itself. */
@Composable
internal fun ContactEditScreen(
    appScope: CoroutineScope,
    mutations: ContactMutations,
    companyId: String,
    contact: Contact,
    fields: List<ContactFieldDef>,
    workspaceTags: List<Tag>,
    companyLocale: String,
    /** How they agreed to be texted. Null when nothing was recorded. */
    consent: String?,
    /** Puts the saved customer on the page behind the form. */
    onSaved: (Contact) -> Unit,
    onNewTag: suspend () -> Unit,
    /** Says something once the form is gone. */
    onNotice: (String) -> Unit,
    onDone: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val focus = LocalFocusManager.current
    val scope = rememberCoroutineScope()
    val lost = t("contactsTasks.saveFailed")
    val saves = rememberFormSaves(appScope) { onNotice(lost) }
    var isClosing by remember { mutableStateOf(false) }

    // Whatever didn't save says so where it was typed, and the form stays.
    fun finish() {
        focus.clearFocus()
        isClosing = true
        scope.launch {
            val unsaved = appScope.async(Dispatchers.Main.immediate) { saves.finish() }.await()
            isClosing = false
            if (unsaved == null) onDone() else unsaved.show()
        }
    }
    BackHandler(onBack = onDone)

    suspend fun save(field: String, value: String?, was: String? = null) =
        onSaved(mutations.updateField(companyId, contact.id, field, value, was))

    // The server decides which number and address is the main one, so each change reads them back.
    suspend fun change(write: suspend () -> Unit) {
        write()
        onSaved(mutations.detail(companyId, contact.id))
    }

    @Composable
    fun Field(
        field: String,
        value: String?,
        label: String,
        placeholder: String,
        maxLength: Int,
        singleLine: Boolean = true,
        keyboard: KeyboardType = KeyboardType.Text,
        round: Int = 0,
    ) = AutosaveField(
        appScope = appScope,
        fieldKey = "${contact.id}:$field:$round",
        label = label,
        initial = value.orEmpty(),
        maxLength = maxLength,
        placeholder = placeholder,
        singleLine = singleLine,
        keyboard = keyboard,
        saves = saves,
        save = { next, was -> save(field, next, was) },
    )

    Column(modifier.fillMaxSize()) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = CONTACT_SIDE),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                t("contactsTasks.editContact"),
                style = MaterialTheme.typography.titleLarge,
                modifier = Modifier.weight(1f).asHeading(),
            )
            Button(onClick = ::finish, enabled = !isClosing) { Text(t("contactsTasks.done")) }
        }
        Column(
            Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = CONTACT_SIDE, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Field("name", contact.name, t("contactsTasks.nameField"), t("contactsTasks.addAName"), CONTACT_NAME_MAX)
            Field("business_name", contact.business_name, t("contactsTasks.businessField"), t("contactsTasks.businessPlaceholder"), CONTACT_NAME_MAX)
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                LabelledText(t("contactsTasks.phoneMain"), formatPhone(contact.phone_e164))
                PhoneList(
                    phones = contact.phones,
                    onAdd = { label, phone ->
                        change { mutations.addPhone(companyId, contact.id, ContactPhoneBody(phone_e164 = phone, label = label)) }
                    },
                    onRemove = { change { mutations.removePhone(companyId, contact.id, it) } },
                    onMakePrimary = { change { mutations.makePrimaryPhone(companyId, contact.id, it) } },
                )
            }
            Column {
                // A field keeps what was typed in it, so another main address starts it again.
                var mainAddress by remember { mutableIntStateOf(0) }
                Field("address", contact.address, t("contactsTasks.address"), t("contactsTasks.addAnAddress"), CONTACT_ADDRESS_MAX, round = mainAddress)
                AddressList(
                    addresses = otherAddresses(contact),
                    onAdd = { label, address ->
                        change { mutations.addAddress(companyId, contact.id, ContactAddressBody(address = address, label = label)) }
                    },
                    onMakePrimary = {
                        change { mutations.makeAddressPrimary(companyId, contact.id, it) }
                        mainAddress++
                    },
                    onRemove = { change { mutations.removeAddress(companyId, contact.id, it) } },
                )
            }
            Field("email", contact.email, t("contactsTasks.emailField"), t("contactsTasks.emailPlaceholder"), CONTACT_EMAIL_MAX, keyboard = KeyboardType.Email)
            Field("notes", contact.notes, t("contactsTasks.notesField"), t("contactsTasks.notesPlaceholder"), CONTACT_NOTES_MAX, singleLine = false)
            CustomFields(
                defs = fields,
                values = contact.custom_fields,
                onCommit = { onSaved(mutations.updateCustomFields(companyId, contact.id, it)) },
                saves = saves,
            )
            ContactTagsField(
                tags = contact.tags,
                available = workspaceTags,
                onAdd = { tagId, name ->
                    change { mutations.addTag(companyId, contact.id, tagId, name) }
                    if (tagId == null) onNewTag()
                },
                onRemove = { change { mutations.removeTag(companyId, contact.id, it) } },
            )
            ContactTimezone(contact) { save("timezone", it) }
            ContactLanguage(contact, companyLocale) { save("locale", it) }
            if (consent != null) {
                Text(consent, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}

/** Their area code decides until somebody picks another. */
@Composable
private fun ContactTimezone(contact: Contact, save: suspend (String?) -> Unit) {
    val work = rememberFormWork()
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        FormLabel(t("settingsMore.timezone"))
        TimezoneSelect(
            value = contact.timezone_resolved.orEmpty(),
            onSelect = { work.run { save(it) } },
            enabled = !work.isBusy,
        )
        if (contact.timezone != null) {
            SecondaryButton(onClick = { work.run { save(null) } }, enabled = !work.isBusy, compact = true) {
                Text(t("contactsTasks.useAreaCode"))
            }
        }
        FormError(work)
    }
}

/**
 * Following the workspace comes first and names the language it follows, so there is always
 * a way back to it. That language is a choice of its own only for a customer already set to it.
 */
@Composable
private fun ContactLanguage(contact: Contact, companyLocale: String, save: suspend (String?) -> Unit) {
    val work = rememberFormWork()
    val inherited = MessageLocale.inheritLabel(companyLocale, LocalAppLocale.current)
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        FormLabel(t("contactsTasks.theirLanguage"))
        SelectField<String?>(
            options = listOf(SelectOption<String?>(null, inherited)) +
                choicesBesideDefault(
                    MessageLocale.ALL,
                    companyLocale.takeIf { it in MessageLocale.ALL },
                    contact.locale,
                ).map { SelectOption<String?>(it, MessageLocale.label(it)) },
            selected = contact.locale,
            label = t("contactsTasks.theirLanguage"),
            fillWidth = true,
            enabled = !work.isBusy,
            onSelect = { work.run { save(it) } },
        )
        FormError(work)
    }
}

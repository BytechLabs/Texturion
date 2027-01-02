package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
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
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.allows
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.Segment
import com.loonext.android.ui.common.SegmentedControl
import com.loonext.android.ui.common.SelectField
import com.loonext.android.ui.common.SelectOption
import com.loonext.android.ui.common.formatPhone
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.util.Locale

/** The carriers' kinds of work, commonest first. Same list as apps/api/src/telnyx/wizard.ts. */
private val KINDS_OF_WORK = listOf(
    "PROFESSIONAL" to "settingsMore.verticalProfessional",
    "CONSTRUCTION" to "settingsMore.verticalConstruction",
    "AGRICULTURE" to "settingsMore.verticalAgriculture",
    "RETAIL" to "settingsMore.verticalRetail",
    "HOSPITALITY" to "settingsMore.verticalHospitality",
    "REAL_ESTATE" to "settingsMore.verticalRealEstate",
    "HEALTHCARE" to "settingsMore.verticalHealthcare",
    "TRANSPORTATION" to "settingsMore.verticalTransportation",
    "EDUCATION" to "settingsMore.verticalEducation",
    "FINANCIAL" to "settingsMore.verticalFinancial",
    "INSURANCE" to "settingsMore.verticalInsurance",
    "LEGAL" to "settingsMore.verticalLegal",
    "TECHNOLOGY" to "settingsMore.verticalTechnology",
    "MANUFACTURING" to "settingsMore.verticalManufacturing",
    "ENERGY" to "settingsMore.verticalEnergy",
    "COMMUNICATION" to "settingsMore.verticalCommunication",
    "ENTERTAINMENT" to "settingsMore.verticalEntertainment",
    "HUMAN_RESOURCES" to "settingsMore.verticalHumanResources",
    "POSTAL" to "settingsMore.verticalPostal",
    "NGO" to "settingsMore.verticalNgo",
    "GOVERNMENT" to "settingsMore.verticalGovernment",
    "POLITICAL" to "settingsMore.verticalPolitical",
    "GAMBLING" to "settingsMore.verticalGambling",
)

private const val EMAIL_PATTERN = """^[^\s@]+@[^\s@]+\.[^\s@]+$"""
private const val WEBSITE_PATTERN = """^https?://[^\s/.]+\.[^\s/]{2,}"""

// What carriers take, as in packages/shared/src/registration-details.ts. The server writes it their way.
private val TYPED_DASHES = Regex("""[\s\u2010-\u2015-]""")
private val US_TAX_ID = Regex("""\d{9}""")
private val CANADIAN_TAX_ID = Regex("""[0-9A-Z]{8,15}""")
private val ZIP_CODE = Regex("""\d{5}(\d{4})?""")
private val CANADIAN_POSTAL_CODE = Regex("""[A-CEGHJ-NPR-TVXY]\d[A-Z]\d[A-Z]\d""")

/** The form's fields, named as the server and the rejection advice name them. */
private object Field {
    const val DISPLAY_NAME = "displayName"
    const val COMPANY_NAME = "companyName"
    const val EIN = "ein"
    const val FIRST_NAME = "firstName"
    const val LAST_NAME = "lastName"
    const val MOBILE_PHONE = "mobilePhone"
    const val PHONE = "phone"
    const val EMAIL = "email"
    const val STREET = "street"
    const val CITY = "city"
    const val STATE = "state"
    const val POSTAL_CODE = "postalCode"
    const val WEBSITE = "website"
    const val KIND_OF_WORK = "vertical"
    const val MESSAGE_FLOW = "messageFlow"
    const val SAMPLE_1 = "sample1"
    const val SAMPLE_2 = "sample2"
}

private val TEXTING_FIELDS = listOf(Field.MESSAGE_FLOW, Field.SAMPLE_1, Field.SAMPLE_2)

/** Not a data class: the same mistake sent twice has to move the cursor twice. */
private class Problem(val field: String, val message: String)

/** Which parts of a registration are still open, and what the business is. */
private data class FormShape(
    val hasBusinessPart: Boolean,
    val hasTextingPart: Boolean,
    /** Registers under a tax number, not as one person. */
    val hasTaxId: Boolean,
    val country: String,
)

/**
 * A registration nobody started, or one in draft or rejected, can be filled in. #722: and
 * the server's list, when the row carries one, must offer the edit.
 */
fun registrationEditable(detail: RegistrationDetail?): Boolean =
    detail == null ||
        (detail.status == RegistrationStatus.DRAFT || detail.status == RegistrationStatus.REJECTED) &&
        detail.allowed_actions.allows("edit")

/** People leave out the https:// on their own address. */
private fun webAddress(input: String): String {
    val typed = input.trim()
    return if (typed.isEmpty() || typed.startsWith("http://") || typed.startsWith("https://")) typed else "https://$typed"
}

/** What would be refused, one thing for each field, in the order the fields are drawn. */
private fun problemsIn(values: Map<String, String>, shape: FormShape, locale: String?): List<Problem> {
    fun say(key: String, vararg vars: Pair<String, String>) = AppStrings.translate(locale, key, vars.toMap())
    fun value(field: String) = values[field].orEmpty().trim()
    fun blank(field: String, nameKey: String, max: Int): Problem? = when {
        value(field).isEmpty() -> Problem(field, say("settingsMore.enterField", "field" to say(nameKey)))
        value(field).length > max ->
            Problem(field, say("settingsMore.fieldTooLong", "field" to say(nameKey), "max" to "$max"))
        else -> null
    }
    fun check(field: String, isRight: Boolean, messageKey: String) = if (isRight) null else Problem(field, say(messageKey))
    fun plain(field: String) = value(field).replace(TYPED_DASHES, "").uppercase(Locale.ROOT)
    fun matches(field: String, pattern: String) = Regex(pattern).containsMatchIn(value(field))
    fun sample(field: String) =
        check(field, value(field).length >= 20, "settingsMore.sampleTooShort")
            ?: check(field, value(field).length <= 1024, "settingsMore.sampleTooLong")

    val isUs = shape.country == "US"
    fun whoItIs() = if (shape.hasTaxId) {
        listOf(
            blank(Field.COMPANY_NAME, "settingsMore.fieldLegalName", 255),
            check(
                Field.EIN,
                plain(Field.EIN).matches(if (isUs) US_TAX_ID else CANADIAN_TAX_ID),
                if (isUs) "apiRefusals.registrationEin" else "apiRefusals.registrationBusinessNumber",
            ),
            check(Field.PHONE, normalizeNanpInput(value(Field.PHONE)) != null, "apiRefusals.registrationPhone"),
        )
    } else {
        listOf(
            blank(Field.FIRST_NAME, "settingsMore.fieldFirstName", 100),
            blank(Field.LAST_NAME, "settingsMore.fieldLastName", 100),
            check(Field.MOBILE_PHONE, normalizeNanpInput(value(Field.MOBILE_PHONE)) != null, "apiRefusals.registrationPhone"),
        )
    }
    fun business() = whoItIs() + listOf(
        check(Field.EMAIL, matches(Field.EMAIL, EMAIL_PATTERN) && value(Field.EMAIL).length <= 320, "settingsMore.enterContactEmail"),
        blank(Field.DISPLAY_NAME, "settingsMore.fieldKnownName", 255),
        blank(Field.STREET, "settingsMore.fieldStreet", 255),
        blank(Field.CITY, "settingsMore.fieldCity", 100),
        blank(Field.STATE, if (isUs) "settingsMore.fieldState" else "settingsMore.fieldProvince", 40),
        check(
            Field.POSTAL_CODE,
            plain(Field.POSTAL_CODE).matches(if (isUs) ZIP_CODE else CANADIAN_POSTAL_CODE),
            if (isUs) "apiRefusals.registrationZip" else "apiRefusals.registrationPostalCode",
        ),
        check(
            Field.WEBSITE,
            value(Field.WEBSITE).isEmpty() ||
                webAddress(value(Field.WEBSITE)).let { it.length <= 255 && Regex(WEBSITE_PATTERN).containsMatchIn(it) },
            "settingsMore.enterWebsite",
        ),
    )
    fun texting() = listOf(
        check(Field.MESSAGE_FLOW, value(Field.MESSAGE_FLOW).length >= 40, "settingsMore.optInTooShort")
            ?: check(Field.MESSAGE_FLOW, value(Field.MESSAGE_FLOW).length <= 2048, "settingsMore.optInTooLong"),
        sample(Field.SAMPLE_1),
        sample(Field.SAMPLE_2),
    )
    return ((if (shape.hasBusinessPart) business() else emptyList()) + (if (shape.hasTextingPart) texting() else emptyList()))
        .filterNotNull()
}

/** The server takes whole parts only, and refuses a tax number beside a person's name. */
private fun payload(values: Map<String, String>, shape: FormShape): JsonObject = buildJsonObject {
    fun value(field: String) = values[field].orEmpty().trim()
    if (shape.hasBusinessPart) {
        val mobile = normalizeNanpInput(value(Field.MOBILE_PHONE)).orEmpty()
        put(
            "brand",
            buildJsonObject {
                listOf(
                    Field.DISPLAY_NAME, Field.EMAIL, Field.KIND_OF_WORK,
                    Field.STREET, Field.CITY, Field.STATE, Field.POSTAL_CODE,
                ).forEach { put(it, value(it)) }
                put("country", shape.country)
                put(Field.PHONE, if (shape.hasTaxId) value(Field.PHONE) else mobile)
                if (shape.hasTaxId) {
                    put(Field.COMPANY_NAME, value(Field.COMPANY_NAME))
                    put(Field.EIN, value(Field.EIN))
                } else {
                    put(Field.FIRST_NAME, value(Field.FIRST_NAME))
                    put(Field.LAST_NAME, value(Field.LAST_NAME))
                    put(Field.MOBILE_PHONE, mobile)
                }
                if (value(Field.WEBSITE).isNotEmpty()) put(Field.WEBSITE, webAddress(value(Field.WEBSITE)))
            },
        )
    }
    if (shape.hasTextingPart) {
        put("campaign", buildJsonObject { TEXTING_FIELDS.forEach { put(it, value(it)) } })
    }
}

/** What was saved before, and for the rest what the workspace already knows. */
private fun startingValues(
    company: CompanyView,
    registration: RegistrationDetailPair,
    yourName: String,
    locale: String?,
): Map<String, String> {
    val nameParts = yourName.trim().split(" ").filter(String::isNotEmpty)
    val known = mapOf(
        Field.DISPLAY_NAME to company.name,
        Field.FIRST_NAME to nameParts.firstOrNull().orEmpty(),
        Field.LAST_NAME to nameParts.drop(1).joinToString(" "),
        Field.KIND_OF_WORK to KINDS_OF_WORK.first().first,
        Field.MESSAGE_FLOW to AppStrings.translate(locale, "settingsMore.defaultOptIn"),
        Field.SAMPLE_1 to AppStrings.translate(locale, "settingsMore.defaultSample1", mapOf("name" to company.name)),
        Field.SAMPLE_2 to AppStrings.translate(locale, "settingsMore.defaultSample2", mapOf("name" to company.name)),
    )
    val saved = listOfNotNull(registration.brand?.data, registration.campaign?.data)
        .flatMap { it.entries }
        .mapNotNull { (field, value) -> (value as? JsonPrimitive)?.takeIf { it.isString && it.content.isNotBlank() }?.let { field to it.content } }
        .map { (field, text) -> field to if (field == Field.PHONE || field == Field.MOBILE_PHONE) formatPhone(text) else text }
    return known + saved
}

/**
 * What US carriers need to know before a business may text US numbers, sent in one press.
 * Fills in a first registration, a draft and a rejected one.
 */
@Composable
internal fun RegistrationForm(
    scope: SettingsScope,
    company: CompanyView,
    registration: RegistrationDetailPair,
    onSubmitted: () -> Unit,
    startsOpen: Boolean = false,
    /** #352: the field a carrier's rejection is about. Opens the form with the cursor in it. */
    focusField: String? = null,
    onFocusHandled: () -> Unit = {},
) {
    val (brand, campaign) = registration
    val isRejected = listOf(brand, campaign).any { it?.status == RegistrationStatus.REJECTED }
    val locale = LocalAppLocale.current
    val coroutines = rememberCoroutineScope()
    var values by remember(brand?.id, campaign?.id) {
        mutableStateOf(startingValues(company, registration, scope.me.display_name, locale))
    }
    var hasTaxId by remember(brand?.id) { mutableStateOf(brand?.sole_proprietor != true) }
    var isOpen by remember { mutableStateOf(startsOpen) }
    var changesTexts by remember { mutableStateOf(false) }
    var problems by remember { mutableStateOf(emptyList<Problem>()) }
    // Where the last press put the cursor. Mending one field must not pull it to the next.
    var firstWrong by remember { mutableStateOf<Problem?>(null) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val focusRequesters = remember { mutableMapOf<String, FocusRequester>() }
    val shape = FormShape(
        hasBusinessPart = registrationEditable(brand),
        hasTextingPart = registrationEditable(campaign),
        hasTaxId = hasTaxId,
        country = company.country,
    )
    val showsTextFields = changesTexts || !shape.hasBusinessPart

    fun fillIfEmpty(field: String, value: String) {
        if (values[field].isNullOrBlank()) values = values + (field to value)
    }

    LaunchedEffect(Unit) {
        scope.graph.sessionStore.current()?.email?.let { fillIfEmpty(Field.EMAIL, it) }
        val areaCode = company.requested_area_code
        if (areaCode.isNotBlank() && values[Field.STATE].isNullOrBlank()) {
            val place = runCatching { scope.repo.areaCodes(areaCode, locale = locale) }.getOrNull()?.find { it.code == areaCode }
            if (place?.country == company.country) fillIfEmpty(Field.STATE, place.region)
        }
    }

    val target = focusField ?: firstWrong?.field
    val isTargetOpen = isOpen && (showsTextFields || target !in TEXTING_FIELDS)
    LaunchedEffect(target, firstWrong, isTargetOpen) {
        if (target == null) return@LaunchedEffect
        if (!isTargetOpen) {
            isOpen = true
            changesTexts = changesTexts || target in TEXTING_FIELDS
            return@LaunchedEffect
        }
        // Throws when the advice names a field this kind of business isn't asked for.
        runCatching { focusRequesters[target]?.requestFocus() }
        if (focusField != null) onFocusHandled()
    }

    fun submit() {
        problems = problemsIn(values, shape, locale)
        // A new one each time, so a second press moves the cursor again.
        firstWrong = problems.firstOrNull()
        // Words behind "Change" can't be mended until they are open.
        if (problems.any { it.field in TEXTING_FIELDS }) changesTexts = true
        if (problems.isNotEmpty()) return
        saving = true
        error = null
        coroutines.launch {
            try {
                scope.repo.saveRegistrationDraft(scope.companyId, payload(values, shape))
                scope.repo.submitRegistration(scope.companyId)
                scope.showMessage(AppStrings.translate(locale, "settingsMore.registrationSubmitted"))
                isOpen = false
                onSubmitted()
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                error = cause.userMessage(locale)
            } finally {
                saving = false
            }
        }
    }

    @Composable
    fun Entry(
        field: String,
        label: String,
        keyboard: KeyboardType = KeyboardType.Text,
        autofill: ContentType? = null,
        lines: Int = 1,
        modifier: Modifier = Modifier,
    ) {
        val requester = remember(field) { focusRequesters.getOrPut(field) { FocusRequester() } }
        val message = problems.find { it.field == field }?.message
        val keepsTypedCase = lines > 1 || keyboard != KeyboardType.Text
        OutlinedTextField(
            value = values[field].orEmpty(),
            onValueChange = {
                values = values + (field to it)
                if (message != null) problems = problems.filter { it.field != field }
            },
            modifier = modifier
                .fillMaxWidth()
                .padding(vertical = 4.dp)
                .focusRequester(requester)
                .semantics { if (autofill != null) contentType = autofill },
            singleLine = lines == 1,
            minLines = lines,
            enabled = !saving,
            label = { Text(label) },
            isError = message != null,
            supportingText = message?.let { { Text(it) } },
            keyboardOptions = KeyboardOptions(
                keyboardType = keyboard,
                capitalization = if (keepsTypedCase) KeyboardCapitalization.Unspecified else KeyboardCapitalization.Words,
            ),
        )
    }

    if (!isOpen) {
        val modifier = Modifier.padding(top = 8.dp)
        if (shape.hasBusinessPart) {
            Button(onClick = { isOpen = true }, modifier) {
                Text(t(if (brand == null) "settingsMore.enterDetails" else "settingsMore.editDetails"))
            }
        } else {
            SecondaryButton(onClick = { isOpen = true }, modifier) { Text(t("settingsMore.editTexts")) }
        }
        return
    }

    Column(Modifier.padding(top = 8.dp)) {
        if (shape.hasBusinessPart) {
            val isUs = company.country == "US"
            // A business the carriers already have on file keeps its kind.
            if (!isRejected) {
                FieldTitle(t(if (isUs) "settingsMore.hasEin" else "settingsMore.hasBusinessNumber"))
                SegmentedControl(
                    segments = listOf(Segment(true, t("settingsMore.hasIdYes")), Segment(false, t("settingsMore.hasIdNo"))),
                    selected = hasTaxId,
                    onSelect = {
                        hasTaxId = it
                        problems = emptyList()
                    },
                    modifier = Modifier.padding(top = 4.dp, bottom = 8.dp),
                    fill = true,
                )
            }
            if (hasTaxId) {
                Entry(Field.COMPANY_NAME, t("settingsMore.legalBusinessName"))
                Entry(
                    Field.EIN,
                    t(if (isUs) "settingsMore.einLabel" else "settingsMore.businessNumberLabel"),
                    keyboard = if (isUs) KeyboardType.Number else KeyboardType.Text,
                )
                Entry(Field.PHONE, t("settingsMore.contactPhone"), KeyboardType.Phone, ContentType.PhoneNumber)
            } else {
                ReadOnlyLine(t("settingsMore.oneNumberLimit"), Modifier.padding(bottom = 8.dp))
                Entry(Field.FIRST_NAME, t("settingsMore.firstName"), autofill = ContentType.PersonFirstName)
                Entry(Field.LAST_NAME, t("settingsMore.lastName"), autofill = ContentType.PersonLastName)
                Entry(Field.MOBILE_PHONE, t("settingsMore.mobileForCode"), KeyboardType.Phone, ContentType.PhoneNumber)
            }
            Entry(Field.EMAIL, t("settingsMore.contactEmail"), KeyboardType.Email, ContentType.EmailAddress)
            if (isRejected) Entry(Field.DISPLAY_NAME, t("settingsMore.knownBusinessName"))
            Entry(Field.STREET, t("settingsMore.streetAddress"), autofill = ContentType.AddressStreet)
            Entry(Field.CITY, t("settingsMore.city"), autofill = ContentType.AddressLocality)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Entry(
                    Field.STATE,
                    t(if (isUs) "settingsMore.stateLabel" else "settingsMore.provinceLabel"),
                    autofill = ContentType.AddressRegion,
                    modifier = Modifier.weight(1f),
                )
                Entry(
                    Field.POSTAL_CODE,
                    t(if (isUs) "settingsMore.zipLabel" else "settingsMore.postalLabel"),
                    keyboard = if (isUs) KeyboardType.Number else KeyboardType.Text,
                    autofill = ContentType.PostalCode,
                    modifier = Modifier.weight(1f),
                )
            }
            Entry(Field.WEBSITE, t("settingsMore.websiteOptional"), KeyboardType.Uri)
            FieldTitle(t("settingsMore.industry"), Modifier.padding(top = 8.dp, bottom = 4.dp))
            SelectField(
                options = KINDS_OF_WORK.map { (kind, label) -> SelectOption(kind, t(label)) },
                selected = values[Field.KIND_OF_WORK],
                enabled = !saving,
                label = t("settingsMore.industry"),
                fillWidth = true,
                onSelect = { values = values + (Field.KIND_OF_WORK to it) },
            )
        }

        if (shape.hasTextingPart) {
            Row(Modifier.fillMaxWidth().padding(top = 20.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(
                    t("settingsMore.campaignIntro"),
                    style = MaterialTheme.typography.titleSmall,
                    modifier = Modifier.weight(1f),
                )
                if (!showsTextFields) {
                    SecondaryButton(onClick = { changesTexts = true }, enabled = !saving, compact = true) {
                        Text(t("settingsMore.changeCarrierTexts"))
                    }
                }
            }
            listOf(
                Field.MESSAGE_FLOW to t("settingsMore.howCustomersOptIn"),
                Field.SAMPLE_1 to t("settingsMore.sampleText1"),
                Field.SAMPLE_2 to t("settingsMore.sampleText2"),
            ).forEach { (field, label) ->
                if (showsTextFields) {
                    Entry(field, label, lines = 3)
                } else {
                    FieldTitle(label, Modifier.padding(top = 4.dp))
                    Text(
                        values[field].orEmpty(),
                        style = MaterialTheme.typography.bodyMedium,
                        modifier = Modifier.padding(bottom = 8.dp),
                    )
                }
            }
        }

        InlineError(error)
        Button(onClick = ::submit, modifier = Modifier.fillMaxWidth().padding(top = 12.dp), enabled = !saving) {
            Text(
                t(
                    when {
                        saving -> "settingsMore.submitting"
                        isRejected -> "settingsMore.resubmitRegistration"
                        !shape.hasBusinessPart -> "common.save"
                        else -> "settingsMore.submitRegistration"
                    },
                ),
            )
        }
    }
}

@Composable
private fun FieldTitle(text: String, modifier: Modifier = Modifier) {
    Text(
        text,
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = modifier,
    )
}

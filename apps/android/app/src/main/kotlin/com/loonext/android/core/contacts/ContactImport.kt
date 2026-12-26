package com.loonext.android.core.contacts

import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.model.MessageLocale
import java.util.Locale

/**
 * #248 — the contract both bulk contact importers have to satisfy, hand-ported
 * from `packages/shared/src/contact-import.ts`.
 *
 * A crew arriving from another tool meets this importer on their first day, and
 * two halves of it had drifted apart from the server without anything noticing.
 *
 * The BOUNDS were never written down here at all: this app promised "2 MB or
 * less" from a figure typed into a sentence, sitting next to a constant typed
 * into a file, sitting next to the server's own. A client that promises a file
 * will import and a server that refuses it is a broken promise made at the
 * worst possible moment.
 *
 * The ATTESTATION field was written down once, on the server. #226 (edfa044)
 * made `consent_attested` mandatory on CSV import and no client ever sent it,
 * so every CSV import from this app 422'd against a field name the UI had no
 * control for — and the only bulk door that still worked was the vCard one,
 * which asked nothing.
 *
 * `ContactImportTest` reads the TypeScript and fails if any of this drifts.
 */
object ContactImport {

    private const val KIND_BYTES = 64

    /**
     * The multipart field carrying the importer's consent attestation. Only the
     * literal [CONSENT_VALUE] passes the server's gate: a field that also
     * accepts "false" is not an attestation, it is a field.
     */
    const val CONSENT_FIELD = "consent_attested"

    /** The one value [CONSENT_FIELD] may carry. */
    const val CONSENT_VALUE = "true"

    /**
     * #248 ROUND 3 — the field a caller repeats ONCE PER COLUMN, saying what
     * every column of the file is.
     *
     * NOT AN ACKNOWLEDGEMENT OF A REFUSAL, which is what round two shipped and
     * what this replaced. That field was sent only for the columns the server had
     * just complained about, so the shortest path to a 200 was: post, read the
     * column names out of the 422, post again — two round trips and no human,
     * which was demonstrated live. A COMPLETE declaration removes the loop rather
     * than policing it: there is nothing to learn from a refusal, because the
     * caller already has the file and its header row before it sends anything.
     *
     * Repeated rather than one delimited value because a header may contain
     * anything, commas included. That repetition is why the field builders below
     * return a LIST: a `Map<String, String>` cannot say the same name twice, so
     * the shape this app used to post in could not have expressed the answer.
     */
    const val COLUMN_FIELD = "column"

    /** The same thing at the vCard door, once per property the cards carry. */
    const val VCARD_PROPERTY_FIELD = "property"

    /** Rows one CSV import may carry — bounds URL sizes and Worker CPU. */
    const val MAX_ROWS = 2000

    /** Bytes of CSV text one import may carry. */
    const val MAX_BYTES = 2L * 1024 * 1024

    /** Cards one .vcf may carry — the same CPU bound as the CSV row cap. */
    const val VCARD_MAX_CARDS = MAX_ROWS

    /** Bytes of vCard text one import may carry. Bigger: a card is verbose. */
    const val VCARD_MAX_BYTES = 5L * 1024 * 1024

    /**
     * The form fields a CSV import posts.
     *
     * NEITHER ARGUMENT HAS A DEFAULT, and that is the whole safety property of
     * this function. [attested] is somebody else's phone number arriving in a
     * shared inbox and [columns] is somebody's statement about what the file
     * says; a default on either would let a caller reach the import route
     * without anybody having answered. There is no value this app may supply on
     * a person's behalf, so it supplies none.
     *
     * Returns NO attestation when the importer has not attested, rather than
     * failing locally with a message of our own. The server owns that gate — it
     * is the same refusal for a phone, a browser and a script — and a client that
     * answers it locally is a client that can be argued out of it.
     *
     * An EMPTY [columns] is legal and means "declaring nothing", which the server
     * refuses for any file that has columns. That is deliberate: it is how a file
     * with no readable header row, or one over the row cap, reaches the server
     * and comes back with the sentence that actually explains it.
     */
    fun csvFields(attested: Boolean, columns: List<String>, replaceDetails: Boolean = false): List<Pair<String, String>> =
        buildList {
            if (attested) add(CONSENT_FIELD to CONSENT_VALUE)
            if (replaceDetails) add("replace_existing_details" to "true")
            columns.forEach { add(COLUMN_FIELD to it) }
        }

    /**
     * The form fields a vCard import posts — the same rule in the shape that
     * format allows. One field per property the cards carry that the importer
     * does not read; empty when they carry none.
     */
    fun vcardFields(attested: Boolean, properties: List<String>, replaceDetails: Boolean = false): List<Pair<String, String>> =
        buildList {
            if (attested) add(CONSENT_FIELD to CONSENT_VALUE)
            if (replaceDetails) add("replace_existing_details" to "true")
            properties.forEach { add(VCARD_PROPERTY_FIELD to it) }
        }

    /**
     * "…and 12 more." under a row list, or null when the list is whole.
     *
     * [total] is the server's own COUNT and [listed] is how many rows this
     * screen actually drew, which are two different facts even though the first
     * import to ship them made them look like one. #248 round 2 found the count
     * and the list being assembled independently on the server, so a list
     * truncated for any reason would print "40 refused" over five rows with
     * nothing saying the rest existed. The server now derives one from the other
     * and guards it; this derives the overflow from the COUNT anyway, because
     * the screen that would tell the lie is this one, and a refusal names a
     * person this workspace must not text.
     *
     * Pure, and out of the Compose file, because Compose is not unit-testable in
     * this module — an arithmetic claim nothing can run is a claim nothing can
     * check.
     */
    fun overflowLine(total: Int, listed: Int, locale: String? = null): String? {
        val hidden = total - listed
        return if (hidden > 0) {
            AppStrings.translate(
                locale,
                "contactsTasks.importAndMore",
                mapOf("count" to hidden.toString()),
            )
        } else {
            null
        }
    }

    /** The first step's one sentence. The number holds for both kinds of file. */
    fun limitsLine(locale: String? = null): String = AppStrings.translate(
        locale,
        "contactsTasks.importLimit",
        mapOf("count" to grouped(ContactImportKind.entries.minOf { it.maxEntries }, locale)),
    )

    /**
     * Which kind of file this is, so nobody has to say. What is in it decides, because phones and
     * mail apps rename what they pass on; the name is for a file with nothing readable at its start.
     */
    fun kindOf(fileName: String, bytes: ByteArray = ByteArray(0)): ContactImportKind {
        val start = String(bytes, 0, minOf(bytes.size, KIND_BYTES), Charsets.UTF_8)
            .removePrefix("\uFEFF")
            .trimStart()
        val isVCard = start.startsWith("BEGIN:VCARD", ignoreCase = true) ||
            fileName.endsWith(".vcf", ignoreCase = true) ||
            fileName.endsWith(".vcard", ignoreCase = true)
        return if (isVCard) ContactImportKind.VCARD else ContactImportKind.CSV
    }

    /** "41 added, 3 updated". */
    fun resultLine(imported: Int, updated: Int, locale: String? = null): String {
        fun say(key: String, count: Int = 0) = AppStrings.translate(locale, key, mapOf("count" to "$count"))
        val parts = listOfNotNull(
            when (imported) {
                0 -> null
                1 -> say("contactsTasks.importAddedOne")
                else -> say("contactsTasks.importAddedMany", imported)
            },
            if (updated > 0) say("contactsTasks.importUpdated", updated) else null,
        )
        return parts.joinToString(", ").ifEmpty { say("contactsTasks.importNobody") }
    }

    /**
     * Said when the picked file is over the cap, before anything uploads —
     * the phone can refuse it without spending the customer's data on a body
     * the server will reject anyway.
     */
    fun tooLargeMessage(kind: ContactImportKind, locale: String? = null): String =
        AppStrings.translate(
            locale,
            kind.tooLargeKey,
            mapOf("size" to megabytes(kind.maxBytes)),
        )

    /**
     * #248 - people the file brought in who had asked this business to stop. They are in the list
     * and stay blocked, so this never calls them left out.
     */
    fun staysOptedOutTitle(count: Int, locale: String? = null): String = AppStrings.translate(
        locale,
        if (count == 1) "contactsTasks.importStaysOptedOutOne" else "contactsTasks.importStaysOptedOutMany",
        mapOf("count" to grouped(count, locale)),
    )

    /** The server's reason for leaving a row out, in the reader's words where this app knows it. */
    fun reasonLine(reason: String, locale: String? = null): String = when {
        reason == "no phone number" || reason == "invalid phone: (empty)" ->
            AppStrings.translate(locale, "contactsTasks.reasonNoNumber")
        reason.startsWith(BAD_NUMBER) -> AppStrings.translate(
            locale,
            "contactsTasks.reasonBadNumber",
            mapOf("number" to reason.removePrefix(BAD_NUMBER)),
        )
        reason.startsWith("duplicate phone in file") ->
            AppStrings.translate(locale, "contactsTasks.reasonRepeated")
        else -> reason
    }

    /** The number at the end of a reason, for a row without a name. */
    fun numberIn(reason: String): String? = Regex("""\+\d+$""").find(reason)?.value

    private const val BAD_NUMBER = "invalid phone: "

    private fun grouped(count: Int, locale: String?): String =
        String.format(if (locale == MessageLocale.FR_CA) Locale.CANADA_FRENCH else Locale.US, "%,d", count)

    /**
     * The megabyte figure alone.
     *
     * The UNIT lives in the sentence rather than here, because "MB" is "Mo" in
     * French — a number formatted with its unit baked in is a number no
     * catalogue entry can translate.
     */
    private fun megabytes(bytes: Long): String = "${bytes / (1024L * 1024L)}"

    /**
     * What the attestation sheet says.
     *
     * It lives beside the field it guards so the sentence somebody agrees to
     * and the value that gets posted cannot be changed independently of each
     * other — the wording IS the claim, and a claim whose wording drifts from
     * what it authorises is worse than no claim.
     *
     * #228: these are catalogue KEYS, not sentences. `t()` is @Composable and
     * this object is not, so the key travels and the sheet resolves it — the
     * pairing the docblock above is about is preserved, because the key and the
     * field it guards still live in the same object.
     */
    object Copy {
        /**
         * THE CLAIM. Never pre-ticked, on any surface: a consent box that
         * arrives already agreed to is not an attestation, and this is the one
         * control in the app where a smart default would be a lie.
         */
        const val ATTESTATION = "contactsTasks.importAttestation"

        /** The primary action — it opens the file picker, it does not upload. */
        const val CONTINUE = "contactsTasks.importChooseFile"
    }

    /**
     * #248 — what the app says when the server refuses a whole file.
     *
     * That refusal is several sentences of prose written for a person, and this
     * app was putting it in a Snackbar — truncated to a line and a half, gone in
     * four seconds, with no way back to it. The one refusal in the product that
     * somebody MUST read in full was the one they could not.
     */
    object Refusal {
        /**
         * Said above the server's own sentence.
         *
         * "Not imported" rather than "import failed": nothing is broken and
         * nothing landed, and the difference decides whether somebody's next
         * move is to check what arrived or to fix the file.
         */
        const val TITLE = "contactsTasks.importRefusedTitle"

        /** Dismisses. There is nothing to retry until the file or the answer changes. */
        const val CLOSE = "common.close"

        /**
         * The way back into the per-column step, offered only for a file this app
         * managed to read.
         *
         * Several of the server's refusals are answered by declaring the columns
         * differently — no column was declared `phone`, or the wrong one was
         * declared the do-not-text column — and re-picking the file to change one
         * answer is how somebody decides to go and use a laptop instead. It
         * re-opens the same question rather than resending the same answer:
         * every retry is a complete declaration made again by a person.
         */
        const val EDIT_COLUMNS = "contactsTasks.importRefusedEdit"
    }

    /**
     * #248 ROUND 3 — the per-column step. Every column of the file, answered
     * before anything is uploaded.
     *
     * NOT A REVIEW OF WHAT WE DROPPED, which is what round two asked and what
     * made this a defect twice. There is no shape test and no vocabulary deciding
     * which columns are worth asking about, because the two attempts at that
     * question both shipped and both ended with a message delivered to somebody
     * who had said stop. Every column is asked about, including the ones this
     * import recognised and the ones that are empty.
     */
    object Columns {
        const val TITLE = "contactsTasks.importColumnsTitle"

        /** Shown under a column once it is set to "Do not text", and nowhere else. */
        const val DO_NOT_TEXT_NOTE = "contactsTasks.importDoNotTextNote"

        /** Enabled only once every column has an answer. */
        const val CONFIRM = "contactsTasks.importConfirm"

        /** Shown while anything is unanswered, so the disabled button has a reason. */
        const val UNANSWERED_HINT = "contactsTasks.importUnansweredColumns"

        /** Answers what nobody answered yet with "ignore". Under the last one, never above. */
        const val SKIP_THE_REST = "contactsTasks.importSkipTheRest"

        /** On a column the detector didn't recognise, until somebody answers for it. */
        const val NEEDS_ANSWER = "contactsTasks.importNotRecognised"

        /**
         * Said when a person has given two columns the same job. The server
         * refuses that file ("a contact has one"), so catching it here only ever
         * saves a round trip — it cannot let anything through.
         */
        fun duplicateHint(action: String, locale: String? = null): String =
            AppStrings.translate(
                locale,
                "contactsTasks.importDuplicateHint",
                mapOf("answer" to actionLabel(action, locale)),
            )

        /** What an unanswered column's control says. */
        const val CHOOSE = "contactsTasks.importChoose"

        /**
         * What the file calls the column, to be found again in the spreadsheet. One without a name
         * is called by its place, "Column 3", and is asked about like any other.
         */
        fun headerLabel(index: Int, header: String, locale: String? = null): String =
            header.ifBlank {
                AppStrings.translate(
                    locale,
                    "contactsTasks.importColumnNoHeader",
                    mapOf("number" to "${index + 1}"),
                )
            }

        /**
         * What the column holds: one example and how many more there are, or all of them. A count
         * of what is not shown is always there, because somebody is about to say what this means.
         */
        fun exampleLine(values: List<String>, total: Int, isWhole: Boolean, locale: String? = null): String {
            if (values.isEmpty()) return AppStrings.translate(locale, "contactsTasks.importValuesEmpty")
            if (isWhole) {
                val list = values.joinToString(", ")
                return if (total > values.size) "$list\n${valueCeilingNote(values.size, total, locale)}" else list
            }
            if (total <= 1) return values.first()
            return values.first() + AppStrings.translate(
                locale,
                "contactsTasks.importValuesAndMore",
                mapOf("count" to "${total - 1}"),
            )
        }

        /** The control that puts every value a column holds on the screen. */
        fun showAllValuesLabel(total: Int, locale: String? = null): String =
            AppStrings.translate(
                locale,
                "contactsTasks.importShowAllValues",
                mapOf("count" to total.toString()),
            )

        /** The control that puts an expanded column back to its first few values. */
        const val SHOW_FEWER_VALUES_LABEL = "contactsTasks.importShowFewerValues"

        /**
         * What an expanded column says when even the full list is cut.
         *
         * Said rather than left to be inferred, because somebody believing a list
         * is complete when it is not is the same defect as "and more" wearing a
         * longer list. It states the two numbers and stops: how many answers a
         * column has is NOT a rule about what the column means.
         */
        fun valueCeilingNote(shown: Int, total: Int, locale: String? = null): String =
            AppStrings.translate(
                locale,
                "contactsTasks.importValueCeiling",
                mapOf("shown" to shown.toString(), "total" to total.toString()),
            )

        /**
         * What each answer is called. Every action in ImportColumns.ACTIONS has one.
         *
         * Four of the eight reach for the FIELD labels the contact record already
         * uses — a column called "Address" here and "Adresse" on the record it
         * lands in would be two names for one thing.
         */
        fun actionLabel(action: String, locale: String? = null): String = when (action) {
            "phone" -> AppStrings.translate(locale, "contactsTasks.importActionPhone")
            "name" -> AppStrings.translate(locale, "contactsTasks.nameField")
            "first_name" ->
                AppStrings.translate(locale, "contactsTasks.importActionFirstName")
            "last_name" ->
                AppStrings.translate(locale, "contactsTasks.importActionLastName")
            "address" -> AppStrings.translate(locale, "contactsTasks.address")
            "notes" -> AppStrings.translate(locale, "contactsTasks.notesField")
            "other_phone" -> AppStrings.translate(locale, "contactsTasks.importActionOtherPhone")
            "email" -> AppStrings.translate(locale, "contactsTasks.importActionEmail")
            "business_name" -> AppStrings.translate(locale, "contactsTasks.importActionBusinessName")
            "tags" -> AppStrings.translate(locale, "contactsTasks.importActionTags")
            "custom_fields" -> AppStrings.translate(locale, "contactsTasks.importActionCustomFields")
            "opted_out" ->
                AppStrings.translate(locale, "contactsTasks.importActionOptedOut")
            ImportColumns.ACTION_IGNORE ->
                AppStrings.translate(locale, "contactsTasks.importActionIgnore")
            // Never reached while ACTIONS and this function agree, and
            // `ContactImportTest` fails the moment they do not. Printing the raw
            // token beats printing nothing: a mystery blank control is worse to
            // meet than an ugly one.
            else -> action
        }
    }

    /**
     * #248 ROUND 3 — the vCard door's version of the same question.
     *
     * `CATEGORIES:DNC`, a `NOTE` saying they asked us to stop, and a label like
     * `X-ABLabel=DO NOT CALL` on the TEL line are where a .vcf says do-not-text.
     * They are what Apple and Google actually export, and this door had no gate
     * of any kind.
     */
    object Properties {
        const val TITLE = "contactsTasks.importPropertiesTitle"

        /** Shown under a property once it is set to "Do not text", and nowhere else. */
        const val DO_NOT_TEXT_NOTE = "contactsTasks.importDoNotTextCards"

        const val CONFIRM = "contactsTasks.importConfirm"

        const val UNANSWERED_HINT = "contactsTasks.importUnansweredProperties"

        const val CHOOSE = ContactImport.Columns.CHOOSE

        /** What vCard calls a thing, and what a person does. */
        private val NAMES = mapOf(
            "ADR" to "contactsTasks.address",
            "ANNIVERSARY" to "contactsTasks.vcardAnniversary",
            "BDAY" to "contactsTasks.vcardBirthday",
            "CATEGORIES" to "contactsTasks.vcardCategory",
            "EMAIL" to "contactsTasks.importActionEmail",
            "GENDER" to "contactsTasks.vcardGender",
            "GEO" to "contactsTasks.vcardLocation",
            "IMPP" to "contactsTasks.vcardChat",
            "LANG" to "contactsTasks.vcardLanguage",
            "LOGO" to "contactsTasks.vcardLogo",
            "NICKNAME" to "contactsTasks.vcardNickname",
            "NOTE" to "contactsTasks.vcardNote",
            "ORG" to "contactsTasks.importActionBusinessName",
            "PHOTO" to "contactsTasks.vcardPhoto",
            "PRODID" to "contactsTasks.vcardMadeBy",
            "RELATED" to "contactsTasks.vcardRelated",
            "REV" to "contactsTasks.vcardLastChanged",
            "ROLE" to "contactsTasks.vcardRole",
            "TEL" to "contactsTasks.importActionPhone",
            "TITLE" to "contactsTasks.vcardPosition",
            "TZ" to "contactsTasks.vcardTimeZone",
            "UID" to "contactsTasks.vcardCardId",
            "URL" to "contactsTasks.vcardWebsite",
            "X-ABLABEL" to "contactsTasks.vcardHeading",
            "X-ABRELATEDNAMES" to "contactsTasks.vcardRelated",
            "X-SOCIALPROFILE" to "contactsTasks.vcardSocial",
        )

        /**
         * The property in words, where there are any. `TEL;TYPE` is what the phone wrote beside a
         * number. A name only one app uses is shown as the file has it.
         */
        fun nameLabel(property: String, locale: String? = null): String {
            fun words(name: String) = NAMES[name]?.let { AppStrings.translate(locale, it) }
            val name = words(property.substringBefore(';')) ?: return property
            return when (val part = property.substringAfter(';', "")) {
                "" -> name
                "TYPE" -> AppStrings.translate(locale, "contactsTasks.importTypeOf", mapOf("name" to name))
                else -> "$name (${words(part) ?: part})"
            }
        }

        fun actionLabel(action: String, locale: String? = null): String = when (action) {
            VCardProperties.ACTION_IGNORE ->
                AppStrings.translate(locale, "contactsTasks.importPropertyIgnore")
            VCardProperties.ACTION_OPTED_OUT ->
                AppStrings.translate(locale, "contactsTasks.importPropertyOptedOut")
            VCardProperties.ACTION_IMPORT ->
                AppStrings.translate(locale, "contactsTasks.vcardImportDetail")
            else -> action
        }
    }
}

/**
 * Which bulk door an import is going through, with everything that differs
 * between them attached to it: the caps the server enforces, the word it uses
 * to label a skipped entry in its per-row errors, and what importing can and
 * cannot do to somebody who has said STOP.
 */
enum class ContactImportKind(
    /** Rows (CSV) or cards (.vcf) the server accepts in one file. */
    val maxEntries: Int,
    /** Bytes of file text the server accepts in one import. */
    val maxBytes: Long,
    /**
     * How the server's per-entry errors are labelled in the report sheet.
     *
     * #228: a catalogue KEY. A .vcf reports CARD numbers, and a refusal list
     * saying "Row 12" over a vCard import points at a line the file has not —
     * so this stays attached to the KIND, in whatever language it is read in.
     */
    val rowWord: String,
    /** What this door says when the picked file is over its cap. */
    val tooLargeKey: String,
) {
    CSV(
        maxEntries = ContactImport.MAX_ROWS,
        maxBytes = ContactImport.MAX_BYTES,
        rowWord = "contactsTasks.importRowWordRow",
        tooLargeKey = "contactsTasks.importTooLargeCsv",
    ),
    VCARD(
        maxEntries = ContactImport.VCARD_MAX_CARDS,
        maxBytes = ContactImport.VCARD_MAX_BYTES,
        rowWord = "contactsTasks.importRowWordCard",
        tooLargeKey = "contactsTasks.importTooLargeVcard",
    ),
}

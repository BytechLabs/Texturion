package com.loonext.android.core.contacts

import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.model.ImportResult
import com.loonext.android.core.model.MessageLocale
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * #248 — the Kotlin port of `packages/shared/src/contact-import.ts`, checked
 * against the TypeScript itself rather than against numbers typed in here.
 *
 * A test that pins `MAX_ROWS == 2000` proves the port has not changed. It does
 * not prove the port is RIGHT, and the day the shared cap moves it becomes a
 * ceiling holding the port at last month's value — which is exactly how the
 * attestation field came to exist on the server and nowhere else. So the
 * source of truth is read from the repo, the same way `ParityVectorsTest`
 * reads its vectors.
 */
class ContactImportTest {

    /**
     * #228 — the ENGLISH behind a catalogue key.
     *
     * Half of this class asks what a sentence SAYS, and since #228 the copy
     * objects hold keys rather than sentences. Reading the key's English back
     * out of the catalogue keeps every one of those questions intact, and
     * throwing on a missing key means a sentence deleted from the catalogue
     * fails here rather than quietly rendering its own key name on a phone.
     */
    private fun en(key: String): String =
        AppStrings.en[key] ?: throw AssertionError("no English for $key")

    /**
     * Walk UP to the repo root: Gradle runs unit tests from `apps/android/app`,
     * but that is a property of the runner, not a promise.
     */
    private fun sharedSource(): String {
        var dir: File? = File("").absoluteFile
        while (dir != null) {
            val candidate = File(dir, "packages/shared/src/contact-import.ts")
            if (candidate.exists()) return candidate.readText()
            dir = dir.parentFile
        }
        throw AssertionError(
            "packages/shared/src/contact-import.ts not found walking up from " +
                File("").absolutePath,
        )
    }

    /** `export const NAME = "literal";` */
    private fun stringConst(source: String, name: String): String {
        val match = Regex("""const $name\s*=\s*\n?\s*"([^"]*)"""").find(source)
            ?: throw AssertionError("$name is not a string constant in the shared module")
        return match.groupValues[1]
    }

    /**
     * `export const NAME = 2000;` or `= 2 * 1024 * 1024;` or `= OTHER_CONST;`.
     * Products and aliases are both in the shared file, and resolving them here
     * beats asserting against a flattened number nobody can trace back.
     */
    private fun numberConst(source: String, name: String): Long {
        val match = Regex("""const $name\s*=\s*([A-Z0-9_ *]+);""").find(source)
            ?: throw AssertionError("$name is not a numeric constant in the shared module")
        return match.groupValues[1]
            .split("*")
            .map { it.trim() }
            .fold(1L) { product, term ->
                product * (term.toLongOrNull() ?: numberConst(source, term))
            }
    }

    @Test
    fun `the attestation field and value match the shared module`() {
        val source = sharedSource()
        // If either drifts, every import from this app 422s against a field
        // name the UI has no control for — which is precisely what #226 did.
        assertEquals(
            stringConst(source, "CONTACT_IMPORT_CONSENT_FIELD"),
            ContactImport.CONSENT_FIELD,
        )
        assertEquals(
            stringConst(source, "CONTACT_IMPORT_CONSENT_VALUE"),
            ContactImport.CONSENT_VALUE,
        )
    }

    @Test
    fun `the bounds this app prints match the shared module`() {
        val source = sharedSource()
        assertEquals(
            numberConst(source, "CONTACT_IMPORT_MAX_ROWS"),
            ContactImport.MAX_ROWS.toLong(),
        )
        assertEquals(numberConst(source, "CONTACT_IMPORT_MAX_BYTES"), ContactImport.MAX_BYTES)
        assertEquals(
            numberConst(source, "VCARD_IMPORT_MAX_CARDS"),
            ContactImport.VCARD_MAX_CARDS.toLong(),
        )
        assertEquals(numberConst(source, "VCARD_IMPORT_MAX_BYTES"), ContactImport.VCARD_MAX_BYTES)
    }

    @Test
    fun `each import kind carries the bounds the server enforces for it`() {
        assertEquals(ContactImport.MAX_ROWS, ContactImportKind.CSV.maxEntries)
        assertEquals(ContactImport.MAX_BYTES, ContactImportKind.CSV.maxBytes)
        assertEquals(ContactImport.VCARD_MAX_CARDS, ContactImportKind.VCARD.maxEntries)
        assertEquals(ContactImport.VCARD_MAX_BYTES, ContactImportKind.VCARD.maxBytes)
    }

    @Test
    fun `an unattested import posts no consent field at all`() {
        // Fail CLOSED, and fail on the SERVER: the app never decides locally
        // that consent is unnecessary, it simply declines to make the claim.
        assertEquals(
            emptyList<Pair<String, String>>(),
            ContactImport.csvFields(false, emptyList()),
        )
        assertEquals(
            emptyList<Pair<String, String>>(),
            ContactImport.vcardFields(false, emptyList()),
        )
    }

    @Test
    fun `an attested import posts exactly the field the server demands`() {
        assertEquals(
            listOf(ContactImport.CONSENT_FIELD to ContactImport.CONSENT_VALUE),
            ContactImport.csvFields(true, emptyList()),
        )
        // The server accepts the literal "true" and nothing else — a value that
        // could also be "false" is a field, not an attestation.
        assertEquals("true", ContactImport.CONSENT_VALUE)
    }

    @Test
    fun `the two declaration fields match the shared module`() {
        // #248 round 3. If either drifts, every declaration is posted under a
        // name the server does not read — and since the gate is unconditional,
        // that is not a degraded import, it is no import at all.
        val source = sharedSource()
        assertEquals(
            stringConst(source, "CONTACT_IMPORT_COLUMN_FIELD"),
            ContactImport.COLUMN_FIELD,
        )
        assertEquals(
            stringConst(source, "CONTACT_IMPORT_VCARD_PROPERTY_FIELD"),
            ContactImport.VCARD_PROPERTY_FIELD,
        )
    }

    @Test
    fun `round two's acknowledgement field is gone from both sides`() {
        // It was sent only for the columns the server had just complained about,
        // so the shortest path to a 200 was: post, read the column names out of
        // the 422, post again. Two round trips and no human — demonstrated live.
        // A complete declaration removes the loop rather than policing it.
        assertFalse(sharedSource().contains("REVIEWED_COLUMN"))
        assertFalse(
            readMainSource("core/contacts/ContactImport.kt").contains("REVIEWED_COLUMN_FIELD"),
        )
    }

    @Test
    fun `a declaration is posted once per column, under a repeated name`() {
        // The field is REPEATED — a header may contain anything, commas and
        // colons included, so there is no delimiter to get wrong — and a Map
        // cannot say a name twice. That is why these are pairs: the shape this
        // app posted in until #248 could not have expressed the answer at all.
        val columns = listOf("0:phone:Phone", "1:ignore:Region, EU", "2:opted_out:Do: Not Call")
        val fields = ContactImport.csvFields(true, columns)
        assertEquals(
            listOf(ContactImport.CONSENT_FIELD to ContactImport.CONSENT_VALUE) +
                columns.map { ContactImport.COLUMN_FIELD to it },
            fields,
        )
        assertEquals(
            "every column must survive, under one repeated field name",
            3,
            fields.count { it.first == ContactImport.COLUMN_FIELD },
        )
    }

    @Test
    fun `the vCard door posts its properties under its own field`() {
        // Two field names because they are two different questions. A `column`
        // posted at the vCard door would be read by nothing and the cards'
        // CATEGORIES would go undeclared.
        val fields = ContactImport.vcardFields(true, listOf("CATEGORIES:opted_out", "NOTE:ignore"))
        assertEquals(
            listOf(
                ContactImport.CONSENT_FIELD to ContactImport.CONSENT_VALUE,
                ContactImport.VCARD_PROPERTY_FIELD to "CATEGORIES:opted_out",
                ContactImport.VCARD_PROPERTY_FIELD to "NOTE:ignore",
            ),
            fields,
        )
        assertTrue(fields.none { it.first == ContactImport.COLUMN_FIELD })
    }

    @Test
    fun `neither declaration can be defaulted`() {
        // THE safety property of these two functions, and it is enforced by the
        // compiler rather than by this assertion — there is no overload to call
        // without an answer. The assertion is on the SOURCE because a default
        // added later would compile, pass every other test here, and put the
        // silent case back: a caller reaching the import route with nobody
        // having said what the file contains.
        val source = readMainSource("core/contacts/ContactImport.kt")
        for (signature in listOf("columns: List<String>", "properties: List<String>")) {
            assertTrue("$signature is gone", source.contains(signature))
            assertFalse(
                "$signature must not gain a default — see the docblock",
                source.contains("$signature = "),
            )
        }
        assertFalse(
            "and neither may `attested`, for the same reason",
            source.contains("attested: Boolean = "),
        )
    }

    /** This module's own source, for the assertions a value cannot express. */
    private fun readMainSource(relative: String): String {
        val bases = listOf(
            "src/main/kotlin/com/loonext/android",
            "app/src/main/kotlin/com/loonext/android",
            "apps/android/app/src/main/kotlin/com/loonext/android",
        )
        for (base in bases) {
            val file = File(File(base), relative)
            if (file.exists()) return file.readText()
        }
        throw AssertionError("source not found: $relative (cwd=${File(".").absolutePath})")
    }

    @Test
    fun `the overflow line counts what the server said, not what fitted`() {
        // #248 round 2 (B5/B8): the refusal count and the refusal list are two
        // facts, and until the count stopped always being zero they could never
        // disagree. A screen printing "40 refused" over five rows with nothing
        // saying the rest existed is the failure this closes, and every refused
        // row names a person this workspace must not text.
        assertEquals("…and 35 more.", ContactImport.overflowLine(total = 40, listed = 5))
        assertNull("a whole list needs no line", ContactImport.overflowLine(total = 5, listed = 5))
        // Never negative, never "…and -3 more." — a list longer than its count
        // is a server bug, and inventing an apology for it helps nobody.
        assertNull(ContactImport.overflowLine(total = 2, listed = 5))
        assertNull(ContactImport.overflowLine(total = 0, listed = 0))
    }

    @Test
    fun `a column's values are shown so it can be recognised`() {
        // THE reason this screen exists. A header alone is often not enough —
        // "Status" means nothing until you see it holds `active` and
        // `unsubscribed`, and at that point the answer is obvious and the
        // opposite of the one a skimmer would give.
        val values = listOf("active", "unsubscribed")
        assertEquals("active, and 1 more", ContactImport.Columns.exampleLine(values, 2, isWhole = false))
        assertEquals("active, unsubscribed", ContactImport.Columns.exampleLine(values, 2, isWhole = true))
        // The list is cut for a file with thousands of answers, and says so.
        val cut = ContactImport.Columns.exampleLine(values, 900, isWhole = true)
        assertTrue(cut, cut.contains("Showing 2 of the 900"))
        // An empty column is still asked about, so it says that it is empty.
        val empty = ContactImport.Columns.exampleLine(emptyList(), 0, isWhole = false)
        assertTrue(empty, empty.contains("empty"))
    }

    @Test
    fun `every answer a column may carry has a label of its own`() {
        // A control offering a raw `first_name` is a control nobody can read, and
        // two options sharing a label is a control nobody can use.
        val labels = ImportColumns.ACTIONS.map { ContactImport.Columns.actionLabel(it) }
        assertEquals("no two answers may read the same", labels.size, labels.toSet().size)
        for ((action, label) in ImportColumns.ACTIONS.zip(labels)) {
            assertTrue(action, label.isNotBlank())
            assertFalse("$action is printed raw", label == action)
        }
        // The two consequential ones say what they DO, in the words somebody
        // looking at a spreadsheet column would use.
        assertEquals("Do not text", ContactImport.Columns.actionLabel(ImportColumns.FIELD_OPTED_OUT))
        assertTrue(
            ContactImport.Columns.actionLabel(ImportColumns.ACTION_IGNORE)
                .lowercase()
                .contains("ignore"),
        )
    }

    @Test
    fun `a column without a header is called by its place`() {
        // A nameless column is asked about like any other. Round two withheld
        // these because its field matched columns BY NAME and no answer would
        // work; the declaration is by index, so there is now an answer — which is
        // what lets a cell past the end of the header row be accounted for.
        assertEquals("Column 3 (no header)", ContactImport.Columns.headerLabel(2, ""))
        assertEquals("Column 1 (no header)", ContactImport.Columns.headerLabel(0, "   "))
        assertEquals("Do Not Call", ContactImport.Columns.headerLabel(0, "Do Not Call"))
    }

    @Test
    fun `a field claimed twice is named before the server has to refuse it`() {
        // "a contact has one" — the server's own words. Catching it on the sheet
        // only ever SAVES a round trip; it cannot let anything through, which is
        // why a form check here is not a gate here.
        val hint = ContactImport.Columns.duplicateHint("phone")
        assertTrue(hint, hint.contains(ContactImport.Columns.actionLabel("phone")))
        assertTrue(hint, hint.contains("Two columns"))
    }

    @Test
    fun `every answer of the vCard sheet has words of its own`() {
        val labels = VCardProperties.ACTIONS.map { ContactImport.Properties.actionLabel(it) }
        assertEquals(labels.size, labels.toSet().size)
        for ((action, label) in VCardProperties.ACTIONS.zip(labels)) {
            assertFalse("$action is printed raw", label == action)
        }
    }

    @Test
    fun `every printed figure is derived from the bounds, not typed`() {
        val csvMb = ContactImport.MAX_BYTES / (1024L * 1024L)
        val vcardMb = ContactImport.VCARD_MAX_BYTES / (1024L * 1024L)

        // The two doors have different caps, so the two sentences must differ —
        // a copy-paste that quoted the CSV cap at a vCard would promise a file
        // the server refuses, at the exact moment a new crew is least patient.
        assertTrue(
            ContactImport.tooLargeMessage(ContactImportKind.CSV).contains("$csvMb MB"),
        )
        assertTrue(
            ContactImport.tooLargeMessage(ContactImportKind.VCARD).contains("$vcardMb MB"),
        )
        assertEquals(
            "A CSV or vCard file, up to ${ContactImport.MAX_ROWS / 1000},000 people.",
            ContactImport.limitsLine(),
        )
        assertTrue(
            "one sentence for both kinds of file, so its number must hold for both",
            ContactImportKind.entries.all { it.maxEntries >= ContactImport.MAX_ROWS },
        )
    }

    @Test
    fun `the kind of file is worked out from what is in it`() {
        fun kind(name: String, text: String = "") = ContactImport.kindOf(name, text.toByteArray())
        assertEquals(ContactImportKind.VCARD, kind("contacts.vcf"))
        assertEquals(ContactImportKind.VCARD, kind("Contacts.VCARD"))
        assertEquals(ContactImportKind.CSV, kind("crew.csv", "Phone,Name\n+14165550100,Ann"))
        // A file passed on by a phone often arrives without its ending.
        assertEquals(ContactImportKind.VCARD, kind("document", "\uFEFF\r\nbegin:vcard\nVERSION:3.0"))
        assertEquals(ContactImportKind.CSV, kind("document", "Phone,Name"))
        assertEquals(ContactImportKind.CSV, kind("empty"))
    }

    @Test
    fun `the result is one line and leaves out what did not happen`() {
        assertEquals("41 added, 3 updated", ContactImport.resultLine(41, 3))
        assertEquals("1 added", ContactImport.resultLine(1, 0))
        assertEquals("3 updated", ContactImport.resultLine(0, 3))
        assertEquals("Nobody was added", ContactImport.resultLine(0, 0))
        assertEquals("41 ajoutés, 3 mis à jour", ContactImport.resultLine(41, 3, "fr-CA"))
    }

    @Test
    fun `a card's property is called what a person calls it`() {
        assertEquals("Note", ContactImport.Properties.nameLabel("NOTE"))
        assertEquals("Birthday", ContactImport.Properties.nameLabel("BDAY"))
        assertEquals("Site Web", ContactImport.Properties.nameLabel("URL", MessageLocale.FR_CA))
        assertEquals("Phone number (Heading)", ContactImport.Properties.nameLabel("TEL;X-ABLABEL"))
        assertEquals("Category", ContactImport.Properties.nameLabel("CATEGORIES"))
        assertEquals("Phone number type", ContactImport.Properties.nameLabel("TEL;TYPE"))
        assertEquals("Phone number (X-LABEL)", ContactImport.Properties.nameLabel("TEL;X-LABEL"))
        // One only its own app knows is shown as the file has it.
        assertEquals("X-SPAM;TYPE", ContactImport.Properties.nameLabel("X-SPAM;TYPE"))
    }

    @Test
    fun `people who had asked to stop are counted, and never called refused`() {
        // They were imported. The file's own word for the row was the only thing refused.
        assertEquals("1 stays opted out", ContactImport.staysOptedOutTitle(1))
        assertEquals("40 stay opted out", ContactImport.staysOptedOutTitle(40))
        assertEquals("1 reste désabonné", ContactImport.staysOptedOutTitle(1, MessageLocale.FR_CA))
        assertEquals("2 restent désabonnés", ContactImport.staysOptedOutTitle(2, MessageLocale.FR_CA))
    }

    @Test
    fun `the reasons this app knows are said in the reader's words`() {
        assertEquals("No phone number", ContactImport.reasonLine("no phone number"))
        assertEquals("No phone number", ContactImport.reasonLine("invalid phone: (empty)"))
        assertEquals("12 isn't a US or Canada number", ContactImport.reasonLine("invalid phone: 12"))
        assertEquals(
            "Même numéro qu'un autre dans le fichier",
            ContactImport.reasonLine("duplicate phone in file: +14165550100", MessageLocale.FR_CA),
        )
        assertEquals("something new", ContactImport.reasonLine("something new"))
        assertEquals("+14165550100", ContactImport.numberIn("already opted out: +14165550100"))
        assertNull(ContactImport.numberIn("no phone number"))
    }

    private fun result(vararg rows: Int) = ImportResult(
        imported = 0,
        updated = 0,
        skipped = rows.size,
        errors = rows.map { ImportResult.ImportRowError(it, "no phone number") },
    )

    @Test
    fun `a row is found by the number the server gives it`() {
        // The server counts the header as 1 and a blank line like any other.
        val csv = "Mobile,Last,First\n+14165550100,Reyes,Dana\n\n,Nair,Priya\n12,,\n,,"
        val names = ImportNames.of(
            ContactImportKind.CSV,
            csv.toByteArray(),
            listOf("0:phone:Mobile", "1:last_name:Last", "2:first_name:First"),
            result(4, 5, 6),
        )
        assertEquals(mapOf(4 to "Priya Nair", 5 to "12"), names)
    }

    @Test
    fun `a card goes by its own name, even written in codes`() {
        val vcf = """
            BEGIN:VCARD
            FN:Reyes\, Dana
            END:VCARD
            BEGIN:VCARD
            FN;ENCODING=QUOTED-PRINTABLE:Ren=C3=A9
            END:VCARD
            BEGIN:VCARD
            TEL:12
            END:VCARD
        """.trimIndent()
        assertEquals(
            mapOf(1 to "Reyes, Dana", 2 to "René"),
            ImportNames.of(ContactImportKind.VCARD, vcf.toByteArray(), emptyList(), result(1, 2, 3)),
        )
    }
}

package com.loonext.android.features.contacts

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/**
 * #248 — the shape of the import flow, lint-checked in the `ImeContractLintTest`
 * idiom, because Compose UI is not unit-testable in this module.
 *
 * The wire tests prove the app CAN post an attestation and a declaration. These
 * prove it can only do so because somebody answered: one call opens the file
 * picker and the consent sheet gates it; a picked file becomes a QUESTION rather
 * than an upload; and neither declaration sheet will hand anything to the wire
 * while one column or one property is still unanswered.
 *
 * Guards the compiler cannot express, so they are written down as lints. The
 * failure they exist to prevent is not a crash — it is an import that quietly
 * answers on behalf of somebody who never saw the column.
 *
 * READ EACH ASSERTION AGAINST ONE COMPOSABLE, not the whole file (see
 * [composable]). The two declaration sheets are deliberately alike, and a
 * `contains` over the file was satisfied by the wrong one of them — proved by a
 * mutation that disabled the column sheet's gate while this class stayed green.
 */
class ImportConsentGateTest {

    private val source: String by lazy { readMainSource("features/contacts/ContactsTab.kt") }

    /**
     * The screen's CODE, with its comment lines removed.
     *
     * Every assertion here reads this rather than the raw file, because a lint a
     * COMMENT can satisfy is a lint that goes on passing over deleted code — and
     * this class exists precisely because the Compose it guards cannot be run.
     *
     * Proved by its own first run: `attested = true` appears in a docblock, and
     * counting the raw file found three places the consent claim is made where
     * the code makes it in two.
     */
    private val tab: String by lazy {
        source
            .lines()
            .filterNot { line ->
                val trimmed = line.trimStart()
                trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")
            }
            .joinToString("\n")
    }

    @Test
    fun `there is exactly one door to the file picker, and it is behind the sheet`() {
        val launches = Regex("""importLauncher\.launch\(""").findAll(tab).count()
        assertEquals(
            "ContactsTab must open the import picker from ONE place (pickImportFile). " +
                "A second launch site is a path from a menu tap to somebody else's " +
                "phone numbers that never asks the consent question (#248).",
            1,
            launches,
        )
        val gate = tab.indexOf("fun pickImportFile(")
        assertTrue("pickImportFile is gone — the single picker door", gate >= 0)
        assertTrue(
            "the picker launch must live inside pickImportFile",
            tab.indexOf("importLauncher.launch(") > gate,
        )
    }

    @Test
    fun `the attestation sheet is mounted and is what unlocks the picker`() {
        assertTrue(
            "ImportConsentSheet must be mounted, not merely defined",
            Regex("""ImportConsentSheet\(""").findAll(tab).count() >= 2,
        )
        // EVERY button that starts an import, not merely the first one found: the
        // menu has one and the empty list has another, and a bypass wired into
        // either is a bypass.
        val doors = Regex("""contactsTasks\.importContacts""").findAll(tab).count()
        val asks = Regex("""askingConsent = true""").findAll(tab).count()
        assertTrue("nothing starts an import at all", asks >= 1)
        assertEquals("each of the ${doors} places that name the import must ask first (#248)", 2, asks)
        // And the picker opens from exactly ONE place: the sheet's confirm.
        val callSites = Regex("""(?<!fun )pickImportFile\(""").findAll(tab).count()
        assertEquals("pickImportFile must be called once, by the sheet", 1, callSites)
        assertTrue(
            "the sheet's confirm must be the thing that opens the picker",
            Regex("""onAttested = \{\s*askingConsent = false\s*pickImportFile\(\)""").containsMatchIn(tab),
        )
    }

    @Test
    fun `the consent box starts unticked and gates the confirm button`() {
        // A pre-ticked consent box is not an attestation. This is the one
        // control in the app where a smart default would be a claim made on
        // behalf of somebody who is not in the room.
        assertTrue(
            "the attestation checkbox must start unticked",
            tab.contains("var attested by remember { mutableStateOf(false) }"),
        )
        assertTrue(
            "Continue must be disabled until the box is ticked",
            tab.contains("Button(enabled = attested, onClick = onAttested)"),
        )
    }

    @Test
    fun `the report sheet says which rows the attestation could not cover`() {
        // #248: the server refuses the attestation over a standing STOP and
        // reports what it refused. A workspace that never sees that is back to
        // a silent refusal — which is the same defect as manufacturing the
        // consent, discovered a year later by somebody reading the audit row.
        // #228: the sentence takes the reader's language as a trailing argument
        // and the call now wraps, so the needle is a regex that stops at the
        // FIGURE — which is the half this assertion has always been about.
        assertTrue(
            "the COUNT must be shown, derived from the server's number",
            Regex("""ContactImport\.staysOptedOutTitle\(\s*result\.consent_refused""")
                .containsMatchIn(tab),
        )
        assertTrue(
            "the localized compliance sentence must reach the screen — it is " +
                "the only place the consequence is spelled out",
            tab.contains("contactsTasks.importAskedToStop"),
        )
        assertTrue(
            "and WHICH rows: 'how many' without 'which of them' is a number " +
                "nobody can act on",
            tab.contains("result.consent_refusals"),
        )
    }

    @Test
    fun `people who stay opted out are never reported as left out`() {
        // These rows were IMPORTED. The server named the field separately for
        // exactly this reason, and either of the two easy mistakes here tells
        // the workspace those people never arrived.
        val counts = Regex("""ContactImport\.resultLine\(([^)]*)\)""").find(tab)?.groupValues?.get(1).orEmpty()
        assertTrue("the result line is gone", counts.contains("result.imported"))
        assertFalse(
            "the refusal count must stay OUT of the line that says what happened: " +
                "those rows are already inside `imported` (#248)",
            counts.contains("consent_refused"),
        )
        val refusalAt = tab.indexOf("result.consent_refusals")
        val skippedAt = tab.indexOf(""""contactsTasks.importLeftOut"""")
        assertTrue("the refusal block is gone", refusalAt > 0)
        assertTrue("the list of rows left out is gone", skippedAt > 0)
        assertTrue(
            "the refusal must read BEFORE the rows left out: a skipped row is " +
                "fixed by editing the file, a refusal is a standing carrier " +
                "fact about somebody now in the contact list",
            refusalAt < skippedAt,
        )
    }

    @Test
    fun `every row list labels rows the way their door labels them`() {
        // A .vcf reports CARD numbers. A list that said "Row 12" over a vCard
        // import would point at a line that does not exist in the file. Every list
        // is one composable that takes the report, and it takes the word from it.
        val lists = Regex("""ImportRowList\(\s*rows = """).findAll(tab).count()
        assertEquals("a list for each of the three kinds of row", 3, lists)
        val rowList = composable("ImportRowList")
        assertTrue(
            "the label must come from the KIND, never a hardcoded word",
            rowList.contains("t(report.kind.rowWord)"),
        )
        assertTrue("and a person's name goes before it", rowList.contains("report.names[row.row]"))
    }

    // ------------------------------------- #248 round 3: the declaration step

    @Test
    fun `there is one upload door, and one place the attestation is claimed`() {
        // Three ways now reach the import routes: a declared CSV, a declared
        // .vcf, and a file this app could not read going up undeclared. All of
        // them go through `upload`, and `attested = true` lives only inside it —
        // a second call site anywhere else is a second way to make somebody
        // else's consent claim, which is the whole of #226 and #248.
        val upload = tab.indexOf("suspend fun upload(")
        val afterUpload = tab.indexOf("val importLauncher", upload)
        assertTrue("the single upload door is gone", upload > 0)
        for (call in listOf("mutations.importCsv(", "mutations.importVcard(")) {
            val sites = Regex(Regex.escape(call)).findAll(tab).map { it.range.first }.toList()
            assertEquals("$call must be called from exactly one place", 1, sites.size)
            assertTrue(
                "$call must live inside upload()",
                sites.single() in (upload + 1) until afterUpload,
            )
        }
        val claims = Regex("""attested = true""").findAll(tab).map { it.range.first }.toList()
        assertEquals("one claim per door, and only inside upload()", 2, claims.size)
        assertTrue(claims.all { it in (upload + 1) until afterUpload })
    }

    @Test
    fun `a picked file becomes a question, not an upload`() {
        // THE round-3 change on this screen. Round two uploaded first and asked
        // afterwards, only about the columns a shape test had decided were
        // suspicious — and the shape test had an outside, which three verifiers
        // stood in while messages went out to people who had said stop.
        //
        // The picker's callback must hand a CSV to the column sheet. It may hand
        // it straight to `upload` only in the two cases where there is no
        // question to ask, and both of those end in a refusal the server writes.
        val picked = tab.substringAfter("val importLauncher").substringBefore("fun pickImportFile(")
        assertTrue(
            "a picked CSV must reach the per-column step",
            picked.contains("columnStep = ColumnStep("),
        )
        assertTrue(
            "and a picked .vcf must reach the property step",
            picked.contains("propertyStep = PropertyStep("),
        )
        assertTrue(
            "the columns must be read from the FILE, before anything is posted",
            picked.contains("ImportColumns.plan(bytes)"),
        )
        assertTrue(
            "and the vCard's properties likewise",
            picked.contains("VCardProperties.review(bytes)"),
        )
        // Every upload straight from the picker must be an EMPTY declaration —
        // this app declaring something on a person's behalf is the one thing the
        // mechanism forbids, and `emptyList()` is refused by the server for any
        // file that has columns.
        // The whole tail of the line, not a bracket-bounded slice: `emptyList()`
        // contains a `)`, so a lazier capture stops inside the argument and would
        // read `upload(kind, name, bytes, everythingIgnored())` as a pass.
        val uploads = Regex("""upload\(kind, name, bytes, ([^\n]*)""").findAll(picked).toList()
        assertTrue("the picker no longer uploads at all", uploads.isNotEmpty())
        for (call in uploads) {
            assertEquals(
                "an upload straight from the picker must declare NOTHING (#248)",
                "emptyList())",
                call.groupValues[1].trim(),
            )
        }
    }

    @Test
    fun `the row cap is checked before the columns are`() {
        // The server refuses an over-cap file on its row count before it looks at
        // a single column, so asking about twelve columns first would collect
        // twelve answers and throw them away. A courtesy, never a gate: both
        // branches of this end at the server, and one of them cannot import.
        val picked = tab.substringAfter("val importLauncher").substringBefore("fun pickImportFile(")
        val cap = picked.indexOf("plan.rowCount > ContactImport.MAX_ROWS")
        val ask = picked.indexOf("columnStep = ColumnStep(")
        assertTrue("the row cap is not compared at all", cap > 0)
        assertTrue("the cap must be read before the sheet is opened", cap < ask)
        // Against the SHIPPED constant, never a literal — a phone enforcing a
        // different number from the server is the class #248 opened with.
        assertFalse(
            "the cap must not be typed into this screen",
            Regex("""rowCount > \d""").containsMatchIn(picked),
        )
    }

    /**
     * The body of ONE composable, so a guard cannot be satisfied by its neighbour.
     *
     * Written because it was: the two declaration sheets carry the same
     * `enabled = complete,` line, and a `tab.contains` of it passed happily while
     * the column sheet's own gate was replaced with `enabled = true`. A mutation
     * run is what turned that up, and it is the second time in this issue that a
     * guard has been satisfied by a copy of the thing it was watching.
     */
    private fun composable(name: String): String {
        val start = tab.indexOf(" fun $name(")
        assertTrue("$name is gone from this screen", start > 0)
        val next = tab.indexOf("\n@Composable", start + 1)
        return if (next == -1) tab.substring(start) else tab.substring(start, next)
    }

    @Test
    fun `every column is answered before the file can go up`() {
        // The sheet's confirm is gated on `complete`, and `complete` counts
        // answers against the file's own column count. Nothing may reach the wire
        // while a column is unanswered.
        val sheet = composable("ImportColumnsSheet")
        assertTrue(
            "the confirm must require every column, not merely some",
            sheet.contains("answered == columns.size"),
        )
        assertTrue(
            "the confirm button must be gated on that",
            sheet.contains("enabled = complete,"),
        )
        assertTrue(
            "the count must come from the file's columns",
            sheet.contains("columns.count { answers[it.index] != null }"),
        )
    }

    @Test
    fun `the vCard sheet is gated exactly as hard as the column sheet`() {
        // The door that had no gate at all is the one nobody thinks to guard, and
        // it survived a mutation for precisely that reason: `enabled = complete`
        // was asserted once, for the whole file, and the column sheet's copy of
        // the line answered for both.
        val sheet = composable("ImportPropertiesSheet")
        assertTrue(
            "every property the cards carry must be answered",
            sheet.contains("answers.size == properties.size"),
        )
        assertTrue("and the confirm gated on it", sheet.contains("enabled = complete,"))
    }

    @Test
    fun `an unanswered column is left out of the declaration, never ignored for them`() {
        // Defence behind the gate above, and the reason it is worth having: if
        // `complete` is ever wrong — which a mutation proved it can silently
        // become — an unanswered column must reach the server UNDECLARED, so the
        // file is refused. An `?: ignore` fallback would instead dismiss a column
        // nobody looked at, which is the whole defect of #248 rebuilt one layer
        // further in.
        for (sheet in listOf("ImportColumnsSheet", "ImportPropertiesSheet")) {
            val body = composable(sheet)
            assertTrue(
                "$sheet must drop unanswered entries rather than default them",
                body.contains("mapNotNull"),
            )
            assertFalse(
                "$sheet must not supply an answer on somebody's behalf",
                body.contains("?: ImportColumns.ACTION_IGNORE") ||
                    body.contains("?: VCardProperties.ACTION_IGNORE"),
            )
        }
    }

    @Test
    fun `nothing may answer a column except a person choosing`() {
        // The round-2 defect rebuilt would look exactly like another writer here,
        // such as a retry that re-sends what the last attempt said.
        val writes = Regex("""[^.\w]answers = (.*)""").findAll(tab).map { it.groupValues[1] }.toList()
        assertEquals(
            "two writers per sheet: one column's choice, keyed by that column's own " +
                "index and never by its place in the sheet, and \"Skip the rest\"",
            listOf(
                "answers + (column.index to it) },",
                "ImportColumns.skipTheRest(columns.map { it.index }, answers)",
                "answers + (property.name to it) },",
                "ImportColumns.skipTheRest(properties.map { it.name }, answers)",
            ),
            writes,
        )
    }

    @Test
    fun `the rest can be skipped only from under the last column`() {
        // D123 asks that a column's values are seen before somebody dismisses it.
        // A phone can't show twelve columns at once, so the button is where a
        // person gets to by going past every one, and it is gone when a single
        // column is left.
        for (sheet in listOf("ImportColumnsSheet", "ImportPropertiesSheet")) {
            val body = composable(sheet)
            assertEquals("$sheet offers it once", 1, Regex("""SkipTheRest\(""").findAll(body).count())
            assertTrue(
                "$sheet must offer it under the list, never above it",
                body.indexOf("SkipTheRest(") > body.indexOf("RowDivider()"),
            )
            assertFalse("and never pinned in view", body.contains("footer"))
        }
        assertTrue(composable("SkipTheRest").contains("if (unanswered < 2) return"))
    }

    @Test
    fun `the columns arrive pre-answered only where something was recognised`() {
        // A screen that arrives fully answered is a screen nobody reads, and
        // "nobody read it" is how a Do Not Call column was dropped in silence
        // twice. The detector's guesses are pre-filled — they are shown, beside
        // their values, and every one can be changed — and the rest are blank.
        assertTrue(
            "the sheet must seed from the plan's own guess",
            composable("ImportColumnsSheet")
                .contains("columns.associate { it.index to it.guess }"),
        )
        // The guess must not be laundered into an answer on the way in.
        assertFalse(
            "an unrecognised column must not arrive pre-ignored",
            tab.contains("it.guess ?: ImportColumns.ACTION_IGNORE"),
        )
    }

    @Test
    fun `every column of the file is drawn, from the one list that covers it`() {
        // THE SHIP BLOCKER, on this client. The web wizard rendered only the
        // columns nobody had answered, so a file the detector understood end to
        // end put NOTHING on the screen and posted `2:notes:Notes` for a column
        // reading "DO NOT CALL - asked us to stop".
        //
        // This screen drew both groups — until it did not. Deleting one of the
        // two `section(...)` calls reproduced that defect exactly and survived all
        // 1407 tests in this app, which is why the file's columns now reach the
        // cards through ONE function that a unit test can run over
        // (`ImportColumns.sheetRows`, proved in ImportColumnsTest) and through
        // ONE loop here.
        val sheet = composable("ImportColumnsSheet")
        assertEquals(
            "there must be exactly one place a column becomes a row — a second " +
                "one is a second thing that can be deleted",
            1,
            Regex("""ImportFieldRow\(""").findAll(sheet).count(),
        )
        // THE WHOLE LOOP HEADER, closing brace included. A `contains` of just
        // `sheetRows(columns)` is satisfied by
        // `sheetRows(columns).filter { it.guess == null }`, which IS the
        // wizard's defect — the guard has to pin the end of the expression, not
        // its beginning.
        assertTrue(
            "the loop must run over the whole file and nothing narrower",
            sheet.contains("for (column in ImportColumns.sheetRows(columns)) {"),
        )
        // And the same at the other end: nothing may narrow `columns` before it
        // gets there either. `filter` is how the wizard's defect is spelled;
        // `take`/`drop` are how somebody shortening a long sheet would spell it.
        for (narrowing in listOf("filter", "take", "drop", "first", "distinctBy")) {
            assertFalse(
                "the sheet must not narrow the file's columns: columns.$narrowing",
                Regex("""columns\s*\.\s*$narrowing\s*[({]""").containsMatchIn(sheet),
            )
        }
    }

    @Test
    fun `the columns are read before the button that sends them`() {
        // Position is load-bearing and nothing else pins it. The sheet is one
        // scroll, so reaching Import on a wide file means the whole list has gone
        // past somebody's eyes; a confirm above the cards is a file sent by
        // somebody who never scrolled, and the single tap this screen allows for
        // a fully recognised file stops being defensible the moment that is true.
        val sheet = composable("ImportColumnsSheet")
        val rows = sheet.indexOf("ImportFieldRow(")
        val confirm = sheet.indexOf("ContactImport.Columns.CONFIRM")
        assertTrue("the rows are gone from the sheet", rows > 0)
        assertTrue("the confirm is gone from the sheet", confirm > 0)
        assertTrue("every column must be drawn before the button", rows < confirm)
    }

    @Test
    fun `what "do not text" does is said when a column is set to it`() {
        // Only then: a paragraph over every file is a paragraph nobody reads.
        val sheet = composable("ImportColumnsSheet")
        assertTrue(
            sheet.contains(
                "note = t(ContactImport.Columns.DO_NOT_TEXT_NOTE).takeIf { action == ImportColumns.FIELD_OPTED_OUT },",
            ),
        )
        assertTrue(
            composable("ImportPropertiesSheet").replace(Regex("\\s+"), " ").contains(
                "note = t(ContactImport.Properties.DO_NOT_TEXT_NOTE) " +
                    ".takeIf { action == VCardProperties.ACTION_OPTED_OUT },",
            ),
        )
    }

    @Test
    fun `each column is shown with its values and its position`() {
        // The whole design rests on somebody SEEING "DO NOT CALL" before they
        // dismiss the column holding it. A sheet that showed only header names
        // would be asking the question without showing the answer.
        val sheet = composable("ImportColumnsSheet")
        val row = composable("ImportFieldRow")
        assertTrue(
            "the row must be given everything the column holds",
            sheet.contains("values = column.values,") && sheet.contains("total = column.total,"),
        )
        assertTrue(
            "one value on screen, and the ones it does not print counted",
            row.contains("ContactImport.Columns.exampleLine(values, total, isWhole = showAll"),
        )
        assertTrue(
            "and reachable",
            row.contains("ContactImport.Columns.showAllValuesLabel(total") && row.contains("showAll = !showAll"),
        )
        assertTrue(
            "and its header exactly as the file spelled it, or its place when it has none",
            sheet.contains("ContactImport.Columns.headerLabel(column.index, column.header"),
        )
    }

    @Test
    fun `the declaration posted is built from the file, by index`() {
        // Built from the plan's own columns and their own headers, so the
        // declaration always describes the file actually attached — the server
        // checks that, and a mismatch refuses the whole upload.
        assertTrue(
            "the declaration must be formatted by the shared port",
            tab.contains("ImportColumns.format("),
        )
        assertTrue(tab.contains("index = column.index,"))
        assertTrue(tab.contains("header = column.header,"))
        assertTrue(
            "and the vCard door likewise",
            tab.contains("VCardProperties.format("),
        )
    }

    @Test
    fun `a refused file reaches a sheet, chosen by the error CODE`() {
        // The refusal is several sentences: what is wrong, why nothing was
        // imported, and the way out. A Snackbar truncates that to a line and a
        // half and takes it away again — so the one refusal in this product
        // somebody MUST read in full was the one they could not.
        assertTrue(
            "the refusal must be recognised by its structural code",
            tab.contains("ApiErrorCode.VALIDATION_FAILED"),
        )
        assertTrue(
            "a refused file must open the sheet",
            tab.contains("importRefusal = ImportRefusal("),
        )
        assertTrue(
            "ImportRefusedSheet must be mounted, not merely defined",
            Regex("""ImportRefusedSheet\(""").findAll(tab).count() >= 2,
        )
        assertTrue(
            "the server's own sentence must reach the screen verbatim",
            tab.contains("refusal.message,"),
        )
        // And everything that is NOT the server reading the file — no network,
        // signed out, too many imports — still takes the Snackbar it always had.
        assertTrue(
            "non-validation failures must not be swallowed by the sheet",
            // The OPENING of the call. #228 threads the reader's language into
            // `userMessage(locale)`, and pinning the empty parens would have
            // forced a refusal to stay English to keep this green. What this
            // asserts is the PATH — a non-validation failure takes the snackbar,
            // not the sheet — which an argument cannot change.
            tab.contains("snackbar.showSnackbar(cause.userMessage("),
        )
    }

    @Test
    fun `the refusal is never parsed, and the retry re-asks rather than re-sends`() {
        // Parsing column names back out of English would put a compliance gate at
        // the mercy of somebody rewording a sentence, and the file is right here
        // in memory.
        for (sniff in listOf(".message.contains(", ".message.startsWith(", ".message.split(")) {
            assertFalse("the refusal message must never be parsed: $sniff", tab.contains(sniff))
        }
        assertTrue(
            "the retry must re-open the per-column question",
            tab.contains("columnStep = ColumnStep(refusal.fileName, refusal.bytes, plan)"),
        )
        // Round two's shape: catch the 422, echo back what it named, post again.
        // Two round trips and no human. There must be no path from a refusal
        // straight to an upload.
        val refusalBlock = tab.substringAfter("importRefusal?.let { refusal ->")
        assertFalse(
            "a refusal must never re-post the same file by itself (#248)",
            refusalBlock.take(1200).contains("upload("),
        )
    }

    @Test
    fun `only the CSV door offers the column question`() {
        // A .vcf has no columns. An empty question is worse than none, and the
        // vCard door has its own sheet for its own shape.
        assertTrue(
            "the column plan must be CSV-only",
            tab.contains("if (kind == ContactImportKind.CSV)"),
        )
        assertTrue(
            "ImportColumnsSheet must be mounted, not merely defined",
            Regex("""ImportColumnsSheet\(""").findAll(tab).count() >= 2,
        )
        assertTrue(
            "ImportPropertiesSheet must be mounted, not merely defined",
            Regex("""ImportPropertiesSheet\(""").findAll(tab).count() >= 2,
        )
    }

    @Test
    fun `round two's classifier and its field are gone from this screen`() {
        // Deleted rather than kept "as a hint": a hint that is read is a
        // threshold, and a threshold has an outside.
        for (dead in listOf(
            "unmappedFlagColumns",
            "ReviewColumn",
            "reviewedColumns",
            "REVIEWED_COLUMN_FIELD",
            "ImportColumns.review(",
        )) {
            assertFalse("$dead survives on this screen", source.contains(dead))
        }
    }

    @Test
    fun `the refused-row overflow counts the server's number, not the list`() {
        // #248 round 2 (B5/B8): the count and the list are two facts, and until
        // the count stopped always being zero they could not disagree. The
        // screen that would print "40" over five rows is this one.
        assertTrue(
            "the refusal list must be bounded by the server's own count",
            tab.contains("total = result.consent_refused,"),
        )
        assertTrue(
            "and the overflow sentence must be the derived one",
            tab.contains("ContactImport.overflowLine(total, shown.size"),
        )
    }

    // ------------------------------------------------------------- plumbing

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
        fail("source not found: $relative (cwd=${File(".").absolutePath})")
        error("unreachable")
    }
}

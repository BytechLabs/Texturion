package com.loonext.android.features.inbox

import com.loonext.android.core.model.ConversationFilter
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.encodeToJsonElement
import org.junit.Assert.assertEquals
import org.junit.Test

class ConversationFilterTest {
    private fun sent(filter: ConversationFilter) = Json.encodeToJsonElement(filter)

    @Test
    fun `select all matching carries every filter the list is showing`() {
        assertEquals(
            Json.parseToJsonElement(
                """
                {"status":"open","assigned_user_id":"u1","unassigned":true,"phone_number_id":"n1",
                 "tag_id":"t1","is_spam":true,"unread":true,"snoozed":"only","awaiting":"only"}
                """.trimIndent(),
            ),
            sent(
                ConversationFilter(
                    status = "open",
                    assigned_user_id = "u1",
                    unassigned = true,
                    phone_number_id = "n1",
                    tag_id = "t1",
                    is_spam = true,
                    unread = true,
                    snoozed = "only",
                    awaiting = "only",
                ),
            ),
        )
    }

    @Test
    fun `leaves unset filters out, which the server reads as its defaults`() {
        assertEquals(Json.parseToJsonElement("{}"), sent(ConversationFilter()))
    }
}

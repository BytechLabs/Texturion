package com.loonext.android.core.model

import kotlinx.serialization.Serializable

/** The server takes this many characters in a question to Lou, and this many earlier ones. */
const val ASK_LOU_QUESTION_MAX = 500
const val ASK_LOU_EARLIER_MAX = 3

@Serializable
data class LouExchange(val question: String, val answer: String)

@Serializable
data class LouQuestion(val question: String, val earlier: List<LouExchange>)

/** A record behind an answer. Mirrors `LouSource` in apps/api/src/lou/records.ts. */
@Serializable
data class LouSource(
    /** conversation, note, task, contact, call, payment, quote, file or photo. */
    val kind: String,
    val id: String,
    val conversation_id: String? = null,
    val message_id: String? = null,
    /** Empty for a photo, and for somebody without a name or a number. */
    val title: String = "",
    val text: String = "",
    /** Whether the crew wrote [text] to the customer. */
    val from_crew: Boolean = false,
    val at: String? = null,
    /** Whether [at] is a day without a time. */
    val all_day: Boolean = false,
    /** Whether the answer already says the day. */
    val hour_only: Boolean = false,
    val amount_cents: Int? = null,
    val currency: String? = null,
    /** How it ended, such as done, paid or accepted, or that it is late. Null for anything else open. */
    val state: String? = null,
)

@Serializable
data class LouAnswer(
    val answer: String? = null,
    val sources: List<LouSource> = emptyList(),
    /** Why there is no answer. */
    val reason: String? = null,
)

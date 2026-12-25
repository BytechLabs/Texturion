package com.loonext.android.core.data

import com.loonext.android.core.model.ChecklistChange
import com.loonext.android.core.model.ChecklistLine
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.intOrNull

/** D224: a tick this phone has made and the server has not heard about. With [checklist], a change to that instead. */
data class SavedTick(
    val taskId: String?,
    val messageId: String?,
    val done: Boolean,
    val at: String,
    val checklist: ChecklistChange? = null,
)

/**
 * [body] with [ticks] in it. Everything the app reads goes through here, so a task stays ticked
 * on every screen, and after a restart, until the server has it.
 */
internal fun showSavedTicks(body: String, query: Map<String, String?>, ticks: List<SavedTick>): String {
    val here = ticks.filter { tick -> listOfNotNull(tick.taskId, tick.messageId).any { it in body } }
    if (here.isEmpty()) return body
    val json = runCatching { Json.parseToJsonElement(body) }.getOrNull() ?: return body
    return Shown(here.filter { it.checklist == null }, here.filter { it.checklist != null }, query["status"]).element(json).toString()
}

private class Shown(private val ticks: List<SavedTick>, private val lists: List<SavedTick>, private val status: String?) {
    fun element(value: JsonElement): JsonElement = when (value) {
        is JsonArray -> JsonArray(value.filterNot(::leaves).map(::element))
        is JsonObject -> record(value)
        else -> value
    }

    private fun tickFor(row: JsonObject): SavedTick? {
        val id = row.text("id") ?: return null
        return ticks.firstOrNull { (it.taskId == id && "done" in row) || (it.messageId == id && "done_at" in row) }
            ?: ticks.firstOrNull { it.messageId != null && "done" in row && row.text("message_id") == it.messageId }
    }

    /** A list of what is open does not hold a ticked task, and the other way round. */
    private fun leaves(value: JsonElement): Boolean {
        val row = value as? JsonObject ?: return false
        val tick = tickFor(row) ?: return false
        return "done" in row && (status == "open" && tick.done || status == "done" && !tick.done)
    }

    private fun record(value: JsonObject): JsonObject {
        val fields = value.mapValues { (_, field) -> element(field) }.toMutableMap()
        tickFor(value)?.let { tick ->
            if ("done" in value) {
                fields["done"] = JsonPrimitive(tick.done)
                if ("status" in value) fields["status"] = JsonPrimitive(if (tick.done) "done" else "open")
            } else {
                fields["done_at"] = if (tick.done) JsonPrimitive(tick.at) else JsonNull
            }
        }
        val changes = lists.filter { it.taskId != null && it.taskId == value.text("id") }
        val list = value["checklist"]
        if (changes.isNotEmpty() && list != null) {
            val lines = changes.fold(Json.decodeFromJsonElement<List<ChecklistLine>>(list)) { now, change ->
                change.checklist?.applyTo(now) ?: now
            }
            fields["checklist"] = Json.encodeToJsonElement(lines)
        }
        return forYou(fields)
    }

    /** What is left for me to do today, without what I have just done. */
    private fun forYou(fields: MutableMap<String, JsonElement>): JsonObject {
        val mine = fields["my_tasks"] as? JsonArray ?: return JsonObject(fields)
        val left = mine.filterNot { row ->
            val task = row as? JsonObject ?: return@filterNot false
            ticks.any { it.done && it.isFor(task) }
        }
        val gone = mine.size - left.size
        fields["my_tasks"] = JsonArray(left)
        val totals = fields["totals"] as? JsonObject
        if (gone > 0 && totals != null) {
            fields["totals"] = JsonObject(
                totals + listOf("my_tasks", "distinct_work").mapNotNull { name ->
                    val count = (totals[name] as? JsonPrimitive)?.intOrNull ?: return@mapNotNull null
                    name to JsonPrimitive((count - gone).coerceAtLeast(0))
                },
            )
        }
        return JsonObject(fields)
    }

    private fun SavedTick.isFor(task: JsonObject): Boolean =
        (taskId != null && task.text("task_id") == taskId) || (messageId != null && task.text("message_id") == messageId)

    private fun JsonObject.text(name: String): String? = (this[name] as? JsonPrimitive)?.contentOrNull
}

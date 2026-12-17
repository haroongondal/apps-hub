package expo.modules.haloengine.core

import kotlin.random.Random
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Wave 16 fuzz: importing a Halo settings file. Mutated files never throw; a file that reads never turns a link switch on, gives
 * at most 20 themes with unique ids and names, keeps the always-on theme and slots pointing at real themes, and every line on the
 * screen that asks before applying is plain text.
 */
class SettingsFileFuzzTest {
  private val jpeg = byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0xFF.toByte(), 0xE0.toByte(), 1, 2, 3, 4)
  private val themes = STARTER_THEMES + Theme("sunset", "Sunset 🌅", "orbit", photo = true, dim = 0.3) +
    Theme("eid", "عید", "big-digits")
  private val file = SettingsFile.encode(
    Settings(pattern = "comet", aod = SettingsAod(enabled = true, themeId = "sunset", slots = listOf(AodSlot("07:00", "eid"))), themes = themes),
    mapOf("sunset" to jpeg),
    1796184000000L,
  )
  // Joiners stay in a theme name (emoji and Urdu need them); nothing else that is a control, format or line character, or half a character.
  private val NOT_IN_A_NAME = Regex("[\\p{Cc}\\p{Cs}\\p{Zl}\\p{Zp}[\\p{Cf}&&[^\\u200C\\u200D]]]")
  private val allOn = SettingsLinks(shieldPulse = true, waitingPulse = true, waitingAod = true, bubble = true, briefing = true, briefingPrivate = true)

  private fun mutate(r: Random, e: JsonElement, depth: Int = 0): JsonElement {
    if (depth > 0 && r.nextInt(5) == 0) return nasty(r)
    return when (e) {
      is JsonObject -> {
        val out = LinkedHashMap(e)
        if (out.isEmpty() || r.nextInt(7) == 0) out[listOf("extra", "", "links", "photo", "enabled").random(r)] = nasty(r)
        else {
          val k = out.keys.random(r)
          if (r.nextInt(10) == 0) out.remove(k) else out[k] = mutate(r, out.getValue(k), depth + 1)
        }
        JsonObject(out)
      }
      is JsonArray -> when {
        e.isEmpty() || r.nextInt(5) == 0 -> JsonArray(if (r.nextBoolean()) e + nasty(r) else e.drop(1))
        r.nextInt(10) == 0 -> JsonArray(e + e + e)
        else -> e.toMutableList().also { val i = r.nextInt(it.size); it[i] = mutate(r, it[i], depth + 1) }.let(::JsonArray)
      }
      else -> nasty(r)
    }
  }

  private fun nasty(r: Random): JsonElement = when (val v = LinkFuzz.value(r)) {
    null -> JsonNull
    is String -> JsonPrimitive(v)
    is Number -> if (v is Double && !v.isFinite()) JsonPrimitive(v.toString()) else JsonPrimitive(v)
    is Boolean -> JsonPrimitive(v)
    else -> JsonArray(listOf(JsonPrimitive(1)))
  }

  private fun text(r: Random, s: String): String {
    var t = s
    repeat(1 + r.nextInt(3)) {
      val at = r.nextInt(t.length + 1)
      t = when (r.nextInt(5)) {
        0 -> t.substring(0, at) + r.nextInt(0x80).toChar() + t.substring(minOf(t.length, at + 1))
        1 -> t.substring(0, at)
        2 -> t.substring(0, at) + listOf("{", "}", "[", "]", "\"", ",", "null", "1e999", "\\u0000", "\\ud800").random(r) + t.substring(at)
        3 -> t.substring(0, at) + t.substring(at, minOf(t.length, at + r.nextInt(64))).repeat(1 + r.nextInt(4)) + t.substring(at)
        else -> t.substring(0, at) + t.substring(minOf(t.length, at + 1 + r.nextInt(8)))
      }
    }
    return t
  }

  // A theme renamed to nasty text: the one free-text field a file carries.
  private fun named(r: Random, root: JsonElement): JsonElement {
    val o = root as JsonObject
    val settings = o.getValue("settings") as JsonObject
    val list = (settings.getValue("themes") as JsonArray).map { t ->
      if (r.nextBoolean()) t else JsonObject((t as JsonObject) + ("name" to JsonPrimitive(LinkFuzz.TEXT.random(r) + LinkFuzz.text(r, r.nextInt(30)))))
    }
    return JsonObject(o + ("settings" to JsonObject(settings + ("themes" to JsonArray(list)))))
  }

  @Test
  fun anImportNeverThrowsNeverTurnsALinkOnAndGivesValidThemes() {
    var read = 0
    val root = Json.parseToJsonElement(file)
    LinkFuzz.cases(16_701, 2000) { r, _ ->
      val json = when (r.nextInt(3)) {
        0 -> mutate(r, mutate(r, root)).toString()
        1 -> text(r, file)
        else -> named(r, root).toString()
      }
      val data = SettingsFile.decode(json) ?: return@cases
      read++
      assertEquals(SettingsLinks(), data.settings.links)
      val current = Settings(links = if (r.nextBoolean()) allOn else SettingsLinks(briefing = true), themes = if (r.nextBoolean()) STARTER_THEMES else themes)
      val plan = SettingsFile.plan(current, data)
      val next = plan.settings
      assertEquals("an import never changes a link switch", current.links, next.links)
      assertTrue(next.themes.size <= 20)
      val ids = next.themes.map { it.id }
      assertEquals(ids.size, ids.toSet().size)
      assertEquals(next.themes.size, next.themes.map { it.name }.toSet().size)
      assertTrue(next.aod.themeId in ids && next.aod.slots.all { it.themeId in ids })
      assertTrue(plan.photos.keys.all { id -> next.themes.any { it.id == id && it.photo } })
      for (t in next.themes) assertTrue("theme name ${t.name}", t.name.isNotEmpty() && t.name.length <= 40 && !NOT_IN_A_NAME.containsMatchIn(t.name))
      for (line in plan.changes) assertTrue("change line $line", !NOT_IN_A_NAME.containsMatchIn(line))
      // What the phone stores reads back as the same settings.
      assertEquals(next, SettingsCodec.decode(SettingsCodec.encode(next)))
    }
    assertTrue("only $read files were read: the fuzz must also reach the good path", read > 300)
  }
}

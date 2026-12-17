package expo.modules.haloengine.core

import java.io.File
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Wave 16 fuzz: Halo's LinkShares readers over mutated rows from packages/app-link-contract's flow fixtures, then LinkSurfaces.
 * A bad row is dropped, never thrown on; at most maxRows come back; text is one clean line of at most 60 characters; and while
 * the phone is locked no other app's text reaches the always-on screen or the Notch card.
 */
class LinkSharesFuzzTest {
  private fun fixture(path: String): JsonObject {
    val f = File("../../../../../packages/app-link-contract/fixtures/$path")
    assertTrue("fixture not found from ${File(".").absoluteFile}", f.isFile)
    return Json.parseToJsonElement(f.readText()).jsonObject
  }

  private fun value(e: JsonElement?): Any? = when (e) {
    null, is JsonNull -> null
    is JsonArray, is JsonObject -> e.toString()
    is JsonPrimitive -> if (e.isString) e.content else e.content.toLongOrNull() ?: e.content.toDouble()
  }

  private fun rows(e: JsonElement?): List<RawRow> = (e as JsonArray).map { r -> (r as JsonObject).mapValues { value(it.value) } }

  private val homenet = fixture("flows/homenet.json")
  private val home = rows(homenet["whoIsHome"]!!.jsonObject["rows"])
  private val devices = rows(homenet["newDevices"]!!.jsonObject["rows"])
  private val briefing = rows(fixture("flows/briefing.json")["rows"])
  private val shield = fixture("flows/shield.json")["cases"]!!.jsonArray.flatMap { rows((it as JsonObject)["rows"]) }
  private val health = rows(Json.parseToJsonElement(File("../../../../../packages/app-link-contract/fixtures/app-health-rows.sample.json").readText()))
    .map { it + ("app_id" to "open-tunnel") }
  private val waiting = listOf<RawRow>(
    mapOf("id" to 1L, "label" to "Pay the electricity bill", "due_at" to 1796184000000L, "state" to "waiting_for_ok"),
    mapOf("id" to 2L, "label" to "بل ادا کریں", "due_at" to null, "state" to "draft"),
  )
  private val suggestions = listOf<RawRow>(
    mapOf("id" to 7L, "kind" to "reply", "title" to "Reply to Ali", "item_id" to 70L, "due_at" to null, "state" to "waiting", "created_at" to 1796180000000L, "expires_at" to 1796280000000L),
    mapOf("id" to 8L, "kind" to "bill", "title" to "K-Electric bill due", "item_id" to 71L, "due_at" to 1796200000000L, "state" to "waiting", "created_at" to 1796180000000L, "expires_at" to 1796280000000L),
  )
  private val now = 1796184000000L
  private val safeRange = -9007199254740991L..9007199254740991L

  private fun clean(s: String, required: Boolean) {
    assertTrue("text ${s.take(40)}", LinkFuzz.safe(s) && s.length <= LinkShares.MAX_TEXT && s == s.trim())
    if (required) assertTrue(s.isNotEmpty())
  }

  @Test
  fun everyReaderDropsBadRowsKeepsItsCapAndCleansText() {
    var kept = 0
    LinkFuzz.cases(16_601, 3000) { r, _ ->
      val all = home + devices + briefing + waiting + suggestions
      val snap = LinkSnapshot(
        shield = LinkShares.shield(LinkFuzz.rows(r, shield.shuffled(r).take(1), all))?.also { assertTrue(it.since in safeRange) },
        tunnelSeenAt = LinkShares.lastSeenAt(LinkFuzz.rows(r, health.take(1), all), "open-tunnel")?.also { assertTrue(it in safeRange) },
        newDevices = LinkShares.newDevices(LinkFuzz.rows(r, devices, all)).also { l ->
          assertTrue(l.size <= LinkShares.NEW_DEVICES.maxRows)
          l.forEach { clean(it.label, false); assertTrue(it.firstSeenAt in safeRange) }
        },
        home = LinkShares.home(LinkFuzz.rows(r, home, all)).also { l ->
          assertTrue(l.size <= LinkShares.WHO_IS_HOME.maxRows)
          l.forEach { clean(it.person, true); assertTrue(it.lastSeenAt in safeRange) }
        },
        suggestions = LinkShares.suggestions(LinkFuzz.rows(r, suggestions, all)).also { l ->
          assertTrue(l.size <= LinkShares.SUGGESTIONS.maxRows)
          l.forEach { clean(it.kind, true); clean(it.title, true); clean(it.state, true) }
        },
        deputy = LinkShares.deputyWaiting(LinkFuzz.rows(r, waiting, all)).also { l ->
          assertTrue(l.size <= LinkShares.DEPUTY_WAITING.maxRows)
          l.forEach { clean(it.label, true); clean(it.state, true) }
        },
        briefing = LinkShares.briefing(LinkFuzz.rows(r, briefing, all)).also { l ->
          assertTrue(l.size <= LinkShares.BRIEFING.maxRows)
          l.forEach { clean(it.kind, true); clean(it.text, true) }
        },
      )
      kept += snap.newDevices.size + snap.home.size + snap.suggestions.size + snap.deputy.size + snap.briefing.size
      LinkSurfaces.shieldAlert(snap, now)
      val links = SettingsLinks(r.nextBoolean(), r.nextBoolean(), r.nextBoolean(), r.nextBoolean(), r.nextBoolean(), r.nextBoolean())
      val locked = LinkSurfaces.aod(snap, links, locked = true, now = now)
      assertTrue("no other app's text while locked", locked.waitingTitles.isEmpty() && locked.briefing.isEmpty())
      assertTrue(LinkSurfaces.notchCard(snap, links, locked = true, now = now) == null)
      val open = LinkSurfaces.aod(snap, links, locked = false, now = now)
      (open.waitingTitles + open.briefing).forEach { clean(it, true) }
      LinkSurfaces.notchCard(snap, links, locked = false, now = now)?.lines?.forEach { clean(it, true) }
    }
    assertTrue("only $kept rows were kept: the fuzz must also reach the good path", kept > 3000)
  }

  @Test
  fun cleanNeverLeavesControlFormatOrHalfACharacter() {
    LinkFuzz.cases(16_602, 5000) { r, _ ->
      val s = if (r.nextBoolean()) LinkFuzz.text(r, r.nextInt(120)) else LinkFuzz.TEXT.random(r) + LinkFuzz.text(r, r.nextInt(8))
      LinkShares.clean(s)?.let { clean(it, true) }
    }
  }
}

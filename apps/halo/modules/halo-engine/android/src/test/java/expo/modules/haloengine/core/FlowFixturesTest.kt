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
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Halo's side of the cross-app flows in packages/app-link-contract/fixtures/flows: the rows Inflow, HomeNet and TunnelWall serve
 * (their own JVM tests build the same rows) read through Halo's real readers and surfaces, with the lock-screen rule at the end.
 */
class FlowFixturesTest {
  private fun flow(name: String): JsonObject {
    // Gradle runs module unit tests from the module's android/ folder: five levels up is the repo root.
    val f = File("../../../../../packages/app-link-contract/fixtures/flows/$name")
    assertTrue("fixture not found from ${File(".").absoluteFile}", f.isFile)
    return Json.parseToJsonElement(f.readText()).jsonObject
  }

  // What Links.row makes of a cursor: integers as Long, text as String, null as null.
  private fun value(e: JsonElement?): Any? = when (e) {
    null, is JsonNull -> null
    is JsonArray -> e.map(::value)
    is JsonObject -> e.mapValues { value(it.value) }
    is JsonPrimitive -> if (e.isString) e.content else e.content.toLongOrNull() ?: e.content.toDouble()
  }

  @Suppress("UNCHECKED_CAST")
  private fun rows(e: JsonElement?): List<RawRow> = (e as JsonArray).map { value(it) as RawRow }

  private fun JsonObject.num(k: String) = (this.getValue(k) as JsonPrimitive).content.toLong()

  private fun all(b: AodLinks) = listOfNotNull(b.waiting, b.briefingHead) + b.waitingTitles + b.briefing

  private val haloPhrase = Regex("^(1 thing is waiting|\\d+ things are waiting|Briefing ready)$")

  private fun switches() = sequence {
    for (waitingAod in listOf(false, true)) for (brief in listOf(false, true)) for (priv in listOf(false, true))
      yield(SettingsLinks(waitingAod = waitingAod, briefing = brief, briefingPrivate = priv))
  }

  // ---- Inflow briefing -> Halo ----

  @Test fun inflowsBriefingRowsAllReadAndTheLockedScreenShowsOnlyHalosPhrases() {
    val f = flow("briefing.json")
    val now = f.num("now")
    val raw = rows(f["rows"])
    val lines = LinkShares.briefing(raw)
    assertEquals("every row Inflow serves is read", raw.size, lines.size)
    val home = rows(flow("homenet.json").getValue("whoIsHome").jsonObject["rows"])
    val snapshot = LinkSnapshot(briefing = lines, home = LinkShares.home(home))
    for (links in switches()) {
      val locked = LinkSurfaces.aod(snapshot, links, locked = true, now = now)
      assertTrue("$links: ${all(locked)}", all(locked).all { haloPhrase.matches(it) })
      assertEquals("$links", if (links.briefing) LinkSurfaces.BRIEFING_READY else null, locked.briefingHead)
    }
    val open = LinkSurfaces.aod(snapshot, SettingsLinks(briefing = true), locked = false, now = now)
    val personal = lines.filter { it.personal }.map { it.text }.toSet()
    assertTrue("private lines need 'Show private briefing lines': ${open.briefing}", open.briefing.none { it in personal })
    assertEquals(listOf("Bill due 2 Dec", "Meeting 10:00 on 3 Dec", "1 card expires this month", "1 task is waiting for you"), open.briefing)
  }

  @Test fun namesOfPeopleAtHomeNeverShowInHaloEvenFromInflowsBriefing() {
    val f = flow("briefing.json")
    val now = f.num("now")
    val names = f.getValue("peopleNames").jsonArray.map { it.jsonPrimitive.content }
    val lines = LinkShares.briefing(rows(f["rows"]))
    val home = LinkShares.home(rows(flow("homenet.json").getValue("whoIsHome").jsonObject["rows"]))
    // Only the private lines, so the 4-line cap cannot hide what would show.
    val snapshot = LinkSnapshot(briefing = lines.filter { it.personal }, home = home)
    for (links in switches()) for (locked in listOf(true, false)) {
      val shown = all(LinkSurfaces.aod(snapshot, links, locked, now)) + listOfNotNull(LinkSurfaces.notchCard(snapshot, links, locked, now)).flatMap { it.lines + it.head }
      assertTrue("$links locked=$locked: $shown", shown.none { s -> names.any { s.contains(it) } })
    }
    // What Halo shows instead is its own count from HomeNet's rows.
    val open = LinkSurfaces.aod(snapshot, SettingsLinks(briefing = true, briefingPrivate = true), locked = false, now = now)
    assertTrue(open.briefing.toString(), flow("homenet.json")["haloPrivateLine"]!!.jsonPrimitive.content in open.briefing)
  }

  // ---- HomeNet -> Halo ----

  @Test fun homeNetsRowsGiveHaloACountAndARedPulseAndNeverANameOrAddress() {
    val f = flow("homenet.json")
    val now = f.num("now")
    val home = LinkShares.home(rows(f.getValue("whoIsHome").jsonObject["rows"]))
    val devices = LinkShares.newDevices(rows(f.getValue("newDevices").jsonObject["rows"]))
    assertEquals(3, home.size)
    assertEquals(2, devices.size)
    val snapshot = LinkSnapshot(home = home, newDevices = devices, shield = ShieldRow(on = true, untrustedNow = false, since = now - 3_600_000))
    assertTrue("an unacknowledged device seen an hour ago pulses red while Shields is on", LinkSurfaces.shieldAlert(snapshot, now))
    assertFalse("Shields off: no pulse", LinkSurfaces.shieldAlert(snapshot.copy(shield = snapshot.shield!!.copy(on = false)), now))
    assertFalse("an acknowledged device alone does not pulse", LinkSurfaces.shieldAlert(snapshot.copy(newDevices = devices.filter { it.acknowledged }), now))
    val names = home.map { it.person }
    val state = f.getValue("state").jsonObject
    val addresses = state.getValue("people").jsonArray.flatMap { p -> p.jsonObject.getValue("ips").jsonArray.map { it.jsonPrimitive.content } } +
      state.getValue("alerts").jsonArray.map { it.jsonObject.getValue("ip").jsonPrimitive.content }
    for (links in switches()) for (locked in listOf(true, false)) {
      val shown = all(LinkSurfaces.aod(snapshot, links, locked, now))
      assertTrue("$links locked=$locked: $shown", shown.none { s -> (names + addresses).any { s.contains(it) } })
      if (locked) assertTrue("people at home never show while locked: $shown", shown.isEmpty())
    }
    assertEquals(listOf(f["haloPrivateLine"]!!.jsonPrimitive.content), LinkSurfaces.aod(snapshot, SettingsLinks(briefing = true, briefingPrivate = true), locked = false, now = now).briefing)
  }

  // ---- TunnelWall shield -> Halo ----

  @Test fun tunnelWallsShieldRowsPulseRedOnlyForAFreshUntrustedNetwork() {
    val f = flow("shield.json")
    val now = f.num("now")
    for (c in f.getValue("cases").jsonArray.map { it.jsonObject }) {
      val name = c.getValue("name").jsonPrimitive.content
      val raw = rows(c["rows"])
      val shield = LinkShares.shield(raw)
      if (raw.isEmpty()) {
        assertNull(name, shield)
        continue
      }
      val r = raw.single()
      assertEquals(name, ShieldRow(r["on"] == 1L, r["untrusted_now"] == 1L, r["since"] as Long), shield)
      val untrusted = (c.getValue("showLine") as JsonPrimitive).content == "true"
      val fresh = now - (r["since"] as Long) <= LinkSurfaces.SHIELD_FRESH_MS
      assertEquals(name, untrusted && fresh, LinkSurfaces.shieldAlert(LinkSnapshot(shield = shield), now))
      // TunnelWall's recent heartbeat keeps an older untrusted row live.
      assertEquals(name, untrusted, LinkSurfaces.shieldAlert(LinkSnapshot(shield = shield, tunnelSeenAt = now - 60_000), now))
    }
  }
}

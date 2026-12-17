package expo.modules.haloengine.core

import expo.modules.haloengine.applink.AppLinkTarget
import expo.modules.haloengine.applink.SiblingPackages
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

// ux-audit A1: the Links screen says, per switch that is on, what Halo's own last read found. Counts and ids only.
class LinkStatusTest {
  private val now = 1_764_000_000_000L
  private val hour = 3_600_000L
  private val row: RawRow = mapOf("on" to 1L)

  private fun trusted(resolved: String?, signed: Boolean) = { _: String, owner: String -> AppLinkTarget.decide(owner, resolved, signed) == AppLinkTarget.Decision.Trusted }

  @Test fun anUntrustedOrMissingOwnerIsNeverQueriedAndReadsAsNotInstalled() {
    var hits = 0
    val q = { _: ReadShare -> hits++; listOf(row) }
    assertEquals(Reach.NOT_INSTALLED, LinkStatus.read(LinkShares.SHIELD, trusted(null, true), q).reach)
    assertEquals(Reach.NOT_INSTALLED, LinkStatus.read(LinkShares.SHIELD, trusted("com.evil.tunnel", true), q).reach)
    assertEquals(Reach.NOT_INSTALLED, LinkStatus.read(LinkShares.SHIELD, trusted(SiblingPackages.TUNNELWALL, false), q).reach)
    assertEquals(Reach.NOT_INSTALLED, LinkStatus.read(ReadShare("x", "com.haroon.unknown.applink", "x", listOf("a"), 1), { _, _ -> true }, q).reach)
    assertEquals(0, hits)
  }

  @Test fun aTrustedOwnerIsAskedOnceAndItsAnswerIsKept() {
    var hits = 0
    val ok = LinkStatus.read(LinkShares.SHIELD, trusted(SiblingPackages.TUNNELWALL, true)) { hits++; listOf(row) }
    assertEquals(ShareResult(Reach.ANSWERED, listOf(row)), ok)
    assertEquals(Reach.ANSWERED, LinkStatus.read(LinkShares.SHIELD, trusted(SiblingPackages.TUNNELWALL, true)) { emptyList() }.reach)
    assertEquals(ShareResult(Reach.NO_ANSWER, emptyList()), LinkStatus.read(LinkShares.SHIELD, trusted(SiblingPackages.TUNNELWALL, true)) { null })
    assertEquals(1, hits)
  }

  @Test fun theLogPublishesAWholeReadAndForgetsOnClear() {
    val log = LinkReadLog()
    log.record("shield", Reach.ANSWERED)
    assertNull("nothing shows before the read lands", log.reach("shield"))
    assertNull(log.readAt)
    log.landed(now)
    assertEquals(Reach.ANSWERED, log.reach("shield"))
    assertEquals(now, log.readAt)
    log.record("briefing", Reach.NO_ANSWER)
    log.landed(now + 1)
    assertNull("a share not read in the last read has no status", log.reach("shield"))
    assertEquals(Reach.NO_ANSWER, log.reach("briefing"))
    log.clear()
    assertNull(log.reach("briefing"))
    assertNull(log.readAt)
  }

  @Test fun theReportListsOnlySourcesWhoseSwitchIsOnWithHalosOwnCounts() {
    val log = LinkReadLog().apply {
      for (s in LinkShares.ALL) record(s.name, Reach.ANSWERED)
      landed(now)
    }
    val snap = LinkSnapshot(
      shield = ShieldRow(true, true, now - 60_000),
      newDevices = listOf(NewDeviceRow(now - hour, "Phone", false), NewDeviceRow(now - hour, "Phone", true), NewDeviceRow(now - 48 * hour, "Old", false)),
      suggestions = listOf(
        SuggestionRow(1, "reply", "Reply to Sara", null, "waiting", now - hour, now + hour),
        SuggestionRow(2, "bill", "Pay K-Electric", null, "waiting", now - hour, now - 1),
      ),
      deputy = listOf(DeputyWaitingRow(3, "Send the card", null, "draft")),
      briefing = listOf(
        BriefingLine(1, "bill", "Bill due Fri", null, false),
        BriefingLine(2, LinkSurfaces.HOME_KIND, "2 at home", null, true),
        BriefingLine(3, "medicine", "Medicine at 9", null, true),
      ),
    )
    assertEquals(LinkStatusReport(now, emptyList()), LinkStatus.report(snap, SettingsLinks(), log, now))
    val all = LinkStatus.report(snap, SettingsLinks(shieldPulse = true, bubble = true, briefing = true), log, now)
    assertEquals(
      listOf(
        SourceStatus(LinkStatus.TUNNELWALL_SHIELD, Reach.ANSWERED, 1, alert = true),
        SourceStatus(LinkStatus.HOMENET_DEVICES, Reach.ANSWERED, 1),
        SourceStatus(LinkStatus.INFLOW_WAITING, Reach.ANSWERED, 1),
        SourceStatus(LinkStatus.DEPUTY_WAITING, Reach.ANSWERED, 1),
        SourceStatus(LinkStatus.INFLOW_BRIEFING, Reach.ANSWERED, 1, hiddenPrivate = true),
      ),
      all.sources,
    )
    // A private line is counted only while 'Show private briefing lines' is on, as Halo's preview shows it.
    val withPrivate = LinkStatus.report(snap, SettingsLinks(briefing = true, briefingPrivate = true), log, now)
    assertEquals(SourceStatus(LinkStatus.INFLOW_BRIEFING, Reach.ANSWERED, 2), withPrivate.sources.single())
    // Review 3 (Wave 26): only private lines and the switch off is a zero with hiddenPrivate, not "no briefing yet".
    val privateOnly = snap.copy(briefing = listOf(BriefingLine(3, "medicine", "Medicine at 9", null, true), BriefingLine(4, "steps", "4,000 steps", null, true)))
    assertEquals(SourceStatus(LinkStatus.INFLOW_BRIEFING, Reach.ANSWERED, 0, hiddenPrivate = true), LinkStatus.report(privateOnly, SettingsLinks(briefing = true), log, now).sources.single())
    assertEquals(SourceStatus(LinkStatus.INFLOW_BRIEFING, Reach.ANSWERED, 2), LinkStatus.report(privateOnly, SettingsLinks(briefing = true, briefingPrivate = true), log, now).sources.single())
    assertEquals(SourceStatus(LinkStatus.INFLOW_BRIEFING, Reach.ANSWERED, 0), LinkStatus.report(LinkSnapshot(), SettingsLinks(briefing = true), log, now).sources.single())
    // Wave 28: Halo never shows Inflow's home line, so a briefing of only "Ali is home" is "no briefing yet" whatever the
    // private switch says. It must not ask the owner to turn the switch on, which would only flip it to "no briefing yet".
    val homeOnly = snap.copy(briefing = listOf(BriefingLine(5, LinkSurfaces.HOME_KIND, "Ali is home", null, true)))
    assertEquals(SourceStatus(LinkStatus.INFLOW_BRIEFING, Reach.ANSWERED, 0), LinkStatus.report(homeOnly, SettingsLinks(briefing = true), log, now).sources.single())
    assertEquals(SourceStatus(LinkStatus.INFLOW_BRIEFING, Reach.ANSWERED, 0), LinkStatus.report(homeOnly, SettingsLinks(briefing = true, briefingPrivate = true), log, now).sources.single())
    // A home line beside a private line still hides only the private one.
    val homeAndMedicine = snap.copy(briefing = listOf(BriefingLine(5, LinkSurfaces.HOME_KIND, "Ali is home", null, true), BriefingLine(3, "medicine", "Medicine at 9", null, true)))
    assertEquals(SourceStatus(LinkStatus.INFLOW_BRIEFING, Reach.ANSWERED, 0, hiddenPrivate = true), LinkStatus.report(homeAndMedicine, SettingsLinks(briefing = true), log, now).sources.single())
    assertEquals(SourceStatus(LinkStatus.INFLOW_BRIEFING, Reach.ANSWERED, 1), LinkStatus.report(homeAndMedicine, SettingsLinks(briefing = true, briefingPrivate = true), log, now).sources.single())
    val waitingOnly = LinkStatus.report(snap, SettingsLinks(waitingAod = true), log, now)
    assertEquals(listOf(LinkStatus.INFLOW_WAITING, LinkStatus.DEPUTY_WAITING), waitingOnly.sources.map { it.id })
    // Shields off in TunnelWall: no row, so a zero and no alert.
    val off = LinkStatus.report(LinkSnapshot(), SettingsLinks(shieldPulse = true), log, now).sources.first()
    assertEquals(SourceStatus(LinkStatus.TUNNELWALL_SHIELD, Reach.ANSWERED, 0, alert = false), off)
  }

  @Test fun theBridgeCarriesIdsCountsAFlagAndATimeButNoTextFromAnotherApp() {
    val log = LinkReadLog().apply { record(LinkShares.BRIEFING.name, Reach.ANSWERED); landed(now) }
    val snap = LinkSnapshot(briefing = listOf(BriefingLine(1, "bill", "Secret bill text", null, false)), suggestions = listOf(SuggestionRow(1, "reply", "Reply to Sara", null, "waiting", now, now + hour)))
    val bridge = LinkStatus.toBridge(LinkStatus.report(snap, SettingsLinks(briefing = true, waitingPulse = true), log, now))
    val text = bridge.toString()
    assertFalse(text.contains("Secret"))
    assertFalse(text.contains("Sara"))
    assertEquals(now.toDouble(), bridge["readAt"])
    @Suppress("UNCHECKED_CAST")
    val sources = bridge["sources"] as List<Map<String, Any?>>
    for (s in sources) assertEquals(setOf("id", "reach", "count", "alert", "hiddenPrivate"), s.keys)
    for (s in sources) assertTrue(s["hiddenPrivate"] is Boolean)
    assertNull("Inflow's waiting share was not in this read", sources.first { it["id"] == LinkStatus.INFLOW_WAITING }["reach"])
  }

  @Test fun theScreenMayOpenOnlyTheFourAppsHaloReadsFrom() {
    assertEquals(ShareOwners.OWNER.values.toSet(), LinkStatus.SIBLINGS.values.toSet())
    assertEquals(setOf("inflow", "deputy", "tunnelwall", "homenet"), LinkStatus.SIBLINGS.keys)
  }

  // The glue: every share read goes through LinkStatus.read with trustedProvider; the Open button checks trustedActivity first.
  @Test fun theAndroidGlueChecksTrustBeforeEveryReadAndEveryOpen() {
    val links = src("android/Links.kt")
    assertTrue(links.contains("LinkStatus.read(share, { authority, owner -> AppLinkTarget.trustedProvider(c, authority, owner) }) { queryProvider(c, it) }"))
    assertEquals(1, Regex("contentResolver\\.query\\(").findAll(links).count())
    val module = src("HaloEngineModule.kt")
    val open = module.substring(module.indexOf("Function(\"openSibling\")"), module.indexOf("Function(\"probeLog\")"))
    assertTrue(open.contains("LinkStatus.SIBLINGS[app] ?: return@Function false"))
    assertTrue(open.indexOf("AppLinkTarget.trustedActivity(context, i, requireLinkPermission = false)") < open.indexOf("startActivity"))
    assertFalse("nothing is put in the intent", open.contains("putExtra"))
  }

  // Tests run in the module's android directory (as ChangedReceiverTest reads its source).
  private fun src(path: String): String = File("src/main/java/expo/modules/haloengine/$path").readText()
}

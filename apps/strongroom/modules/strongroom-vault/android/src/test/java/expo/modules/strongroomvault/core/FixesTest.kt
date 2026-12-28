package expo.modules.strongroomvault.core

import java.lang.reflect.Modifier
import java.util.UUID
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class FixesTest {
  private val today = "2031-05-01"
  private val strong = "Made-Up-Strong%Pw-"

  private fun login(password: String, vararg sites: String, name: String = "Entry", apps: List<AppLink> = emptyList()) =
    Entry.Login(name, "sam", password, sites.map { Site(true, it) }, apps, "", 1)

  private fun app(pkg: String) = AppLink(AppId(pkg, "0".repeat(64)), null)

  private fun plan(vault: Contents, saved: FixDay? = null, day: String = today) = Fixes.plan(vault, PasswordHealth.check(vault.offered, emptySet()), saved, day)

  private fun plan(entries: Map<String, Entry>, saved: FixDay? = null, day: String = today) = plan(Contents(entries, emptyMap()), saved, day)

  private fun FixPlan.ids() = today.map { it.id }

  // Three share one password, two share another, the rest are short; "p" is the bank and "m" the mail.
  private val vault: Map<String, Entry> = linkedMapOf(
    "z" to login("zq7", "forum.example"),
    "a" to login("${strong}A1", "one.example"), "b" to login("${strong}A1", "two.example"), "c" to login("${strong}A1", "three.example"),
    "d" to login("${strong}B2", "four.example"), "e" to login("${strong}B2", "five.example"),
    "p" to login("kq8", "examplebank.com"), "m" to login("${strong}B2", "mail.example.net"),
    "y" to login("77", "six.example"), "ok" to login("${strong}C3", "seven.example"),
  )

  @Test fun moneyAndMailFirstThenTheMostSharedThenTheWeakest() {
    val p = plan(vault)
    // d, e and m share one password, so m (mail) is first of that group; a, b, c share another; y has more wrong with it than z.
    assertEquals(listOf("m", "p", "a", "b", "c"), p.ids())
    assertEquals(4, p.left)
    assertEquals(0, p.done)
    assertEquals(listOf(true, true, false, false, false), p.today.map { it.guards })
    assertEquals(listOf(3, 1, 3, 3, 3), p.today.map { it.shared })
    assertEquals(listOf("d", "e", "y", "z"), plan(vault - p.ids().toSet() - "ok").ids())
  }

  @Test fun theOrderDoesNotDependOnHowTheVaultIsRead() {
    assertEquals(plan(vault).ids(), plan(vault.entries.reversed().associate { it.key to it.value }).ids())
  }

  @Test fun todaysFiveStayPutWhileTheyAreFixed() {
    val first = plan(vault)
    // "a" gets its own password, so b and c now share with one login and d, e, m with two: a fresh ranking would swap them in.
    val fixed = vault + ("a" to login("${strong}D4", "one.example"))
    val next = plan(fixed, first.day)
    assertEquals(listOf("m", "p", "b", "c"), next.ids())
    assertEquals(1, next.done)
    assertEquals(4, next.left)
    val all = fixed + ("m" to login("${strong}E5")) + ("p" to login("${strong}F6")) + ("b" to login("${strong}G7"))
    val end = plan(all, next.day)
    assertEquals(emptyList<String>(), end.ids()) // c no longer shares with anyone
    assertEquals(5, end.done)
    assertEquals(4, end.left)
    assertEquals(listOf("d", "e", "y", "z"), plan(all, end.day, "2031-05-02").ids())
  }

  @Test fun skippedForTodayMakesRoomForTheNextAndComesBackTomorrow() {
    val first = plan(vault)
    val skipped = plan(vault, first.day.skip("m"))
    assertEquals(listOf("p", "a", "b", "c", "d"), skipped.ids())
    assertEquals(0, skipped.done)
    assertEquals(4, skipped.left)
    assertEquals("m", plan(vault, skipped.day, "2031-05-02").ids().first())
  }

  @Test fun aLoginWaitingForItsSiteIsNeitherDoneNorAskedForAgain() {
    val first = plan(vault)
    val made = vault + ("p" to login("${strong}H8", "examplebank.com"))
    val next = plan(Contents(made + ("p-old" to login("kq8")), mapOf("p" to Waiting("p-old", "kq8", null, "${strong}H8", accepted = false))), first.day)
    assertEquals(mapOf("p" to Holds.NEW), next.waiting)
    assertEquals(listOf("m", "a", "b", "c"), next.ids())
    assertEquals(0, next.done)
    assertEquals(1, plan(made, first.day).done)
  }

  @Test fun nothingIsLeftOnceEveryLoginIsFixedOrWaitsForItsSite() {
    fun nothingLeft(v: Contents) = Fixes.nothingLeft(v, PasswordHealth.check(v.offered, emptySet()))
    assertFalse(nothingLeft(Contents(vault, emptyMap())))
    assertTrue(nothingLeft(Contents(mapOf("ok" to login("${strong}C3")), emptyMap())))
    assertTrue(nothingLeft(Contents(emptyMap(), emptyMap())))
    // A login that lost its new password still waits: it is finished from its own list, never chosen for a day.
    val lost = mapOf("p" to login("kq8"), "p-old" to login("kq8"))
    val waiting = Waiting("p-old", "kq8", "${strong}H8", "kq8", accepted = false)
    assertTrue(nothingLeft(Contents(lost, mapOf("p" to waiting))))
    assertFalse(nothingLeft(Contents(lost + ("z" to login("zq7")), mapOf("p" to waiting))))
  }

  @Test fun aKeptOldPasswordIsNotCheckedItself() {
    val entries = mapOf("a" to login("${strong}D4"), "a-old" to login("${strong}A1"), "b" to login("${strong}A1"))
    val report = PasswordHealth.check(Contents(entries, mapOf("a" to Waiting("a-old", "${strong}A1", null, "${strong}D4", accepted = false))).offered, emptySet())
    assertEquals(2, report.checked)
    assertEquals(emptyList<HealthItem>(), report.items)
  }

  // The shared vectors strongroom-core reads too.
  @Test fun theKeptPasswordsIdNeedsTheVaultKeyAndLooksLikeAnyOther() {
    val rows = Json.parseToJsonElement(javaClass.getResourceAsStream("/old-password-ids.json")!!.readBytes().decodeToString()).jsonArray.map { it.jsonObject }
    assertEquals(4, rows.size)
    for (r in rows) assertEquals(r.string("old"), OldPassword.ids(r.string("vaultKey").chunked(2).map { it.toInt(16).toByte() }.toByteArray())(r.string("login")))
    val ids = OldPassword.ids(ByteArray(32) { 9 })
    val made = List(200) { UUID.fromString(ids(UUID.randomUUID().toString())) }
    assertTrue(made.all { it.version() == 4 && it.variant() == 2 && SyncWire.ID.matches(it.toString()) })
    assertEquals(200, made.toSet().size)
  }

  @Test fun sitesThatGuardMoneyOrOtherAccounts() {
    val yes = listOf(
      login("x", "mail.example.com"), login("x", "examplebank.co.uk"), login("x", "accounts.google.com"), login("x", "signin.apple.com"),
      login("x", "paypal.com"), login("x", apps = listOf(app("com.example.wallet"))), login("x", name = "My bank"),
    )
    val no = listOf(login("x", "forum.example"), login("x", "news.example.org"), login("x"), login("x", apps = listOf(app("com.example.notes"))))
    for (l in yes) assertTrue("${l.sites} ${l.apps} ${l.name}", Fixes.guards(l))
    for (l in no) assertFalse("${l.sites} ${l.apps} ${l.name}", Fixes.guards(l))
  }

  @Test fun theDayIsReadBackAsItWasWritten() {
    val day = FixDay(today, listOf("b", "a"), setOf("c"))
    assertEquals(day, FixDay.decode(day.encode()))
    assertEquals(FixDay(today), FixDay.decode(FixDay(today).encode()))
    for (bad in listOf("", "{}", "[]", "not json", """{"day":"x","picked":"a","skipped":[]}""", """{"day":"x","picked":[{}],"skipped":[]}""")) assertNull(bad, FixDay.decode(bad))
  }

  @Test fun openSiteUsesOnlyTheSavedAddressOverHttpsWhereItCan() {
    fun url(vararg s: Site) = Fixes.siteUrl(login("x").copy(sites = s.toList()))
    assertEquals("https://login.example.org", url(Site(true, "login.example.org")))
    assertEquals("https://secure.example.org", url(Site(false, "old.example.org"), Site(true, "secure.example.org")))
    assertEquals("https://example.org", url(Site(false, "example.org")))
    // A router or a machine at home has no certificate a browser takes.
    assertEquals("http://192.168.1.1", url(Site(false, "192.168.1.1")))
    assertEquals("http://nas.local:8080", url(Site(false, "nas.local:8080")))
    assertNull(url())
    // Whatever wrote the entry, only a host is ever opened: no path, query, user part or other scheme.
    for (bad in listOf("example.org/reset?u=sam", "sam@example.org", "example.org#x", "")) assertNull(bad, url(Site(true, bad)))
  }

  @Test fun thePlanCannotCarryAPassword() {
    fun fields(c: Class<*>) = c.declaredFields.filterNot { Modifier.isStatic(it.modifiers) }.map { it.name }.toSet()
    assertEquals(setOf("id", "guards", "shared", "flags"), fields(Fix::class.java))
    assertEquals(setOf("day", "today", "done", "left", "waiting"), fields(FixPlan::class.java))
    assertEquals(setOf("day", "picked", "skipped"), fields(FixDay::class.java))
  }
}

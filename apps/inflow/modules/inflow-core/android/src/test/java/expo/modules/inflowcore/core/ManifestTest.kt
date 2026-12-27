package expo.modules.inflowcore.core

import expo.modules.inflowcore.applink.SiblingPackages
import java.io.File
import javax.xml.parsers.DocumentBuilderFactory
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.w3c.dom.Element

class ManifestTest {
  private val ns = "http://schemas.android.com/apk/res/android"
  private val permission = "com.haroon.permission.AUTOPILOT"
  private val root: Element = run {
    val f = File("src/main/AndroidManifest.xml")   // Gradle runs module unit tests from the module's android/ folder
    assertTrue("manifest not found from ${File(".").absoluteFile}", f.isFile)
    DocumentBuilderFactory.newInstance().apply { isNamespaceAware = true }.newDocumentBuilder().parse(f).documentElement
  }

  private fun Element.attr(name: String): String = getAttributeNS(ns, name)
  private fun tags(tag: String) = (0 until root.getElementsByTagName(tag).length).map { root.getElementsByTagName(tag).item(it) as Element }

  @Test fun thePermissionIsSignatureLevel() {
    val p = tags("permission").single { it.attr("name") == permission }
    assertEquals("signature", p.attr("protectionLevel"))
    assertTrue(tags("uses-permission").any { it.attr("name") == permission })
  }

  @Test fun theProviderIsExportedBehindThePermissionForReadAndWrite() {
    val p = tags("provider").single { it.attr("authorities") == "com.haroon.inflow.autopilot" }
    assertEquals("expo.modules.inflowcore.android.AutopilotProvider", p.attr("name").let { if (it.startsWith(".")) "expo.modules.inflowcore$it" else it })
    assertEquals("true", p.attr("exported"))
    assertEquals(permission, p.attr("readPermission"))
    assertEquals(permission, p.attr("writePermission"))
    assertNotEquals("true", p.attr("grantUriPermissions"))
  }

  @Test fun onlyTheKnownComponentsAreExported() {
    val exported = listOf("activity", "activity-alias", "service", "receiver", "provider").flatMap { tags(it) }.filter { it.attr("exported") == "true" }.map { it.attr("name").substringAfterLast('.') }
    assertEquals(setOf("InflowListener", "SmsReceiver", "AutopilotProvider", "HealthRationaleActivity", "ViewPermissionUsageActivity", "AddTodoActivity", "AddTodosActivity", "AddMedicineActivity", "LinkReceiptActivity"), exported.toSet())
    assertEquals(9, exported.size)
  }

  private fun assertLinkScreen(name: String, action: String) {
    val a = tags("activity").single { it.attr("name") == name }
    assertEquals("true", a.attr("exported"))
    assertEquals(permission, a.attr("permission"))
    // a screen: not NoDisplay, not translucent; default launch mode
    assertTrue(a.attr("theme"), a.attr("theme").let { it.isNotEmpty() && !it.contains("NoDisplay") && !it.contains("Translucent") })
    assertEquals("", a.attr("launchMode"))
    val actions = (0 until a.getElementsByTagName("action").length).map { (a.getElementsByTagName("action").item(it) as Element).attr("name") }
    assertEquals(listOf(action), actions)
    // nothing else listens for the action
    val all = (0 until root.getElementsByTagName("action").length).map { (root.getElementsByTagName("action").item(it) as Element).attr("name") }
    assertEquals(1, all.count { it == action })
  }

  @Test fun addTodoIsAnExportedScreenBehindThePermissionWithItsOwnActionOnly() = assertLinkScreen(".android.AddTodoActivity", AddTodo.ACTION)

  @Test fun addTodosIsAnExportedScreenBehindThePermissionWithItsOwnActionOnly() = assertLinkScreen(".android.AddTodosActivity", AddTodos.ACTION)

  @Test fun addMedicineIsAnExportedScreenBehindThePermissionWithItsOwnActionOnly() = assertLinkScreen(".android.AddMedicineActivity", AddMedicine.ACTION)

  @Test fun linkReceiptIsAnExportedScreenBehindThePermissionWithItsOwnActionOnly() = assertLinkScreen(".android.LinkReceiptActivity", LinkReceipt.ACTION)

  // "Receipt in Nexus" resolves Nexus's VIEW intent: the package must stay visible to Inflow.
  @Test fun nexusIsVisibleForReceiptInNexus() {
    val q = tags("queries").single()
    val pkgs = (0 until q.getElementsByTagName("package").length).map { (q.getElementsByTagName("package").item(it) as Element).attr("name") }
    assertTrue(pkgs.contains(SiblingPackages.NEXUS))
  }

  @Test fun healthConnectIsReadOnlyWithTheRationaleScreen() {
    val health = tags("uses-permission").map { it.attr("name") }.filter { it.startsWith("android.permission.health.") }
    assertEquals(listOf("android.permission.health.READ_STEPS", "android.permission.health.READ_SLEEP", "android.permission.health.READ_HEART_RATE"), health)
    assertTrue(tags("package").any { it.attr("name") == "com.google.android.apps.healthdata" })
    val rationale = tags("activity").single { it.attr("name") == ".android.HealthRationaleActivity" }
    assertEquals("androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE", (rationale.getElementsByTagName("action").item(0) as Element).attr("name"))
    val alias = tags("activity-alias").single()
    assertEquals(".android.HealthRationaleActivity", alias.attr("targetActivity"))
    assertEquals("android.permission.START_VIEW_PERMISSION_USAGE", alias.attr("permission"))
    assertEquals("android.intent.action.VIEW_PERMISSION_USAGE", (alias.getElementsByTagName("action").item(0) as Element).attr("name"))
    assertEquals("android.intent.category.HEALTH_PERMISSIONS", (alias.getElementsByTagName("category").item(0) as Element).attr("name"))
  }

  @Test fun theSuggestionComponentsAreDeclaredAndNotExported() {
    val names = listOf("activity", "receiver").flatMap { tags(it) }.associateBy { it.attr("name").substringAfterLast('.') }
    for (n in listOf("SuggestionRunActivity", "SuggestionSkipReceiver", "SuggestionReminderReceiver")) assertEquals(n, "false", names.getValue(n).attr("exported"))
  }

  @Test fun medicineRemindersAddNoPermissionAndTheirReceiversAreNotExported() {
    val names = tags("receiver").associateBy { it.attr("name").substringAfterLast('.') }
    for (n in listOf("MedicineAlarmReceiver", "MedicineActionReceiver", "TodoAlarmReceiver")) assertEquals(n, "false", names.getValue(n).attr("exported"))
    val asked = tags("uses-permission").map { it.attr("name") }
    for (p in listOf("SCHEDULE_EXACT_ALARM", "USE_EXACT_ALARM", "FOREGROUND_SERVICE")) assertTrue(p, asked.none { it.endsWith(p) })
  }

  // The 08:00 and 20:00 summary: exactly one new permission (the normal one that re-arms its alarm after a restart) and two receivers that nothing outside can start.
  @Test fun theSummaryAddsOnlyItsTwoReceiversAndTheBootPermission() {
    val receivers = tags("receiver").associateBy { it.attr("name").substringAfterLast('.') }
    for (n in listOf("DigestAlarmReceiver", "DigestBootReceiver")) {
      assertEquals(n, "false", receivers.getValue(n).attr("exported"))
      assertEquals(n, "", receivers.getValue(n).attr("permission"))
    }
    assertEquals(0, receivers.getValue("DigestAlarmReceiver").getElementsByTagName("intent-filter").length)
    val boot = receivers.getValue("DigestBootReceiver").getElementsByTagName("action")
    assertEquals(BootRearm.ACTIONS.toList(), (0 until boot.length).map { (boot.item(it) as Element).attr("name") })
    val asked = tags("uses-permission").map { it.attr("name") }
    assertEquals(1, asked.count { it == "android.permission.RECEIVE_BOOT_COMPLETED" })
    assertEquals(
      setOf(
        "android.permission.READ_SMS", "android.permission.RECEIVE_SMS", "android.permission.READ_MEDIA_IMAGES", "android.permission.INTERNET", "android.permission.POST_NOTIFICATIONS",
        "android.permission.RECEIVE_BOOT_COMPLETED", permission, "android.permission.health.READ_STEPS", "android.permission.health.READ_SLEEP", "android.permission.health.READ_HEART_RATE",
      ),
      asked.toSet(),
    )
  }

  // P11: the keep-alive alarm's receiver; no new permission (the summary test above pins the whole list), no exact alarm, nothing outside can start it.
  @Test fun theKeepAliveReceiverIsNotExportedAndHasNoFilter() {
    val r = tags("receiver").single { it.attr("name") == ".android.KeepAliveReceiver" }
    assertEquals("false", r.attr("exported"))
    assertEquals("", r.attr("permission"))
    assertEquals(0, r.getElementsByTagName("intent-filter").length)
    val asked = tags("uses-permission").map { it.attr("name") }
    for (p in listOf("SCHEDULE_EXACT_ALARM", "USE_EXACT_ALARM", "FOREGROUND_SERVICE", "WAKE_LOCK")) assertTrue(p, asked.none { it.endsWith(p) })
  }

  @Test fun deputyIsVisibleToThePackageManager() {
    val packages = tags("package").map { it.attr("name") }
    // Every sibling Inflow reads or starts (and Halo, for the changed ping) is visible, or the AppLinkTarget checks answer "not installed".
    for (p in listOf(SiblingPackages.HOMENET, SiblingPackages.STRONGROOM, SiblingPackages.DEPUTY, SiblingPackages.NEXUS, SiblingPackages.HALO)) assertTrue(p, p in packages)
    assertEquals(1, tags("queries").size)
  }

  @Test fun theBriefingSeesOnlyTheFourSharesItReads() {
    val q = tags("queries").single().getElementsByTagName("provider")
    val authorities = (0 until q.length).map { (q.item(it) as Element).attr("authorities") }
    val read = listOf(BriefingReaders.HOME_URI, BriefingReaders.CARDS_URI, BriefingReaders.TASKS_URI, BriefingReaders.NEXUS_URI).map { it.removePrefix("content://").substringBefore('/') }
    assertEquals(read, authorities)
  }
}

package expo.modules.designmedia

import expo.modules.designmedia.applink.SiblingPackages
import expo.modules.designmedia.core.DeputyProposal
import expo.modules.designmedia.core.NexusShare
import expo.modules.designmedia.core.TrustedStart
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class HandoffTrustTest {
  @Test fun aRefusedSiblingIsNeverStarted() {
    var started = false
    assertFalse(TrustedStart.begin({ false }) { started = true })
    assertFalse(started)
  }

  @Test fun aTrustedSiblingIsStarted() {
    var started = false
    assertTrue(TrustedStart.begin({ true }) { started = true })
    assertTrue(started)
  }

  @Test fun theSiblingsAreTheSharedTableEntries() {
    assertEquals(SiblingPackages.DEPUTY, DeputyProposal.DEPUTY_PACKAGE)
    assertEquals(SiblingPackages.NEXUS, NexusShare.PACKAGE)
  }

  // trustedActivity needs a real PackageManager, so a source scan holds the glue: every hand-off checks first, only Nexus's share screen skips the link permission.
  @Test fun everyHandoffChecksTheTargetBeforeStarting() {
    val src = File(requireNotNull(System.getProperty("module.src")), "expo/modules/designmedia/android/Handoffs.kt").readText()
    assertEquals(3, Regex("AppLinkTarget\\.trustedActivity\\(").findAll(src).count())
    assertEquals(1, Regex("requireLinkPermission = false").findAll(src).count())
    assertEquals(3, Regex("TrustedStart\\.begin\\(").findAll(src).count())
    assertTrue(src.indexOf("trustedActivity(activity, intent)") < src.indexOf("startActivityForResult"))
  }

  // Halo may read one file, once: the face is written only after the check, granted read-only, and deleted when Halo answers.
  @Test fun haloGetsOneReadableFileAndItIsDeletedAfterwards() {
    val src = File(requireNotNull(System.getProperty("module.src")), "expo/modules/designmedia/android/Handoffs.kt").readText()
    val send = src.substringAfter("fun sendFace(").substringBefore("\n  }\n")
    assertTrue(send.indexOf("trustedActivity(activity, intent)") in 0 until send.indexOf("writeText("))
    assertEquals(1, Regex("getUriForFile\\(").findAll(src).count())
    // Every flag this file sets is the plain read grant: nothing that writes, lasts after the screen, or opens a whole folder.
    val flags = Regex("addFlags\\(([^)]*)\\)|setFlags\\(([^)]*)\\)|\\.flags\\s*=\\s*(.*)").findAll(send).map { it.groupValues.drop(1).first { g -> g.isNotEmpty() }.trim() }.toList()
    assertEquals(listOf("Intent.FLAG_GRANT_READ_URI_PERMISSION"), flags)
    assertEquals(0, Regex("GRANT_(WRITE|PERSISTABLE|PREFIX)").findAll(src).count())
    assertTrue(src.substringAfter("private fun onFaceDone(").substringBefore("\n  }\n").contains("dropFaceFile(context)"))
    assertTrue(src.substringAfter("fun dropFaceFile(").substringBefore("\n").contains(".delete()"))
    // Leaving before Halo answers, or the phone closing the app, leaves a file: it goes when the app starts again.
    val module = File(requireNotNull(System.getProperty("module.src")), "expo/modules/designmedia/DesignMediaModule.kt").readText()
    assertTrue(module.substringAfter("    OnCreate {").substringBefore("\n    }\n").contains("Handoffs::dropFaceFile"))
  }
}

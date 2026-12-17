package expo.modules.storeinstaller

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ApkVerifierTest {
  private val cert = "e3af4a92b1e858ede650bf53521c9be86702036100b2dc07393a262748d0317d"
  private val sha = ApkVerifier.sha256("apk".toByteArray())

  private fun check(pkg: String? = "app.netlens", actualSha: String = sha, certs: List<String> = listOf(cert)) =
    ApkVerifier.mismatch("app.netlens", sha.uppercase(), cert.uppercase(), pkg, actualSha, certs)

  @Test fun hexIsLowercaseAndUnsigned() = assertEquals("00ff7f80", ApkVerifier.hex(byteArrayOf(0, -1, 127, -128)))

  @Test fun sha256MatchesKnownVector() =
    assertEquals("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", ApkVerifier.sha256(ByteArray(0)))

  @Test fun acceptsMatchingApk() = assertNull(check())

  @Test fun rejectsTamperedBytes() = assertEquals("The downloaded file is not the one that was published.", check(actualSha = "0".repeat(64)))

  @Test fun rejectsWrongPackage() = assertEquals("The downloaded file is a different app (evil.app), not app.netlens.", check(pkg = "evil.app"))

  @Test fun rejectsUnparseableArchive() = assertEquals("The downloaded file is not an app Android can read.", check(pkg = null))

  @Test fun rejectsForeignOrExtraSigner() {
    assertEquals("The downloaded file is not signed with your release key.", check(certs = listOf("1".repeat(64))))
    assertEquals("The downloaded file is not signed with your release key.", check(certs = listOf(cert, "1".repeat(64))))
    assertEquals("The downloaded file is not signed with your release key.", check(certs = emptyList()))
  }

  // The owner reads these after "Install failed"; each must be one full sentence (the Store adds its own advice after it).
  @Test fun everyRefusalIsOnePlainSentence() {
    val all = listOf(check(actualSha = "0".repeat(64)), check(pkg = "evil.app"), check(pkg = null), check(certs = emptyList()))
    for (m in all) {
      assertTrue(m!!, m.endsWith(".") && m[0].isUpperCase())
      assertTrue(m, !m.contains("SHA") && !m.contains("null") && !m.contains("mismatch"))
    }
  }

  @Test fun aRefusalIsASecurityExceptionSoOlderCatchesStillStopTheInstall() {
    assertTrue(VerifyFailed("x") is SecurityException)
  }
}

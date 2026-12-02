package expo.modules.storeinstaller

import java.security.MessageDigest

/** The downloaded file failed a check before install. Its message is a plain sentence for the owner. */
class VerifyFailed(message: String) : SecurityException(message)

object ApkVerifier {
  fun hex(bytes: ByteArray): String = bytes.joinToString("") { "%02x".format(it) }

  fun sha256(bytes: ByteArray): String = hex(MessageDigest.getInstance("SHA-256").digest(bytes))

  /** Returns why the downloaded APK must not be installed, or null when it matches the manifest. */
  fun mismatch(
    expectedPackage: String,
    expectedSha256: String,
    expectedCertSha256: String,
    actualPackage: String?,
    actualSha256: String,
    actualCertSha256s: List<String>,
  ): String? = when {
    !actualSha256.equals(expectedSha256, ignoreCase = true) -> "The downloaded file is not the one that was published."
    actualPackage == null -> "The downloaded file is not an app Android can read."
    actualPackage != expectedPackage -> "The downloaded file is a different app ($actualPackage), not $expectedPackage."
    actualCertSha256s != listOf(expectedCertSha256.lowercase()) -> "The downloaded file is not signed with your release key."
    else -> null
  }
}

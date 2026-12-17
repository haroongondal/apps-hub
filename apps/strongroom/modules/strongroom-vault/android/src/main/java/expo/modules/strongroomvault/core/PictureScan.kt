package expo.modules.strongroomvault.core

import java.io.InputStream

/**
 * "Scan from a picture" (DESIGN §15.4, owner's decision 2026-12-02): the bounds a picked picture is
 * read and decoded within, and what the scan screen does with the QR codes found in it. A picture
 * counts as a scan, not as typing or pasting. The picture is read into memory only; nothing here
 * stores, caches or logs it, its bytes or what its QR codes say.
 */
object PictureScan {
  /** A larger file is refused before it is decoded. Screenshots are a few MB; camera photos stay well under this. */
  const val MAX_BYTES = 20 * 1024 * 1024

  /** The decoded picture is downsampled until its longer side is at most this… */
  const val MAX_SIDE = 2560

  /** …and it holds at most this many pixels (4 MB of luminance, 16 MB as ARGB). */
  const val MAX_PIXELS = 2048 * 2048

  /** A header claiming more than this is refused outright: no real screenshot or photo is that large. */
  const val MAX_SOURCE_PIXELS = 200_000_000L

  /** The largest power-of-two step the decoder is asked for. */
  private const val MAX_SAMPLE = 64

  const val TOO_LARGE = "That picture is too large. Pick a screenshot of the QR code instead."
  const val UNREADABLE = "Strongroom couldn't read that picture. Pick a screenshot or photo of the QR code."
  const val NO_CODE = "No QR code found in this picture. Pick one where the whole QR code shows clearly."
  const val SEVERAL = "This picture has more than one authenticator QR code. Crop it to the one you want, then pick it again."
  const val NONE_FOR_TOTP = "None of the QR codes in this picture is an authenticator code."
  const val NONE_FOR_EXPORT = "None of the QR codes in this picture is an Authenticator export code."

  /** Shown after a code from a picture is saved: the picture still holds the secret. */
  const val DELETE_SCREENSHOT = "Delete the screenshot from your gallery; it holds the code's secret."

  /** What the scan screen is looking for, like the camera scan's mode. */
  enum class Mode { TOTP, EXPORT }

  /** What a picture's QR codes come to. */
  sealed class Outcome {
    /** Exactly one QR the mode is looking for; it goes through the same parse and preview as a camera scan. */
    class Found(val text: String) : Outcome() {
      override fun toString() = "Found(***)"
    }

    /** One QR that is not what the mode looks for: the camera scan's own refusal applies to it. */
    class Other(val text: String) : Outcome() {
      override fun toString() = "Other(***)"
    }

    /** A plain refusal, shown as is. */
    class Refused(val message: String) : Outcome() {
      override fun toString() = "Refused($message)"
    }
  }

  /**
   * Reads at most [MAX_BYTES] from [input] into memory. Null when the stream holds more, so a
   * large file is refused without being read to its end. The caller zeroes the array when done.
   */
  fun readCapped(input: InputStream, cap: Int = MAX_BYTES): ByteArray? {
    var buf = ByteArray(minOf(cap + 1, 64 * 1024))
    var size = 0
    while (true) {
      if (size == buf.size) {
        if (size > cap) break
        val bigger = buf.copyOf(minOf(cap + 1, buf.size * 2))
        buf.fill(0)
        buf = bigger
      }
      val n = input.read(buf, size, buf.size - size)
      if (n < 0) break
      size += n
    }
    if (size > cap) {
      buf.fill(0)
      return null
    }
    val out = buf.copyOf(size)
    buf.fill(0)
    return out
  }

  /**
   * The power-of-two sample size that brings a [width] x [height] picture within [MAX_SIDE] and
   * [MAX_PIXELS]. Null for a size that is not a picture (zero, negative or absurdly large).
   */
  fun sampleSize(width: Int, height: Int): Int? {
    if (width <= 0 || height <= 0) return null
    if (width.toLong() * height > MAX_SOURCE_PIXELS) return null
    var s = 1
    while (s <= MAX_SAMPLE) {
      // Ceiling division: a decoder may round a sampled side up, never down past this.
      val w = (width + s - 1) / s
      val h = (height + s - 1) / s
      if (w <= MAX_SIDE && h <= MAX_SIDE && w.toLong() * h <= MAX_PIXELS) return s
      s *= 2
    }
    return null
  }

  /** An `otpauth:` QR, valid or not: the camera scan's parse decides and names its problem. */
  fun isTotpQr(text: String): Boolean = scheme(text).equals("otpauth", ignoreCase = true)

  /** One batch of Google Authenticator's export. */
  fun isExportQr(text: String): Boolean = scheme(text).equals("otpauth-migration", ignoreCase = true)

  private fun scheme(text: String): String {
    val t = text.trim()
    val end = t.indexOf(':')
    return if (end <= 0) "" else t.take(end)
  }

  /**
   * Picks the QR to use from everything decoded in a picture. A screenshot of a site's two-step
   * page may hold another QR beside the authenticator one, so the one the mode looks for wins when
   * it is the only such QR; two or more are refused rather than guessed between.
   */
  fun choose(texts: List<String>, mode: Mode): Outcome {
    val found = texts.map { it.trim() }.filter { it.isNotEmpty() }.distinct()
    if (found.isEmpty()) return Outcome.Refused(NO_CODE)
    val wanted = found.filter { if (mode == Mode.TOTP) isTotpQr(it) else isExportQr(it) }
    return when {
      wanted.size == 1 -> Outcome.Found(wanted[0])
      wanted.size > 1 -> Outcome.Refused(SEVERAL)
      found.size == 1 -> Outcome.Other(found[0])
      else -> Outcome.Refused(if (mode == Mode.TOTP) NONE_FOR_TOTP else NONE_FOR_EXPORT)
    }
  }
}

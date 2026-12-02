package expo.modules.inflowcore.core

data class StoredText(val id: Long, val pkg: String, val text: String)

/**
 * Messages saved before Inflow read Urdu and Arabic digits (wave 1, P6) kept no OTP mark, so a code written in those digits
 * could still reach the AI and the Nexus shares. Once (a meta marker), the stored items whose text holds U+0660..0669 or
 * U+06F0..06F9 are checked again with Ingest's rule, and a code gets the expiry a new OTP gets: the never-send filters skip
 * it at once and housekeeping removes it like any expired code.
 */
object OtpSweep {
  const val META = "otpDigitSweep"
  const val DONE = "1"

  /** The digits the candidate query looks for, one bound parameter each (instr, so nothing needs escaping). */
  val DIGITS: List<String> = (('٠'..'٩') + ('۰'..'۹')).map(Char::toString)

  fun needed(meta: String?): Boolean = meta != DONE

  /** Ingest's rule: a code, unless the text is a bank pattern (money news, never an OTP). */
  fun isOtp(pkg: String, text: String): Boolean = OtpDetector.isOtp(pkg, text) && BankParser.parse(text) == null

  /** The ids to mark, each with its expiry (now + Ingest.OTP_TTL_MS, as for a new OTP). */
  fun marks(rows: List<StoredText>, now: Long, ttl: Long): List<Pair<Long, Long>> =
    rows.filter { r -> r.text.any { it.toString() in DIGITS } && isOtp(r.pkg, r.text) }.map { it.id to now + ttl }
}

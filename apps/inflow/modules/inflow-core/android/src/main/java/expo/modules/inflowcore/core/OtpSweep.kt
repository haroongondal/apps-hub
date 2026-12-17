package expo.modules.inflowcore.core

data class StoredText(val id: Long, val pkg: String, val text: String)

/**
 * Messages saved before Inflow read Urdu and Arabic digits (wave 1, P6) kept no OTP mark, so a code written in those digits
 * could still reach the AI and the Nexus shares. Once (a meta marker), the stored items whose text holds U+0660..0669 or
 * U+06F0..06F9 are checked again with Ingest's rule, and a code gets [KEEP_HIDDEN] as its OTP expiry: every send path
 * (never-send filter, Autopilot queue, Nexus shares, ledger backfill) needs otp_expires_at IS NULL, so it is kept from them,
 * while housekeeping's purge (otp_expires_at <= now) never reaches it, so nothing in the archive is deleted. The screens
 * still list it (they show an item while otp_expires_at is NULL or later than now).
 */
object OtpSweep {
  const val META = "otpDigitSweep"
  const val DONE = "1"
  /** Far-future OTP expiry: kept from every send path, never purged. */
  const val KEEP_HIDDEN = Long.MAX_VALUE

  /** The digits the candidate query looks for, one bound parameter each (instr, so nothing needs escaping). */
  val DIGITS: List<String> = (('٠'..'٩') + ('۰'..'۹')).map(Char::toString)

  fun needed(meta: String?): Boolean = meta != DONE

  /** Ingest's rule: a code, unless the text is a bank pattern (money news, never an OTP). */
  fun isOtp(pkg: String, text: String): Boolean = OtpDetector.isOtp(pkg, text) && BankParser.parse(text) == null

  /**
   * The second sweep, once, behind its own marker: messages saved before OtpDetector read a code stated outright next to an amount and a
   * money verb ("Rs. 500 will be debited. Your OTP is 4829") were kept as ordinary messages. Candidates are the unmarked items whose text
   * holds one of [STATED_WORDS] (lowercased, one bound instr each); a stated code that is not a bank pattern gets [KEEP_HIDDEN], never a purge.
   */
  // Bumped when the stated rule widened (Wave 7 review; Wave 9: any Unicode space or dash; Wave 16: a 120-character gap): a phone that ran
  // the first version runs the wider one once more.
  const val STATED_META = "otpStatedSweep4"
  val STATED_WORDS: List<String> = listOf("otp", "one-time", "one time", "passcode", "code", "کوڈ", "ٹی پی", "ٹیپی")

  fun statedMarks(rows: List<StoredText>): List<Long> =
    rows.filter { OtpDetector.statesCode(it.pkg, it.text) && BankParser.parse(it.text) == null }.map { it.id }

  /** The ids to mark with [KEEP_HIDDEN]. */
  fun marks(rows: List<StoredText>): List<Long> =
    rows.filter { r -> r.text.any { it.toString() in DIGITS } && isOtp(r.pkg, r.text) }.map { it.id }
}

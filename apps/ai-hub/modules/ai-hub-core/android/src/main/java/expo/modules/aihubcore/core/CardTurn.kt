package expo.modules.aihubcore.core

import androidx.biometric.BiometricPrompt

/**
 * One number for each card Jarvis shows, also when an open one is opened again. Only the newest may act: an older card's answer can still be on
 * its way, and a window it opened comes back under its own code, so neither reaches the card that took its place.
 */
class CardTurn {
  @Volatile var number = 0
    private set

  private var asked: String? = null
  private var from: String? = null

  /** The next card is opened by that app's Jarvis button. */
  @Synchronized fun askedBy(app: String) {
    asked = app
  }

  @Synchronized fun next(): Int {
    from = asked
    asked = null
    return ++number
  }

  /** The app whose button opened this card; null for the tile, the shortcut, AI hub's row and the assist gesture. */
  @Synchronized fun from(card: Int): String? = from.takeIf { holds(card) }

  fun holds(card: Int): Boolean = card > 0 && card == number

  @Volatile private var opened = 0

  /**
   * The owner's yes opens this card until it is left or replaced: only the newest card, only while it is in sight, never on a locked phone.
   * Says whether the card is open now.
   */
  fun unlock(card: Int, answer: OwnerAnswer, inSight: Boolean, phoneLocked: Boolean): Boolean {
    if (answer.yes && inSight && !phoneLocked && holds(card)) opened = card
    return unlocked(card)
  }

  fun unlocked(card: Int): Boolean = holds(card) && opened == card

  @Volatile private var openedToInflow = 0

  /**
   * Inflow said whether it needs no fingerprint ([without]). A yes opens this card to Inflow alone, under the rules of [unlock]; a no shuts it again.
   * It is kept apart from [unlocked], so the broker account still needs the owner's own yes. Says whether the card is open to Inflow this way now.
   */
  fun openInflow(card: Int, without: Boolean, inSight: Boolean, phoneLocked: Boolean): Boolean {
    if (!holds(card)) return false
    openedToInflow = if (without && inSight && !phoneLocked) card else 0
    return openedToInflow == card
  }

  /** By the owner's fingerprint, or because Inflow needs none. */
  fun inflowOpen(card: Int): Boolean = unlocked(card) || (holds(card) && openedToInflow == card)

  fun lock() {
    opened = 0
    openedToInflow = 0
  }

  // Lower 16 bits only: FragmentActivity refuses larger request codes.
  val speechCode: Int get() = 0x5000 or (number and 0xfff)
  val handOverCode: Int get() = 0x6000 or (number and 0xfff)
}

/** What the fingerprint or screen lock prompt answered. [message] is what to say when the check failed; null when the owner closed the prompt. */
class OwnerAnswer private constructor(val yes: Boolean, val message: String?) {
  companion object {
    val YES = OwnerAnswer(true, null)
    val NOT_ASKED = OwnerAnswer(false, null)
    val FAILED = OwnerAnswer(false, "Jarvis couldn't check your fingerprint. Try again.")
    private val NOT_SET_UP = OwnerAnswer(false, "Set up a fingerprint or screen lock in phone settings, then try again.")

    /** For BiometricPrompt's error codes: never a yes. */
    fun error(code: Int): OwnerAnswer = when (code) {
      BiometricPrompt.ERROR_USER_CANCELED, BiometricPrompt.ERROR_NEGATIVE_BUTTON, BiometricPrompt.ERROR_CANCELED -> NOT_ASKED
      BiometricPrompt.ERROR_NO_BIOMETRICS, BiometricPrompt.ERROR_NO_DEVICE_CREDENTIAL -> NOT_SET_UP
      else -> FAILED
    }
  }
}

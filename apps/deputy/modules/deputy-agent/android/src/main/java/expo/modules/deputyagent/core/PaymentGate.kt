package expo.modules.deputyagent.core

import java.util.Locale

/**
 * Whether an OK request looks like a payment, only to decide if the OK screen asks TunnelWall for "This Wi-Fi isn't trusted".
 * It never changes the verdict, the gate or the prompt; a miss only means no line, and a false match shows the line only on an untrusted network.
 * Uses what the gate already shows the owner: the step, its button and the app's name.
 */
object PaymentGate {
  private val STEP_WORDS = Regex(
    "\\b(pay|pays|paying|payment|payments|transfer|send money|buy|purchase|checkout|check out|place order|withdraw|recharge|top up|top-up|topup|ada karein|ada karen|ada karo|ada kar|adaigi|paise bhejo|paise bhejein)\\b",
    RegexOption.IGNORE_CASE,
  )
  // Urdu and Arabic: pay, payment, transfer, buy. Plain contains: Java's \b only knows ASCII letters.
  private val STEP_SCRIPT = listOf("ادا کر", "ادا کریں", "ادائیگی", "ادفع", "الدفع", "تحويل", "منتقل", "ٹرانسفر", "خریدیں", "شراء")
  private val MONEY_APP = Regex(
    "\\b(bank|banking|wallet|pay|paypal|easypaisa|jazzcash|sadapay|nayapay|upaisa|raast|finance|meezan|habib|ubl|hbl|mcb)\\b",
    RegexOption.IGNORE_CASE,
  )

  fun isPayment(confirm: Boolean, app: String, action: String, target: String?): Boolean {
    if (!confirm) return false
    val step = listOfNotNull(action, target).joinToString(" ")
    return readsLikePayment(step) || MONEY_APP.containsMatchIn(app.lowercase(Locale.ROOT))
  }

  /** Pay words in English, Roman Urdu, Urdu and Arabic; ScheduledRun uses them too, so a repeating payment is caught in any of them. */
  fun readsLikePayment(text: String): Boolean = STEP_WORDS.containsMatchIn(text) || STEP_SCRIPT.any { text.contains(it) }
}

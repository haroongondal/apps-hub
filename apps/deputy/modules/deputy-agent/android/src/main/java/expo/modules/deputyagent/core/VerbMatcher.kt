package expo.modules.deputyagent.core

import java.text.Normalizer
import java.util.Locale

/**
 * Irreversible verbs from SPEC §8.2, matched as whole words in English, Urdu, Arabic and Roman Urdu.
 * Words are split on anything that is not a Unicode letter, so Arabic script is kept. A false positive only costs the owner an extra tap.
 * shortcut: icon-only buttons and other languages are missed here; extend the list when the eval finds a miss.
 */
object VerbMatcher {
  private val MARKS = Regex("\\p{M}+")
  // Tatweel and every format character (soft hyphen, zero-width space, joiners, direction marks, word joiner, BOM, tag characters):
  // dropped in one reading, a word break in the other, so "Se<U+200B>nd" asks as "Send<U+200B>now" does.
  private val INVISIBLE = Regex("[\\p{Cf}\\u0640]")

  private val VERBS = listOf(
    "place order", "sign out", "log out",
    "send", "post", "publish", "reply", "share", "pay", "buy", "purchase", "order", "checkout", "confirm",
    "transfer", "withdraw", "deposit", "invest", "sell", "trade", "submit", "book", "reserve", "subscribe",
    "delete", "remove", "erase", "reset", "uninstall", "install", "call", "allow", "grant", "approve",
    "pair", "forward", "dial", "unsend", "donate",
  ).map { it.split(' ') }

  // Urdu, Arabic and Roman Urdu: send, pay, delete or remove, post, buy, confirm, transfer. Matched after fold(), so the spelling variants below agree.
  private val OTHER_LANGUAGES = listOf(
    "بھیجیں", "بھیجو", "بھیجیے", "بھیجنا", "ارسال", "ارسل", "إرسال", "أرسل",
    "ادا کریں", "ادا کرو", "ادائیگی", "ادفع", "دفع", "الدفع",
    "حذف", "احذف", "مٹائیں", "مٹاؤ", "ڈیلیٹ",
    "پوسٹ", "نشر", "انشر",
    "خریدیں", "خریدو", "خرید", "شراء", "اشتر",
    "تصدیق", "تاكيد", "تأكيد", "أكد", "اكد",
    "منتقل", "تحويل", "ٹرانسفر",
    "بھیج", "ادا کر", "مسح", "امسح", "الارسال",
    "bhejo", "bhejein", "bhejen", "bhej do", "ada karein", "ada karen", "ada karo", "adaigi", "delete karein", "delete karo",
    "hazf karein", "mitayein", "mitao", "kharidein", "tasdeeq", "muntaqil karein",
    "bhej", "ada kar", "mita do", "mita dein", "hata do", "hata dein", "hatao",
  ).map { it to fold(it).split(' ') }

  // One spelling per letter: Arabic yeh, kaf, alef-with-hamza and teh marbuta fold to the Urdu or plain form; marks (harakat) are dropped.
  private fun fold(s: String): String = s.lowercase(Locale.ROOT)
    .replace(MARKS, "").replace('ي', 'ی').replace('ى', 'ی').replace('ك', 'ک').replace('ہ', 'ه').replace('ۃ', 'ه').replace('ة', 'ه')
    .replace('أ', 'ا').replace('إ', 'ا').replace('آ', 'ا').replace('ؤ', 'و').replace('ئ', 'ی').replace('ھ', 'ه')

  private val CAMEL = Regex("([a-z])([A-Z])")
  private val NON_LATIN = Regex("[^a-z]+")
  private val NON_LETTERS = Regex("\\P{L}+")

  fun match(label: String?): String? {
    if (label.isNullOrBlank()) return null
    // NFKC turns Arabic presentation forms and full-width Latin into the plain letters the lists use.
    val nfkc = Normalizer.normalize(label, Normalizer.Form.NFKC)
    // An invisible character may sit inside a word ("Se\u00ADnd") or between two ("Delete\u2060it"): try both readings, and
    // ask when either holds a verb. Asking once too often costs a tap; missing a verb skips the owner.
    return listOf(nfkc.replace(INVISIBLE, ""), nfkc.replace(INVISIBLE, " ")).firstNotNullOfOrNull(::matchOne)
  }

  private fun matchOne(text: String): String? {
    val raw = text.substringAfter(":id/").replace(CAMEL, "$1 $2")
    val words = fold(raw).split(NON_LETTERS).filter { it.isNotEmpty() }
    // The old split too: an English verb glued to a non-ASCII letter ("Confirmé", "Sendبھیجیں") must still match.
    val latin = raw.lowercase(Locale.ROOT).split(NON_LATIN).filter { it.isNotEmpty() }
    return VERBS.firstOrNull { verb -> words.windowed(verb.size).any { it == verb } || latin.windowed(verb.size).any { it == verb } }?.joinToString(" ")
      ?: OTHER_LANGUAGES.firstOrNull { (_, verb) -> words.windowed(verb.size).any { it == verb } }?.first
      // "Clear" with what it clears ("Clear chat", "Clear watch history"); alone it is a calculator's C key.
      ?: "clear".takeIf { "clear" in words.dropLast(1) }
  }

  fun match(node: NodeRef): String? = listOf(node.text, node.desc, node.childText, node.hint, node.viewId).firstNotNullOfOrNull { match(it) }
}

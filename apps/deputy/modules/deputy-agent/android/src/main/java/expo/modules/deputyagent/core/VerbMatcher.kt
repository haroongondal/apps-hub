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

  // Urdu, Arabic and Roman Urdu: send, pay, delete or remove, post, buy, sell, confirm, transfer. Matched after fold(), so the spelling variants below agree.
  private val OTHER_LANGUAGES = listOf(
    "بھیجیں", "بھیجو", "بھیجیے", "بھیجنا", "ارسال", "ارسل", "إرسال", "أرسل",
    "ادا کریں", "ادا کرو", "ادائیگی", "ادفع", "دفع", "الدفع",
    "حذف", "احذف", "مٹائیں", "مٹاؤ", "ڈیلیٹ",
    "پوسٹ", "نشر", "انشر",
    "خریدیں", "خریدو", "خرید", "شراء", "اشتر",
    "فروخت", "بیچیں", "بیچو", "بیچ دو", "بيع", "البيع", "بع", "farokht", "becho", "bechein", "bechen", "bech do", "bech dein",
    "تصدیق", "تاكيد", "تأكيد", "أكد", "اكد",
    "منتقل", "تحويل", "ٹرانسفر",
    "بھیج", "ادا کر", "مسح", "امسح", "الارسال",
    "bhejo", "bhejein", "bhejen", "bhej do", "ada karein", "ada karen", "ada karo", "adaigi", "delete karein", "delete karo",
    "hazf karein", "mitayein", "mitao", "kharidein", "tasdeeq", "muntaqil karein",
    "bhej", "ada kar", "mita do", "mita dein", "hata do", "hata dein", "hatao",
  ).map { it to fold(it).split(' ') }

  // Words that change or confirm something or sign in. Only a read-only app refuses them (Policy.readOnly): anywhere else a
  // question on every Cancel, OK or Login would be noise. "Close" alone closes a pop-up; with a position or an account it is a trade.
  private val CHANGES = listOf(
    "log in", "sign in", "close position", "close positions", "close account", "close all", "square off",
    "cancel", "modify", "edit", "amend", "change", "update", "yes", "ok", "okay", "proceed", "continue", "execute", "save", "apply", "accept", "agree",
    "login", "signin", "exercise", "renew", "redeem", "convert", "switch", "exit", "enable", "disable", "add", "freeze", "unfreeze", "next", "done", "finish",
  ).map { it.split(' ') }

  // The same in Urdu, Arabic and Roman Urdu.
  private val CHANGES_OTHER_LANGUAGES = listOf(
    "منسوخ", "ترمیم", "تبدیل", "اپ ڈیٹ", "ہاں", "ٹھیک ہے", "اوکے", "جاری رکھیں", "آگے بڑھیں", "محفوظ", "لاگو", "قبول", "متفق", "لاگ ان", "سائن ان", "تجدید", "شامل", "اگلا", "مکمل", "ختم", "فعال", "منجمد",
    "إلغاء", "تعديل", "تغيير", "تحديث", "نعم", "موافق", "أوافق", "متابعة", "استمرار", "تنفيذ", "حفظ", "تطبيق", "تسجيل الدخول", "دخول", "ممارسة", "تجديد", "إضافة", "التالي", "تم", "إنهاء", "تفعيل", "تعطيل", "تجميد", "استرداد", "خروج",
    "mansookh", "tarmeem", "tabdeel", "haan", "theek hai", "jari rakhein", "aage barhein", "mehfooz", "qubool", "tajdeed", "shamil", "agla", "mukammal", "khatam",
  ).map { it to fold(it).split(' ') }

  // One spelling per letter: Arabic yeh, kaf, alef-with-hamza and teh marbuta fold to the Urdu or plain form; marks (harakat) are dropped.
  private fun fold(s: String): String = s.lowercase(Locale.ROOT)
    .replace(MARKS, "").replace('ي', 'ی').replace('ى', 'ی').replace('ك', 'ک').replace('ہ', 'ه').replace('ۃ', 'ه').replace('ة', 'ه')
    .replace('أ', 'ا').replace('إ', 'ا').replace('آ', 'ا').replace('ؤ', 'و').replace('ئ', 'ی').replace('ھ', 'ه')

  private val CAMEL = Regex("([a-z])([A-Z])")
  private val NON_LATIN = Regex("[^a-z]+")
  private val NON_LETTERS = Regex("\\P{L}+")

  fun match(label: String?): String? = readings(label).firstNotNullOfOrNull(::matchOne)

  private fun readings(label: String?): List<String> {
    if (label.isNullOrBlank()) return emptyList()
    // NFKC turns Arabic presentation forms and full-width Latin into the plain letters the lists use.
    val nfkc = Normalizer.normalize(label, Normalizer.Form.NFKC)
    // An invisible character may sit inside a word ("Se\u00ADnd") or between two ("Delete\u2060it"): try both readings, and
    // ask when either holds a verb. Asking once too often costs a tap; missing a verb skips the owner.
    return listOf(nfkc.replace(INVISIBLE, ""), nfkc.replace(INVISIBLE, " "))
  }

  private fun raw(text: String) = text.substringAfter(":id/").replace(CAMEL, "$1 $2")

  private fun words(text: String) = fold(raw(text)).split(NON_LETTERS).filter { it.isNotEmpty() }

  // "Clear" with what it clears ("Clear chat", "Clear watch history"); alone it is a calculator's C key.
  private fun matchOne(text: String): String? = find(text, VERBS, OTHER_LANGUAGES) ?: "clear".takeIf { "clear" in words(text).dropLast(1) }

  private fun find(text: String, latinVerbs: List<List<String>>, otherVerbs: List<Pair<String, List<String>>>): String? {
    val words = words(text)
    // The old split too: an English verb glued to a non-ASCII letter ("Confirmé", "Sendبھیجیں") must still match.
    val latin = raw(text).lowercase(Locale.ROOT).split(NON_LATIN).filter { it.isNotEmpty() }
    return latinVerbs.firstOrNull { verb -> words.windowed(verb.size).any { it == verb } || latin.windowed(verb.size).any { it == verb } }?.joinToString(" ")
      ?: otherVerbs.firstOrNull { (_, verb) -> words.windowed(verb.size).any { it == verb } }?.first
  }

  fun match(node: NodeRef): String? = texts(node).firstNotNullOfOrNull { match(it) }

  /** A word that changes or confirms something or signs in, in anything the element says about itself. */
  fun matchChange(node: NodeRef): String? = texts(node).flatMap(::readings).firstNotNullOfOrNull { find(it, CHANGES, CHANGES_OTHER_LANGUAGES) }

  // A trade button's short names. Every read-only app refuses them (Policy.readOnly), as Deputy can't know every bank; a standard app's "B" or "Long" asks nothing.
  private val SIDES = setOf("b", "s", "bs", "sb", "long", "short", "place", "bid", "ask", "offer", "go", "enter", "square", "reverse", "punch", "exec")
  // Words that may stand beside one and leave it a button: "Go long now", the id "btnB". Any other word makes it something else ("Long-term funds").
  private val BESIDE = setOf("now", "all", "at", "market", "mkt", "limit", "lmt", "open", "btn", "button")
  private val SIDE_AND_NUMBER = Regex("^(b|s|long|short|bid|ask|offer|place)[^\\p{L}\\p{N}]*\\p{N}") // "B 120.50", "Long 10 ABC"
  private val GLUED = Regex("^(buy|sell)|(buy|sell)$|(place|new|cancel|modify|submit|confirm)order|(order|trade)now")
  /** Whether anything the element says about itself is a trade button's short or glued name. */
  fun isTrade(node: NodeRef): Boolean = texts(node).flatMap(::readings).any { text ->
    val words = words(text)
    words.any(SIDES::contains) && words.all { it in SIDES || it in BESIDE } || SIDE_AND_NUMBER.containsMatchIn(fold(text.trim())) ||
      words.any(GLUED::containsMatchIn)
  }

  // Pages that only show things though their name holds a refused word (owner, 2026-12-27). The whole name, never a part of one.
  private val PAGES = setOf(
    "order history", "order book", "order status", "trade history", "trade summary", "trade log", "transaction history", "deposit history", "withdrawal history",
  )

  /** Whether every name the element gives itself is one of those pages, and its id says nothing else that acts. */
  fun isPage(node: NodeRef): Boolean {
    val name = listOf(node.text, node.desc, node.childText, node.hint).mapNotNull { it?.trim()?.lowercase(Locale.ROOT)?.ifEmpty { null } }.distinct().singleOrNull()
    if (name !in PAGES) return false
    val rest = NodeRef(node.pkg, (words(node.viewId.orEmpty()) - words(name!!).toSet()).joinToString(" "), null, null, null, node.bounds)
    return match(rest) == null && matchChange(rest) == null
  }

  private fun texts(node: NodeRef) = listOf(node.text, node.desc, node.childText, node.hint, node.viewId)
}

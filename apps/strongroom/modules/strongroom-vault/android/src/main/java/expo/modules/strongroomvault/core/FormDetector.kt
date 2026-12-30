package expo.modules.strongroomvault.core

import java.util.Locale

data class FieldNode(
  val index: Int,
  val hints: List<String>,
  val inputType: Int,
  val htmlType: String?,
  val htmlAutocomplete: String?,
  val htmlName: String?,
  val idEntry: String?,
  val hintText: String?,
  val webDomain: String?,
  val webScheme: String? = null,
  /** The web `maxlength` attribute or the view's length filter; null when the field sets none. */
  val maxLength: Int? = null,
  /** The box's label and its id on a web page, a line each. */
  val labels: String? = null,
  /** What Chrome takes the box for, such as ACCOUNT_CREATION_PASSWORD. */
  val guess: String? = null,
)

/** The web domain and scheme a form's target fields report; both null for a native form. */
data class Origin(val domain: String?, val scheme: String?)

data class CardFields(val number: Int?, val holder: Int?, val expMonth: Int?, val expYear: Int?, val expDate: Int?, val cvc: Int?)

/**
 * [otp] lists every code field in the form, in field order (§15.2); [confirm] is any further new-password field (the repeat box on a signup form).
 * [password] and [newPassword] can be one box: a form that says nothing gets both the saved logins and a suggestion.
 * [current]: a plain text box that says it holds the current password, beside new-password boxes. A save reads it; nothing is filled into it.
 */
data class DetectedForm(
  val username: Int?,
  val password: Int?,
  val newPassword: Int?,
  val card: CardFields?,
  val otp: List<Int> = emptyList(),
  val confirm: List<Int> = emptyList(),
  val current: Int? = null,
)

object FormDetector {
  // View.AUTOFILL_HINT_* / androidx HintConstants and android.text.InputType, copied (checked against android-36) so core/ has no Android imports.
  private val HINT_ROLES = mapOf(
    "username" to Role.USERNAME,
    "newUsername" to Role.USERNAME,
    "emailAddress" to Role.USERNAME_CANDIDATE,
    "password" to Role.PASSWORD,
    "newPassword" to Role.NEW_PASSWORD,
    "creditCardNumber" to Role.CC_NUMBER,
    "creditCardSecurityCode" to Role.CC_CVC,
    "creditCardExpirationDate" to Role.CC_DATE,
    "creditCardExpirationMonth" to Role.CC_MONTH,
    "creditCardExpirationYear" to Role.CC_YEAR,
    "personName" to Role.CC_HOLDER,
    "creditCardExpirationDay" to Role.OTHER,
    "smsOTPCode" to Role.OTP,
    "emailOTPCode" to Role.OTP,
    "2faAppOTPCode" to Role.OTP,
    "oneTimeCode" to Role.OTP,
    "name" to Role.OTHER,
    "phone" to Role.OTHER,
    "postalAddress" to Role.OTHER,
    "postalCode" to Role.OTHER,
  ).mapKeys { it.key.lowercase(Locale.ROOT) }
  private val AUTOCOMPLETE_ROLES = mapOf(
    "username" to Role.USERNAME,
    "email" to Role.USERNAME_CANDIDATE,
    "current-password" to Role.PASSWORD,
    "new-password" to Role.NEW_PASSWORD,
    "cc-number" to Role.CC_NUMBER,
    "cc-csc" to Role.CC_CVC,
    "cc-exp" to Role.CC_DATE,
    "cc-exp-month" to Role.CC_MONTH,
    "cc-exp-year" to Role.CC_YEAR,
    "cc-name" to Role.CC_HOLDER,
    "one-time-code" to Role.OTP,
  )
  private const val CLASS_MASK = 0xf
  private const val VARIATION_MASK = 0xff0
  private const val CLASS_TEXT = 1
  private const val CLASS_NUMBER = 2
  private const val NUMBER_PASSWORD = 0x10
  private const val TEXT_VISIBLE_PASSWORD = 0x90
  private val TEXT_PASSWORDS = setOf(0x80, 0xe0)
  private val TEXT_EMAILS = setOf(0x20, 0xd0)
  private const val RANK_HINT = 0
  private const val RANK_AUTOCOMPLETE = 1
  private const val RANK_TYPE = 2
  private const val RANK_VISIBLE_TYPE = 3
  private const val RANK_NUMBER_TYPE = 4
  private const val RANK_KEYWORD = 5
  private val SPACE = Regex("\\s+")
  private val CAMEL_HUMP = Regex("([a-z0-9])([A-Z])")
  private val PASSWORD_WORD = Regex("(?<![a-z])(pass(word|wd|code|phrase)(?![a-z])|pass$)")
  private val OTP_WORD = Regex("(?<![a-z0-9])(code|otp|verification|2\\s?fa|confirmation|tasdeeq|tasdiq|tasdeek|رمز|كود|کوڈ|تصدیق|التحقق)(?![a-z0-9])")
  private val OTP_NOT = Regex("(?<![a-z0-9])(cvc|cvv|csc|pin|security|card|postal|post|zip|country|area|pass(word|wd|code|phrase)?)(?![a-z0-9])")
  private val NUMERIC_HTML = setOf("number", "tel")
  private val USER_WORD = Regex("user|email|login")
  // "Current employer" is a question of its own: these words mean a password only beside one, beside login, or alone.
  private val CURRENT_LOGIN = Regex("(?<![a-z])(current|old|existing|previous)[^\\p{L}]+login(?![a-z])")
  private val CURRENT_ALONE = Regex("[^\\p{L}]*(current|old|existing|previous)[^\\p{L}]*")
  // Chrome's names (field_types.cc) for a box that takes a new password.
  private val NEW_GUESSES = setOf("ACCOUNT_CREATION_PASSWORD", "NEW_PASSWORD", "PROBABLY_NEW_PASSWORD")
  private val HTML_TYPES = setOf("text", "email", "password", "tel", "number")

  private enum class Role { USERNAME, USERNAME_CANDIDATE, PASSWORD, NEW_PASSWORD, OTP, CC_NUMBER, CC_HOLDER, CC_MONTH, CC_YEAR, CC_DATE, CC_CVC, OTHER }

  private class Hit(val index: Int, val role: Role, val rank: Int)

  fun detect(nodes: List<FieldNode>): DetectedForm {
    val sorted = nodes.filterNot { isIgnored(it) }.sortedBy { it.index }
    val hits = sorted.mapNotNull { n -> classify(n)?.let { (role, rank) -> Hit(n.index, role, rank) } }

    // A lower rank is a stronger signal, and a weaker one never beats it.
    fun best(role: Role) = hits.filter { it.role == role }.minByOrNull { it.rank }
    val strongestPassword = best(Role.PASSWORD)
    val boxes = newPasswordBoxes(sorted, hits)
    // Where the page itself says which box is new, a saved password never goes into its repeat. Where that is our guess, it may be a sign-in after all.
    val said = hits.any { it.role == Role.NEW_PASSWORD }
    // Beside new-password boxes, one that shows a password or says so is the current one: never the username, which lists show.
    val shown = if (boxes.isEmpty()) emptyList() else sorted.filter { it.index < boxes.first() && isShownPassword(it) }.map { it.index }
    // A saved password goes only into a box that is one by its type or the page's own mark: a text box named "password_hint" shows what is put there.
    val (real, text) = shown.partition { i -> hits.any { it.index == i && it.role == Role.PASSWORD && it.rank <= RANK_NUMBER_TYPE } }
    val password = real.lastOrNull()
      ?: (if (said) hits.filter { it.role == Role.PASSWORD && it.rank <= RANK_TYPE && it.index !in boxes }.minByOrNull { it.rank } else strongestPassword?.takeIf { shown.isEmpty() || it.index !in boxes })?.index
    val newPassword = boxes.firstOrNull()
    // Lists show usernames, so in doubt a box is none.
    val noUser = shown + sorted.filter { saysPassword(it) }.map { it.index }
    val anchor = password ?: newPassword
    val username = if (anchor == null) {
      best(Role.USERNAME)?.index
    } else {
      // A visible or numeric password field above the real one is a login name box that switches autocorrect off.
      val before = hits
        .map { h -> if (strongestPassword != null && h.role == Role.PASSWORD && h.rank in RANK_VISIBLE_TYPE..RANK_NUMBER_TYPE && h.rank > strongestPassword.rank) Hit(h.index, Role.USERNAME_CANDIDATE, h.rank) else h }
        .filter { (it.role == Role.USERNAME || it.role == Role.USERNAME_CANDIDATE) && it.index < anchor && it.index !in noUser }
      val rank = before.minOfOrNull { it.rank }
      before.lastOrNull { it.rank == rank }?.index
        ?: sorted.lastOrNull { n -> n.index < anchor && n.index !in noUser && hits.none { it.index == n.index } && isPlainText(n) }?.index
    }

    val number = best(Role.CC_NUMBER)?.index
    val expMonth = best(Role.CC_MONTH)?.index
    val expYear = best(Role.CC_YEAR)?.index
    val expDate = best(Role.CC_DATE)?.index
    val cvc = best(Role.CC_CVC)?.index
    val card = if (listOfNotNull(number, expMonth, expYear, expDate, cvc).isEmpty()) null else CardFields(number, best(Role.CC_HOLDER)?.index, expMonth, expYear, expDate, cvc)
    val otp = hits.filter { it.role == Role.OTP }.map { it.index }
    return DetectedForm(username, password, newPassword, card, otp, boxes.drop(1), text.lastOrNull().takeIf { password == null })
  }

  /** The page marks the box as the username, or it takes an email address: then its words don't matter. */
  private fun isMarkedUser(n: FieldNode) = classify(n)?.let { (role, rank) -> role == Role.USERNAME || (role == Role.USERNAME_CANDIDATE && rank < RANK_KEYWORD) } == true

  /** "Password", "Current password", "Old password": by its own name, id, placeholder or label, whatever its type. */
  private fun saysPassword(n: FieldNode) = !isMarkedUser(n) && SignupBoxes.saysPassword(words(n))

  /** By its words, or by its keyboard type unless its words say user. */
  private fun isShownPassword(n: FieldNode): Boolean {
    if (isMarkedUser(n)) return false
    if (saysPassword(n) || CURRENT_LOGIN.containsMatchIn(words(n)) || parts(n).any { CURRENT_ALONE.matches(it) }) return true
    return isPasswordBox(n) && classify(n)?.second in RANK_VISIBLE_TYPE..RANK_NUMBER_TYPE && !USER_WORD.containsMatchIn(words(n))
  }

  private fun parts(n: FieldNode) = (listOfNotNull(n.idEntry, n.htmlName, n.hintText) + n.labels.orEmpty().lines()).map(::camelLower)

  private fun words(n: FieldNode) = parts(n).joinToString(" ")

  private fun newPasswordBoxes(nodes: List<FieldNode>, hits: List<Hit>): List<Int> {
    val byIndex = nodes.associateBy { it.index }
    fun origin(h: Hit) = byIndex.getValue(h.index).let { Origin(it.webDomain, it.webScheme) }
    val masked = hits.filter { it.role == Role.NEW_PASSWORD || (it.role == Role.PASSWORD && it.rank <= RANK_TYPE) }
    // A box in another frame is another form; only the page's own word ties it to this one, and the domain check then refuses it.
    val from = (masked.firstOrNull { it.role == Role.NEW_PASSWORD } ?: masked.firstOrNull())?.let(::origin)
    val form = masked.filter { it.role == Role.NEW_PASSWORD || origin(it) == from }
    return SignupBoxes.find(form.map { if (it.role == Role.NEW_PASSWORD) SignupBoxes.Kind.NEW else kindOf(byIndex.getValue(it.index)) }).map { form[it].index }
  }

  private fun kindOf(n: FieldNode): SignupBoxes.Kind {
    if ((n.hints + n.htmlAutocomplete.orEmpty().split(SPACE)).any { it.equals("current-password", ignoreCase = true) }) return SignupBoxes.Kind.CURRENT
    val words = SignupBoxes.kindOf(words(n))
    return when {
      words == SignupBoxes.Kind.CURRENT || words == SignupBoxes.Kind.OTHER || words == SignupBoxes.Kind.REPEAT -> words
      n.guess == "CONFIRMATION_PASSWORD" -> SignupBoxes.Kind.REPEAT
      n.guess in NEW_GUESSES -> SignupBoxes.Kind.NEW
      else -> words
    }
  }

  fun allTargetsInDomain(nodes: List<FieldNode>, form: DetectedForm, requesterHost: String): Boolean {
    val host = Matching.normalizeHost(requesterHost) ?: return false
    val targets = targets(form)
    return targets.isNotEmpty() && targets.all { i ->
      val found = nodes.filter { it.index == i }
      found.isNotEmpty() && found.all { n -> n.webDomain?.let { Matching.normalizeHost(it) } == host }
    }
  }

  // From the target fields only, so an unrelated WebView elsewhere in the window can't name the requester; null when they disagree.
  fun origin(nodes: List<FieldNode>, form: DetectedForm): Origin? {
    val origins = targets(form).flatMap { i -> nodes.filter { it.index == i } }.map { Origin(it.webDomain, it.webScheme) }.distinct()
    return if (origins.size > 1) null else origins.firstOrNull() ?: Origin(null, null)
  }

  // Every field a dataset can fill, the repeat boxes included: the generated password goes into them too. And the one a save reads beside them.
  private fun targets(form: DetectedForm): List<Int> {
    val c = form.card
    return listOfNotNull(form.username, form.password, form.newPassword, form.current, c?.number, c?.holder, c?.expMonth, c?.expYear, c?.expDate, c?.cvc) + form.confirm + form.otp
  }

  private fun classify(n: FieldNode): Pair<Role, Int>? {
    val hit = n.hints.firstNotNullOfOrNull { hintRole(it.lowercase(Locale.ROOT)) }?.let { it to RANK_HINT }
      ?: n.htmlAutocomplete?.lowercase(Locale.ROOT)?.split(SPACE)?.firstNotNullOfOrNull { autocompleteRole(it) }?.let { it to RANK_AUTOCOMPLETE }
      ?: inputTypeSignal(n)
      ?: keywordRole(n)?.let { it to RANK_KEYWORD }
    // A password box is never a code box, whatever a page calls it: banks label password inputs "OTP".
    return if (hit?.first == Role.OTP && isPasswordBox(n)) Role.OTHER to hit.second else hit
  }

  // Chrome and WebView pass a page's autocomplete tokens (new-password, cc-number…) as the hints, never as an "autocomplete" HtmlInfo attribute.
  private fun hintRole(hint: String): Role? = HINT_ROLES[hint] ?: autocompleteRole(hint) ?: Role.OTP.takeIf { "otp" in hint }

  private fun autocompleteRole(token: String): Role? = AUTOCOMPLETE_ROLES[token] ?: Role.OTHER.takeIf { token.startsWith("cc-") }

  private fun inputTypeSignal(n: FieldNode): Pair<Role, Int>? {
    val cls = n.inputType and CLASS_MASK
    val variation = n.inputType and VARIATION_MASK
    return when {
      n.htmlType.equals("password", ignoreCase = true) -> Role.PASSWORD to RANK_TYPE
      cls == CLASS_TEXT && variation in TEXT_PASSWORDS -> Role.PASSWORD to RANK_TYPE
      cls == CLASS_TEXT && variation == TEXT_VISIBLE_PASSWORD -> Role.PASSWORD to RANK_VISIBLE_TYPE
      cls == CLASS_NUMBER && variation == NUMBER_PASSWORD -> Role.PASSWORD to RANK_NUMBER_TYPE
      n.htmlType.equals("email", ignoreCase = true) -> Role.USERNAME_CANDIDATE to RANK_TYPE
      cls == CLASS_TEXT && variation in TEXT_EMAILS -> Role.USERNAME_CANDIDATE to RANK_TYPE
      else -> null
    }
  }

  // The same boxes inputTypeSignal calls passwords, spelled out so a hint or a name can never make one a code field.
  private fun isPasswordBox(n: FieldNode): Boolean {
    val cls = n.inputType and CLASS_MASK
    val variation = n.inputType and VARIATION_MASK
    return n.htmlType.equals("password", ignoreCase = true) ||
      (cls == CLASS_TEXT && variation in TEXT_PASSWORDS) ||
      (cls == CLASS_TEXT && variation == TEXT_VISIBLE_PASSWORD) ||
      (cls == CLASS_NUMBER && variation == NUMBER_PASSWORD)
  }

  private fun keywordRole(n: FieldNode): Role? {
    val cls = n.inputType and CLASS_MASK
    if (isSearch(n) || (cls != CLASS_TEXT && cls != CLASS_NUMBER && n.htmlType?.lowercase(Locale.ROOT) !in HTML_TYPES)) return null
    val names = listOfNotNull(n.idEntry, n.htmlName, n.hintText)
    if (names.any { PASSWORD_WORD.containsMatchIn(camelLower(it)) }) return Role.PASSWORD
    if (names.any { USER_WORD.containsMatchIn(it.lowercase(Locale.ROOT)) }) return Role.USERNAME_CANDIDATE
    // A verification-code box (§15.2): numeric, short, named like a code — and not some other kind of code (cvc, zip, country…).
    if (cls != CLASS_NUMBER && n.htmlType?.lowercase(Locale.ROOT) !in NUMERIC_HTML) return null
    if (n.maxLength != null && n.maxLength !in 4..8) return null
    if (names.none { OTP_WORD.containsMatchIn(camelLower(it)) }) return null
    if (names.any { OTP_NOT.containsMatchIn(camelLower(it)) }) return null
    return Role.OTP
  }

  private fun camelLower(s: String): String = CAMEL_HUMP.replace(s, "$1 $2").lowercase(Locale.ROOT).trim()

  private fun isIgnored(n: FieldNode): Boolean {
    val type = n.htmlType?.trim()?.lowercase(Locale.ROOT)
    return !type.isNullOrEmpty() && type !in HTML_TYPES
  }

  private fun isPlainText(n: FieldNode): Boolean {
    val plainInput = (n.inputType and CLASS_MASK) == CLASS_TEXT && (n.inputType and VARIATION_MASK) == 0
    return (plainInput || n.htmlType.equals("text", ignoreCase = true)) && !isSearch(n)
  }

  private fun isSearch(n: FieldNode): Boolean =
    n.htmlType.equals("search", ignoreCase = true) || listOfNotNull(n.idEntry, n.htmlName, n.hintText).any { it.contains("search", ignoreCase = true) }
}

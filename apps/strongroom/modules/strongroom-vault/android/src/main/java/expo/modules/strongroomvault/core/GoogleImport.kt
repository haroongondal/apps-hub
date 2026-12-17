package expo.modules.strongroomvault.core

import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.nio.charset.CodingErrorAction
import java.util.Base64
import java.util.Locale

/** [cardsAndNotes]: the card and note rows of a Strongroom export (CsvExport); a Google file has none. */
data class ImportResult(val logins: List<Entry.Login>, val merged: Int, val flagged: Int, val cardsAndNotes: List<Entry> = emptyList())

class ImportError(message: String) : Exception(message)

/**
 * Blank as both importers read a name or note: only whitespace (Kotlin's) and invisible format characters (\p{Cf}: a byte-order
 * mark, a bidi or zero-width mark), so a cell holding only U+FEFF is blank on the phone and in the extension alike.
 */
internal fun isBlankText(s: String): Boolean =
  s.codePoints().allMatch { Character.isWhitespace(it) || Character.isSpaceChar(it) || Character.getType(it) == Character.FORMAT.toInt() }

object GoogleImport {
  private const val NOT_GOOGLE = "This file isn't a Google Passwords export. Export again from Google Password Manager and pick that file."
  private const val DAMAGED = "This file is damaged: a quoted field never ends. Export again from Google Password Manager."
  private const val NOT_UTF8 =
    "This file isn't saved as UTF-8, so some letters would import wrong. Export again from Google Password Manager, or in Excel save it as CSV UTF-8."
  private const val FLAG_PREFIX = "Imported twice with different passwords. Delete the wrong one.\n"
  private const val ANDROID = "android://"
  private val PACKAGE = Regex("[A-Za-z0-9_.]+")
  private val MONTH = Regex("[0-9]{1,2}")

  // place: what the login is for. A linked login uses its sites and apps; an unlinked one its raw URL (else its name), so unrelated ones never pool.
  private class Row(val place: List<Any>, val importedFrom: String?, val login: Entry.Login)

  /** The file's text. Bytes that aren't UTF-8 (Excel's plain CSV is Windows-1252) refuse the file, so no password imports with a replacement character in it. */
  fun text(bytes: ByteArray): String {
    val chars = try {
      Charsets.UTF_8.newDecoder()
        .onMalformedInput(CodingErrorAction.REPORT)
        .onUnmappableCharacter(CodingErrorAction.REPORT)
        .decode(ByteBuffer.wrap(bytes))
    } catch (e: CharacterCodingException) {
      throw ImportError(NOT_UTF8)
    }
    return try {
      chars.toString()
    } finally {
      if (chars.hasArray()) chars.array().fill('\u0000')
    }
  }

  fun parse(csv: String, now: Long): ImportResult {
    val records = try {
      Csv.parse(csv)
    } catch (e: IllegalArgumentException) {
      throw ImportError(DAMAGED)
    }.filterNot { row -> row.all { it.isEmpty() } }
    val header = records.firstOrNull()?.map { it.trim().lowercase(Locale.ROOT) } ?: throw ImportError(NOT_GOOGLE)
    val (nameAt, urlAt, userAt, passAt) = listOf("name", "url", "username", "password").map { header.indexOf(it) }
    if (minOf(nameAt, urlAt, userAt, passAt) < 0) throw ImportError(NOT_GOOGLE)
    val noteAt = header.indexOf("note")
    val cardsAndNotes = ArrayList<Entry>()

    val rows = records.drop(1).mapIndexedNotNull { n, row ->
      if (row.size > header.size) {
        throw ImportError("Row ${n + 1} of this file has more columns than its header, so a value may be split. Export again from Google Password Manager.")
      }
      fun cell(at: Int) = row.getOrElse(at) { "" } // a missing column (index -1) reads as empty
      fun col(name: String) = cell(header.indexOf(name))
      when (col("type")) {
        "card" -> {
          // An empty month is no month; anything else must be a month, or the card would fill forms with "13".
          val monthText = col("exp_month").trim()
          val month = if (monthText.isEmpty()) null else monthText.takeIf { MONTH.matches(it) }?.toIntOrNull()?.takeIf { it in 1..12 }
            ?: throw ImportError("Row ${n + 1} of this file has a card expiry month that isn't 1 to 12. Fix it in the file and import again.")
          cardsAndNotes += Entry.Card(
            cell(nameAt), col("holder"), col("number"), month, col("exp_year").trim().toIntOrNull(), col("cvc"), cell(noteAt), now,
          )
          return@mapIndexedNotNull null
        }
        "note" -> {
          cardsAndNotes += Entry.Note(cell(nameAt), cell(noteAt), now)
          return@mapIndexedNotNull null
        }
      }
      val url = cell(urlAt).trim()
      val name = cell(nameAt)
      val site = Matching.siteFromUrl(url)
      val android = androidUrl(url)
      val app = android?.let { (b64, pkg) -> sha256(b64)?.let { AppLink(AppId(pkg, hex(it)), col("app_domain").trim().ifEmpty { null }) } }
      val unlinked = site == null && app == null
      val totp = col("totp").trim().ifEmpty { null }?.let { u ->
        val refusal = Otp.refusal(u)
        if (refusal != null) throw ImportError("Row ${n + 1} of this file has an authenticator code link we can't read ($refusal).")
        u
      }
      Row(
        place = when {
          !unlinked -> listOf(listOfNotNull(site), listOfNotNull(app))
          url.isNotEmpty() -> listOf("url", url)
          else -> listOf("name", if (isBlankText(name)) "" else name.trim())
        },
        importedFrom = url.takeIf { unlinked && it.isNotEmpty() },
        login = Entry.Login(
          name = if (!isBlankText(name)) name else { site?.let { Matching.registrableDomain(it.host) ?: it.host } ?: android?.second ?: "" },
          username = cell(userAt),
          password = cell(passAt),
          sites = listOfNotNull(site),
          apps = listOfNotNull(app),
          note = cell(noteAt),
          totp = totp,
          updatedAt = now,
        ),
      )
    }

    val groups = rows.groupBy { listOf(it.place, it.login.username, it.login.password) }.values
    val shared = groups.groupingBy { it.first().place to it.first().login.username }.eachCount().filterValues { it > 1 }.keys
    var flagged = 0
    val logins = groups.map { group ->
      val first = group.first()
      val isFlagged = (first.place to first.login.username) in shared
      if (isFlagged) flagged++
      val lines = group.map { it.login.note }.filterNot(::isBlankText).distinct() + listOfNotNull(first.importedFrom?.let { "Imported from $it" })
      first.login.copy(note = (if (isFlagged) FLAG_PREFIX else "") + lines.joinToString("\n"))
    }
    return ImportResult(logins, merged = rows.size - groups.size, flagged = flagged, cardsAndNotes = cardsAndNotes)
  }

  /** (base64 hash, package) of an `android://<hash>@<package>/` URL, or null; the hash may contain '/' but never '@', so split on the first '@'. */
  private fun androidUrl(url: String): Pair<String, String>? {
    if (!url.startsWith(ANDROID, ignoreCase = true)) return null
    val rest = url.substring(ANDROID.length)
    val at = rest.indexOf('@')
    if (at < 0) return null
    val pkg = rest.substring(at + 1).substringBefore('/')
    return if (PACKAGE.matches(pkg)) rest.substring(0, at) to pkg else null
  }

  private fun sha256(b64: String): ByteArray? {
    val bytes = try {
      Base64.getDecoder().decode(b64)
    } catch (e: IllegalArgumentException) {
      try {
        Base64.getUrlDecoder().decode(b64)
      } catch (e2: IllegalArgumentException) {
        return null
      }
    }
    return bytes.takeIf { it.size == 32 }
  }

  private fun hex(bytes: ByteArray) = bytes.joinToString("") { "%02x".format(it.toInt() and 0xff) }
}

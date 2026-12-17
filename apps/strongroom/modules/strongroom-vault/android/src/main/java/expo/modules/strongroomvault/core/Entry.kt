package expo.modules.strongroomvault.core

import java.time.DateTimeException
import java.time.LocalDate
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonArrayBuilder
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.addJsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray

data class Site(val https: Boolean, val host: String)

data class AppId(val pkg: String, val certSha256: String) {
  init {
    require(DIGEST.matches(certSha256)) { "certSha256 must be 64 lowercase hex characters" }
  }

  private companion object {
    val DIGEST = Regex("[0-9a-f]{64}")
  }
}

data class AppLink(val app: AppId, val domain: String?)

sealed interface Entry {
  val updatedAt: Long

  data class Login(
    val name: String,
    val username: String,
    val password: String,
    val sites: List<Site>,
    val apps: List<AppLink>,
    val note: String,
    override val updatedAt: Long,
    val totp: String? = null,
  ) : Entry {
    init {
      // The invariant lives in the type: a login can never hold an invalid URI, whoever builds it.
      if (totp != null) require(Otp.parse(totp) != null) { "totp must be a valid otpauth://totp/ URI" }
    }

    override fun toString() = "Login(name=$name, username=$username, password=***, sites=$sites, apps=$apps, note=***, totp=***, updatedAt=$updatedAt)"
  }

  data class Card(
    val name: String,
    val holder: String,
    val number: String,
    val expMonth: Int?,
    val expYear: Int?,
    val cvc: String,
    val note: String,
    override val updatedAt: Long,
  ) : Entry {
    override fun toString() =
      "Card(name=$name, holder=$holder, number=***, expMonth=$expMonth, expYear=$expYear, cvc=***, note=***, updatedAt=$updatedAt)"
  }

  data class Note(val name: String, val text: String, override val updatedAt: Long) : Entry {
    override fun toString() = "Note(name=$name, text=***, updatedAt=$updatedAt)"
  }

  data class Pass(
    val name: String,
    val code: String,
    val format: PassFormat,
    val note: String,
    override val updatedAt: Long,
    /** Optional last day the pass is valid. An older build that edits the pass drops it. */
    val expiresOn: LocalDate? = null,
  ) : Entry {
    override fun toString() = "Pass(name=$name, code=***, format=${format.id}, note=***, expiresOn=$expiresOn, updatedAt=$updatedAt)"
  }

  data class Deleted(override val updatedAt: Long) : Entry
}

enum class PassFormat(val id: String) {
  QR("qr"),
  CODE128("code128"),
  EAN13("ean13"),
  ;

  companion object {
    fun of(id: String): PassFormat? = entries.firstOrNull { it.id == id }
  }
}

/** `YYYY-MM-DD`, a real day in 2000..2999; null for anything else. */
fun parseExpiry(s: String): LocalDate? =
  try {
    LocalDate.parse(s).takeIf { it.year in 2000..2999 && it.toString() == s }
  } catch (e: DateTimeException) {
    null
  }

object EntryJson {
  fun encode(e: Entry): String = buildJsonObject {
    when (e) {
      is Entry.Login -> {
        put("type", "login")
        put("name", e.name)
        put("username", e.username)
        put("password", e.password)
        putJsonArray("sites") { e.sites.forEach { addSite(it) } }
        putJsonArray("apps") { e.apps.forEach { addAppLink(it) } }
        put("note", e.note)
        if (e.totp != null) put("totp", e.totp)
      }
      is Entry.Card -> {
        put("type", "card")
        put("name", e.name)
        put("holder", e.holder)
        put("number", e.number)
        put("expMonth", e.expMonth)
        put("expYear", e.expYear)
        put("cvc", e.cvc)
        put("note", e.note)
      }
      is Entry.Note -> {
        put("type", "note")
        put("name", e.name)
        put("text", e.text)
      }
      is Entry.Pass -> {
        put("type", "pass")
        put("name", e.name)
        put("code", e.code)
        put("format", e.format.id)
        put("note", e.note)
        if (e.expiresOn != null) put("expiresOn", e.expiresOn.toString()) // absent, never null, like totp
      }
      is Entry.Deleted -> put("type", "deleted")
    }
    put("updatedAt", e.updatedAt)
  }.toString()

  fun decode(s: String): Entry? = try {
    val o = StrictJson.parse(s).jsonObject
    val updatedAt = o.long("updatedAt").takeIf { it in -StrictJson.MAX_SAFE..StrictJson.MAX_SAFE } ?: malformed("updatedAt")
    when (o.string("type")) {
      "login" -> Entry.Login(
        name = o.string("name"),
        username = o.string("username"),
        password = o.string("password"),
        sites = o.objects("sites").map { it.site() },
        apps = o.objects("apps").map { it.appLink() },
        note = o.string("note"),
        totp = o.absentOrNull("totp"),
        updatedAt = updatedAt,
      )
      "card" -> Entry.Card(
        name = o.string("name"),
        holder = o.string("holder"),
        number = o.string("number"),
        expMonth = o.optInt("expMonth"),
        expYear = o.optInt("expYear"),
        cvc = o.string("cvc"),
        note = o.string("note"),
        updatedAt = updatedAt,
      )
      "note" -> Entry.Note(o.string("name"), o.string("text"), updatedAt)
      "pass" -> Entry.Pass(
        name = o.string("name"),
        code = o.string("code"),
        format = PassFormat.of(o.string("format")) ?: malformed("format"),
        note = o.string("note"),
        updatedAt = updatedAt,
        // A date that doesn't read is dropped, not fatal: the pass itself stays usable.
        expiresOn = (o["expiresOn"] as? JsonPrimitive)?.takeIf { it.isString }?.content?.let(::parseExpiry),
      )
      "deleted" -> Entry.Deleted(updatedAt)
      else -> null // a type from a newer build: the callers keep the sealed record untouched and count it unreadable
    }
  } catch (e: IllegalArgumentException) {
    null // SerializationException, a wrong JSON type, a bad number and AppId's digest check are all IllegalArgumentExceptions
  } catch (e: StackOverflowError) {
    null // kotlinx recurses on array nesting; an Error would slip past callers' catch (e: Exception)
  }
}

internal fun JsonArrayBuilder.addSite(s: Site) = addJsonObject { put("https", s.https); put("host", s.host) }

internal fun JsonArrayBuilder.addAppLink(a: AppLink) =
  addJsonObject { put("pkg", a.app.pkg); put("certSha256", a.app.certSha256); put("domain", a.domain) }

internal fun JsonObject.site() = Site(bool("https"), string("host"))

internal fun JsonObject.appLink() = AppLink(AppId(string("pkg"), string("certSha256")), optString("domain"))

/**
 * The vault's JSON, read exactly as the extension's JSON.parse reads it: no raw control character inside a string, no bare word
 * but true, false and null, and no number written with a fraction, an exponent or a leading zero (every number the vault stores
 * is an integer), so "1.0" or "1e0" where an integer belongs is refused on both sides. The encoders never write any of these.
 */
internal object StrictJson {
  /** 2^53 - 1: the largest integer the extension's numbers hold exactly. */
  const val MAX_SAFE = 9_007_199_254_740_991L

  fun parse(text: String): JsonElement {
    check(text)
    return Json.parseToJsonElement(text)
  }

  private fun check(text: String) {
    var i = 0
    var inString = false
    while (i < text.length) {
      val c = text[i]
      if (inString) {
        when {
          c == '\\' -> i++
          c == '"' -> inString = false
          c < ' ' -> malformed("a control character in a string")
        }
        i++
        continue
      }
      when {
        c == '"' -> inString = true
        c in " \t\n\r{}[]:," -> {}
        else -> {
          // A bare value: kotlinx alone would also take a leading zero or any unquoted word, which JSON.parse refuses.
          var j = i
          while (j < text.length && text[j] !in " \t\n\r{}[]:,\"") j++
          val word = text.substring(i, j)
          if (word != "true" && word != "false" && word != "null" && !INTEGER.matches(word)) malformed("a bare value that is not an integer, true, false or null")
          i = j
          continue
        }
      }
      i++
    }
  }

  private val INTEGER = Regex("-?(0|[1-9][0-9]*)")
}

private fun malformed(key: String): Nothing = throw IllegalArgumentException("malformed field $key")

private fun JsonObject.literal(key: String): JsonPrimitive = this[key] as? JsonPrimitive ?: malformed(key)

internal fun JsonObject.string(key: String): String = literal(key).takeIf { it.isString }?.content ?: malformed(key)

internal fun JsonObject.long(key: String): Long = literal(key).takeIf { !it.isString }?.longOrNull ?: malformed(key)

internal fun JsonObject.int(key: String): Int = literal(key).takeIf { !it.isString }?.intOrNull ?: malformed(key)

internal fun JsonObject.bool(key: String): Boolean = literal(key).takeIf { !it.isString }?.booleanOrNull ?: malformed(key)

internal fun JsonObject.optString(key: String): String? = if (literal(key) is JsonNull) null else string(key)

/** Null when the key is missing or null, the string when present, malformed otherwise. */
internal fun JsonObject.absentOrNull(key: String): String? =
  when (this[key]) {
    null, is JsonNull -> null
    else -> string(key)
  }

internal fun JsonObject.optInt(key: String): Int? = if (literal(key) is JsonNull) null else int(key)

internal fun JsonObject.obj(key: String): JsonObject = this[key] as? JsonObject ?: malformed(key)

internal fun JsonObject.objects(key: String): List<JsonObject> =
  (this[key] as? JsonArray ?: malformed(key)).map { it as? JsonObject ?: malformed(key) }

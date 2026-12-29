package expo.modules.haloengine.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put
import java.util.Base64

/** A file the owner saved: the settings (link switches always off) and each theme photo as base64 JPEG. */
class SettingsFileData(val settings: Settings, val photos: Map<String, ByteArray>)

/** What an import would do. photos are keyed by the theme id the import gives the theme on this phone. */
class ImportPlan(val settings: Settings, val photos: Map<String, ByteArray>, val changes: List<String>)

/**
 * Export and import of Halo's settings and themes, through files the owner picks in the system file picker.
 * The settings go through SettingsCodec both ways, so a hand-edited or hostile file can only give valid settings.
 * Link switches and the battery page never travel: the file holds their defaults, and an import keeps the phone's own.
 */
object SettingsFile {
  const val KIND = "halo-settings"
  const val VERSION = 1
  /** A photo is stored at most 1440 px on the long side; this leaves room for any JPEG of that size. */
  const val MAX_PHOTO_BYTES = 8 * 1024 * 1024
  /** 20 themes, each with a full-size photo in base64, plus the settings. */
  const val MAX_FILE_BYTES = 32 * 1024 * 1024
  const val MAX_THEMES = 20
  private const val MAX_NAME = 40
  private val ID = Regex("^[a-z0-9-]{1,40}$")

  fun fileName(isoDate: String): String = "halo-settings-$isoDate.json"

  /** Photos are given for themes whose photo file exists; a theme with photo=true and no bytes is saved without one. */
  fun encode(s: Settings, photos: Map<String, ByteArray>, exportedAt: Long): String {
    val themes = s.themes.map { it.copy(photo = it.photo && photos[it.id] != null) }
    val doc = Json.parseToJsonElement(SettingsCodec.encode(s.copy(themes = themes, links = SettingsLinks(), battery = SettingsBattery()))) as JsonObject
    return buildJsonObject {
      put("kind", KIND)
      put("version", VERSION)
      put("exportedAt", exportedAt)
      put("settings", doc)
      put("photos", buildJsonObject {
        themes.filter { it.photo }.forEach { t -> put(t.id, Base64.getEncoder().encodeToString(photos.getValue(t.id))) }
      })
    }.toString()
  }

  /** The file as bytes, or null when an import could not read it back: a backup that will not load is lost data. */
  fun bytes(s: Settings, photos: Map<String, ByteArray>, exportedAt: Long, max: Int = MAX_FILE_BYTES): ByteArray? {
    if (photos.values.sumOf { (it.size + 2L) / 3 * 4 } > max) return null // before building a text that large
    return encode(s, photos, exportedAt).toByteArray(Charsets.UTF_8).takeIf { it.size <= max }
  }

  /** Null when this is not a Halo settings file (or one from a newer Halo). Never throws. */
  fun decode(json: String): SettingsFileData? {
    val root = runCatching { Json.parseToJsonElement(json) }.getOrNull() as? JsonObject ?: return null
    if ((root["kind"] as? JsonPrimitive)?.takeIf { it.isString }?.content != KIND) return null
    if ((root["version"] as? JsonPrimitive)?.takeIf { !it.isString }?.longOrNull != VERSION.toLong()) return null
    val doc = root["settings"] as? JsonObject ?: return null
    val decoded = SettingsCodec.decode(doc.toString())
    val raw = root["photos"] as? JsonObject ?: JsonObject(emptyMap())
    val photos = HashMap<String, ByteArray>()
    for (t in decoded.themes) {
      if (!t.photo) continue
      val text = (raw[t.id] as? JsonPrimitive)?.takeIf { it.isString }?.content ?: continue
      photo(text)?.let { photos[t.id] = it }
    }
    val themes = decoded.themes.map { it.copy(name = themeName(it.name) ?: it.id, photo = it.photo && photos.containsKey(it.id)) }
    return SettingsFileData(decoded.copy(themes = themes, links = SettingsLinks(), battery = SettingsBattery()), photos)
  }

  private val BREAKS = Regex("[\\p{Cc}\\p{Zl}\\p{Zp}\\s]+")
  // Format characters but the joiners (emoji and Urdu need them): direction marks and overrides, invisible tags, lone surrogates.
  private val HIDDEN = Regex("[\\p{Cs}[\\p{Cf}&&[^\\u200C\\u200D]]]")

  /** A theme name is the one free text a file carries, and the screen that asks before applying shows it: one plain line, or null. */
  fun themeName(name: String): String? = name.replace(HIDDEN, "").replace(BREAKS, " ").trim().ifEmpty { null }

  /** Base64 that decodes to at most MAX_PHOTO_BYTES and starts like a JPEG; anything else is no photo. */
  fun photo(text: String): ByteArray? {
    if (text.length > (MAX_PHOTO_BYTES / 3 + 1) * 4) return null
    val bytes = runCatching { Base64.getDecoder().decode(text) }.getOrNull() ?: return null
    if (bytes.size < 4 || bytes.size > MAX_PHOTO_BYTES) return null
    val jpeg = bytes[0] == 0xFF.toByte() && bytes[1] == 0xD8.toByte() && bytes[2] == 0xFF.toByte()
    return bytes.takeIf { jpeg }
  }

  /**
   * The file's settings replace the phone's, except the link switches and the battery page, which stay as they are on the phone. Themes are added,
   * never replaced: a theme the phone already has (same look whatever its name, no photo) is not added again, so importing a
   * file twice adds nothing the second time; a name already used gets
   * " (2)", " (3)"…; an id already used gets a new one; past 20 themes the rest are left out. The always-on theme and time
   * slots follow their themes to the ids they get here.
   */
  fun plan(current: Settings, file: SettingsFileData): ImportPlan {
    val themes = current.themes.toMutableList()
    val idMap = HashMap<String, String>()
    val photos = LinkedHashMap<String, ByteArray>()
    val added = ArrayList<String>()
    val skipped = ArrayList<String>()
    for (t in file.settings.themes) {
      val same = themes.firstOrNull { !t.photo && !it.photo && it.copy(id = "", name = "") == t.copy(id = "", name = "") }
      if (same != null) {
        idMap[t.id] = same.id
        skipped += if (same.name == t.name) "Theme ${t.name} is already here, so it is not added again."
        else "Theme ${t.name} is already here as ${same.name}, so it is not added again."
        continue
      }
      if (themes.size >= MAX_THEMES) {
        skipped += "Theme ${t.name} is not added: Halo keeps at most $MAX_THEMES themes."
        continue
      }
      val id = uniqueId(t.id, themes.map { it.id }.toSet())
      val name = uniqueName(t.name, themes.map { it.name }.toSet())
      val bytes = file.photos[t.id]?.takeIf { t.photo }
      themes += t.copy(id = id, name = name, photo = bytes != null)
      if (bytes != null) photos[id] = bytes
      idMap[t.id] = id
      added += if (bytes != null) "Adds theme $name with its photo." else "Adds theme $name."
    }
    val ids = themes.map { it.id }.toSet()
    val f = file.settings.aod
    val aod = f.copy(
      themeId = idMap[f.themeId]?.takeIf { it in ids } ?: current.aod.themeId,
      slots = f.slots.mapNotNull { s -> idMap[s.themeId]?.takeIf { it in ids }?.let { s.copy(themeId = it) } },
    )
    val next = file.settings.copy(aod = aod, themes = themes, links = current.links, battery = current.battery)
    return ImportPlan(next, photos, changes(current, next) + added + skipped)
  }

  /** Plain lines for the screen that asks before applying; empty when the file matches the phone. */
  fun changes(a: Settings, b: Settings): List<String> = buildList {
    fun onOff(was: Boolean, now: Boolean, what: String) {
      if (was != now) add("$what ${if (now) "on" else "off"}.")
    }
    onOff(a.enabled, b.enabled, "Edge lights turn")
    if (a.pattern != b.pattern) add("The light pattern changes.")
    if (a.params != b.params) add("The look of the lights changes.")
    if (a.colors != b.colors) add("The light colours change.")
    if (a.edges != b.edges) add("The fit to the screen edges changes.")
    onOff(a.notify.enabled, b.notify.enabled, "Notification flashes turn")
    if (a.notify.copy(enabled = true) != b.notify.copy(enabled = true)) add("Notification flash settings change.")
    if (a.rules != b.rules) add("When to hide the lights changes.")
    onOff(a.aod.enabled, b.aod.enabled, "The always-on screen turns")
    if (a.aod.copy(enabled = true) != b.aod.copy(enabled = true)) add("Always-on screen settings change.")
  }

  internal fun uniqueId(id: String, taken: Set<String>): String {
    if (id !in taken && ID.matches(id)) return id
    for (n in 2..999) {
      val suffix = "-$n"
      val c = id.take(MAX_NAME - suffix.length).trimEnd('-').ifEmpty { "theme" } + suffix
      if (c !in taken) return c
    }
    var n = 1
    while ("theme-x$n" in taken) n++
    return "theme-x$n"
  }

  internal fun uniqueName(name: String, taken: Set<String>): String {
    if (name !in taken) return name
    var n = 2
    while (true) {
      val suffix = " ($n)"
      val base = name.take(MAX_NAME - suffix.length).let { if (it.lastOrNull()?.isHighSurrogate() == true) it.dropLast(1) else it }.trimEnd()
      val c = base + suffix
      if (c !in taken) return c
      n++
    }
  }
}

package expo.modules.haloengine.core

import java.util.Base64
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.longOrNull

/** The file Design Editor hands over with ADD_FACE (packages/app-link-contract, "ADD_FACE and the face file"), read as outside data. */
object FaceFile {
  const val MAX_BYTES = 12 * 1024 * 1024
  const val MAX_PICTURE_BYTES = 8 * 1024 * 1024

  class Face(val name: String, val design: FaceDesign, val picture: ByteArray)

  /** Only a content:// file served by the very app that asked, so never one of Halo's own or a third app's. */
  fun mayRead(scheme: String?, authority: String?, caller: String?, ownerOf: (String) -> String?): Boolean =
    scheme == "content" && authority != null && caller != null && ownerOf(authority) == caller

  /** Null when this is not a face file this Halo can use. Never throws. */
  fun decode(json: String): Face? {
    val root = runCatching { Json.parseToJsonElement(json) }.getOrNull() as? JsonObject ?: return null
    fun string(k: String) = (root[k] as? JsonPrimitive)?.takeIf { it.isString }?.content
    if (string("kind") != "halo-face" || (root["version"] as? JsonPrimitive)?.takeIf { !it.isString }?.longOrNull != 1L) return null
    val page = root["page"] as? JsonObject ?: return null
    val design = FaceDesign.decode(JsonObject(page + ("parts" to (root["parts"] ?: return null)))) ?: return null
    return Face(string("name")?.let(SettingsFile::themeName)?.let(SettingsCodec::cutName) ?: "My face", design, picture(string("picture") ?: return null) ?: return null)
  }

  /** Base64 that decodes to at most MAX_PICTURE_BYTES and starts like a PNG or a JPEG; Backgrounds decodes and writes it again. */
  private fun picture(text: String): ByteArray? {
    if (text.length > (MAX_PICTURE_BYTES / 3 + 1) * 4) return null
    val bytes = runCatching { Base64.getDecoder().decode(text) }.getOrNull()?.takeIf { it.size in 8..MAX_PICTURE_BYTES } ?: return null
    val head = bytes.take(3).map { it.toInt() and 0xFF }
    return bytes.takeIf { head == listOf(0xFF, 0xD8, 0xFF) || head == listOf(0x89, 0x50, 0x4E) }
  }

  fun theme(id: String, face: Face): Theme =
    Theme(id, face.name, FaceDesign.FACE, photo = true, dim = 0.0, edge = ThemeEdge(on = false), design = face.design)

  /** The settings with the face as a new last theme, and its id (which also names the picture file); null at the most themes Halo keeps. */
  fun add(s: Settings, face: Face, use: Boolean): Pair<Settings, String>? {
    if (s.themes.size >= SettingsFile.MAX_THEMES) return null
    val id = SettingsFile.uniqueId("face", s.themes.map { it.id }.toSet())
    val theme = theme(id, face).copy(name = SettingsFile.uniqueName(face.name, s.themes.map { it.name }.toSet()))
    return s.copy(themes = s.themes + theme, aod = if (use) s.aod.copy(themeId = id) else s.aod) to id
  }

  /** `doc` was written by a Halo that did not know the face yet (it stays open beside Design Editor in split screen): the face stays, and in use if it was put there; a list that is full by now stays as written. */
  fun keep(doc: Settings, added: Theme, use: Boolean): Settings =
    if (doc.themes.any { it.id == added.id } || doc.themes.size >= SettingsFile.MAX_THEMES) doc else doc.copy(themes = doc.themes + added, aod = if (use) doc.aod.copy(themeId = added.id) else doc.aod)

  /** Why the face would not show yet, in words; null when nothing is in the way. */
  fun note(s: Settings): String? = when {
    !s.aod.enabled -> "The always-on screen is off. Turn it on in Halo, under Screen."
    s.aod.slots.isNotEmpty() -> "Your time slots still choose the theme. Pick this face in a slot to see it."
    else -> null
  }
}

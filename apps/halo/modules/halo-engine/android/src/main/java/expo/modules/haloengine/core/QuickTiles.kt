package expo.modules.haloengine.core

/** The two Quick Settings tiles. Each one flips one switch of the settings document, nothing else. */
enum class QuickTile(val label: String) {
  LIGHTS("Edge lights"),
  AOD("Always-on screen"),
}

/** ON and OFF follow the stored switch. SETUP: what the tile needs is missing, so a tap opens Halo and changes nothing. */
enum class TileMode { ON, OFF, SETUP }

/** What the tile shows: the label, the line under it and its state. */
data class TileLook(val mode: TileMode, val label: String, val subtitle: String)

/** What a tap does: store these settings through the app's own write path, or open the app. */
sealed interface TileTap {
  data class Write(val settings: Settings) : TileTap
  object OpenApp : TileTap
}

/**
 * Pure tile decisions; the TileService only reads the inputs and acts on the answer.
 * Both tiles need "Show over other apps": the lights draw in an overlay window, and the always-on screen is
 * started from the background on screen off, which Android allows only with that permission.
 */
object QuickTiles {
  fun isOn(tile: QuickTile, s: Settings): Boolean = when (tile) {
    QuickTile.LIGHTS -> s.enabled
    QuickTile.AOD -> s.aod.enabled
  }

  fun mode(tile: QuickTile, s: Settings, overlayAllowed: Boolean): TileMode = when {
    !overlayAllowed -> TileMode.SETUP
    isOn(tile, s) -> TileMode.ON
    else -> TileMode.OFF
  }

  fun look(tile: QuickTile, s: Settings, overlayAllowed: Boolean): TileLook {
    val mode = mode(tile, s, overlayAllowed)
    val subtitle = when (mode) {
      TileMode.ON -> "On"
      TileMode.OFF -> "Off"
      TileMode.SETUP -> "Set up in Halo"
    }
    return TileLook(mode, tile.label, subtitle)
  }

  /** Only the tile's own switch changes; every other setting stays as stored. */
  fun flip(tile: QuickTile, s: Settings): Settings = when (tile) {
    QuickTile.LIGHTS -> s.copy(enabled = !s.enabled)
    QuickTile.AOD -> s.copy(aod = s.aod.copy(enabled = !s.aod.enabled))
  }

  fun tap(tile: QuickTile, s: Settings, overlayAllowed: Boolean): TileTap =
    if (!overlayAllowed) TileTap.OpenApp else TileTap.Write(flip(tile, s))
}

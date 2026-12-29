package expo.modules.haloengine.core

/** Themes the gallery offers. Adding one copies it into the person's own list, where it is an ordinary theme; the ids here only name the pictures. */
object ReadyThemes {
  class Group(val name: String, val themes: List<Theme>)

  private fun theme(
    id: String, name: String, face: String, vararg colours: String, size: String = "m", position: String = "centre", h24: Boolean = true,
    date: Boolean = true, battery: Boolean = true, edge: String? = null,
  ) = Theme(
    id, name, face, FaceOptions(size = size, position = position, h24 = h24, date = date, battery = battery),
    SettingsColors(ColorSource.PALETTE, colours.toList()), edge = if (edge == null) ThemeEdge(on = false) else ThemeEdge(on = true, pattern = edge),
  )

  val groups: List<Group> = listOf(
    Group("Quiet nights", listOf(
      theme("moonlight", "Moonlight", "moon", "#F3EBD3", "#9DB2D6", size = "l"),
      theme("love-note", "Love note", "handwritten", "#FBE3EA", "#FF8FAB", size = "l"),
      theme("hairline", "Hairline", "minimal-line", "#E8DCC8", "#E0A458", size = "l", position = "bottom"),
      theme("fireflies", "Fireflies", "binary-dots", "#D9F99D", "#FDE047", position = "top", edge = "fireflies"),
      theme("slow-orbit", "Slow orbit", "orbit", "#A7F3D0", "#FDBA74", size = "l", position = "bottom"),
    )),
    Group("Big and clear", listOf(
      theme("skyline", "Skyline", "tall-lines", "#FFFFFF", "#FF9F6B"),
      theme("amber-hour", "Amber hour", "big-hour", "#FFC247", "#FF7A45", size = "l", position = "bottom", edge = "ember-drift"),
      theme("column", "Column", "vertical", "#7DE2D1", "#FFFFFF", size = "l"),
      theme("berry-stack", "Berry stack", "stacked", "#F0ABFC", "#C4B5FD", position = "bottom"),
      theme("in-words", "In words", "word-clock", "#FFFFFF", "#B9F18C", size = "l"),
    )),
    Group("Old favourites", listOf(
      theme("first-chapter", "First chapter", "book-page", "#F5EBDC", "#D9A066", size = "l"),
      theme("old-radio", "Old radio", "radio-dial", "#FFD9A0", "#FF5A4F", size = "l"),
      theme("gold-watch", "Gold watch", "ring-analog", "#F2D27A", "#FFFFFF", size = "l"),
      theme("green-screen", "Green screen", "typewriter", "#5CFF8F", "#5CFF8F", size = "l", position = "top"),
      theme("station-board", "Station board", "split-flap", "#FFFFFF", "#FFD23F", position = "top"),
      theme("neon-sign", "Neon sign", "big-digits", "#FF6EC7", "#4DE8FF", edge = "ripple"),
    )),
    Group("More at a glance", listOf(
      theme("this-month", "This month", "month", "#E6EDF7", "#7CC4FF", size = "l"),
      theme("this-week", "This week", "calendar-strip", "#FFFFFF", "#FF8A8A", position = "bottom"),
      theme("day-so-far", "Day so far", "arc-progress", "#E0F2FE", "#38BDF8", size = "l"),
      theme("here-and-utc", "Here and UTC", "dual-time", "#C7D2FE", "#6EE7F9", size = "l", position = "top", date = false, battery = false),
    )),
  )

  val all: List<Theme> = groups.flatMap { it.themes }
}

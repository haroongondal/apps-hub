package expo.modules.haloengine.core

/**
 * Holds the full-screen lights window's drawing surface only while the edge moves. Android destroys a window's surface while
 * its view is GONE, so an edge that is still, hidden or on a dark screen keeps no picture memory; the window itself stays.
 */
class OverlayPower(private val edge: Edge, private val animate: () -> Boolean) {
  interface Edge {
    var visible: Boolean
    val moving: Boolean
    /** The edge path has its size, which only a visible view gets. */
    val laidOut: Boolean
    fun kick()
    fun stop()
  }

  /** A hide rule matched. */
  var hidden = false
    set(v) { field = v; sync() }

  /** The screen is off or the always-on screen shows: nothing here can be seen. */
  var resting = false
    set(v) { field = v; sync() }

  /** Shown first: a GONE view neither draws nor loops. */
  fun kick() {
    show()
    edge.kick()
  }

  fun show() {
    if (!hidden && !resting) edge.visible = true
  }

  /** Call when the loop ended or the view got its size. */
  fun sync() {
    val play = animate()
    edge.visible = !hidden && !resting && (play || edge.moving || !edge.laidOut)
    if (!edge.visible) edge.stop() else if (play) edge.kick()
  }
}

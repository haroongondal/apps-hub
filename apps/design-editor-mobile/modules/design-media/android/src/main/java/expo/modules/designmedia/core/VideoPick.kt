package expo.modules.designmedia.core

import kotlin.math.min

// The number to give Android's photo picker, which refuses one below 2 (it then picks one) or above its own limit.
fun pickMax(room: Int, limit: Int): Int? = min(room, limit).takeIf { it >= 2 }

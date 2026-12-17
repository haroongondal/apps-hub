// Stand-ins for core-ktx's androidx.core.graphics colour helpers.
package androidx.core.graphics

import androidx.annotation.ColorInt
import androidx.annotation.RequiresApi

@ColorInt public fun String.toColorInt(): Int = TODO("stand-in")
@RequiresApi(26) @ColorInt public fun Long.toColorInt(): Int = TODO("stand-in")

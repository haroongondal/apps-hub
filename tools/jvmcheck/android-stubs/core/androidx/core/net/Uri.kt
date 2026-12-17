// Stand-ins for core-ktx's androidx.core.net Uri helpers.
package androidx.core.net

import android.net.Uri
import java.io.File

public fun String.toUri(): Uri = TODO("stand-in")
public fun File.toUri(): Uri = TODO("stand-in")
public fun Uri.toFile(): File = TODO("stand-in")

package expo.modules.clipboardcore.android

import androidx.core.content.FileProvider

/** A FileProvider of its own (a subclass, so its manifest name cannot collide with another library's). Paths: res/xml/clip_image_paths.xml. */
class ClipImageProvider : FileProvider()

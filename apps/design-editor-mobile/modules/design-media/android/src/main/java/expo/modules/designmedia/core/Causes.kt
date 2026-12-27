package expo.modules.designmedia.core

// An error and everything that caused it, for logcat: each one's type and the place it was thrown. The messages are left out
// because they can hold a file's name or address; only the graphics driver's own error text is kept, which cannot.
fun causeChain(e: Throwable): String = generateSequence(e) { it.cause }.take(8).joinToString(" < ") { t ->
  val at = t.stackTrace.firstOrNull()?.let { " at ${it.className.substringAfterLast('.')}.${it.methodName}:${it.lineNumber}" }.orEmpty()
  val name = t.javaClass.name.substringAfterLast('.')
  name + (if (name.endsWith("GlException")) " (${t.message})" else "") + at
}

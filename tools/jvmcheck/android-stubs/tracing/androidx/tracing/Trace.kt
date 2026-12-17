// Stand-in for androidx.tracing.Trace (tracing 1.2): signatures only.
package androidx.tracing

public object Trace {
  @JvmStatic public fun isEnabled(): Boolean = TODO("stand-in")
  @JvmStatic public fun forceEnableAppTracing(): Unit = TODO("stand-in")
  @JvmStatic public fun beginSection(label: String): Unit = TODO("stand-in")
  @JvmStatic public fun endSection(): Unit = TODO("stand-in")
  @JvmStatic public fun beginAsyncSection(methodName: String, cookie: Int): Unit = TODO("stand-in")
  @JvmStatic public fun endAsyncSection(methodName: String, cookie: Int): Unit = TODO("stand-in")
  @JvmStatic public fun setCounter(counterName: String, counterValue: Int): Unit = TODO("stand-in")
}

// tracing-ktx
public inline fun <T> trace(label: String, block: () -> T): T = TODO("stand-in")
public inline fun <T> trace(lazyLabel: () -> String, block: () -> T): T = TODO("stand-in")

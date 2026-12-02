package android.os;

// Stand-in: signatures only. The clocks throw: a test needs an injected clock, not the device's.
public final class SystemClock {
  private SystemClock() {}
  public static long elapsedRealtime() { throw jvmcheck.Stubs.called(); }
  public static long elapsedRealtimeNanos() { throw jvmcheck.Stubs.called(); }
  public static long uptimeMillis() { throw jvmcheck.Stubs.called(); }
  public static long currentThreadTimeMillis() { throw jvmcheck.Stubs.called(); }
  public static void sleep(long ms) { throw jvmcheck.Stubs.called(); }
}

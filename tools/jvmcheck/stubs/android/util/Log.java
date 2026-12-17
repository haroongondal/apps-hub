package android.util;

// Stand-in: signatures only. Every method throws, like Android's own unit-test jar.
public final class Log {
  public static final int VERBOSE = 2;
  public static final int DEBUG = 3;
  public static final int INFO = 4;
  public static final int WARN = 5;
  public static final int ERROR = 6;
  private Log() {}
  public static int v(String tag, String msg) { throw jvmcheck.Stubs.called(); }
  public static int v(String tag, String msg, Throwable tr) { throw jvmcheck.Stubs.called(); }
  public static int d(String tag, String msg) { throw jvmcheck.Stubs.called(); }
  public static int d(String tag, String msg, Throwable tr) { throw jvmcheck.Stubs.called(); }
  public static int i(String tag, String msg) { throw jvmcheck.Stubs.called(); }
  public static int i(String tag, String msg, Throwable tr) { throw jvmcheck.Stubs.called(); }
  public static int w(String tag, String msg) { throw jvmcheck.Stubs.called(); }
  public static int w(String tag, String msg, Throwable tr) { throw jvmcheck.Stubs.called(); }
  public static int w(String tag, Throwable tr) { throw jvmcheck.Stubs.called(); }
  public static int e(String tag, String msg) { throw jvmcheck.Stubs.called(); }
  public static int e(String tag, String msg, Throwable tr) { throw jvmcheck.Stubs.called(); }
  public static boolean isLoggable(String tag, int level) { throw jvmcheck.Stubs.called(); }
  public static String getStackTraceString(Throwable tr) { throw jvmcheck.Stubs.called(); }
}

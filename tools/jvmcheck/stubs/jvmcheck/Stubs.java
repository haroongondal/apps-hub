package jvmcheck;

import java.io.FileWriter;
import java.io.IOException;

// Every stand-in method throws the exception this returns. It also notes the call (stand-in method and the test that
// reached it) in the file named by the `jvmcheck.stubLog` property, so a test that swallows the exception still shows up.
// A library probing for Android by reflection (Kotlin's stdlib loads android.os.Build$VERSION) is not noted: it catches the
// failure and carries on as on a plain JVM, exactly as with no stand-in.
public final class Stubs {
  private Stubs() {}

  public static UnsupportedOperationException called() {
    StackTraceElement[] st = Thread.currentThread().getStackTrace();
    String stub = st.length > 2 ? st[2].getClassName() + "." + st[2].getMethodName() : "?";
    String caller = null;
    for (StackTraceElement e : st) {
      String c = e.getClassName();
      if (c.equals("java.lang.Thread") || c.startsWith("jvmcheck.") || c.startsWith("android.") || c.startsWith("androidx.")) continue;
      caller = c;
      break;
    }
    String test = "?";
    for (StackTraceElement e : st) if (e.getClassName().endsWith("Test") || e.getClassName().contains("Test$")) { test = e.getClassName() + "." + e.getMethodName(); break; }
    String log = System.getProperty("jvmcheck.stubLog");
    if (log != null && !"java.lang.Class".equals(caller)) {
      synchronized (Stubs.class) {
        try (FileWriter w = new FileWriter(log, true)) { w.write(stub + " <- " + test + "\n"); } catch (IOException ignored) {}
      }
    }
    return new UnsupportedOperationException("Android stand-in " + stub + " is not available on the JVM");
  }
}

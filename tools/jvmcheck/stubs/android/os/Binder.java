package android.os;

// Stand-in: signatures only. There is no binder call on the JVM, so the caller's identity throws.
public class Binder {
  public Binder() { throw jvmcheck.Stubs.called(); }
  public static int getCallingUid() { throw jvmcheck.Stubs.called(); }
  public static int getCallingPid() { throw jvmcheck.Stubs.called(); }
  public static long clearCallingIdentity() { throw jvmcheck.Stubs.called(); }
  public static void restoreCallingIdentity(long token) { throw jvmcheck.Stubs.called(); }
}

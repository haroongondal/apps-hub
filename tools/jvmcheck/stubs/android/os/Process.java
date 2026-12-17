package android.os;

// Stand-in: signatures only.
public class Process {
  public static final int SYSTEM_UID = 1000;
  public static int myUid() { throw jvmcheck.Stubs.called(); }
  public static int myPid() { throw jvmcheck.Stubs.called(); }
}

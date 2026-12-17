package android.util;

// Stand-in: signatures only (flag values are Android's).
public final class Base64 {
  public static final int DEFAULT = 0;
  public static final int NO_PADDING = 1;
  public static final int NO_WRAP = 2;
  public static final int CRLF = 4;
  public static final int URL_SAFE = 8;
  public static final int NO_CLOSE = 16;
  private Base64() {}
  public static byte[] decode(String str, int flags) { throw jvmcheck.Stubs.called(); }
  public static byte[] decode(byte[] input, int flags) { throw jvmcheck.Stubs.called(); }
  public static byte[] encode(byte[] input, int flags) { throw jvmcheck.Stubs.called(); }
  public static String encodeToString(byte[] input, int flags) { throw jvmcheck.Stubs.called(); }
}

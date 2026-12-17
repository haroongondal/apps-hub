package android.os;

// Stand-in. The device fields are not constants (as on Android), and reading one throws: a test must not depend on the device.
public class Build {
  private static String device() { throw jvmcheck.Stubs.called(); }
  public static final String MANUFACTURER = device();
  public static final String MODEL = device();
  public static final String BRAND = device();
  public static final String DEVICE = device();
  public static final String PRODUCT = device();
  public static final String FINGERPRINT = device();

  public static class VERSION {
    private static int sdk() { throw jvmcheck.Stubs.called(); }
    public static final int SDK_INT = sdk();
    public static final String RELEASE = device();
  }

  public static class VERSION_CODES {
    public static final int M = 23;
    public static final int N = 24;
    public static final int O = 26;
    public static final int O_MR1 = 27;
    public static final int P = 28;
    public static final int Q = 29;
    public static final int R = 30;
    public static final int S = 31;
    public static final int S_V2 = 32;
    public static final int TIRAMISU = 33;
    public static final int UPSIDE_DOWN_CAKE = 34;
    public static final int VANILLA_ICE_CREAM = 35;
    public static final int BAKLAVA = 36;
  }
}

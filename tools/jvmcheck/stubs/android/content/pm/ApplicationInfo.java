package android.content.pm;

// Stand-in: Android's public fields and flag values.
public class ApplicationInfo extends PackageItemInfo {
  public static final int FLAG_SYSTEM = 1;
  public static final int FLAG_DEBUGGABLE = 1 << 1;
  public int flags;
  public int uid;
  public String sourceDir;
  public String dataDir;
}

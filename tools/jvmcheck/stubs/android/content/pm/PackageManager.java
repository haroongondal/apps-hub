package android.content.pm;

import android.content.ComponentName;
import android.content.Intent;
import java.util.List;

// Stand-in: signatures only (constants carry Android's real values). Every method throws.
public abstract class PackageManager {
  public static final int PERMISSION_GRANTED = 0;
  public static final int PERMISSION_DENIED = -1;
  public static final int SIGNATURE_MATCH = 0;
  public static final int SIGNATURE_NEITHER_SIGNED = 1;
  public static final int SIGNATURE_FIRST_NOT_SIGNED = -1;
  public static final int SIGNATURE_SECOND_NOT_SIGNED = -2;
  public static final int SIGNATURE_NO_MATCH = -3;
  public static final int SIGNATURE_UNKNOWN_PACKAGE = -4;
  public static final int GET_ACTIVITIES = 0x00000001;
  public static final int GET_RECEIVERS = 0x00000002;
  public static final int GET_SERVICES = 0x00000004;
  public static final int GET_PROVIDERS = 0x00000008;
  public static final int GET_SIGNATURES = 0x00000040;
  public static final int GET_META_DATA = 0x00000080;
  public static final int GET_PERMISSIONS = 0x00001000;
  public static final int MATCH_DISABLED_COMPONENTS = 0x00000200;
  public static final int MATCH_DEFAULT_ONLY = 0x00010000;
  public static final int MATCH_ALL = 0x00020000;
  public static final int GET_SIGNING_CERTIFICATES = 0x08000000;
  public static final String FEATURE_NFC_HOST_CARD_EMULATION = "android.hardware.nfc.hce";

  public PackageManager() {}
  public abstract int checkSignatures(String packageName1, String packageName2);
  public abstract int checkSignatures(int uid1, int uid2);
  public abstract int checkPermission(String permName, String packageName);
  public abstract String[] getPackagesForUid(int uid);
  public abstract String getNameForUid(int uid);
  public abstract PackageInfo getPackageInfo(String packageName, int flags) throws NameNotFoundException;
  public PackageInfo getPackageInfo(String packageName, PackageInfoFlags flags) throws NameNotFoundException { throw jvmcheck.Stubs.called(); }
  public abstract ApplicationInfo getApplicationInfo(String packageName, int flags) throws NameNotFoundException;
  public abstract ProviderInfo resolveContentProvider(String authority, int flags);
  public abstract ResolveInfo resolveActivity(Intent intent, int flags);
  public abstract List<ResolveInfo> queryIntentActivities(Intent intent, int flags);
  public abstract List<ResolveInfo> queryBroadcastReceivers(Intent intent, int flags);
  public abstract List<ResolveInfo> queryIntentServices(Intent intent, int flags);
  public abstract Intent getLaunchIntentForPackage(String packageName);
  public abstract boolean hasSystemFeature(String featureName);
  public abstract CharSequence getApplicationLabel(ApplicationInfo info);
  public abstract int getComponentEnabledSetting(ComponentName componentName);

  public static class NameNotFoundException extends Exception {
    public NameNotFoundException() { super(); }
    public NameNotFoundException(String name) { super(name); }
  }

  public static final class PackageInfoFlags {
    private PackageInfoFlags() {}
    public static PackageInfoFlags of(long value) { throw jvmcheck.Stubs.called(); }
  }
}

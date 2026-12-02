package android.content;

import android.content.pm.PackageManager;
import java.io.File;

// Stand-in: signatures only. Every method throws, like Android's own unit-test jar ("Method ... not mocked").
public abstract class Context {
  public static final int MODE_PRIVATE = 0;
  public static final int RECEIVER_EXPORTED = 0x2;
  public static final int RECEIVER_NOT_EXPORTED = 0x4;
  public static final int BIND_AUTO_CREATE = 0x1;
  public static final String CONNECTIVITY_SERVICE = "connectivity";
  public static final String NOTIFICATION_SERVICE = "notification";
  public static final String ALARM_SERVICE = "alarm";
  public static final String POWER_SERVICE = "power";
  public static final String WIFI_SERVICE = "wifi";
  public static final String KEYGUARD_SERVICE = "keyguard";
  public static final String CLIPBOARD_SERVICE = "clipboard";
  public static final String NSD_SERVICE = "servicediscovery";

  public Context() {}

  public abstract PackageManager getPackageManager();
  public abstract String getPackageName();
  public abstract Context getApplicationContext();
  public abstract ContentResolver getContentResolver();
  public abstract File getFilesDir();
  public abstract File getCacheDir();
  public abstract File getNoBackupFilesDir();
  public abstract File getDir(String name, int mode);
  public abstract SharedPreferences getSharedPreferences(String name, int mode);
  public abstract Object getSystemService(String name);
  public final <T> T getSystemService(Class<T> serviceClass) { throw jvmcheck.Stubs.called(); }
  public abstract void startActivity(Intent intent);
  public abstract void sendBroadcast(Intent intent);
  public abstract void sendBroadcast(Intent intent, String receiverPermission);
  public abstract int checkSelfPermission(String permission);
  public abstract int checkCallingPermission(String permission);
  public abstract int checkCallingOrSelfPermission(String permission);
  public final String getString(int resId) { throw jvmcheck.Stubs.called(); }
}

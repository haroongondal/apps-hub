package android.content;

import android.content.pm.PackageManager;
import java.io.File;

// Stand-in: every Context method, each throwing, so subclasses (Activity) compile as on Android.
public class ContextWrapper extends Context {
  public ContextWrapper(Context base) { throw jvmcheck.Stubs.called(); }
  public Context getBaseContext() { throw jvmcheck.Stubs.called(); }
  @Override public PackageManager getPackageManager() { throw jvmcheck.Stubs.called(); }
  @Override public String getPackageName() { throw jvmcheck.Stubs.called(); }
  @Override public Context getApplicationContext() { throw jvmcheck.Stubs.called(); }
  @Override public ContentResolver getContentResolver() { throw jvmcheck.Stubs.called(); }
  @Override public File getFilesDir() { throw jvmcheck.Stubs.called(); }
  @Override public File getCacheDir() { throw jvmcheck.Stubs.called(); }
  @Override public File getNoBackupFilesDir() { throw jvmcheck.Stubs.called(); }
  @Override public File getDir(String name, int mode) { throw jvmcheck.Stubs.called(); }
  @Override public SharedPreferences getSharedPreferences(String name, int mode) { throw jvmcheck.Stubs.called(); }
  @Override public Object getSystemService(String name) { throw jvmcheck.Stubs.called(); }
  @Override public void startActivity(Intent intent) { throw jvmcheck.Stubs.called(); }
  @Override public void sendBroadcast(Intent intent) { throw jvmcheck.Stubs.called(); }
  @Override public void sendBroadcast(Intent intent, String receiverPermission) { throw jvmcheck.Stubs.called(); }
  @Override public int checkSelfPermission(String permission) { throw jvmcheck.Stubs.called(); }
  @Override public int checkCallingPermission(String permission) { throw jvmcheck.Stubs.called(); }
  @Override public int checkCallingOrSelfPermission(String permission) { throw jvmcheck.Stubs.called(); }
}

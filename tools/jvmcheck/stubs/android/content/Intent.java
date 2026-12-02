package android.content;

import android.net.Uri;
import android.os.Bundle;
import android.os.Parcelable;
import java.io.Serializable;
import java.util.ArrayList;
import java.util.Set;

// Stand-in: signatures only (constants carry Android's real values). Every method throws.
public class Intent implements Parcelable {
  public static final String ACTION_MAIN = "android.intent.action.MAIN";
  public static final String ACTION_VIEW = "android.intent.action.VIEW";
  public static final String ACTION_SEND = "android.intent.action.SEND";
  public static final String ACTION_SEND_MULTIPLE = "android.intent.action.SEND_MULTIPLE";
  public static final String ACTION_SENDTO = "android.intent.action.SENDTO";
  public static final String ACTION_DIAL = "android.intent.action.DIAL";
  public static final String ACTION_INSERT = "android.intent.action.INSERT";
  public static final String ACTION_CREATE_DOCUMENT = "android.intent.action.CREATE_DOCUMENT";
  public static final String ACTION_OPEN_DOCUMENT = "android.intent.action.OPEN_DOCUMENT";
  public static final String ACTION_PROCESS_TEXT = "android.intent.action.PROCESS_TEXT";
  public static final String ACTION_USER_PRESENT = "android.intent.action.USER_PRESENT";
  public static final String ACTION_SCREEN_ON = "android.intent.action.SCREEN_ON";
  public static final String ACTION_SCREEN_OFF = "android.intent.action.SCREEN_OFF";
  public static final String ACTION_BOOT_COMPLETED = "android.intent.action.BOOT_COMPLETED";
  public static final String ACTION_MY_PACKAGE_REPLACED = "android.intent.action.MY_PACKAGE_REPLACED";
  public static final String ACTION_POWER_CONNECTED = "android.intent.action.ACTION_POWER_CONNECTED";
  public static final String ACTION_POWER_DISCONNECTED = "android.intent.action.ACTION_POWER_DISCONNECTED";
  public static final String ACTION_POWER_USAGE_SUMMARY = "android.intent.action.POWER_USAGE_SUMMARY";
  public static final String ACTION_BATTERY_CHANGED = "android.intent.action.BATTERY_CHANGED";
  public static final String ACTION_TIME_TICK = "android.intent.action.TIME_TICK";
  public static final String CATEGORY_DEFAULT = "android.intent.category.DEFAULT";
  public static final String CATEGORY_LAUNCHER = "android.intent.category.LAUNCHER";
  public static final String CATEGORY_BROWSABLE = "android.intent.category.BROWSABLE";
  public static final String CATEGORY_OPENABLE = "android.intent.category.OPENABLE";
  public static final String CATEGORY_APP_GALLERY = "android.intent.category.APP_GALLERY";
  public static final String CATEGORY_APP_CONTACTS = "android.intent.category.APP_CONTACTS";
  public static final String CATEGORY_APP_MAPS = "android.intent.category.APP_MAPS";
  public static final String CATEGORY_APP_CALENDAR = "android.intent.category.APP_CALENDAR";
  public static final String EXTRA_TEXT = "android.intent.extra.TEXT";
  public static final String EXTRA_SUBJECT = "android.intent.extra.SUBJECT";
  public static final String EXTRA_TITLE = "android.intent.extra.TITLE";
  public static final String EXTRA_STREAM = "android.intent.extra.STREAM";
  public static final String EXTRA_MIME_TYPES = "android.intent.extra.MIME_TYPES";
  public static final String EXTRA_INTENT = "android.intent.extra.INTENT";
  public static final String EXTRA_PROCESS_TEXT = "android.intent.extra.PROCESS_TEXT";
  public static final int FLAG_GRANT_READ_URI_PERMISSION = 0x00000001;
  public static final int FLAG_GRANT_WRITE_URI_PERMISSION = 0x00000002;
  public static final int FLAG_ACTIVITY_CLEAR_TASK = 0x00008000;
  public static final int FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY = 0x00100000;
  public static final int FLAG_ACTIVITY_CLEAR_TOP = 0x04000000;
  public static final int FLAG_ACTIVITY_NEW_TASK = 0x10000000;
  public static final int FLAG_ACTIVITY_SINGLE_TOP = 0x20000000;
  public static final int FLAG_ACTIVITY_NO_HISTORY = 0x40000000;

  public Intent() { throw jvmcheck.Stubs.called(); }
  public Intent(Intent o) { throw jvmcheck.Stubs.called(); }
  public Intent(String action) { throw jvmcheck.Stubs.called(); }
  public Intent(String action, Uri uri) { throw jvmcheck.Stubs.called(); }
  public Intent(Context packageContext, Class<?> cls) { throw jvmcheck.Stubs.called(); }
  public static Intent createChooser(Intent target, CharSequence title) { throw jvmcheck.Stubs.called(); }

  public String getAction() { throw jvmcheck.Stubs.called(); }
  public Intent setAction(String action) { throw jvmcheck.Stubs.called(); }
  public Uri getData() { throw jvmcheck.Stubs.called(); }
  public Intent setData(Uri data) { throw jvmcheck.Stubs.called(); }
  public String getType() { throw jvmcheck.Stubs.called(); }
  public Intent setType(String type) { throw jvmcheck.Stubs.called(); }
  public Intent setDataAndType(Uri data, String type) { throw jvmcheck.Stubs.called(); }
  public String getPackage() { throw jvmcheck.Stubs.called(); }
  public Intent setPackage(String packageName) { throw jvmcheck.Stubs.called(); }
  public ComponentName getComponent() { throw jvmcheck.Stubs.called(); }
  public Intent setComponent(ComponentName component) { throw jvmcheck.Stubs.called(); }
  public Intent setClassName(String packageName, String className) { throw jvmcheck.Stubs.called(); }
  public Intent setClassName(Context packageContext, String className) { throw jvmcheck.Stubs.called(); }
  public Intent setClass(Context packageContext, Class<?> cls) { throw jvmcheck.Stubs.called(); }
  public int getFlags() { throw jvmcheck.Stubs.called(); }
  public Intent setFlags(int flags) { throw jvmcheck.Stubs.called(); }
  public Intent addFlags(int flags) { throw jvmcheck.Stubs.called(); }
  public Set<String> getCategories() { throw jvmcheck.Stubs.called(); }
  public Intent addCategory(String category) { throw jvmcheck.Stubs.called(); }
  public ClipData getClipData() { throw jvmcheck.Stubs.called(); }
  public void setClipData(ClipData clip) { throw jvmcheck.Stubs.called(); }
  public Bundle getExtras() { throw jvmcheck.Stubs.called(); }
  public boolean hasExtra(String name) { throw jvmcheck.Stubs.called(); }
  public Intent putExtras(Bundle extras) { throw jvmcheck.Stubs.called(); }
  public void removeExtra(String name) { throw jvmcheck.Stubs.called(); }
  public Intent putExtra(String name, String value) { throw jvmcheck.Stubs.called(); }
  public Intent putExtra(String name, CharSequence value) { throw jvmcheck.Stubs.called(); }
  public Intent putExtra(String name, boolean value) { throw jvmcheck.Stubs.called(); }
  public Intent putExtra(String name, int value) { throw jvmcheck.Stubs.called(); }
  public Intent putExtra(String name, long value) { throw jvmcheck.Stubs.called(); }
  public Intent putExtra(String name, double value) { throw jvmcheck.Stubs.called(); }
  public Intent putExtra(String name, String[] value) { throw jvmcheck.Stubs.called(); }
  public Intent putExtra(String name, Bundle value) { throw jvmcheck.Stubs.called(); }
  public Intent putExtra(String name, Parcelable value) { throw jvmcheck.Stubs.called(); }
  public Intent putExtra(String name, Serializable value) { throw jvmcheck.Stubs.called(); }
  public Intent putStringArrayListExtra(String name, ArrayList<String> value) { throw jvmcheck.Stubs.called(); }
  public Intent putParcelableArrayListExtra(String name, ArrayList<? extends Parcelable> value) { throw jvmcheck.Stubs.called(); }
  public String getStringExtra(String name) { throw jvmcheck.Stubs.called(); }
  public CharSequence getCharSequenceExtra(String name) { throw jvmcheck.Stubs.called(); }
  public boolean getBooleanExtra(String name, boolean defaultValue) { throw jvmcheck.Stubs.called(); }
  public int getIntExtra(String name, int defaultValue) { throw jvmcheck.Stubs.called(); }
  public long getLongExtra(String name, long defaultValue) { throw jvmcheck.Stubs.called(); }
  public String[] getStringArrayExtra(String name) { throw jvmcheck.Stubs.called(); }
  public ArrayList<String> getStringArrayListExtra(String name) { throw jvmcheck.Stubs.called(); }
  public <T extends Parcelable> T getParcelableExtra(String name) { throw jvmcheck.Stubs.called(); }
  public <T> T getParcelableExtra(String name, Class<T> clazz) { throw jvmcheck.Stubs.called(); }
  public <T extends Parcelable> ArrayList<T> getParcelableArrayListExtra(String name) { throw jvmcheck.Stubs.called(); }
  public <T> ArrayList<T> getParcelableArrayListExtra(String name, Class<? extends T> clazz) { throw jvmcheck.Stubs.called(); }
  public String toUri(int flags) { throw jvmcheck.Stubs.called(); }
}

// Stand-in for androidx.appcompat.app.AppCompatActivity (appcompat 1.7): signatures only. The AppCompatCallback,
// SupportParentable and DrawerToggle interfaces it also implements are left out until code needs them.
package androidx.appcompat.app;

import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.content.res.Resources;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.Menu;
import android.view.MenuInflater;
import android.view.MenuItem;
import android.view.View;
import android.view.ViewGroup;
import androidx.annotation.LayoutRes;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.fragment.app.FragmentActivity;

public class AppCompatActivity extends FragmentActivity {
    public AppCompatActivity() { throw new RuntimeException("Stub!"); }
    public AppCompatActivity(@LayoutRes int contentLayoutId) { throw new RuntimeException("Stub!"); }
    @Override protected void attachBaseContext(Context newBase) { throw new RuntimeException("Stub!"); }
    @Override public void setTheme(final int resId) { throw new RuntimeException("Stub!"); }
    @Override protected void onPostCreate(@Nullable Bundle savedInstanceState) { throw new RuntimeException("Stub!"); }
    @Override public @NonNull MenuInflater getMenuInflater() { throw new RuntimeException("Stub!"); }
    @Override public void setContentView(@LayoutRes int layoutResID) { throw new RuntimeException("Stub!"); }
    @Override public void setContentView(View view) { throw new RuntimeException("Stub!"); }
    @Override public void setContentView(View view, ViewGroup.LayoutParams params) { throw new RuntimeException("Stub!"); }
    @Override public void addContentView(View view, ViewGroup.LayoutParams params) { throw new RuntimeException("Stub!"); }
    @Override public void onConfigurationChanged(@NonNull Configuration newConfig) { throw new RuntimeException("Stub!"); }
    @Override protected void onPostResume() { throw new RuntimeException("Stub!"); }
    @Override protected void onStart() { throw new RuntimeException("Stub!"); }
    @Override protected void onStop() { throw new RuntimeException("Stub!"); }
    @Override public <T extends View> T findViewById(int id) { throw new RuntimeException("Stub!"); }
    @Override protected void onDestroy() { throw new RuntimeException("Stub!"); }
    @Override protected void onTitleChanged(CharSequence title, int color) { throw new RuntimeException("Stub!"); }
    public boolean supportRequestWindowFeature(int featureId) { throw new RuntimeException("Stub!"); }
    @Override public void invalidateOptionsMenu() { throw new RuntimeException("Stub!"); }
    public boolean onSupportNavigateUp() { throw new RuntimeException("Stub!"); }
    public @Nullable Intent getSupportParentActivityIntent() { throw new RuntimeException("Stub!"); }
    @Override public void onContentChanged() { throw new RuntimeException("Stub!"); }
    @Override public boolean onMenuOpened(int featureId, Menu menu) { throw new RuntimeException("Stub!"); }
    @Override public void onPanelClosed(int featureId, @NonNull Menu menu) { throw new RuntimeException("Stub!"); }
    @Override public boolean dispatchKeyEvent(KeyEvent event) { throw new RuntimeException("Stub!"); }
    @Override public Resources getResources() { throw new RuntimeException("Stub!"); }
    @Override public boolean onKeyDown(int keyCode, KeyEvent event) { throw new RuntimeException("Stub!"); }
    @Override public void openOptionsMenu() { throw new RuntimeException("Stub!"); }
    @Override public void closeOptionsMenu() { throw new RuntimeException("Stub!"); }
}

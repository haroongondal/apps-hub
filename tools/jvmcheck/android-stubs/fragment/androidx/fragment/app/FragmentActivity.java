// Stand-in for androidx.fragment.app.FragmentActivity (fragment 1.6+): signatures only.
package androidx.fragment.app;

import android.content.Intent;
import android.os.Bundle;
import androidx.activity.ComponentActivity;
import androidx.annotation.LayoutRes;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

public class FragmentActivity extends ComponentActivity {
    public FragmentActivity() { throw new RuntimeException("Stub!"); }
    public FragmentActivity(@LayoutRes int contentLayoutId) { throw new RuntimeException("Stub!"); }
    @Override protected void onActivityResult(int requestCode, int resultCode, @Nullable Intent data) { throw new RuntimeException("Stub!"); }
    public void supportFinishAfterTransition() { throw new RuntimeException("Stub!"); }
    public void supportPostponeEnterTransition() { throw new RuntimeException("Stub!"); }
    public void supportStartPostponedEnterTransition() { throw new RuntimeException("Stub!"); }
    @Override protected void onCreate(@Nullable Bundle savedInstanceState) { throw new RuntimeException("Stub!"); }
    @Override protected void onDestroy() { throw new RuntimeException("Stub!"); }
    @Override protected void onPause() { throw new RuntimeException("Stub!"); }
    @Override protected void onResume() { throw new RuntimeException("Stub!"); }
    @Override protected void onPostResume() { throw new RuntimeException("Stub!"); }
    protected void onResumeFragments() { throw new RuntimeException("Stub!"); }
    @Override protected void onStart() { throw new RuntimeException("Stub!"); }
    @Override protected void onStop() { throw new RuntimeException("Stub!"); }
    public void supportInvalidateOptionsMenu() { throw new RuntimeException("Stub!"); }
    public @NonNull FragmentManager getSupportFragmentManager() { throw new RuntimeException("Stub!"); }
    public final void validateRequestPermissionsRequestCode(int requestCode) { throw new RuntimeException("Stub!"); }
    @Override public void onRequestPermissionsResult(int requestCode, String @NonNull [] permissions, int @NonNull [] grantResults) { throw new RuntimeException("Stub!"); }
}

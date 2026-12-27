package expo.modules.designmedia.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class VideoPickTest {
  @Test fun thePhotoPickerIsAskedForWhatStillFits() {
    assertEquals(20, pickMax(20, 100))
    assertEquals(100, pickMax(400, 100))
    assertNull("one clip: the picker takes no number then", pickMax(1, 100))
    assertNull(pickMax(0, 100))
  }
}

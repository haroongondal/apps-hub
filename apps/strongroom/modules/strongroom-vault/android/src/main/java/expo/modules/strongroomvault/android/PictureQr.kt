package expo.modules.strongroomvault.android

import android.content.Context
import android.graphics.ImageDecoder
import android.net.Uri
import com.google.zxing.BarcodeFormat
import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.LuminanceSource
import com.google.zxing.ReaderException
import com.google.zxing.RGBLuminanceSource
import com.google.zxing.common.GlobalHistogramBinarizer
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.multi.qrcode.QRCodeMultiReader
import com.google.zxing.qrcode.QRCodeReader
import expo.modules.strongroomvault.core.PictureScan
import java.io.IOException
import java.nio.ByteBuffer

/**
 * "Scan from a picture" (DESIGN §15.4, 2026-12-02): reads the picture the owner picked in the
 * system photo picker into memory, within [PictureScan]'s bounds, and returns the QR codes zxing
 * finds in it. Nothing is written anywhere: no copy, no cache file, no thumbnail, no log line; the
 * bytes and pixels are zeroed once decoded. Called off the main thread.
 */
internal object PictureQr {
  /** Thrown with one of [PictureScan]'s plain messages. */
  class Refusal(message: String) : Exception(message)

  private val HINTS = mapOf(
    DecodeHintType.POSSIBLE_FORMATS to listOf(BarcodeFormat.QR_CODE),
    DecodeHintType.TRY_HARDER to true,
  )

  fun read(context: Context, uri: Uri): List<String> {
    val bytes = try {
      context.contentResolver.openInputStream(uri)?.use { PictureScan.readCapped(it) ?: throw Refusal(PictureScan.TOO_LARGE) }
    } catch (e: IOException) {
      null
    } catch (e: SecurityException) {
      null
    } ?: throw Refusal(PictureScan.UNREADABLE)
    try {
      return decode(bytes)
    } finally {
      bytes.fill(0)
    }
  }

  private fun decode(bytes: ByteArray): List<String> {
    val bitmap = try {
      ImageDecoder.decodeBitmap(ImageDecoder.createSource(ByteBuffer.wrap(bytes))) { decoder, info, _ ->
        val sample = PictureScan.sampleSize(info.size.width, info.size.height) ?: throw Refusal(PictureScan.TOO_LARGE)
        decoder.setTargetSampleSize(sample)
        // Software pixels, so getPixels can read them; never a hardware bitmap.
        decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
        // Mutable, so eraseColor below can clear the pixels: on an immutable bitmap it throws, and every picture read as unreadable.
        decoder.isMutableRequired = true
        decoder.memorySizePolicy = ImageDecoder.MEMORY_POLICY_LOW_RAM
      }
    } catch (e: Refusal) {
      throw e
    } catch (e: IOException) {
      throw Refusal(PictureScan.UNREADABLE)
    } catch (e: IllegalArgumentException) {
      throw Refusal(PictureScan.UNREADABLE)
    } catch (e: OutOfMemoryError) {
      throw Refusal(PictureScan.TOO_LARGE)
    }
    val w = bitmap.width
    val h = bitmap.height
    val pixels = try {
      IntArray(w * h).also { bitmap.getPixels(it, 0, w, 0, 0, w, h) }
    } catch (e: OutOfMemoryError) {
      throw Refusal(PictureScan.TOO_LARGE)
    } finally {
      // Clear the decoded pixels themselves, not just the reference.
      bitmap.eraseColor(0)
      bitmap.recycle()
    }
    try {
      val source = RGBLuminanceSource(w, h, pixels)
      // A dark-mode page shows its QR light on dark: the inverted picture is tried as well.
      return found(source).ifEmpty { found(source.invert()) }
    } finally {
      pixels.fill(0)
    }
  }

  /** Every QR in the picture, else the one a single-code reader finds with either binarizer. */
  private fun found(source: LuminanceSource): List<String> {
    try {
      val many = QRCodeMultiReader().decodeMultiple(BinaryBitmap(HybridBinarizer(source)), HINTS)
      if (many.isNotEmpty()) return many.map { it.text }
    } catch (e: ReaderException) {
      // None found this way; the single readers below try differently.
    }
    for (bitmap in listOf(BinaryBitmap(HybridBinarizer(source)), BinaryBitmap(GlobalHistogramBinarizer(source)))) {
      try {
        return listOf(QRCodeReader().decode(bitmap, HINTS).text)
      } catch (e: ReaderException) {
        // Try the next binarizer.
      }
    }
    return emptyList()
  }
}

package expo.modules.storeinstaller

import android.app.ActivityManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.os.Build
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

internal const val EXTRA_PACKAGE = "expo.modules.storeinstaller.PACKAGE"
internal const val EXTRA_NAME = "expo.modules.storeinstaller.NAME"
internal const val EXTRA_FILE = "expo.modules.storeinstaller.FILE"

object Installer {
  // Kept until an install succeeds, so a retry after Play Protect aborts does not download it again.
  fun download(
    context: Context, url: String, packageName: String, sha256: String, certSha256: String,
    onProgress: (done: Long, total: Long) -> Unit,
  ): File {
    val file = File(cacheDir(context), "${sha256.lowercase()}.apk")
    // A kept file waiting for its install is marked busy so another app's cleanup leaves it until it is checked and committed.
    if (!file.exists()) fetch(url, file, onProgress) else file.setLastModified(System.currentTimeMillis())
    val archive = Packages.archive(context, file.path)
    ApkVerifier.mismatch(
      packageName, sha256, certSha256,
      archive?.packageName, fileSha256(file), archive?.let(Packages::certs).orEmpty(),
    )?.let {
      file.delete()
      throw VerifyFailed(it)
    }
    return file
  }

  // Leaves another app's download that is running or waiting for a tap; see DownloadResume.filesToClearAfterInstall.
  fun clearAfterInstall(context: Context, installedName: String?) {
    val dir = cacheDir(context)
    val now = System.currentTimeMillis()
    val all = dir.listFiles()?.map { it.name to now - it.lastModified() } ?: return
    DownloadResume.filesToClearAfterInstall(all, installedName).forEach { File(dir, it).delete() }
  }

  fun isForeground(): Boolean =
    ActivityManager.RunningAppProcessInfo().also(ActivityManager::getMyMemoryState).importance ==
      ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND

  private fun cacheDir(context: Context) = File(context.cacheDir, "apks")

  // The .part file is kept when a download fails, named by the release's SHA-256, so the next try asks the server for the rest
  // with a Range header. A server that answers 200 instead (today's deployed Worker) just sends the whole file again.
  // The finished file is always checked against the manifest's SHA-256 before install, resumed or not.
  private fun fetch(url: String, file: File, onProgress: (Long, Long) -> Unit) {
    val part = File(file.path + ".part").apply { parentFile?.mkdirs() }
    val now = System.currentTimeMillis()
    part.parentFile?.listFiles()?.map { it.name to now - it.lastModified() }?.let { all ->
      DownloadResume.partsToDelete(all, part.name).forEach { File(part.parentFile, it).delete() }
    }
    val start = DownloadResume.start(part.length(), System.currentTimeMillis() - part.lastModified())
    if (start.markPartBusy) part.setLastModified(System.currentTimeMillis())
    var offset = start.offset
    while (true) {
      val conn = URL(url).openConnection() as HttpURLConnection
      conn.connectTimeout = 15_000
      conn.readTimeout = 60_000
      // The signed link is on the Store Worker itself: no redirects, and not the default User-Agent, which names the phone model.
      conn.instanceFollowRedirects = false
      conn.setRequestProperty("User-Agent", "Store")
      conn.setRequestProperty("Accept-Encoding", "identity")
      if (offset > 0) conn.setRequestProperty("Range", "bytes=$offset-")
      try {
        when (val reply = DownloadResume.reply(conn.responseCode, offset, conn.getHeaderField("Content-Range"), conn.contentLengthLong)) {
          is DownloadResume.Reply.Fail -> {
            if (reply.dropPart) part.delete()
            throw IOException(reply.message)
          }
          DownloadResume.Reply.DropAndRetry -> {
            part.delete()
            offset = 0
            continue
          }
          is DownloadResume.Reply.Append -> copy(conn, part, append = true, base = offset, total = reply.total, onProgress = onProgress)
          is DownloadResume.Reply.Restart -> copy(conn, part, append = false, base = 0, total = reply.total, onProgress = onProgress)
        }
        if (!part.renameTo(file)) throw IOException("Could not save the download.")
        return
      } finally {
        conn.disconnect()
      }
    }
  }

  private fun copy(conn: HttpURLConnection, part: File, append: Boolean, base: Long, total: Long, onProgress: (Long, Long) -> Unit) {
    conn.inputStream.use { input ->
      FileOutputStream(part, append).use { out ->
        val buf = ByteArray(64 * 1024)
        var done = base
        onProgress(done, total)
        while (true) {
          val n = input.read(buf)
          if (n < 0) break
          out.write(buf, 0, n)
          done += n
          onProgress(done, total)
        }
      }
    }
  }

  private fun fileSha256(file: File): String {
    val digest = MessageDigest.getInstance("SHA-256")
    file.inputStream().use { input ->
      val buf = ByteArray(64 * 1024)
      while (true) {
        val n = input.read(buf)
        if (n < 0) break
        digest.update(buf, 0, n)
      }
    }
    return ApkVerifier.hex(digest.digest())
  }

  // At start: abandon our own sessions a crash left open before commit, keeping any an install job is using (SessionSweep).
  fun abandonStaleSessions(context: Context) {
    val installer = context.packageManager.packageInstaller
    // Sessions first, then the jobs: a job that starts in between makes its session after this list, so it is never in it.
    val mine = installer.mySessions.map {
      SessionSweep.Info(it.sessionId, it.appPackageName, if (Build.VERSION.SDK_INT >= 29) it.isCommitted else null)
    }
    val busy = InstallWorker.active(context).mapNotNull { it["packageName"] as? String }.toSet()
    SessionSweep.toAbandon(mine, busy).forEach { id ->
      try {
        installer.abandonSession(id)
      } catch (e: SecurityException) {
        // Already gone or no longer ours: nothing to clean.
      }
    }
  }

  fun commit(context: Context, file: File, packageName: String, name: String): Int {
    val installer = context.packageManager.packageInstaller
    val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
      setAppPackageName(packageName)
      setSize(file.length())
      // HyperOS (PKMSImpl.assertCallerAndPackage) aborts silent installs from non-allowlisted installers with "Permission denied".
      if (Build.VERSION.SDK_INT >= 31) {
        setRequireUserAction(
          if (Build.MANUFACTURER.equals("Xiaomi", ignoreCase = true)) PackageInstaller.SessionParams.USER_ACTION_REQUIRED
          else PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED,
        )
      }
    }
    val id = installer.createSession(params)
    try {
      installer.openSession(id).use { session ->
        file.inputStream().use { input ->
          session.openWrite("base.apk", 0, file.length()).use { out ->
            input.copyTo(out)
            session.fsync(out)
          }
        }
        val intent = Intent(context, InstallResultReceiver::class.java)
          .putExtra(EXTRA_PACKAGE, packageName)
          .putExtra(EXTRA_NAME, name)
          .putExtra(EXTRA_FILE, file.name)
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
        session.commit(PendingIntent.getBroadcast(context, id, intent, flags).intentSender)
      }
      return id
    } catch (e: Exception) {
      installer.abandonSession(id)
      throw e
    }
  }
}

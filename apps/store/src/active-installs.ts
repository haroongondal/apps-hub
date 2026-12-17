/**
 * The installs still running when Store opens, read once from WorkManager. Pure, so node tests cover it.
 *
 * The read is a round trip, and a download can finish or report progress meanwhile. Its live events are newer than the
 * read, so a package heard from since the read started is left out of it: otherwise a finished install would show
 * "Downloading" again, with no button, until Store was closed.
 */
export function freshActive<T extends { packageName: string }>(snapshot: readonly T[], heardSince: ReadonlySet<string>): T[] {
  return snapshot.filter((entry) => !heardSince.has(entry.packageName));
}

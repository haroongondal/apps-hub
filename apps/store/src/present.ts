import { SIGNING_CERT_SHA256, type StoreApp } from '@apps-hub/store-manifest';
import type { InstallStatusName } from 'store-installer';
import type { AppStatus, Installed } from './status.ts';

export type PillTone = 'neutral' | 'accent' | 'ok' | 'warn';

export function versionLines(app: StoreApp, installed: Installed | null): { label: string; version: string }[] {
  const release = app.android;
  const lines: { label: string; version: string }[] = [];
  if (installed) lines.push({ label: 'Installed', version: `${installed.versionName ?? '?'} (${installed.versionCode})` });
  if (release && (!installed || installed.versionCode < release.versionCode)) {
    lines.push({ label: 'Available', version: `${release.versionName} (${release.versionCode})` });
  }
  // Only the published build has a known commit: skip when the installed copy is newer than it, or signed with another
  // key (then it is not the published build at all, whatever its versionCode).
  const foreignKey = installed !== null && !installed.signingCertSha256.includes(SIGNING_CERT_SHA256);
  if (release && !foreignKey && (!installed || installed.versionCode <= release.versionCode)) {
    const updating = installed !== null && installed.versionCode < release.versionCode;
    if (release.commit) lines.push({ label: updating ? 'Available build from commit' : 'Build from commit', version: release.commit.slice(0, 7) });
    const back = release.rolledBackFrom;
    if (back) lines.push({ label: 'Rolled back from', version: `${back.versionName} (${back.versionCode})` });
  }
  return lines;
}

/**
 * ST3: the app's one-line description from the manifest, or null for a manifest written before descriptions (no line is
 * shown then). The manifest schema already refused control characters and trimmed it; this only guards a blank.
 */
export function descriptionLine(app: Pick<StoreApp, 'description'>): string | null {
  return app.description?.trim() || null;
}

/** ST3: id to description for the apps that have one, for Setup and health, which names apps by id. */
export function descriptions(apps: Pick<StoreApp, 'id' | 'description'>[]): Record<string, string> {
  return Object.fromEntries(apps.flatMap((a) => {
    const line = descriptionLine(a);
    return line ? [[a.id, line]] : [];
  }));
}

export function statusPill(s: AppStatus): { label: string; tone: PillTone } {
  switch (s.kind) {
    case 'update':
      return { label: 'Update ready', tone: 'accent' };
    case 'installed':
      return s.differentKey ? { label: 'Different key', tone: 'warn' } : { label: 'Installed', tone: 'ok' };
    case 'not-installed':
      return { label: 'Not installed', tone: 'neutral' };
    default:
      return { label: 'No Android build', tone: 'neutral' };
  }
}

const failures: Partial<Record<InstallStatusName, string>> = {
  FAILURE_CONFLICT: 'The installed copy is signed with a different key. Uninstall it once, then install it from Store.',
  FAILURE_STORAGE: 'This phone is out of storage. Free up some space, then try again.',
  FAILURE_INCOMPATIBLE: 'This build does not support this phone. Check the app’s minimum Android version.',
  FAILURE_BLOCKED: 'Android blocked the install. Check that Store may install unknown apps, then try again.',
  FAILURE_INVALID: 'The downloaded file did not pass Android’s checks. Pull down to refresh, then try again.',
  FAILURE_TIMEOUT: 'The install took too long. Try again.',
};

/** Ends a message from Android or Java with a full stop so the advice after it reads as its own sentence. */
function sentence(message: string | null, fallback: string): string {
  const text = message?.trim() || fallback;
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

// FAILURE_ABORTED also covers Play Protect's ~17 s approval window expiring, not only the user tapping Cancel.
export function installFailure(status: InstallStatusName, message: string | null): string | null {
  if (status === 'SUCCESS' || status === 'PENDING_USER_ACTION' || status === 'DOWNLOADED' || status === 'INSTALLING') return null;
  if (status === 'FAILURE_DOWNLOAD') return `${sentence(message, 'The download stopped.')} Check your connection, then try again.`;
  if (status === 'FAILURE_VERIFY') {
    return `${sentence(message, 'The downloaded file did not pass Store’s checks.')} Store deleted it and installed nothing. Pull down to refresh, then try again.`;
  }
  if (status === 'FAILURE_ABORTED') {
    return 'The install was cancelled. If Google Play Protect asked to scan the app, tap Scan app (or approve within a few seconds), then try again.';
  }
  if (status === 'FAILURE_CONFLICT') return failures.FAILURE_CONFLICT!;
  const base = failures[status] ?? `Android stopped the install (${status}).`;
  return message ? `${base} Android said: ${message}` : base;
}

const mb = (bytes: number) => Math.round(bytes / 1e6);

export function downloadLabel(bytes: number, total: number): string {
  return total > 0 ? `Downloading ${mb(bytes)} of ${mb(total)} MB` : 'Downloading';
}

export function listSummary(statuses: AppStatus[]): string {
  if (statuses.length === 0) return 'No apps published yet';
  const updates = statuses.filter((s) => s.kind === 'update').length;
  if (updates > 0) return updates === 1 ? '1 update ready to install' : `${updates} updates ready to install`;
  const available = statuses.filter((s) => s.kind === 'not-installed').length;
  // Store cannot update a copy signed with another key, so it is never "up to date" here; its row says what to do.
  const foreign = statuses.filter((s) => s.differentKey).length;
  if (foreign > 0) return foreign === 1 ? '1 app is signed with a different key' : `${foreign} apps are signed with a different key`;
  if (statuses.some((s) => s.kind === 'installed')) return 'Everything installed is up to date';
  if (available === 0) return 'No Android builds published yet';
  return available === 1 ? '1 app ready to install' : `${available} apps ready to install`;
}

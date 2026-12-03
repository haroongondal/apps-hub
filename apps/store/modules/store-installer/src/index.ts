import { requireNativeModule } from 'expo';

export interface InstalledVersion {
  versionCode: number;
  versionName: string | null;
  /** Installer of record (null if sideloaded via adb/file manager on some OEMs). */
  installer: string | null;
  signingCertSha256: string[];
}

export type InstallStatusName =
  | 'SUCCESS'
  | 'PENDING_USER_ACTION'
  | 'FAILURE'
  | 'FAILURE_ABORTED'
  | 'FAILURE_BLOCKED'
  | 'FAILURE_CONFLICT'
  | 'FAILURE_INCOMPATIBLE'
  | 'FAILURE_INVALID'
  | 'FAILURE_STORAGE'
  | 'FAILURE_TIMEOUT'
  // Store's own stages, from the download job:
  | 'FAILURE_DOWNLOAD'
  /** The downloaded file failed the SHA-256, package or signer check; it was deleted and nothing was installed. */
  | 'FAILURE_VERIFY'
  | 'DOWNLOADED'
  | 'INSTALLING';

export interface InstallProgress {
  packageName: string;
  bytes: number;
  /** -1 when the server sent no length. */
  total: number;
}

export interface InstallStatusEvent {
  packageName: string | null;
  status: InstallStatusName;
  statusCode: number;
  message: string | null;
}

interface StoreInstallerApi {
  getInstalledVersion(packageName: string): InstalledVersion | null;
  /** Starts a background download + install; progress arrives as `onInstallProgress`, the outcome as `onInstallStatus`. */
  installApk(url: string, packageName: string, name: string, sha256: string, certSha256: string): void;
  getActiveInstalls(): Promise<InstallProgress[]>;
  /** True when the active network is metered (mobile data, or Wi-Fi marked metered). False when it is not or cannot be told. */
  isActiveNetworkMetered(): boolean;
  canRequestPackageInstalls(): boolean;
  openInstallPermissionSettings(): void;
  setCredentials(apiUrl: string, token: string): void;
  getCredentials(): { apiUrl: string; token: string } | null;
  clearCredentials(): void;
  scheduleUpdateCheck(hours: number): void;
  getUpdateCheckHours(): number;
  /** Raw Settings.Secure strings; null when unset or when the phone refuses the read. */
  getServiceSettings(): { accessibility: string | null; listeners: string | null };
  /** Rows of `content://<authority>/health` (at most 2, unvalidated), or null on any failure, after 3 s, or when the provider is not the sibling that `appId` (a release app id) names in the native sibling table, signed with the Store's key. */
  queryHealth(authority: string, appId: string): Promise<unknown[] | null>;
  openAppSettings(packageName: string): void;
  /** Opens one of the owner's apps (Store's own table, signer checked natively). False when it could not. */
  openApp(packageName: string): boolean;
  openAccessibilitySettings(): void;
  openListenerSettings(packageName: string, className: string | null): void;
  addListener(event: 'onInstallStatus', listener: (e: InstallStatusEvent) => void): { remove(): void };
  addListener(event: 'onInstallProgress', listener: (e: InstallProgress) => void): { remove(): void };
}

export default requireNativeModule<StoreInstallerApi>('StoreInstaller');

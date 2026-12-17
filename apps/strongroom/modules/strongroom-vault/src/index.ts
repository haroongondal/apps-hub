import { requireNativeModule, requireNativeView } from 'expo';
import type { NativeSyntheticEvent, ViewProps } from 'react-native';

export interface Status {
  setUp: boolean;
  unlocked: boolean;
  biometricEnabled: boolean;
  // Strongroom turned fingerprint unlock off itself (Android dropped its key after a fingerprint was added); cleared when it is turned on again.
  biometricDropped: boolean;
  autofillSelected: boolean;
  autoLockMinutes: 1 | 5 | 15;
  unreadable: number;
  lostSaves: number;
  keepAliveEnabled: boolean;
  smsFillEnabled: boolean;
  // Card expiry dates for sibling apps: off by default; expiryNames shows card names instead of "Card".
  expiryShare: boolean;
  expiryNames: boolean;
}

export interface Row {
  id: string;
  type: 'login' | 'card' | 'note' | 'pass';
  name: string;
  subtitle: string;
}

export type PassFormat = 'qr' | 'code128' | 'ean13';

// A login's totp: omit the key to keep a stored code as is, '' to remove it, a raw otpauth URI (from scanQr) to set it.
// apps, when given, lists the linked apps (as EntryView.apps names them) to keep: it can only drop links, never add one, so the others stay linked.
export type EntryInput =
  | { type: 'login'; name: string; username: string; password: string; sites: string[]; note: string; totp?: string; apps?: string[] }
  | { type: 'card'; name: string; holder: string; number: string; expMonth: number | null; expYear: number | null; cvc: string; note: string }
  | { type: 'note'; name: string; text: string }
  // expiresOn: YYYY-MM-DD, '' or absent for none.
  | { type: 'pass'; name: string; code: string; format: PassFormat; note: string; expiresOn?: string };

// A login's authenticator code, without its secret: the raw otpauth URI never leaves the vault except through the scanner.
export interface TotpInfo {
  issuer: string | null;
  account: string | null;
  algorithm: string;
  digits: number;
  period: number;
}

// §15.5: the live code and how long it stays valid. Derived in Kotlin; the secret never crosses the bridge.
export interface TotpCode {
  code: string;
  secondsLeft: number;
  period: number;
}

export interface EntryView {
  id: string;
  type: Row['type'];
  name: string;
  username?: string;
  sites?: string[];
  apps?: string[];
  holder?: string;
  last4?: string;
  expMonth?: number | null;
  expYear?: number | null;
  note: string;
  text?: string;
  totp?: TotpInfo;
  format?: PassFormat;
  // A pass: its last valid day (YYYY-MM-DD) when it has one, and whether the Wi-Fi form can edit it exactly (a QR the form itself wrote; anything else is a plain pass). The code itself only travels through reveal.
  expiresOn?: string;
  wifi?: boolean;
  // false when the code holds a Wi-Fi password: it is never presented over NFC.
  presentable?: boolean;
}

export interface ImportPreview {
  found: number;
  merged: number;
  flagged: number;
  // Cards and notes, which only a Strongroom export carries.
  others: number;
}

// Progress after one scanned Authenticator export batch (§15.5): scanned of total batches.
export interface AuthenticatorProgress {
  scanned: number;
  total: number;
  entries: number;
  hotp: number;
}

// One line of the Authenticator review: a code that attaches to an existing login (login = its name)
// or becomes a new login (name). The code itself is never shown here.
export type AuthenticatorItem =
  | { kind: 'attach'; login: string; issuer: string | null; account: string | null }
  | { kind: 'create'; name: string; issuer: string | null; account: string | null };

export interface AuthenticatorReview {
  items: AuthenticatorItem[];
  created: number;
  attached: number;
  duplicates: number;
  // Counter-based (HOTP) codes, and codes refused by the same bounds as a scanned QR.
  hotp: number;
  bad: number;
}

export interface AuthenticatorCommit {
  created: number;
  attached: number;
}

// One import: the entries still exactly as imported. name and imported are null for an import made before this phone kept a log of them.
export interface ImportBatch {
  at: number;
  name: string | null;
  count: number;
  imported: number | null;
}

export interface ExportCounts {
  logins: number;
  cards: number;
  notes: number;
  // Passes are left out of the file: the importer would read their rows as logins.
  passesSkipped: number;
}

// short: too short for its kinds of characters; digits: only digits; run: mostly a keyboard or alphabet run; repeats: mostly repeats;
// name: holds the site's name, the username or the entry's name; common: on the bundled list of well-known passwords; reused: shared with another login.
export type HealthFlag = 'short' | 'digits' | 'run' | 'repeats' | 'name' | 'common' | 'reused';

// group numbers the logins that share one password (1 = the biggest group), 0 when the password is its own.
export interface HealthItem {
  id: string;
  flags: HealthFlag[];
  group: number;
}

// Worked out in Kotlin inside the vault: ids, flag kinds and counts only, never a password or anything derived from one.
export interface HealthReport {
  checked: number;
  weak: number;
  reused: number;
  common: number;
  items: HealthItem[];
}

export interface Diagnostics {
  lastUnlockMs: number | null;
  browsers: { pkg: string; installed: boolean; trusted: boolean }[];
}

// 'off' also when this build has no vault server (SyncConfig.BASE_URL empty): every sync call then rejects with SYNC_UNAVAILABLE.
export type SyncState = 'off' | 'pendingSetup' | 'idle' | 'syncing' | 'needsSignIn' | 'error';

export interface SyncStatus {
  state: SyncState;
  lastSyncAt: number | null;
  blocked: number;
  quarantined: number;
  // False in a build without a vault server: the Sync entry then says "Sync isn't available in this build."
  available: boolean;
}

// Email recovery as the server and this phone last agreed; checked is false when the server couldn't be reached, and the other fields then mean nothing.
export interface EmailRecoveryStatus {
  available: boolean;
  checked: boolean;
  enrolled: boolean;
  waitingForCode: boolean;
  // releaseAt is null until the owner opens the emailed link, which starts the 24-hour wait.
  pendingRecovery: { releaseAt: number | null } | null;
  wasTurnedOff: boolean;
  // True from the moment turning it on made a new recovery key until the owner confirms they saved it; kept on this phone, so it holds whatever checked says.
  keyUnseen: boolean;
}

export interface EntryCounts {
  logins: number;
  cards: number;
  notes: number;
  passes: number;
}

// "Can I get back in?": the server copy, pulled with the read token and opened with this phone's key, beside this phone's own counts. Counts only.
// opens is false when no row of it opens with this phone's key; unreadable counts the rows that don't; sameHeader is false when the server holds other vault settings
// (usually a new master password or recovery key that hasn't synced yet).
export interface ServerCopyCheck {
  opens: boolean;
  server: EntryCounts;
  local: EntryCounts;
  unreadable: number;
  sameHeader: boolean;
}

// What a lost-access (or email sign-in) claim on this phone has reached; releaseAt is null until the owner opens the emailed link.
export type LostAccessState = { state: 'none' } | { state: 'waiting'; releaseAt: number | null } | { state: 'ready' };

export interface SyncReport {
  pulled: number;
  pushed: number;
  conflicts: number;
  quarantined: number;
  blocked: number;
  headerChanged: boolean;
}

// Rejections carry a code (LOCKED, NOT_SET_UP, KDF_OUT_OF_RANGE, HEADER_UNREADABLE, ACCOUNT_KEY_REQUIRED, BAD_SITE, NO_TOTP, IMPORT_*, NO_FINGERPRINT,
// SYNC_UNAVAILABLE, SYNC_OFF, SYNC_SIGN_IN, SYNC_OFFLINE, SYNC_SERVER, SYNC_ROLLBACK, SYNC_KEY_LOST, HEADER_CHECK_FAILED, WRONG_RECOVERY_KEY,
// WRONG_SETUP_TOKEN, BAD_ACCOUNT_KEY, BAD_EMAIL, SYNC_FIRST, NOT_WAITING_FOR_CODE, LOST_STILL_ALIVE, LOST_NOT_READY, LOST_DIFFERENT_ACCOUNT, MAIL_FAILED, VAULT_MOVED, ...) and an owner-ready message.
export interface StrongroomVaultApi {
  getStatus(): Status;
  // getStatus and rows for re-reads the owner didn't ask for (after a background sync): same expiry check, but not counted as use.
  peekStatus(): Status;
  generateRecoveryKey(): string;
  // A random password of length 8 to 64 (other values are clamped); symbols false gives letters and digits only. Needs an unlocked vault.
  generatePassword(length: number, symbols: boolean): string;
  setUp(password: string, recoveryKey: string): Promise<void>;
  unlock(password: string): Promise<boolean>;
  unlockWithBiometric(): Promise<boolean>;
  // accountKey only after ACCOUNT_KEY_REQUIRED (a flagged vault whose account key this phone lost); nothing can check it, so ask for it twice.
  recover(recoveryKey: string, newPassword: string, accountKey?: string): Promise<boolean>;
  lock(): void;
  rows(): Row[];
  peekRows(): Row[];
  entry(id: string): EntryView | null;
  reveal(id: string, field: 'password' | 'number' | 'cvc' | 'code'): string;
  copy(id: string, field: 'username' | 'password' | 'number' | 'cvc' | 'totp'): void;
  // §15.5: the live code and countdown; throws NO_TOTP when the login has no code.
  totpCode(id: string): TotpCode;
  // Removes the login's code; the password and the rest of the entry stay as they are.
  removeTotp(id: string): void;
  save(id: string | null, e: EntryInput): string;
  remove(id: string): void;
  // Opens the camera and shows the parsed code for confirmation; null when the scan is cancelled.
  // The raw URI is stored by the following save. It carries the secret, so nothing but save holds it.
  scanQr(): Promise<(TotpInfo & { raw: string }) | null>;
  // §15.4 (owner, 2026-12-02): the same scan from a picture picked in the system photo picker, read in
  // memory on the phone and never kept; the same preview, and null when the picker or the screen is cancelled.
  scanQrFromPicture(): Promise<(TotpInfo & { raw: string }) | null>;
  pickGoogleCsv(): Promise<ImportPreview | null>;
  commitImport(): number;
  // §15.5: scan the Authenticator export's batch QRs one by one, then review and commit once.
  scanAuthenticatorBatch(): Promise<AuthenticatorProgress | null>;
  // One export batch read from a screenshot of its QR, the same way as scanQrFromPicture.
  scanAuthenticatorBatchFromPicture(): Promise<AuthenticatorProgress | null>;
  authenticatorReview(): AuthenticatorReview;
  commitAuthenticatorImport(): AuthenticatorCommit;
  cancelAuthenticatorImport(): void;
  imports(): ImportBatch[];
  deleteImport(at: number): number;
  // Null when the password is wrong; rejects with EXPORT_CANCELLED when no file was picked.
  exportAll(password: string): Promise<ExportCounts | null>;
  // Null when the password is wrong; otherwise how many entries were deleted.
  deleteAll(password: string): Promise<number | null>;
  // The password is required to turn it on; false when it's wrong or the owner cancels the prompt.
  setBiometric(enabled: boolean, password?: string): Promise<boolean>;
  setAutoLockMinutes(m: 1 | 5 | 15): void;
  // Keeps the process unfrozen so autofill requests are delivered (see KeepAliveService).
  setKeepAlive(enable: boolean): void;
  // The RECEIVE_SMS permission is requested from the Settings toggle only, never at setup.
  setSmsFill(enable: boolean): void;
  // Logins only; needs an unlocked vault.
  passwordCheck(): Promise<HealthReport>;
  // On writes the expiry index now (dates only, or with names; while locked, at the next unlock); off deletes it.
  setExpiryShare(on: boolean, names: boolean): void;
  changePassword(oldPw: string, newPw: string): Promise<boolean>;
  newRecoveryKey(password: string): Promise<string | null>;
  clearLostSaves(): void;
  openAutofillSettings(): void;
  // JSON.stringify({ light: palette('strongroom', 'light'), dark: palette('strongroom', 'dark') }) from @apps-hub/ui; the autofill unlock screen reads its opaque colours.
  setPalette(json: string): void;
  diagnostics(): Diagnostics;
  syncStatus(): SyncStatus;
  // A retry while pendingSetup finishes the setup it started and shows the same account key; null when the password is wrong.
  enableSync(setupToken: string, password: string, recoveryKey: string): Promise<{ accountKey: string } | null>;
  showAccountKey(password: string): Promise<string | null>;
  // For a fresh phone or one in needsSignIn; a phone that holds another vault is refused (DIFFERENT_VAULT). Both unlock the vault.
  signInSync(password: string, accountKey: string): Promise<void>;
  // accountKey is needed only on a phone that holds none (a new phone, or one whose Keystore lost it); nothing can check it, so ask for it twice.
  recoverSync(recoveryKey: string, newPassword: string, accountKey?: string): Promise<void>;
  syncNow(): Promise<SyncReport>;
  // P8: writes the sealed backup file (header and sealed records, never plaintext) where the owner picks; the counts are what it holds.
  // Null for a wrong master password, checked before the picker opens. Rejects with BACKUP_CANCELLED when no place was picked, BACKUP_FAILED when the file couldn't be written (the half-made file is deleted), LOCKED.
  saveBackup(password: string): Promise<EntryCounts | null>;
  // Setup only: null when no file was picked. Rejects with VAULT_EXISTS on a phone that has a vault, NOT_A_BACKUP, BACKUP_NEWER, BACKUP_DAMAGED.
  pickBackup(): Promise<{ needsAccountKey: boolean } | null>;
  // Null for a wrong master password or account key. Checks everything before writing, then installs and unlocks the vault with sync off;
  // unreadable counts entries this version can't open, kept unchanged.
  // Rejects with BACKUP_DAMAGED, ACCOUNT_KEY_NEEDED, BAD_ACCOUNT_KEY, VAULT_EXISTS, NO_BACKUP, KDF_OUT_OF_RANGE.
  restoreBackup(password: string, accountKey?: string): Promise<{ unreadable: number } | null>;
  cancelRestore(): void;
  // Read only: uploads, merges and records nothing, and a failure leaves sync as it was. Rejects with SYNC_OFF, SYNC_SIGN_IN, SYNC_OFFLINE, SYNC_SERVER or LOCKED.
  checkServerCopy(): Promise<ServerCopyCheck>;
  // True when the typed key opens this vault's header to the key in use; changes nothing. BAD_RECOVERY_KEY for one that isn't 32 characters of the key alphabet.
  proveRecoveryKey(recoveryKey: string): Promise<boolean>;
  // A data:image/png;base64 barcode on a white background; rejects with a plain message when the stored code is not valid for its format. Needs an unlocked vault.
  passImage(id: string, widthPx: number): Promise<string>;
  // Arms the NFC tag for 60 s (a URI record for an http(s) code, else text). Rejects when the phone has no NFC, NFC is off, the vault is locked or the code is too long. Same auth gate as showing a card number.
  presentPass(id: string): Promise<{ expiresInMs: number }>;
  // Presenting also stops by itself when the app goes to background, the vault locks, or 60 s pass.
  stopPresenting(): Promise<void>;
  // Window brightness to max while on; restored on off and when the app goes to background.
  setBright(on: boolean): Promise<void>;
  // Never rejects for being offline (checked is false instead); needs no unlocked vault.
  emailRecoveryStatus(): Promise<EmailRecoveryStatus>;
  // Null when the password is wrong. Makes a NEW recovery key (shown once, like newRecoveryKey) and emails a code; sent is false when the reply was lost and the next sync finishes it.
  // Rejects with BAD_EMAIL, SYNC_OFF, SYNC_SIGN_IN or SYNC_FIRST (nothing changed). Does not mark the key as seen: call markRecoveryKeyShown once the owner has saved it.
  enableEmailRecovery(email: string, password: string): Promise<{ recoveryKey: string; sent: boolean } | null>;
  // False when the code is wrong; NOT_WAITING_FOR_CODE when there is nothing to confirm.
  confirmEmailRecovery(code: string): Promise<boolean>;
  turnOffEmailRecovery(): Promise<void>;
  // Cancels a pending lost-access request on the account (works for an unconfirmed one too).
  cancelLostRequest(): Promise<void>;
  // Clears keyUnseen: call after the owner confirms they saved the new recovery key.
  markRecoveryKeyShown(): Promise<void>;
  // The next three need no unlocked vault and no sync account (the Unlock screen uses them). Request rejects with LOST_STILL_ALIVE while an earlier one is alive.
  lostAccessRequest(): Promise<void>;
  lostAccessCheck(): Promise<LostAccessState>;
  // False when the code is wrong; LOST_NOT_READY before the wait ends, LOST_DIFFERENT_ACCOUNT on a phone holding another account. True unlocks the vault with the new password and starts sync.
  lostAccessOpen(code: string, newPassword: string): Promise<boolean>;
  // A new phone signs in by email. Request and check need no vault or account (request needs the server); a request makes a fresh claim, and rejects with SIGNIN_APPROVED when the earlier one is already approved.
  emailSignInRequest(): Promise<void>;
  emailSignInCheck(): Promise<LostAccessState>;
  // False when the code is wrong; SIGNIN_NOT_READY before the approval, LOST_DIFFERENT_ACCOUNT on a phone holding another account, SYNC_SIGN_IN for a wrong master password. True signs in, as signInSync does.
  emailSignInOpen(code: string, password: string): Promise<boolean>;
  addListener(event: 'onLock', listener: () => void): { remove(): void };
  addListener(event: 'onSync', listener: (status: SyncStatus) => void): { remove(): void };
}

const StrongroomVault = requireNativeModule<StrongroomVaultApi>('StrongroomVault');

// Fires each time an unlocked vault locks (auto-lock, Lock now, a failed key check), so screens can drop what they show.
export const addLockListener = (listener: () => void) => StrongroomVault.addListener('onLock', listener);

export const addSyncListener = (listener: (status: SyncStatus) => void) => StrongroomVault.addListener('onSync', listener);

// mostRecentEventCount is the eventCount of the last change JS has seen; a value sent with an older count is ignored, so it can't overwrite newer typing.
export interface SecretInputProps extends ViewProps {
  value: string;
  mostRecentEventCount: number;
  shown: boolean;
  numeric: boolean;
  multiline: boolean;
  fontFamily: string;
  fontSize: number;
  textInset: number;
  textColor: string;
  placeholder?: string;
  placeholderColor: string;
  selectionColor: string;
  label: string;
  onChangeValue: (e: NativeSyntheticEvent<{ text: string; eventCount: number }>) => void;
  onSubmit: () => void;
  onFocusChange: (e: NativeSyntheticEvent<{ focused: boolean }>) => void;
  onContentHeight: (e: NativeSyntheticEvent<{ height: number }>) => void;
}

// An input no autofill service sees (its autofill type is NONE), for every secret and note on Strongroom's own screens.
export const SecretInput = requireNativeView<SecretInputProps>('StrongroomVault');

export default StrongroomVault;

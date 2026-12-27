import type { ExportCounts, ImportBatch, PassFormat, Row } from 'strongroom-vault';
import { COMMON_PASSWORDS } from './common-passwords.ts';

const TOO_SHORT = 'Use at least 12 characters.';
const TOO_COMMON = 'That password is too common. Pick something only you would think of.';
export const MISMATCH = "The two passwords don't match.";

function isRepeatOrRun(codes: number[]): boolean {
  const step = codes[1]! - codes[0]!;
  return Math.abs(step) <= 1 && codes.every((c, i) => i === 0 || c - codes[i - 1]! === step);
}

export function validateMasterPassword(pw: string, confirm: string): string | null {
  const chars = [...pw];
  if (chars.length < 12) return TOO_SHORT;
  if (COMMON_PASSWORDS.has(pw.toLowerCase()) || isRepeatOrRun(chars.map((c) => c.codePointAt(0)!))) return TOO_COMMON;
  return pw === confirm ? null : MISMATCH;
}

// NFC can't unify keyboard variants (Urdu U+06CC vs Arabic U+064A), so the owner is warned, never blocked.
export const keyboardNotice = (pw: string): string | null =>
  /[^\x00-\x7f]/.test(pw) ? "This password uses letters outside A–Z. Type it with the same keyboard on every device, or Strongroom won't recognise it." : null;

const squash = (s: string) => s.replace(/\s/g, '').toUpperCase();

export function recoveryGroupMatches(formatted: string, groupIndex: number, typed: string): boolean {
  const group = formatted.split('-')[groupIndex];
  return group !== undefined && squash(typed) === squash(group);
}

export function filterRows(rows: Row[], query: string): Row[] {
  const q = query.trim().toLowerCase();
  return q ? rows.filter((r) => r.name.toLowerCase().includes(q) || r.subtitle.toLowerCase().includes(q)) : rows;
}

export const pickGroupIndex = (random: () => number): number => Math.floor(random() * 8);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n: number) => String(n).padStart(2, '0');
export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
export const entries = (n: number) => plural(n, 'entry', 'entries');

// §15.4 (owner, 2026-12-02): a code read from a picture leaves its secret in the owner's gallery.
export const SCREENSHOT_NOTICE = "Delete the screenshot from your gallery; it holds the code's secret.";
// The Authenticator import's version: its export QRs together hold every moved code's secret.
export const EXPORT_SCREENSHOT_NOTICE = "Delete the export screenshots from your gallery; they hold every code's secret.";
export type ScanSource = 'camera' | 'picture';

// The notice after a save: only when the code being stored came from a picture. A code left as it
// was (null), removed ('') or replaced by a camera scan says nothing.
export const savedTotpNotice = (totp: string | null, source: ScanSource | null): string | null =>
  totp && source === 'picture' ? SCREENSHOT_NOTICE : null;

// Authenticator apps show a code split in two (123 456); 6 and 8 digit codes both halve cleanly.
export function groupCode(code: string): string {
  const half = code.length / 2;
  return Number.isInteger(half) && half > 0 ? `${code.slice(0, half)} ${code.slice(half)}` : code;
}

export function importRow(b: ImportBatch): { title: string; subtitle: string } {
  const d = new Date(b.at);
  const when = `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return b.name ? { title: b.name, subtitle: `${when} · ${entries(b.count)}` } : { title: `Imported ${when}`, subtitle: entries(b.count) };
}

export function importConfirm(b: ImportBatch): string {
  const changed = b.imported === null ? 0 : b.imported - b.count;
  const kept = changed > 0 ? ` ${plural(changed, 'entry', 'entries')} you've edited or deleted since ${changed === 1 ? "isn't" : "aren't"} touched.` : '';
  return `This deletes the ${entries(b.count)} still exactly as imported.${kept} This can't be undone.`;
}

export function exportedNotice(c: ExportCounts): string {
  const parts = [plural(c.logins, 'login', 'logins'), plural(c.cards, 'card', 'cards'), plural(c.notes, 'note', 'notes')];
  const left = c.passesSkipped > 0 ? ` ${plural(c.passesSkipped, 'pass', 'passes')} ${c.passesSkipped === 1 ? 'was' : 'were'} not exported: the file can't hold passes. ${c.passesSkipped === 1 ? 'It stays' : 'They stay'} in Strongroom.` : '';
  const lost = c.newPasswordsSkipped ?? 0;
  const missing =
    lost > 0
      ? ` ${plural(lost, 'new password', 'new passwords')} you made ${lost === 1 ? 'is' : 'are'} not in the file, because another password was saved over ${lost === 1 ? 'it. It stays' : 'them. They stay'} in Strongroom. Put ${lost === 1 ? 'it' : 'them'} back in Password check, then export again.`
      : '';
  return `Exported ${parts[0]}, ${parts[1]} and ${parts[2]}.${left}${missing} Delete the file once you're done with it: it isn't encrypted.`;
}

// Same limits as the native Barcode encoder (Barcode.kt), so a bad code is caught on Save and not when the owner needs the pass at a till.
export const CODE128_MAX = 80;
export const QR_MAX = 2000;

export function ean13CheckDigit(twelve: string): string {
  const sum = [...twelve].reduce((s, d, i) => s + Number(d) * (i % 2 === 0 ? 1 : 3), 0);
  return String((10 - (sum % 10)) % 10);
}

export function validatePass(name: string, code: string, format: PassFormat): string | null {
  if (!name.trim()) return 'Give this pass a name.';
  const c = code.trim();
  if (!c) return 'Enter the code printed under or inside the barcode.';
  if (format === 'ean13') {
    if (!/^\d{12,13}$/.test(c)) return 'An EAN-13 code is 12 or 13 digits, with no spaces or letters.';
    if (c.length === 13 && ean13CheckDigit(c.slice(0, 12)) !== c[12]) return 'The last digit of this EAN-13 code is wrong';
  }
  if (format === 'code128') {
    if (!/^[\x20-\x7e]+$/.test(c)) return 'A Code 128 code can only use letters, digits, spaces and the symbols on a standard keyboard.';
    if (c.length > CODE128_MAX) return 'That code is too long for Code 128';
  }
  if (format === 'qr' && c.length > QR_MAX) return 'That code is too long for a QR code';
  return null;
}

// The string that is stored, shown, presented over NFC and scanned: a 12-digit EAN-13 gets its check digit so all four agree.
export const normalisePassCode = (code: string, format: PassFormat): string => {
  const c = code.trim();
  return format === 'ean13' && c.length === 12 ? c + ean13CheckDigit(c) : c;
};

export const secondsLeft = (until: number, now: number): number => Math.max(0, Math.ceil((until - now) / 1000));

export const secondsLeftText = (n: number): string => `${plural(n, 'second', 'seconds')} left`;

export const EXPIRY_BAD = 'Enter the expiry date as year-month-day, such as 2027-03-31.';

// Empty is fine (no date). Same rule as the native parser (parseExpiry in Entry.kt), which has the last word on Save.
export function validateExpiry(text: string): string | null {
  const t = text.trim();
  if (t === '') return null;
  const m = /^(2\d{3})-(\d{2})-(\d{2})$/.exec(t);
  const real = m && new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).toISOString().slice(0, 10) === t;
  return real ? null : EXPIRY_BAD;
}

// A Wi-Fi network is a pass: a QR whose code is the standard WIFI: string phones scan to join. Nothing in the vault format is new,
// and an older build shows it as a plain QR pass. The network name is the entry's name.
export type WifiSecurity = 'WPA' | 'nopass';

const wifiEscape = (s: string) => s.replace(/[\\;,:"]/g, (c) => `\\${c}`);

export function wifiCode(ssid: string, password: string, security: WifiSecurity): string {
  return security === 'nopass' ? `WIFI:T:nopass;S:${wifiEscape(ssid)};;` : `WIFI:T:WPA;S:${wifiEscape(ssid)};P:${wifiEscape(password)};;`;
}

// Reads back what wifiCode wrote (and the same string from another app). null when it is not a Wi-Fi code.
export function parseWifi(code: string): { ssid: string; password: string; security: WifiSecurity } | null {
  if (!code.startsWith('WIFI:')) return null;
  const fields: Record<string, string> = {};
  for (const part of code.slice(5).match(/(?:\\.|[^;\\])+/g) ?? []) {
    const i = part.search(/(?<!\\):/);
    if (i > 0) fields[part.slice(0, i)] = part.slice(i + 1).replace(/\\(.)/g, '$1');
  }
  if (fields.S === undefined) return null;
  return { ssid: fields.S, password: fields.P ?? '', security: fields.T === 'nopass' ? 'nopass' : 'WPA' };
}

// A pass may be edited as a Wi-Fi network ONLY when this screen could have written it: a QR whose code is exactly wifiCode(name, password, security).
// Anything else (another network name than the entry's, extra fields such as H:, E:, I:, T:WEP, T:SAE, a non-QR format) is edited as a plain pass with its code untouched,
// because the Wi-Fi form would rebuild the code and lose what it does not know. Same rule as Wifi.editable in Wifi.kt, which drives EntryView.wifi.
export function editableWifi(name: string, code: string, format: PassFormat): { password: string; security: WifiSecurity } | null {
  const w = format === 'qr' ? parseWifi(code) : null;
  return w && wifiCode(name.trim(), w.password, w.security) === code ? { password: w.password, security: w.security } : null;
}

export function validateWifi(ssid: string, password: string, security: WifiSecurity): string | null {
  if (!ssid.trim()) return 'Enter the network name.';
  if (security === 'WPA' && !password) return 'Enter the Wi-Fi password, or choose Open for a network with none.';
  return null;
}

// What the Generate button makes: a length and whether it holds symbols (some sites refuse them).
export const GENERATE = [
  { key: '20s', label: '20, symbols' },
  { key: '32s', label: '32, symbols' },
  { key: '20n', label: '20, no symbols' },
];
export const generated = (key: string): [length: number, symbols: boolean] => [key.startsWith('32') ? 32 : 20, !key.endsWith('n')];

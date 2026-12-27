import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { hkdf, utf8 } from './crypto.ts';

// The phone's OldPassword (core/Fixes.kt), rule for rule. While a site hasn't taken a login's new password, the old one is kept as a login
// record of its own, "<name> (old password)". Its id is an HMAC of the login's id under the vault key, so only a device that holds the key
// can tell the two belong together; to the server it is a random id like any other. Shared vectors: test/resources/old-password-ids.json.

/** The id of the record that keeps a login's old password, by the login's id. */
export function oldPasswordId(vaultKey: Uint8Array): (loginId: string) => string {
  const key = hkdf(vaultKey, 'strongroom/v1/old-password-id');
  return (loginId) => {
    const b = hmac(sha256, key, utf8(loginId)).slice(0, 16);
    b[6] = (b[6]! & 0x0f) | 0x40;
    b[8] = (b[8]! & 0x3f) | 0x80;
    const hex = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
    return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
  };
}

/** Kept record id to the id of its login. With its login gone, a kept password is the only copy left and counts as an ordinary login. */
export function keptOldPasswords(vaultKey: Uint8Array, loginIds: readonly string[]): Map<string, string> {
  const oldId = oldPasswordId(vaultKey);
  const ids = new Set(loginIds);
  return new Map(loginIds.map((id) => [oldId(id), id] as const).filter(([old]) => ids.has(old)));
}

const LABEL = '(old password)';
export const labelOldPassword = (name: string): string => (name.endsWith(LABEL) ? name : `${name} ${LABEL}`.trim());

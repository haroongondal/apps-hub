# Strongroom for Chrome

Fills and saves logins from a vault encrypted in this browser profile. Manifest V3, Chrome 127 or later, Mac and Windows. With sync, it signs in with your master password and account key and syncs with the phone through your own vault server; only encrypted data leaves the browser. A build without the vault server's address (the default until it is deployed) has no sync and keeps the vault separate from the phone's (see `docs/handoffs/strongroom-sync.md`).

## Install (unpacked)

```bash
pnpm install
pnpm --filter strongroom-extension build      # writes apps/strongroom-extension/dist
```

Chrome → `chrome://extensions` → turn on Developer mode → Load unpacked → pick the `dist` folder. Pin the Strongroom icon, open it, create your master password (at least 12 characters), and write down the recovery key it shows once. Rebuild and press the reload arrow on the extension card after any code change.

## What it does

- **Fill:** click a login field on a site you saved a login for and pick the suggestion. Nothing fills until you click. Fill and background sync keep working after auto-lock and after a browser restart; only the Lock button clears the key that makes that possible.
- **Authenticator codes:** a login that arrived through sync or a Google export can carry a two-factor code. Click a site's code field and pick the login to fill the current code; a normal login fill also fills the code when that login has one. The popup shows the code with seconds left, Copy, and Remove code. No QR scanning here: codes come with sync or the CSV import.
- **Save:** after you sign in on a site with a new or changed password, the toolbar icon shows a badge. Open it and choose Save or Update.
- **Import:** Google Password Manager export (CSV), once. Opens in its own tab. Delete the file afterwards; it is plain text.
- **Export:** a CSV Chrome's own password importer accepts, behind your master password. Delete the file afterwards; it is plain text.
- **Password check** (Settings): lists logins whose password is reused, easy to guess or on the phone's bundled list of well-known passwords (SecLists 10k, MIT), by site and username only. The same rules as the phone (`packages/strongroom-core/src/password-health.ts`, checked against the phone's own cases); worked out in memory when you open it, never stored or sent.
- **Email recovery** (opt-in, off by default): turn it on in Settings to get back in by email if you forget your master password. See `docs/handoffs/strongroom-extension-security.md` for the flow and its disclosed risk.
- **Locks** the popup after 5 minutes without use, and with the Lock button.

Not in this version: cards and notes in the UI, change master password, a standalone "new recovery key" with no email involved, clipboard auto-clear, Firefox, QR scanning, HOTP and SMS codes.

Fingerprint (Settings): when on, every fill and the popup unlock ask for the platform fingerprint (Touch ID, Windows Hello). If the authenticator supports WebAuthn PRF, the key kept on this computer opens only with it; if not, the fingerprint is a check in front of the fill and the screen says so. The credential belongs to this extension id, so a different build (unpacked vs Web Store) has to enrol again, or turn it off with the master password.

## Develop

```bash
pnpm --filter strongroom-extension test        # service logic, node --test
pnpm --filter strongroom-extension typecheck
pnpm --filter strongroom-extension test:e2e    # real Chromium; needs playwright-core and a Chromium
```

`test:e2e` reads `PLAYWRIGHT_CORE` (path to playwright-core's `index.mjs`), `CHROMIUM_PATH` and `SHOTS` (screenshot folder) from the environment; the defaults are this Mac's.

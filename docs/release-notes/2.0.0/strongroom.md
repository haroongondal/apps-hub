Strongroom 2.0.0

Changes since 0.3.0.

What's new
- Generate a password in Add and Edit login: 20 or 32 characters with symbols, or 20 without.
- Scan a 2FA QR code from a picture through the photo picker. The picture is never stored; delete the screenshot afterwards, because it holds the code's secret.
- Save a backup file: sealed, saved where you pick, after your master password. Restore it when setting up a phone with no vault.
- Can I get back in? checks when you last synced, opens the server copy without changing it, and proves your recovery key.
- Codes from Urdu and Arabic texts, and Arabic-Indic digits, can be filled.

What changed
- Codes from SMS are taken only from real system messages. Another app can no longer pass fake codes.
- Saved sign-ins match usernames the same way here and in Chrome, so a login that differs only in case is no longer overwritten.
- Authenticator imports keep two codes for one login, and count nameless ones.
- A long password in Urdu or Arabic letters is no longer flagged as too short.
- The sync job stops when sync is off, which saves battery.

What you need to do
- After a restore, sync starts off: sign in to sync again.
- To use codes from SMS, allow the SMS permission. If you refuse it, Strongroom says so and opens App info.

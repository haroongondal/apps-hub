Store 2.0.0

Changes since 0.1.0.

What's new
- Update all installs your updates one after another: AI hub first, then Deputy, then the rest, and the Store last. It stops if one fails or you cancel.
- Each row shows the download size, and the Store asks before downloading on mobile data.
- A failed download picks up where it stopped instead of starting again.
- One notice per new version, not one per check.
- "What your apps share" lists what each app can share with the others, which switch turns it on, and which apps are missing.
- The Autostart card now covers HomeNet and TunnelWall too, and the Xiaomi note is always shown.

What changed
- The update check gives up on a server that never answers, and stops retrying a refused sign-in.
- The update check no longer sends your phone model and no longer follows redirects.
- A copy signed with another key is no longer announced or shown as built from the published commit.
- Reinstall is no longer offered over a newer copy, which Android would refuse.
- One app's download no longer deletes another's.
- Downloads are smaller: every app now ships for 64-bit phones only.

What you need to do
- Deploy the updated store server, or resumed downloads fall back to a full download.
- Open Setup and health after updating to check each app's row.

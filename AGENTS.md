# AGENTS.md — apps-hub Monorepo Guidelines

## What This Repo Is
A generic workspace hosting multiple mobile/desktop applications built with
React Native (+ Expo) and Electron. Apps live in `apps/`, shared logic lives
in `packages/`.

Current apps:
- **HomeNet** (`apps/netlens`, formerly NetLens) — FOSS, zero-telemetry LAN scanner & connectivity
  diagnostic toolkit with a router dashboard, device remotes, who's home, wake PC and guest QR.
  Android-first, iOS second. Feature docs: `docs/netlens/`.
  Background checks and shares (Android only, all off by default): "Tell me who is home" runs a
  WorkManager job about every 15 minutes that TCP-probes only the last known addresses of the
  phones the owner tagged (default ports, 350 ms; only a refused connection (RST) counts as home, an unreachable network such as ENETUNREACH or any other connect error does not) and marks a person away only
  after 3 missed checks in a row. "Tell me when a new device joins" runs a bounded /24 TCP sweep
  through the existing engine (Semaphore 64, 350 ms, no mDNS or SSDP, so no multicast lock) every
  3, 6 (default), 12 or 24 hours. It raises a local notification for an address that is not this
  phone, not the router, not a saved device seen in the last 30 days, not tagged or trusted, and
  not reported or marked "This is mine" in the last 30 days (counted from the tap); the notification is the same generic text on and off the lock
  screen ("New device on your home Wi-Fi", "Tap to see your devices."): no address, guess, device name or Wi-Fi name, because
  Android shows a private notification's full text on a secure lock screen unless the owner turned off "Show sensitive
  content" (on by default). The sweep sends no DNS packet.
  The details are in the app's device list. Both run only while the phone is on
  a Wi-Fi network (not VPN, not mobile data) matched by its router: the default gateway is the
  saved home gateway AND the router answers with the UPnP device ID (UDN) pinned when home was
  saved. A router that gives no ID cannot be saved as home, so the checks stay off (fail closed).
  Another Wi-Fi whose router uses the same address but another ID, or none, is not probed; no ARP
  table is read. A tag moves to a new device only on the same hostname or Bonjour name; a device
  that only calls itself "<person>'s …" is suggested on the Home tab and moves the tag only when
  the owner says yes. The sync (`syncHome`) sends only the home and the device snapshot; native
  keeps the stored switches, and the JS calls are ordered (`orderHomeWatch` in
  `packages/core/src/home-watch.ts`) and queued one after another by `createHomeWatchController`
  (`packages/core/src/home-watch-controller.ts`, tested with a fake binding; the `useHomeWatch`
  hook only wires it to React, AppState and permissions).
  "Share with my other Haroon apps" (off by default) serves two read-only signature-guarded
  shares on `com.haroon.netlens.applink` (`com.haroon.permission.AUTOPILOT`, `AppLinkCaller`
  first): `who_is_home` (person tag, present 0/1, last seen time) and `new_devices` (first seen
  time, a plain guess such as "iPhone or iPad", acknowledged 0/1). They never contain an IP or MAC
  address, hostname, port or scan detail. With sharing on, HomeNet also sends the data-free
  `com.haroon.autopilot.CHANGED` broadcast to `com.haroon.halo` only (`sendBroadcast` with the
  AUTOPILOT permission, no extras) after a background check finds a new device, and when someone
  arrives or leaves (at most once a minute), so Halo re-reads the two shares through their guard.
  The same provider serves the one-row `health` share (`appHealthShare('netlens')`: accessibility
  and listener null, `ai_source` none, a heartbeat written when the app opens or a background
  check runs, never by a query) to same-signed apps whether sharing is on or not. On Android the
  Router tab's "Restart the router with Deputy" opens Deputy's `PROPOSE_TASK` draft with
  `startActivityForResult` from the screen, carrying only HomeNet's fixed task text (no context,
  apps, address or credentials); Deputy starts nothing until the owner taps Start, and its
  confirmation gate is unchanged. iOS answers `{ supported: false }` and hides the button.
  On Android, a Checks result where no internet server answered offers "Restart the router", which opens the Router
  tab at that Deputy card. A device with no name of any kind shows the plain guess ("Probably an iPhone or iPad",
  `listNameFor`) with its address in the subtitle and a "Name it" button; with nobody tagged, Home's "Tag a phone" opens
  Devices on the Phones filter (`isLikelyPhone`: port 62078, a phone word or a "<person>'s" name). All on the phone.
  `startTcpScan` takes `timeoutMs` as optional: missing means 350 ms, otherwise it is clamped to 50 to
  2000 ms, on Android and iOS alike (`TcpProbe.sweepTimeoutMs`, Swift `sweepTimeoutMs`). iOS also
  refuses more than 256 addresses, as Android does, and an address that does not parse as dotted IPv4
  counts as unreachable, never as a live host.
  Background checks show "Last check ran 40 minutes ago" (Android, only while a check is on and
  home is saved). `lastCheckAt` is written only by the two workers (`HomeWatchStore.checkRan`,
  also on a run off the home Wi-Fi); opening the app moves only the heartbeat. When no check has
  run for three times the shortest active interval, a "Background checks look stuck" notice
  points to Autostart and Open app settings (`packages/core/src/home-watch-stale.ts`); a null
  time shows "No background check has run yet." with no warning.
  A further switch under sharing, "Tell my other apps when I'm on my home
  Wi-Fi" (off by default, served only while "Share with my other Haroon apps" is also on and a
  home is saved), adds the read-only `home_now` share on the same provider (`on_home`, `since`,
  `checked_at`; `packages/core/src/home-shares.ts`). `on_home` is 1 only for the very Wi-Fi
  connection HomeNet matched to the saved router (gateway address and UDN, no location), still
  up, with a check at most 30 minutes old and not in the future. The provider reads only a stored
  check and Android's connected networks, never the network. The check is written on app open,
  by the two background workers, by a 15-minute worker and by a Wi-Fi wake-up
  (`registerNetworkCallback` with an immutable `PendingIntent` to a not-exported receiver); the
  worker and the wake-up are armed only while the switch, sharing and a saved home are all on, and
  switching off cancels them and clears the check; `checked_at` is the start of the home check. No
  Wi-Fi name, address, gateway or router ID leaves the phone.
  DNS check: one plain `example.com` lookup is the "DNS works" proof (answers
  shown), then 3 timed lookups of fresh `hn-<12 random>.example.com` names through the same
  resolver, so a cache cannot make DNS look fast; a failed plain lookup means DNS is not working and
  nothing is timed. Connection log: `netlens.db` migration v3 `connection_runs` (time, network
  hash, router, internet and DNS numbers, verdict; newest 100 kept, last 20 shown, "usual" is the
  median of up to 10 earlier runs on the same network and needs 3); runs are grouped by the router's
  address hash, so another Wi-Fi with the same router address can mix in (matching the UDN would need a
  network call); forgetting a network deletes its runs. "Copy summary for my provider" is a share sheet
  on a tap, newest network only, UTC times, only times, ms, loss and verdict (no network id, address,
  MAC, device or Wi-Fi name). The Deputy restart card (`src/components/DeputyRestartCard.tsx`, Android
  only, same `PROPOSE_TASK` path) shows under ISP and local-Wi-Fi verdicts on Checks as well as on Router.
  Device names backup (owner-started, through the system file picker, with a plain warning): it
  exports and imports device names, tags and trusted flags. The file never holds the guest Wi-Fi
  password, the router ID or any address; its network ID is salted per file. An import shows what
  it will change and applies only on a tap.
  Scan results clean device names, mDNS service types (cut to 40 characters, at most 20) and port-forward descriptions and clients before they are shown.
  The scan is LAN only: on Android it takes the Wi-Fi or Ethernet network, or the phone's own hotspot, never a VPN or
  mobile data, and stops when the VPN carries the subnet itself, so nothing that is not there is saved. The last saved
  scan shows on opening, marked as not live. Devices not seen for 30 days fold into one row; "Remove old devices" asks
  first and never removes the router or a device with a name, a person tag, trust or a hardware address.
  Checks sends 30 probes to each hop; a hop's loss counts only over 2% with at least 3 probes lost, and a port that
  never answered on a hop where another did is not counted.
- **TunnelWall** (`apps/open_tunnel_vpn`, formerly OpenTunnel) — zero-registration VPN client
  aggregating VPN Gate relays (OpenVPN; the app keeps no saved WireGuard nodes of its own; a relay row needs an IP literal, and `remote` is read only from option lines, never from inside a certificate block). Trusted Wi-Fi names are cleaned of control and format characters for display. Migrated from Flutter to
  React Native (Expo SDK 54) on 2026-10-26 (Dart snapshot: commit `a8cf6e9`).
  Domain logic in `packages/open-tunnel-core`; phases in
  `apps/open_tunnel_vpn/.opencode/commands/`.
  Kill switch ("Block internet while the VPN is off", default on): once a tunnel has connected
  with it on, `OpenTunnelVpnService` holds its own all-routes interface that it never reads, so
  traffic is dropped while no engine interface is up (through a relay switch, after a drop or
  failed failover, and at an Always-on start after the process died). A drop is either engine's
  tunnel ending by itself: OpenVPN's, or WireGuard's when GoBackend's own VpnService ends (a stop
  TunnelWall asked for is not a drop); a WireGuard slot taken by another VPN or by Disconnect in
  the system settings lifts it, as for OpenVPN. The app's own package stays
  outside the block so it can reach VPN Gate. Disconnect, Stop blocking, or any revoke lifts it.
  The app never calls `allowBypass()` and cannot set Android's Block connections without VPN; it
  reads `isAlwaysOn`/`isLockdownEnabled` and links to the VPN settings. Process death without
  Always-on is not covered. Trusted Wi-Fi (off by default, Android 12+): the Wi-Fi names and
  access points the user marks are stored only in the app's local sqlite and never leave the
  phone. Permissions added: `ACCESS_FINE_LOCATION` and `ACCESS_COARSE_LOCATION`, requested only
  when the user turns Trusted Wi-Fi on, because Android shows the Wi-Fi name only to apps allowed
  precise location. Shields (Settings, Android 12+, off by default) turns on Trusted Wi-Fi
  auto-connect and shares two rows through the signature-guarded provider
  `com.haroon.opentunnel.applink`: `shield` {on, untrusted_now, since}, served only while Shields
  is on and only to Halo, Inflow and Deputy (the calling uid's single package; any other signed
  app, or a shared uid, gets no row), and `health` for the Store. `untrusted_now` is 1 while the network watch is not running
  or has not yet reported (for example after the process died); a FROZEN process (HyperOS) still
  serves its last row until it thaws. No Wi-Fi name, access point or address leaves the phone;
  when the red-pulse state flips it sends Halo the data-free `com.haroon.autopilot.CHANGED` ping.
  Shares: `packages/open-tunnel-core/src/shield-share.ts`. One connect runs at a time: a second tap
  on a relay before the first start returns is dropped (`oneAtATime`). Relay ranking (`relay-memory.ts`, `fitness.ts`): relays that answered the TCP probe stay ahead of silent ones whatever their history or listed ping; a relay that connected within the last fade window still counts as answered, so one missed probe does not sink it; a negative uptime does not make fitness NaN. VPN Gate rows with no address or a remote port outside 1 to 65535 are not listed, and a remote line that names its protocol keeps its port. Auto-select counts a relay that cannot start as failed and moves on to the next.
  On iOS, stopping clears the App Group hand-off unless it is a usable kill-switch one, so no stale
  config text (a WireGuard PrivateKey included) stays behind.
  VPN Gate download caps (`lines.ts`): at most 64 KB per line and 16 MB per body; past either, the download is aborted (`VpnGateBodyTooLargeError`), that source fails and the cached list stays.
  "Trust my home Wi-Fi as HomeNet sees it" (Settings, Android 12+, off by
  default) lets HomeNet's `home_now` row decide Trusted Wi-Fi auto-connect and the Shields
  `untrusted_now` row (`homeTrusted` in `packages/open-tunnel-core/src/home-now.ts`). Native reads
  the row after `AppLinkTarget.trustedProvider` with a 2 s timeout (`<queries>` has
  `app.netlens`). It fails closed: HomeNet missing, off, refused, slow, stale (over 30 minutes),
  older than this Wi-Fi's connection, or any error counts as untrusted; mobile data and VPN are
  never trusted. After a Wi-Fi change auto-connect waits up to about 10 s for HomeNet (reads at 0,
  3, 6 and 10 s), and Shields stays untrusted until HomeNet answers. With the switch on, Trusted
  Wi-Fi can be on without precise location (only HomeNet's home is trusted then). The VPN
  notification has one button, "Disconnect" (or "Stop blocking" while the kill switch holds), the
  existing `ACTION_STOP`, never Connect; on Android 12+ it needs an unlocked phone
  (`setAuthenticationRequired`). Known risk: someone who knows the router UDN and copies its
  gateway address passes HomeNet's check, the same trust model as HomeNet's background checks.
  Relay memory (`packages/open-tunnel-core/src/relay-memory.ts`,
  `relay_history` table): a success bonus that fades over 14 days and a per-failure penalty (capped at
  5) that fades over 3 days re-rank relays; the config of the last 10 relays that connected is
  restored (`restoreNodes`) when a fetch fails or comes back empty, while a successful fetch still
  replaces the list. Automatic list refreshes (open, failover, stale cache) wait on a metered network
  (`isNetworkMetered`, Kotlin; Swift returns nil; unknown counts as not metered, so it refreshes);
  a manual refresh always fetches. Data budget (Firewall tab, `src/firewall/data-cycle.ts`): Settings
  holds a billing day (1 to 31, short months use their last day) and an optional cap in MB or GB (binary
  units); the tab shows used, left, reset date and days left, with notices at 80% and 100% only while the
  app is open; no background work, no notification, no blocking. The manifest removes unused
  permissions with `tools:node="remove"` (`SYSTEM_ALERT_WINDOW`, `READ_EXTERNAL_STORAGE`,
  `WRITE_EXTERNAL_STORAGE`, `VIBRATE`; the debug manifest still adds `SYSTEM_ALERT_WINDOW` for HomeNet
  debug). The split-tunnel app picker lists installed apps from `getAppRules` with search (TunnelWall is
  not offered); the stored value is unchanged and a typed field shows only if the list fails.
  Move to a new phone (Settings; owner-started, system file picker): the settings file is sealed
  with a passphrase (PBKDF2-HMAC-SHA256, 600,000 rounds, AES-256-GCM; `SealedExport.kt`). It holds
  settings only (there are no saved WireGuard nodes) and never a Wi-Fi name or access point. An
  import shows what will change and applies only on a tap; it never turns on the VPN, Shields,
  Trusted Wi-Fi or the firewall, and the kill switch changes only on an explicit Yes.
  A Quick Settings tile shows Connected, Internet blocked or Off. A tap while a
  tunnel is up disconnects it (the same stop as the Disconnect button), and only after the phone is
  unlocked; while the kill switch is blocking, a tap only opens the app. No Connect and no Stop
  blocking from the tile. Exported only behind `BIND_QUICK_SETTINGS_TILE`. The notification's
  Disconnect and Stop blocking actions already existed.
  The firewall never holds a rule for TunnelWall's own UID (it fetches the VPN Gate list through the firewall's tun): a stored one is ignored and none can be set. A rule belongs to the app it was set for: when Android gives that UID to another app, the rule is dropped. An unset Private DNS mode falls back to `private_dns_default_mode`, then to Automatic.
- **store** (`apps/store`) — private Android sideload store (`docs/app-store.md`). Its Worker
  (`tools/store-api`) answers 500 "not configured" unless `SIGNING_KEY` is at least 32 characters. Its "Setup and
  health" screen shows, per installed Store app, accessibility and notification access (read by
  the Store from Settings.Secure; Halo's accessibility service is the optional Notch, so off is no warning), the app's own `health` row (app-link-contract, validated by
  `parseHealthRow`, a second opinion only; a mismatch shows "not sure"), where its AI key comes
  from, and the HyperOS Autostart steps. The background update check announces only apps whose installed copy is signed with the pinned key; a copy with another key gets no "Update available", "What's new" or "Rolled back from" line (its row says to uninstall it once). Downloads in progress and kept APKs are marked busy, so another app's download or install does not clean them up as idle. The Store holds `com.haroon.permission.AUTOPILOT`
  (signature) only to read those rows; no personal data crosses. Autostart cannot be read, so an app that needs it
  never says "All set" until the owner has opened its steps ("Check Autostart"). A row shows "What's new" in one line,
  taken from the release note, and a tap opens the whole note; pull request and commit tags are left out, and no
  commit hash is shown. Each row shows the app's own icon, a copy in `apps/store/assets/icons`
  (`src/__tests__/icons.test.ts` fails when an app has none or its launcher icon changed). Each app's row, and its Setup and health entry, shows the app's
  one-line description (optional `description` in the release manifest, at most 120 characters of plain text, set per
  app in `tools/release/src/apps.ts`); a manifest without it shows no line. The app list (Wave 26) runs the same health read: a row whose
  health needs a look shows a "Needs a look" pill, and a notice at the top ("2 apps need a setting") opens Setup and
  health. An up-to-date app signed with the Store key shows "Open": `openApp` starts only a package in Store's own sibling
  table (never Store itself), checks `AppLinkTarget.trustedActivity` first and starts its launcher screen with no extras. "Update all" (two or more updates) installs one
  app at a time in a fixed order (AI hub, Deputy, the rest, Store last), starts the next only after
  the last one succeeded, and stops on any failure or cancel, naming the app and how many were not
  started (`apps/store/src/update-queue.ts`). The Autostart card lists Deputy, Clipboard, Halo, Inflow,
  HomeNet and TunnelWall (`AUTOSTART_APPS`), not Strongroom.
  A row at the top opens "What your apps share", a static map
  (`src/links-map.ts`, `LinksScreen.tsx`) of installed apps, the shares each switch turns on
  (provider, readers, which app holds the switch), actions (`PROPOSE_TASK`, `ADD_TODO`, `ADD_TODOS`: "Asks you
  first"; the `CHANGED` ping: "No screen, carries no data", sent by HomeNet, TunnelWall, Inflow and
  Deputy), the always-on health rows, and why a link may do nothing. The Store cannot see the
  switches. `links-map.test.ts` fails when `app-link-contract` or `autopilot-contract` declares a
  share or action the table lacks; shares listed by hand outside those two packages are not
  auto-checked.
  Rows with a button show "Download size 59 MB" (a missing size shows
  nothing). On mobile data (`isActiveNetworkMetered`; unknown counts as not metered) a tap asks
  "Download now or wait for Wi-Fi?" with the size, and "Update all" asks once with the total
  (`src/download-size.ts`); queued installs after that do not ask again. A failed download resumes:
  `Installer.fetch` keeps the `.part` file named by the release sha256 and asks `Range: bytes=N-`; a
  206 whose start matches appends, a 200 restarts, a 416 drops the part and retries once, a 206 at the
  wrong offset drops the part and fails; a part older than 7 days is not reused, and every `.part`
  that is not the current release's (or is stale) is deleted before each fetch
  (`DownloadResume`). The sha256, package and certificate check before install is unchanged. Resume
  needs the Worker answering Range (206, 416 `bytes */size`, `Accept-Ranges`; multi-range or malformed
  gets the full 200), which is in `tools/store-api` and must be deployed; against the old Worker every
  retry restarts. The update check notifies once per version (`UpdateNotices`, `setOnlyAlertOnce`): a
  version code already announced is not announced again, a higher one is. The Store asks for
  `ACCESS_NETWORK_STATE` (a normal permission).
  Versions: every app is 2.0.0: `app.json` `expo.version`, `package.json`, the
  Gradle default `versionName`, the iOS marketing version, the extensions' `manifest.json`. The release tool
  takes `versionName` from `app.json`; `versionCode` stays automatic.
  "Update all" plans only apps the Store can update itself: a row listed with another signing key, or an id this Store does not know, is left to its own row and does not stop the queue. At start the Store abandons its own PackageInstaller sessions a crash left uncommitted, keeping committed ones and those an install job is using (`SessionSweep`).
- **pdf-editor** — offline PDF editor, moved in from `~/Documents/pdf-editor`
  on 2026-10-26: `apps/pdf-editor-desktop` (Electron), `apps/pdf-editor-mobile`
  (Expo + WebView), both booting the shared engine in
  `packages/pdf-editor-engine` (`build.mjs` inlines it for mobile). The mobile
  app's home screen is a searchable **Library** (folders, tags, full-text search,
  Arabic and Urdu normalised) over one `library.db` (its migrations run with foreign keys off in one
  queued job, only when a step is pending, and `foreign_key_check` runs before commit; the 1.3.2 to
  1.4.0 cascade lost scan pages on phones that already took that update): logic in
  `packages/library-core`, app glue in `apps/pdf-editor-mobile/src/library`. Scan
  and Reader build on it; specs `docs/pdf-editor/`, progress `docs/handoffs/pdf-editor-scan.md`.
  The mobile app is named **Nexus** since N2 (package id and Store id unchanged): an opt-in
  AI layer over the same Library. AI runs through AI hub (`com.haroon.aihub`) only: Nexus has no
  keys, no provider and no key settings of its own, and nothing leaves the phone without AI hub.
  Through the hub, Gemini embeds text and reads images, Groq transcribes, and chat (graph, Ask,
  Minutes, CVs, receipts) goes to Groq or Gemini, whichever AI hub uses for chat; no OpenAI. Without AI hub installed, Nexus says "AI needs AI hub" with a button
  to the Store; if AI hub does not allow Nexus, "Allow Nexus in AI hub"; with no key there, "Add a
  key in AI hub"; a hub whose service fails or is offline pauses an item five times ("Waiting for AI hub to
  answer", with a Stream notice) without using up attempts, then counts attempts until it fails; a
  timeout is billed, so nothing sends it again by itself (the item is marked failed until the owner retries it), and a
  connection lost on the way (`dropped`) counts as an attempt. Keys Nexus saved before are deleted from the phone only
  after the first successful hub chat or embed (a marker file records it).
  Logic is in `packages/knowledge-core`, glue in `apps/pdf-editor-mobile/src/nexus`. Design
  `docs/superpowers/specs/2026-11-18-nexus-design.md`, progress `docs/handoffs/nexus.md`.
  Prompt fences: every prompt that carries untrusted text (Ask sources, Minutes, receipts and graph extraction) wraps it in markers with a fresh 128-bit random code per request (`knowledge-core` `fence.ts`), and the system text says only markers with that code count. On Android the code comes from SecureRandom through nexus-links `randomHex`, with no fallback: if it fails, nothing is sent and the owner sees "Nexus could not make a safe request on this phone". Graph extraction is fenced too. Segment and line numbers are read as ASCII only, so a forged `[n]` in Urdu, Arabic or full-width digits does not count. `fence.ts` also strips invisible format characters (tag characters, direction marks, zero-width spaces; ZWNJ and ZWJ kept) from fenced text. Source items (Ask my life) are checked for one-time codes in `sources.ts` after folding any Unicode space, dash or invisible mark, so a code in Urdu or Arabic digits or words, split by a space or dash, with one space between every digit, or glued to a code word (OTP482913) is dropped.
  Place reminders (`modules/place-reminders`): the notification reads "A place reminder / Tap to see it." and never the item title (`PlaceNotice`), because Android shows private notifications on a default lock screen; the tap opens the item.
  Long recordings: over 25 MB is planned by `planSource` into pieces under 90% of the upload
  limit with 2 s overlap, cut by the Android `audio-chunks` module without re-encoding (iOS has no
  cutter); Whisper on Groq returns segment times per piece, stitched onto the whole recording's
  clock; each piece result is saved on success to `library/<id>/transcribe/piece-<n>.json` so a
  retry resumes; pieces are deleted when the transcript is saved or the item is kept out of Nexus
  (keep-out also stops a transcription before its next piece). Minutes and ideas of a long text are also made in parts:
  finished parts are kept in `kn_parts`, so a retry sends only the rest, stretches that could not be read are named, and
  two parts in a row without an answer stop the run (`knowledge-core` `parts.ts`). Meeting mode (Android only):
  `MeetingService` in `modules/audio-chunks`, a microphone foreground service recording AAC in
  ADTS (44.1 kHz mono 64 kbps) to `documents/meeting/recording.aac`; a kill or crash keeps what
  was written; no wake lock, START_NOT_STICKY; a stopped meeting with sound is offered as "Save
  the meeting you were recording?" and nothing is saved without a tap; a call or other app taking
  the mic is detected as silenced on Android 10+; HyperOS may kill it unless Nexus's battery saver
  is "No restrictions". Voice notes set `shouldPlayInBackground` while recording; a voice note
  killed mid-recording is lost (use Meeting).
  Minutes: made by `composeMinutes` (`packages/knowledge-core/src/minutes.ts`) only when the owner
  taps "Make minutes"; chat goes through AI hub (`ai.complete`; Groq or Gemini, whichever AI hub
  uses for chat; the consent copy says so), so the timed transcript lines are sent to Groq or Gemini. The transcript is untrusted (each segment `[seq] text` inside
  fences, delimiters neutralised); the model cites segment ids, the code keeps only ids it was
  shown and maps them to start times, uncited items are never stored; replies are validated and
  retried 3 times; long transcripts map-reduce over 10,000-character windows; stored in
  `kn_minutes`, cascade-deleted, removed by keep-out. Minutes text is appended to the item's
  Library search body and embedded (Gemini embeddings through AI hub, only when it is ready and the item is not kept out) as one
  chunk per summary, decision and action; making minutes re-queues the item at `embed` with
  `kn_jobs.embed_only`.
  Due dates from spoken and written words are read by plain rules on the phone (`knowledge-core` `due-date.ts`, English
  only), never by the AI. A date is used only when there is no doubt; otherwise Nexus asks, with "Pick a date". In a
  shared or imported note, or one edited on a later day, "tomorrow" and a date without a year are only suggestions. A
  deadline in a note typed just now ("by Friday") sets its due date. A day with no time is its last minute (Inflow reads
  23:59 the same way).
  Share to Nexus (Android only): `ShareActivity` (exported, SEND and SEND_MULTIPLE for pdf,
  text/plain, image/*, audio/*) in the audio-chunks module manifest copies each shared file into
  `files/shared-inbox/<id>/0..9`, then opens `pdfeditor://share?inbox=<id>`; the "Add to Nexus?"
  screen stores nothing until the owner taps Add; cancel deletes the copies, a start-up sweep
  deletes inboxes older than a day; caps 10 files per share, 100 MB per file, 250 MB per share;
  type from the first bytes as well as MIME; AMR, 3GP, raw AAC, WMA, GIF and video refused; audio
  over 25 MB must be M4A; links and text become notes and are never fetched.
  `ShareRules.sourceAllowed` refuses any scheme but `content://`, an authority missing or
  containing `@` or `:`, any of Nexus's own provider authorities (from
  `getPackageInfo(GET_PROVIDERS)`) or one that resolves to Nexus, and a descriptor whose real path
  (`/proc/self/fd`) is in Nexus's own dirs; `PdfScanFileProvider` serves only
  `cache/pdfscan-share/` and must never be widened. `classifyShared` and
  `intakeShared(payload, deps)` are the intake an action can call. Nexus cannot capture call audio
  (Android blocks it); it can import a recording another app saved. Offline OCR
  (`packages/text-ocr`, Tesseract4Android 4.9.0 Apache-2.0; English, Arabic and Urdu models) serves the Scan text
  screen, the photo import in Make a CV and Copy. The phone also reads new scans with it by itself, for Library search
  only (`src/scan/phone-text.ts`): that text stays on the phone and is never put in the page text Nexus indexes; scans of
  cards and kept-out scans are not read. Ask gets a scan's text only from "Read for Ask", through AI hub.
  AI hub only: Nexus sends every AI call (Gemini embeddings at 512 dimensions, Gemini image
  reading, Groq Whisper transcription with timed segments, and chat for the graph, Ask, Minutes,
  receipts and CVs, which AI hub sends to Groq or to Gemini) through AI hub via `ai-hub-client`.
  There is no own-key fallback. Not installed, Nexus not allowed, no key in the hub or a hub too old
  each show their plain notice and send nothing; an image over 7 MB is refused; an embedding reply
  that is not 512 dims of `gemini-embedding-001` pauses and tells the owner to set Embeddings in AI
  hub. Items kept out of Nexus are never sent.
  Ask my life, action items, receipts and shares (P3). Everything here is opt-in and OFF by
  default; every new data flow fails closed. Ask my life: Settings has three switches, Inflow
  messages (SMS and email, never one-time codes), Clipboard pinned clips and Deputy run history.
  Each also needs the other app's own switch ("Let Nexus read my messages", "Let Nexus read my
  pinned clips", "Let Nexus read my run history"); until then Nexus shows 'Off in <app>'. When on,
  Nexus reads through that app's signature-guarded share (nexus-links module,
  `AppLinkTarget.trustedProvider` before every query, a 3 s timeout, bad rows dropped, any refused
  or failed read deletes nothing), only while Nexus is open or in the foreground (no background
  service, at most 50 new items per source per run), and keeps a copy in `library.db` as a
  source-tagged item (shown read-only, labelled 'From Inflow message, 3 Nov', no Delete, Keep out
  still works). The text goes to Gemini for embeddings and, when the owner asks, the matching
  parts go to Groq or Gemini, whichever AI hub uses for chat, all through AI hub. Source items are
  embed-only (never graph extraction). All source text is untrusted and fenced in the Ask prompt.
  Never fetched: health data, one-time codes, Strongroom content. Turning a Nexus switch off
  deletes the items, chunks, vectors, search rows, graph, minutes and the read mark at once (a
  failed delete is retried on the next run or tap); turning the other app's switch off removes
  Nexus's copies the next time Nexus opens. Embeddings already sent cannot be recalled.
  Action items: 'Add to Inflow' (ADD_TODO) and 'Do with Deputy' (PROPOSE_TASK) appear on each
  Minutes action item, on the owner's own notes and on each idea Nexus found to be a task in the owner's own items (not on items
  read from other apps). 'Add all to Inflow' (ADD_TODOS, at most 20) sends every task of a meeting in one screen. Per item or list,
  on a tap only, from an Activity via `startActivityForResult` with an explicit intent checked by
  `AppLinkTarget.trustedActivity`; never from a notification or a service. The other app shows
  its own screen first. ADD_TODO carries the item text (title at most 200, note at most 500,
  `dueAt` only from a sure date or one the owner picked, `source` 'Nexus'). PROPOSE_TASK carries a fixed task
  sentence from Nexus and the item text (at most 2000) as untrusted `context`; Deputy's
  confirmation gate stays in front.
  Receipts: 'Read as receipt' sends the scan's first page to Gemini and the text read from it to
  Groq or Gemini, through AI hub, only on the owner's tap on the receipt screen (not for kept-out scans).
  Inflow payments from the `debits` share ('Let Nexus match my receipts', off in Inflow) are read
  only on 'Match to Inflow', matched on the phone (same amount, date within 3 days, fuzzy shop
  name, the owner confirms) and are never stored, logged, indexed into Ask or sent to any AI.
  'Remind me' asks Inflow for a to-do 14 days before the warranty ends, only on that tap.
  Shares Nexus serves on `com.haroon.pdfeditor.applink` to signed sibling apps only
  (`AppLinkCaller`, signature permission AUTOPILOT for read and write, no grant URIs, a query
  never writes): `today` (titles of the owner's own items due today, from `files/today.json`
  written by the app; opt-in 'Show what is due today in my other apps', OFF by default; never
  items read from other apps; Inflow shows only a count) and `health` (AI source hub or none,
  and when Nexus was last open; always served). `files/today.json` fails closed: switching off or
  a failed write removes it first. The nexus-links module is Android-only (null on iOS, no
  Swift); `kotlinx-serialization-json` 1.8.1 (Apache-2.0, the version ai-hub-client already
  ships) is an implementation dependency; no telemetry, no new third-party package;
  `allowBackup` is false.
  On iOS the Android-only modules load optionally and nothing stops the app at start-up: `pdf-scan`,
  `place-reminders` and `text-ocr` reject every call with an "on Android only" message; `audio-chunks` and
  `nexus-links` are null.
  Desktop: `apps/pdf-editor-desktop` allows only the full screen permission, sets `sandbox`, `contextIsolation`
  and no Node integration explicitly, and `packages/pdf-editor-engine/desktop.html` carries the same offline
  Content-Security-Policy as `mobile.html`.
  Ask keeps what it sends under a 12,000-character source budget
  (`fitSources` in `packages/knowledge-core/src/budget.ts`); it trims graph facts first, then other
  apps' messages (weakest first), then CVs (down to 1,500 characters, last first), then the owner's
  own chunks (weakest first), then whole CVs; it only removes, never adds. The life-area probe
  vectors are cached in `kn_meta` per embedding model and size (`probes:<model@dims>`) and
  re-embedded when the key or wording changes. Minutes, transcripts and Ask answers can be shared
  as text or copied (Copy is hidden on iOS); the answer text leaves out the name nudge. "Open with
  Nexus": an `ACTION_VIEW` filter for `content://` `application/pdf` goes through `ShareRules`
  (`acceptsAction`, `sourceAllowed`) to the same "Add to Nexus?" screen, and nothing is added before
  the tap; a VIEW intent's text or subject is never read, only its data. The meeting notification
  has a Stop button (`MeetingCommand`) that stops the recording and offers Save. A PDF whose text
  read fails is tried at most 3 times across launches (`pdftext:<id>` in `kn_meta`, one try per launch).
  "Read for Ask" on a scan screen reads the pages' text, only on the
  owner's tap and after a once-per-scan consent ("The page pictures go to Gemini, through AI hub,
  to read their text."): each unread page goes through `ai.readImage` (images over the hub's 7 MB
  limit refused), the text is saved per page in `scan_pages.ocr_text` and the pages joined into
  the Library body, then the item is queued like a PDF (`src/nexus/scan-text.ts`). A scan with a
  card or sheet page is refused whole and a kept-out scan shows no button, so neither is sent.
  Language per recording (Auto by default, English, Urdu, Arabic; `library/<id>/language.txt`) is
  sent to Whisper through AI hub only when set; "Transcribe again" keeps the old transcript until
  a new one is saved, and a failed or empty result ("The new transcript came back empty. Nexus
  kept the one you had.") keeps it; saved pieces are reused only for the same language. In the
  shared PDF engine, a text box added with Arabic-script characters is saved as a shaped image
  (`packages/pdf-editor-engine/arabic-text.js`; rendered in the page's browser, not selectable
  text, Latin in the same box included; Latin-only boxes stay real text), and a failed save shows
  a plain message instead of the raw pdf-lib error. Save keeps links, bookmarks and form fields
  through reorder, delete and merge (`pages.js`); a merged form field whose name clashes gets a
  number; pages are drawn only near the view while scrolling; an odd `/Rotate` is handled; an
  encrypted PDF is still refused.
  Ask finds exact words as well as meaning: Library full-text hits (top 8
  items, up to 2 word-holding chunks each) are merged with vector hits by rank fusion (k=60) over one
  eligibility query (kept-out items excluded, switched-off sources respected, items with chunks
  only), the 12,000-character budget and the fence unchanged. Filters read from the question
  (`ask-filters.ts`, English and Roman Urdu: from my messages, notes, clips or runs; last week, last
  month, a year) are applied before ranking, and the graph walk obeys the same filters; the answer is
  written in the question's language and script. Vectors are read 512 at a time with the same picks as
  before. Scan screen "Remind me before it expires": `app/scan/expiry.tsx` offers dates found in
  the scan's own text (read on the phone, never AI) or a typed DD/MM/YYYY; "Save and remind me"
  opens Inflow's `ADD_TODO` with `startLink` (`trustedActivity`, `startActivityForResult`): "Renew
  <title>", due 14 days before at local midday, note "From Nexus"; Inflow adds it only on its Add
  tap and shows the title in its to-dos and daily summary. The date is the library step `item_expiry`
  (YYYY-MM-DD, deleted with the item), allowed for kept-out scans (no AI, title and date to Inflow on a
  tap). Settings > "Export my notes" writes one `Nexus notes YYYY-MM-DD.md` through the system folder
  picker after a plain-text warning: notes, minutes and timed transcripts, document text only when
  "Include text read from documents" is ticked (off, not remembered); items from other apps and
  kept-out items are left out (`src/nexus/export-notes.ts`). No new permission or dependency.
  Add medicine to Inflow: a Minutes action item that reads as a medicine instruction gets this
  button. On a tap only, it opens Inflow's ADD_MEDICINE screen with `startActivityForResult`;
  Inflow adds nothing until the owner taps Add.
  Link in Inflow: after a confirmed 'Match to Inflow', the receipt screen (only) offers
  it. Keep out is checked again first; then Inflow's `LINK_RECEIPT` screen opens with
  `startActivityForResult` and saves only on its Link tap.
  Black out (the PDF engine, `redact.js`): real redaction, not a white box. On Save it removes
  the glyphs under the box from the page, drops `/ActualText`, `/Alt` and `/E`, annotations that
  overlap a box (with popups and replies), Info, XMP, thumbnails and unreachable objects, and
  reads the saved file back. It refuses the save when a picture, text in a form XObject, a Type3
  font or a tiling-pattern fill is under a box, or when any glyph is still under a box. It also
  refuses text in a soft mask's drawing or drawn with a pattern, and a font set by an ExtGState.
  Black out also refuses a page, as unreadable, for malformed text operands, Tz other than 100,
  spacing on scaled text, a negative font size, q, Q, cm or a second BT inside BT, an inline image
  and Type3 text. These refusals apply to Black out only.
  Dropped notes and form fields are emptied, and a dropped field leaves its parent's list. Encrypted
  PDFs open but Save and Edit text refuse them. Lines in a right-to-left script are not offered for
  in-place editing.
  Launcher shortcuts: Voice note, Meeting and New note open through `ShortcutActivity` in the
  audio-chunks module, a trampoline in its own task that forwards one of its fixed links (the widget's Scan and Ask too) to
  `MainActivity` without `CLEAR_TASK`, so a recording in progress survives. Each opens a screen and
  records nothing until the owner taps.
  Deleting an item or a place reminder turns its place alert off first and never needs the location permission
  (`src/places/alerts.ts`). Ask tries once more by itself after a lost connection.
- **design-editor** (`apps/design-editor`) — offline Canva-style editor for the
  Mac (Electron), moved in from `~/Documents/design-editor` on 2026-10-26.
  Its Android sibling `apps/design-editor-mobile` (`com.haroon.designeditor`, Store
  release id `design-editor`) runs the same canvas in a WebView plus the media tools
  as a Kotlin foreground queue (`modules/design-media`). Pure logic in
  `packages/media-core`. Specs: `docs/design-editor/`; progress:
  `docs/handoffs/design-editor-media.md`. Mac windows set `sandbox`, `contextIsolation` and no Node integration explicitly
  (`apps/design-editor/windows.js`), and a permission handler allows only full screen and clipboard write. The Mac
  AI request (`aiSanitise`, `ai-keys.js`) passes only `messages`, `tools`, `tool_choice` and `reasoning_effort`, and
  caps `max_completion_tokens` at 8000. Mac "Add music" is not built (Later ideas, `docs/design-editor/PRD.md`).
  Brand kit can pull dominant colours from an image the
  person picks (shrunk to 128 px on a canvas, median-cut in
  `packages/design-editor-engine/image-maths.js`); this runs entirely on the device and nothing
  is sent anywhere. On the phone, Design Editor is a share-sheet target for pictures and videos:
  what other apps send (JPEG, PNG, video; at most 20 items of 2 GB each) is copied into the app's
  own folder and checked by its real bytes, nothing is sent anywhere, and nothing is queued or
  changed until the person opens a tool on the "Add to Design Editor" screen. Design with AI (the
  layout chat) runs through AI hub only (`com.haroon.aihub`): the phone app has no AI key, no key
  screen and no provider of its own, and the hub holds the Groq or Gemini keys. What leaves the
  phone is the typed description and the page size (each side 1 to 8000 px), sent by the hub to Groq or Gemini,
  whichever AI hub uses for chat; the app never sees a key. When the hub is not installed, the
  app says "AI needs AI hub" with a button that opens the Store ("AI hub needs an update" with
  "Update AI hub" when it is too old); when the owner has not allowed Design Editor there,
  "Allow Design Editor in AI hub" opens the hub; when the hub has no key, "Add a key in AI hub".
  Busy, timeout and other failures are plain messages. Keys an older build saved are deleted only
  after the hub has returned a real reply to a Design with AI request on that phone (a marker file
  remembers it, so the deletion finishes on a later start); never on the hub merely answering, and
  never on a hub error. The Mac app `apps/design-editor` keeps its own keys. Nothing else in the app uses AI. App links: it serves only the `health` row at
  `com.haroon.designeditor.applink` (exported, AUTOPILOT permission for read and write,
  `AppLinkCaller.allowed` first, read-only, declared in
  `apps/design-editor-mobile/modules/design-media/android/src/main/AndroidManifest.xml`;
  `ai_source` from `files/ai-source.txt`, `last_seen_at` from a heartbeat written at app start,
  app to front and queue job end, never by a query). It hands things to other apps only on the
  owner's tap in a screen: "Send it with Deputy" starts `com.haroon.deputy.action.PROPOSE_TASK`
  with `startActivityForResult` (`task` is Design Editor's fixed sentence around the owner's own
  typed recipient and caption, at most 300 characters; `apps` is the one app the owner picked;
  `context` and `ref` are never sent), and Deputy's draft screen and confirmation gate decide;
  "Send to Nexus" shares 1 to 10 gallery photos (`ACTION_SEND_MULTIPLE`, read grants,
  `setPackage("com.haroon.pdfeditor")`, gallery image addresses only) to Nexus's share screen,
  which asks before it adds them. "Make a reel from my photos" searches, picks and renders on the
  phone; no photo leaves the phone through Design Editor itself. Since Wave 24 (spec
  `docs/design-editor/reel-redesign.md`) the picker scores each photo on the phone: MediaStore fields, EXIF Make and
  Model only (never location), a 256 px thumbnail's pixel signals, CLIP prompt kinds and relevance from the photo-search
  models when present, Clean up's blur verdict and FaceDetector on a 512 px copy, cached in `files/reel-signals-3.txt`
  (logic in `packages/media-core` `reel-score`, `reel-moments`, `reel-pick`, `reel-plan`, `reel-flow`). It leaves out
  receipts, documents, screenshots, memes, small, blurry, dark and repeat photos and Design Editor's own output, prefers
  people, busy days and trips, and shows each left-out photo with Use it anyway and a link to the matching Clean up
  group. The owner can Swap, Move, Remove, Pick others and say never pick a kind, a folder or photos like one (kept only
  in `files/reel-prefs.json`). Presets Calm, Upbeat (60 fps) and Cinematic; 15, 30 or 60 s or all photos; 9:16, 4:5,
  1:1 or 16:9 (1080 px on the short side); a live preview (`CompositionView`) before Make, and progress and Stop on the same screen.
  The reel is an optional `reel` block on the `compose` plan, built on Media3 only (no FFmpeg): face-aware pan and
  zoom, cross fades, slides and zooms, a title card (the hero photo blurred and darkened into a picture in the app's
  cache, `cacheDir/reel-title`, at most 4 kept; bundled Atkinson Hyperlegible Next; Cinematic uses the phone's serif, and no serif font file is added: owner decision 2026-12-03), an
  outro, a colour look and music fades; a reel whose overlays fail is made again with plain cuts (never a white or black
  frame), the person is told, and the title's words are baked
  into the title card (on a plain dark card when the hero photo cannot be read), so the retry lays nothing over the
  photos. The preview never bakes the card on the UI thread: it uses a cached card or bakes one in the background and
  shows the darkened hero meanwhile; the words key the card only when they are baked in. Suggested reels count every photo per day
  (`photoDayCounts`, counts only). Since Wave 25 the chosen song's beats are found on the phone (`reelBeats`: Media3
  decodes at most 180 s to 11,025 Hz mono, an FFT onset curve, tempo and a beat tracker in `core/Beats.kt`, no library),
  cached by a hash of the song's address, size and date in `files/reel-beats.txt` (40 songs, times and tempo only);
  with a steady beat, shots change on beats and the reel ends on a bar, Upbeat adds a whip pan on the beat, and the owner
  picks where the music starts (the loudest part or the start); a song with no steady beat keeps an even pace and the
  screen says so, as it does when a steady beat does not fit the photos and the length. Nothing about the song leaves
  the phone. "Make another version" makes the same photos in the next
  style; when the preview cannot play, the screen lists the reel shot by shot; Swap's suggestions put photos much like
  one the owner removed in this session last; each photo tile tells a screen reader why it was picked. Six CC0 songs
  ship in the app, two for each style, taken in turn (owner decision 2026-12-27); the owner's Freesound picks, a song
  from the phone and no music all stay. A song shorter than the reel starts again. To add one (CC0 1.0, approved by the
  owner): the file in `apps/design-editor-mobile/assets/songs`, its row with SHA-256 in `LICENSES.md` there, and its entry
  in `src/reel/bundled-songs.ts` (a new file type also goes in `metro.config.js` `assetExts`);
  `bundled-songs.test.ts` checks them. A song preview downloads, and Free
  songs' Play button streams it, only from `freesound.org` or a host under it (checked in TS and Kotlin), only on the
  owner's tap; Play stops when the panel closes or the app goes to the background. The key screen's Paste button reads
  the clipboard only on that tap and keeps it only when it looks like a key; "Open Freesound's key page" opens the
  browser. The Media tab's "Last made" row shows the newest finished job's file (Play or Open, and Share). A shared audio-only MP4 (M4A, M4B, M4P, F4A, F4B) is refused, not taken for a video. Free songs (the reel screen and
  the Video screen's Sound section) use Freesound over the network when the owner opens the
  panel: the search words and the owner's own Freesound key, kept in the app's private folder,
  go to freesound.org, and a chosen preview is downloaded (or streamed on Play).
  Captions from a video's sound are designed, not built (owner, 2026-12-27: the sound may go to Groq through AI hub,
  off by default; `docs/superpowers/specs/2026-12-27-design-editor-captions-design.md`).
  The phone's photo search and the reel words work offline in Urdu, Arabic
  and Roman Urdu (`packages/media-core/src/query-words.ts`, no AI, nothing sent); unknown Latin
  words pass through, unknown Urdu or Arabic words are dropped with "Try another word, or
  English." when nothing is left. Eid ul Fitr, Eid ul Adha, Ramadan and weekday (jumma) words
  become date windows from a constant table for 2018 to 2032 (`islamic-dates.ts`, plus or minus a
  day). Reels skip blurry, dark and look-alike shots with Clean up's thresholds
  (`core/ReelQuality.kt`, on the phone) and note what was skipped, and back off when fewer than 8
  photos (or fewer than the candidates) would remain.
  Urdu and Arabic text on the canvas: Noto Naskh Arabic regular and bold
  (OFL, from the notofonts project, vendored; the phone editor page grew by about 0.42 MB) are bundled; when
  the first letter of a text box is Arabic script the box switches to that font, right-to-left, left
  alignment becomes right and letter spacing 0 (its control is hidden); the PDF export puts
  Arabic-script text in the image layer; saved designs keep font and direction; cursor placement
  inside a word is approximate. After any save a Share bar sends only the last saved file through the
  existing share code. A design `.json` shared from another app (SEND or VIEW, `content://` only, the
  image-intake checks plus 30 MB and a real-design check) shows "Open this design?"; Open goes through the
  editor's own Open (which asks about unsaved changes), "Don't open" deletes the copy. The phone's "All
  pages" image export saves each page as its own file.
- **deputy** (`apps/deputy`) — personal Android agent that carries out tasks by
  operating other apps through an AccessibilityService. Android only, private
  Store only (`com.haroon.deputy`). Kotlin owns the agent loop and the
  confirmation gate; RN only renders. Specs: `docs/deputy/` (PRD, SPEC);
  phases and spike results: `docs/handoffs/deputy.md`. Autopilot (stage 1): starts a
  reply run only from Inflow's Run tap, through `RunSuggestionActivity`, with the other
  person's text kept in the untrusted block; design `docs/superpowers/specs/2026-11-18-autopilot-design.md`.
  App links (`packages/app-link-contract`): `com.haroon.deputy.action.PROPOSE_TASK`
  (`ProposeTaskActivity`, signature permission AUTOPILOT, `AppLinkActivityCaller` first) only
  opens a draft; its `context` stays in the untrusted block and nothing starts without the
  owner's Start tap and the unchanged gate. Provider `com.haroon.deputy.applink` serves `health`
  to signed sibling apps always, `waiting` (names the owner gave only) only while "Share what is
  waiting with my other Haroon apps" is on, and `runs` (tasks the owner typed, state, time; never
  screen contents, steps or shared text) only to Nexus while "Let Nexus read my run history" is
  on; both switches are off by default. Text shared from other apps (share sheet, `text/plain`)
  becomes only a draft: the shared text is untrusted, kept apart from the owner's instruction
  (which starts empty), capped at 4,000 characters and sent to the model only in the untrusted
  block when the owner taps Start; a draft starts only from that tap, through the same
  `AgentRuntime.start` and the unchanged confirmation gate, and never runs, repeats or triggers
  anything by itself. Repeating tasks: the Repeating tab saves a task with a time and days, and
  WorkManager (`androidx.work`, Apache-2.0) starts it through the same entry point as the Run
  button (`AgentRuntime.start`, trigger `scheduled` in the run log). It starts only on an unlocked
  phone with the service on, a key saved and no task running. Otherwise that time is skipped with
  a "Run now" notification, and nothing queues or catches up. A scheduled run uses the same data
  as a typed task (the owner's task text, the screens it reads and route memory from past runs)
  and, like any run, sends it only to the configured model; nothing goes in the untrusted block.
  The gate reads each label twice, with joiners dropped and with each joiner as a space, and asks if either reading holds a verb. Shared and imported text loses every invisible format (Cf) character, tag characters included, before it reaches the model; line breaks, tabs, Urdu and emoji stay. The confirmation gate is unchanged: every send, pay, delete or post waits for the owner's tap,
  and five minutes without one counts as no
  (`AgentLoopTest.aScheduledRunMeetsTheSameGateAsAManualRunAndNeverActsWithoutTheOwner`).
  The app that was open before a task is never shown to the model, for the whole run (`core/StartScreen.kt`): only apps
  Deputy opened, unless the owner's own words ask about "this screen" or the owner allows `read_screen`.
  Read-only changes nothing (money apps by default, and every app set to read-only by hand): taps that
  would change, confirm or sign in are refused, as are switches, sliders, wheels and buttons with no letters. It may open
  history pages only by their exact names (`VerbMatcher.isPage`), and a web link it would open asks first. A read-only
  calendar app refuses `add_event`. `add_event` adds one calendar event after one approval that shows all of it and the
  account; it is approved in Deputy or on its card, never from the notification, and other events' titles never reach the
  model. A finished run shows an answer card: `FLAG_SECURE`, never on the lock screen, gone after a minute in view.
  Details and limits: `docs/deputy/SPEC.md`.
  Stored settings: only a part that no longer validates resets to its default and the rest is kept; a cost
  limit that falls back never rises above what the owner stored.
  Schedules live in `deputy-settings`, and their history (last 30, up to 30 days) in
  `filesDir/deputy/schedules/`. Repeating payments (owner decision 2026-12-03):
  `ScheduledRun.PAYMENTS_ALLOWED` is `false`, so a repeating task whose text reads like a payment
  (`ScheduledRun.readsLikePayment`: its money words plus `PaymentGate.readsLikePayment`) never
  starts on its schedule. It is still saved (and imported, switched off), the Repeating tab says
  so in one sentence on save, and each of its times is skipped with the "Run now" notification;
  it runs only when the owner taps Run now (unlock required), through the unchanged confirmation
  gate (`ScheduledPaymentTest`).
  Lock screen (`LockScreenNotice`): the run notification says only "Deputy is working on a task"; the gate (OK request), finished and skipped notices are `VISIBILITY_SECRET`, so approving needs an unlocked phone. Prompt wrappers: the `<screen>`, `<notification>` and `<memory>` tags carry a per-run SecureRandom code (`TagFence`, 128 bits; no prompt is built without one); invisible format characters (tag characters, direction marks, zero-width spaces) are stripped from screen text, shared text and the other person's text, with ZWNJ and ZWJ kept.
  AI hub first, own key second (hub apiVersion 3, through `ai-hub-client`): each step goes to AI hub
  pinned to Gemini with `toolChoice` required; the screenshot rides as the `vision` picture file (not
  inline), and the reply's `raw` assistant message is kept unchanged in the history (never rebuilt).
  What leaves the phone through the hub is what already left for the model: the owner's task, the
  screen text and one screenshot per step, plus text from other people in the untrusted block; AI hub
  sends it to Gemini and keeps counts only. The opt-in is the hub's own: until the owner allows Deputy
  in AI hub's Apps list, Deputy's calls are refused and it uses its own key (not-allowed pauses the hub
  for 10 minutes). The own key is still needed to run (setup unchanged). The own key takes over only
  before the hub has answered once in a run (hub missing, not allowed, too old, no key, too large);
  after that a hub error ends the run, since Gemini's signatures must never reach Groq. Busy hub replies wait like the own
  provider (RATE_DELAYS); failing ones are retried at 1/2/4 s (the hub reports a refused request the same way, so those retry too); a lost connection (`dropped`) or a timeout ends the run. A run whose history outgrows the hub's 512 KB request cap after the hub has answered ends with "too long for AI hub" (the own key cannot take over). The gate and the untrusted block are
  untouched (`HubRoutingTest`, `AgentLoopTest.aHubReplyMeetsTheSameGateAndADeniedSendNeverRuns`). A hub
  step is priced by the reply's model (Gemini 3.5 Flash-Lite, GPT-OSS known; any other at a high ceiling,
  Gemini 3 Pro's published prices, since the hub's model id is free text) so the cost limits still trip. `ai_source` reports what carried the last step (hub or own),
  `own` before any, `none` without a key. The key test stays on the own key. No prompt or screenshot
  is logged; the screenshot file is deleted after its call.
  Stopped service: `getServiceState.connected` is true only while the accessibility service is
  bound, so `canRun` needs it; an enabled but stopped service shows "Deputy was stopped" with a
  link to the setup row "Restart the Deputy accessibility service" (Run may stay off briefly after
  boot until the bind). While "Share what is waiting with my other Haroon apps" is on, Deputy sends
  Halo the data-free `com.haroon.autopilot.CHANGED` broadcast (explicit, no extras, permission
  AUTOPILOT, `AppLinkTarget.trustedReceiver` first, at most once a minute, switch checked again
  before sending) when a confirmation gate opens or closes. Only for a `PROPOSE_TASK` draft whose
  verified calling package is `com.haroon.inflow` and that carries a suggestion `ref`, Deputy writes
  `started` back to Inflow's `suggestions/<ref>` after `trustedProvider`, on the owner's Start tap,
  off the JS thread; any other caller's `ref` is ignored.
  A language chip (English, Urdu, Arabic; `speechLanguage` in
  `deputy-settings`, English default) sits under the mic; the recognizer is asked for that
  language, and when the phone can't listen in it the message says so ("This phone can't listen in
  Urdu yet. Try English or type the task."). The text only fills the task box; nothing runs.
  Back up your tasks (Settings; owner-started, system file picker): export holds saved and
  repeating tasks only (no key, no run data). The import preview lists every task; it adds only on
  a tap, skips duplicates, and repeating tasks arrive off. The gate also reads Urdu, Arabic and
  Roman Urdu send, pay, delete, post, buy, confirm and transfer words (`VerbMatcher`), and English
  ones written next to a non-ASCII letter.
  "This Wi-Fi isn't trusted" shows on the in-app gate card only, for steps that
  look like payments, while TunnelWall's `shield` says Shields is on and the Wi-Fi is not trusted
  (read through `trustedProvider`, 2 s deadline, fails closed). It is never in the prompt or the run
  log, the gate is unchanged, and it is not on the notification or the StopChip.
  A "New Deputy task" Quick Settings tile and "Pin to home screen" for a saved
  task. Both open a draft only (`QuickDraftActivity`, not exported; a pinned shortcut carries only the
  saved task's id). Nothing starts without the owner's Start tap, and the gate is unchanged.
  Missing usage is estimated (about 4 characters a token, rounded up) so leaving it out cannot skip the cost limits. Three rounds of the same two screens with a step on each (A, B, A, B, A, B) end the run as failed ("Deputy was going back and forth and stopped."). The run log holds no contact names or numbers (only how many matched) and cuts a tapped element's label at 60 characters. Child nodes from apps the policy blocks are skipped when the observation is built.
- **strongroom** (`apps/strongroom`) — personal password manager, all own code
  (Kotlin owns the vault; RN only renders). Android only, private Store only
  (`com.haroon.strongroom`). Design: `docs/strongroom/DESIGN.md`; phases:
  `docs/strongroom/PHASE-1-PLAN.md` and `docs/handoffs/strongroom.md`. The phone follows the browser's URL host rules
  (UTS-46 over vendored tr46 data; shared `host-vectors.json`). A name made only of format (Cf) characters is blank. Vault
  JSON is read strictly on both sides. Card months are 1 to 12. otpauth names are shown without Cc and Cf characters. Authenticator links: digits and period are ASCII numbers only on the phone and in the extension (shared `otp-vectors.json`). Scan from a picture decodes into a mutable software bitmap. Password check
  (Settings): Kotlin reads the unlocked vault's logins and flags weak passwords (plain rules),
  reused ones (in-memory hashes, never stored or logged) and ones on the bundled SecLists 10k
  list (MIT); only entry ids, flag kinds and counts reach JS, and nothing leaves the vault
  boundary or the phone. The vault screen runs the same check once per unlock and keeps only the four counts
  (`countsOf` in `src/vault-hints.ts`) in memory for that unlocked session, for a dismissible "Passwords to change"
  notice with Review; a lock, and any saved login, delete, import, restore or sync, forgets them, so the next vault
  screen checks again. The counts and the dismissal are kept in memory only. Passes take an optional expiry date (`expiresOn`, `YYYY-MM-DD`, one
  extra key in the sealed record, absent when unset, so the vault format version, existing
  records and `vault-vectors.json` are unchanged and older builds read the pass and ignore the key;
  an older build that edits such a pass saves it without the date). A Wi-Fi network is a pass too:
  a QR pass whose code is the standard `WIFI:` string, the network name is the entry's name, and
  it appears in the Add screen as "Wi-Fi" and edits as one only when the form itself wrote the
  code (anything else edits as a plain pass, code untouched); its password never leaves the
  vault, crosses to another app or goes over NFC (Hold to reader is hidden and refused for a
  `WIFI:` code). Expiry share (opt-in, off by default): while on, each unlock and change
  writes a small expiry index (card or pass kind, label and date only, sealed with the
  device Keystore key, readable while the vault is locked but not while the phone is) that a
  read-only app link (`content://com.haroon.strongroom.applink/expiry`, signature permission plus
  `AppLinkCaller`) serves to same-key sibling apps; labels are "Card" or "Pass" unless the owner
  picks Show names; never card numbers, codes, holders, notes, logins, Wi-Fi passwords or pass
  codes; a pass without a date gives no row; turning it off deletes
  the index under the same lock the writer takes, so a sync in flight cannot bring it back. The
  provider also answers `content://com.haroon.strongroom.applink/health` (app id, null
  accessibility and listener, `ai_source` none, a heartbeat written when the app opens or
  autofill starts) to same-signed callers whatever the expiry switch says; it holds no personal
  data, only that Strongroom is installed and roughly when it last ran or filled (so a same-key
  sibling can tell when the owner last used it; Settings says this under Your other apps).
  `SmsReceiver` is exported so the system can deliver SMS, so it requires `android.permission.BROADCAST_SMS` and checks the intent action first, so no other app can send it a fake SMS and have its code offered for fill.
  Generate password: the Add and Edit login screens have a "Generate password" button with a fixed
  picker (20 characters with symbols, 32 with symbols, 20 without); it asks Kotlin
  (`PasswordGenerator`, length 8 to 64) only while the vault is unlocked, shows the result in the
  field, and nothing is logged. SMS code fill and OTP field detection also read Urdu and Arabic
  code words (رمز, كود, کوڈ, تصدیق, التحقق) and Arabic-Indic and Persian digits (`SmsCodes.foldDigits`);
  a PIN-reset or device-registered text still counts as a code. The Chrome extension reads the same code words (`otp-words.ts`, kept in step by a test).
  Settings > "Can I get back in?" (`RecoveryCheckScreen`): last sync (or "only on this
  phone"), email recovery, a key-unseen warning; "Check the server copy" pulls the whole server copy with
  the read token and opens it with this phone's key and shows counts only ("Server copy opens: 212
  logins, 14 cards; this phone: 214, 14"), uploading, staging and merging nothing and leaving sync state
  alone on failure; "Prove my recovery key" checks the typed key (cleared after) against the key in use
  through `VaultFormat.unlockWithRecovery`, with the vault unlocked. "Save a backup file" (unlocked
  vault, master password asked again first, like Export all) writes the stored header, the
  already-sealed records, the format version and an HMAC-SHA-256 (over the file's own version, so a later
  format never breaks an older file) under a key derived from the vault key
  to the place the owner picks (`ACTION_CREATE_DOCUMENT`); nothing is plaintext. Setup > "Restore from a
  backup file" asks for the file, the master password (and the account key if flagged), checks the
  password and the MAC before writing, keeps records this version can't open unchanged and says how
  many, refuses a phone that already has a vault, replaces the store in one transaction
  (`RecordStore.replaceAll`, so nothing ever merges), and starts with sync off (tokens deleted; a later
  sign-in takes the same vault, another is refused as `DIFFERENT_VAULT`). The Chrome extension has
  Settings > Password check (`packages/strongroom-core/src/password-health.ts`, a rule-for-rule port
  of `PasswordHealth.kt` tested against the phone's cases, the 10k common-passwords list in `dist`,
  the public suffix list); it lists flagged logins by site and username in memory.
  Password check opens on five fixes a day (`core/Fixes.kt`; DESIGN 16). A new password is made and saved in one step
  and never crosses to JS. The old one becomes a login of its own with no site or app, so autofill never offers it by
  itself; it can be filled once by hand, never tied or updated, on the phone and in Chrome. Its id is an HMAC under the
  vault key and nothing else marks it, so the server cannot tell. The phone also keeps the new password in a record it
  never syncs (dropped 30 days after the owner says the site took it, if the login still holds it), and says when another device put the old one back.
  While a login waits, a new-password box on its site is offered only that saved password. When Android drops the
  fingerprint key, both unlock screens say so.
  Scan from a picture (owner's decision 2026-12-02): next to Scan a QR on Add and Edit and in the
  Authenticator import, the owner picks a screenshot of a 2FA QR in the system photo picker (no
  permission). It is decoded in memory with the zxing already shipped, never stored, cached or logged,
  and the screen stays `FLAG_SECURE`. After a save a notice says to delete the screenshot from the
  gallery. It counts as a scan, not typing, so "no typing or pasting of secrets" still holds
  (`docs/strongroom/DESIGN.md` 15.4).
  Auto-lock counts from the owner's last use: the entry screen's once-a-second code read and the list and status re-reads after a sync (`peekRows`, `peekStatus`) do not extend it. A Google CSV that is not UTF-8 (Excel's plain CSV is Windows-1252) is refused. An autofill password suggestion is cut to the shortest `maxlength` among its boxes and is not offered when a box holds fewer than 8 characters. The repeat-password box is among the fields the web-domain check covers.
- **halo** (`apps/halo`) — edge visualizer: audio-reactive lights around the screen edge and
  an always-on display. It also carries Notch, the pill around the camera (`modules/notch-island`,
  fed by halo-engine's one notification listener; the separate `notch` app is gone). Android only,
  private Store only (`com.haroon.halo`); Kotlin modules `halo-engine` and `notch-island`, RN renders
  settings. Spec: `docs/superpowers/specs/2026-11-17-edge-visualizer-design.md`;
  plan: `docs/superpowers/plans/2026-11-17-halo.md`; handoff: `docs/handoffs/edge-visualizer.md`.
  The pill's progress ring, only while its switch is on, reads from other apps' notifications only
  the package name, key, isOngoing, whether visibility is secret, the post time and
  EXTRA_PROGRESS / EXTRA_PROGRESS_MAX / EXTRA_PROGRESS_INDETERMINATE, kept in memory only, never
  text; it shows a fraction only (lock screen included) and secret notifications never ring.
  Notch takes the stricter of the app's own notification visibility and the owner's per-channel lock-screen setting (`LockVisibility.effective`; an unread setting counts as private at most), for the peek and the progress ring. While the phone is locked, a message peek and a progress card show only the public form or fold and clear their rows (checked on every bind and every 500 ms, also after a Lockdown lock). Halo reads from the owner's other apps only while a matching switch under Home > Your other apps
  is on; all six are off by default and nothing leaves the phone. Red pulse: TunnelWall `shield` +
  `health` and HomeNet `new_devices`. Waiting pulse, always-on Waiting row and bubble: Inflow
  `suggestions` and Deputy `waiting`. Briefing: Inflow `briefing` (column `personal`, not
  `private`); Halo drops Inflow briefing lines of kind `home` and shows only its own count of people at
  home, so names never show; HomeNet `who_is_home` only as a count, only with 'Show private briefing lines' (off
  by default), and shown only in Halo's in-app preview. Before each read Halo checks the
  provider's package and signer against a fixed owner table; any refusal, missing provider or
  timeout counts as no data. The always-on screen is the lock screen and fails closed: while
  locked it shows only Halo's own phrases built from counts ('N things are waiting', 'Briefing
  ready') and never any text from another app; source lines show only unlocked (Halo's in-app
  preview and the open Notch card), private lines (medicine, steps) and the people-at-home count only with 'Show private
  briefing lines', and names of people at home never. Halo declares
  `com.haroon.permission.AUTOPILOT` (signature) and holds it, exports `ChangedReceiver` for
  `com.haroon.autopilot.CHANGED` behind that permission (no extras read; it only schedules a
  re-read: 5 s settle, at most once a minute), and exports `HaloLinkProvider` on
  `com.haroon.halo.applink` serving only `health` (accessibility, listener, ai_source none,
  last_seen_at heartbeat) behind the same permission and `AppLinkCaller`. The Notch screen reads
  `enabled_accessibility_services` as well as whether the service is running: switched on but not
  running shows "On, but stopped" and "Notch isn't running" with the Autostart steps (HyperOS
  may stop it), switched off shows "Notch is off".
  Coming back (`core/Comeback.kt`): after Android closes Halo it starts again by itself (at most 5 times an hour, checked
  about every 15 minutes), or says once "Halo has stopped" with "Turn on". It never starts by itself after Stop, or after
  the person closed it ("Active apps", Force stop), until they switch something on or open it. HyperOS's own clean-ups
  (`LockScreenClean`, `OneKeyClean`) do not count as the person.
  Settings file (owner-started, system file picker; `core/SettingsFile.kt`): saves and loads
  settings and themes, shows what will change first, and never imports a link switch on. The
  audio tap rests while the screen is off or the always-on screen shows. The Notch card shows
  waiting and briefing lines only while the phone is unlocked (never private lines); it checks
  the lock every 500 ms, so Lockdown from the power menu folds an open card within half a second.
  Quick Settings tiles: "Edge lights" and "Always-on screen" each flip one of
  Halo's own switches through the same settings write as the app; a tile says on only while its switch is on
  and Halo runs, and a tap starts a stopped Halo. Exported only behind `BIND_QUICK_SETTINGS_TILE`; nothing leaves the phone.
  `BootReceiver` checks the action before it logs anything. One wiring test (`packages/app-link-contract/src/__tests__/wiring.test.ts`) covers every exported receiver in every app: it listens only to protected system broadcasts or holds a permission, takes SMS only behind `BROADCAST_SMS`, and its `onReceive` checks the action first.
  Charging means plugged in (`PowerState.charging`: a positive `EXTRA_PLUGGED`; a battery status alone does not count). A battery level Android cannot read shows no percentage, not 0%. A link pulse held back by a dark screen or quiet hours is checked again a whole period later, not at once.
  Links status (Wave 26): under each Links group the in-app screen shows one line per source its switches read, from
  Halo's own last read only (`core/LinkStatus.kt`, in memory): not installed (trustedProvider said no), did not answer
  (refused, timed out or no cursor), or answered with Halo's own count and the read time ("3 waiting from Inflow, read
  10:42"). It carries ids, counts, the TunnelWall alert flag and a time, never a title or line from another app, and it
  is never on the lock screen. When nothing arrives it names the other app's switch in that app's own words and offers
  "Open <app>": `openSibling` maps only Inflow, Deputy, TunnelWall and HomeNet to their packages, checks
  `AppLinkTarget.trustedActivity` first and starts the launcher intent with no extras, on a tap only. Home shows
  "Restart Halo" (stop then start) when the lights are on but Halo stopped, and each Home row says what its screen holds.
- **strongroom-extension** (`apps/strongroom-extension`) — Strongroom for Chrome
  (Manifest V3, Mac and Windows, loaded unpacked). Its own local vault in the
  Android vault format (`packages/strongroom-core`, checked against the shared
  `vault-vectors.json`); fills and saves logins; signs in to sync with the phone
  through the vault server (`tools/vault-api`, a Cloudflare Worker with D1 in the owner's
  account, deployed by `.github/workflows/deploy-vault.yml`; Strongroom 0.2.0 added the phone's
  side of sync). Handoffs:
  `docs/handoffs/strongroom-extension.md`, `docs/handoffs/strongroom-sync.md`.
  Its Settings > Password check is the phone's rules ported to `packages/strongroom-core` (see strongroom).
  Code requests from a page (`totpCode` previews) and the detail screen's own code refresh at a
  rollover (`get` with `refresh`) do not extend the auto-lock.
  A password change form saves the new password only when the owner typed it (not script-filled);
  with no username on the page it updates the site's one login only when the current password typed
  there matches the saved one. A saved username matches exactly first, then the single
  case-insensitive match, in the extension (`pickUsername`) and on the phone (`Usernames.kt`), kept
  in step by shared cases. Vault server (`tools/vault-api`): routes anyone can call read at most
  16 KiB of body (413 above it); up to 5 unconfirmed lost-access requests live side by side (24
  hours each) and one anonymous request is taken per hour per network (429 otherwise); a refused
  sign-in token waits at most 20 s; the deploy workflow applies migration 0004 (`lost_source`, one
  row per request) with the other new D1 migrations before it deploys.
  Its one-time-code words (English, Urdu, Arabic, including the not-a-code words for postal, card
  and security fields) are kept in step with the phone by a test.
- **inflow** (`apps/inflow`, formerly Notebox) — personal notification, SMS and
  money archive: saves every notification, the SMS inbox and marked Gmail senders'
  emails (IMAP with an app password) into an encrypted on-phone store (SQLCipher),
  reads bank SMS and emails into a spending ledger, and shows it behind a fingerprint
  lock, with AI summaries, importance, to-dos, money categories and an Ask AI tab
  through AI hub only (no key of its own; never sent: OTPs,
  blocked apps or senders, apps not recorded, items saved before the owner first turned AI on; Ask AI also sends ledger transactions of any age, with chat titles and a you/not-you flag per item; spending categories send the fields of every transaction, including ones from bank pushes and from apps or senders kept from the AI, but never message text; the weekly and monthly reports send only figures built from the ledger). POST_NOTIFICATIONS covers the reports (8 weekly, 4 monthly kept), medicine and to-do reminders and the daily summary.
  Android only, private Store only (`com.haroon.inflow`; READ_SMS, RECEIVE_SMS,
  INTERNET for `imap.gmail.com` only; AI goes through AI hub on the phone). Kotlin owns
  capture, storage, parsing, Gmail and AI; RN only renders. WhatsApp chats are grouped by contact, WhatsApp text is kept forever, and the media WhatsApp notifications expose is stored encrypted in the app's private files (never sent to the AI). Home is Search, Important (no payments), Coming up (then a Health row whose line is the next medicine time or today's steps, never a medicine name), Waiting, the money card, Inbox (one row per chat-like app, then All apps), Recent chats; Money has Overview, Reports and All. Ask AI keeps this session's questions and answers in memory only and drops them when Inflow locks; nothing new is stored. A waiting suggestion's row names who and which app it came from, when, and what Run will do, from the source item's name, app and time (never its text), shown only inside the unlocked app; a failed Run, Skip, Pay or Done offers Try again. In an SMS contact list, senders the AI mostly reads as promotions (and no bank) fold into one "Promotions" row (nothing is deleted; the owner can override per sender; schema v7 `sender_promo`). Spec:
  `docs/superpowers/specs/2026-11-13-inflow-design.md`, `docs/superpowers/specs/2026-11-17-inflow-ux-design.md`; plans:
  `docs/superpowers/plans/2026-11-13-inflow-stage-*.md`, `docs/superpowers/plans/2026-11-18-inflow-ux.md`; progress:
  `docs/handoffs/inflow.md`. Autopilot (stage 1): turns what arrives into reply, bill, event and money suggestions with Run and Skip, shared with Deputy through a signature-guarded provider; design `docs/superpowers/specs/2026-11-18-autopilot-design.md`, progress `docs/handoffs/autopilot.md`. R44 has one exception: items from conversations the owner picked go to the AI for Autopilot only. Ask AI stays SMS and email only, plus health numbers when the owner turns that on, and the ledger and bank parsing take only SMS and Gmail items, not pushes from chat or other apps.
  Vitals (a Health section inside Inflow, not a medical device): steps, sleep and heart rate are
  read from Health Connect (read-only permissions READ_STEPS, READ_SLEEP, READ_HEART_RATE; no
  background read; refresh only while the app is open) and kept as daily totals in the encrypted
  store (schema v9 `health_daily`); medicines with reminders and a dose log (schema v10
  `medicines`, `dose_log`) and a symptom and mood journal (`journal`) live in the same store.
  Medicine reminders use the channel 'Medicine reminders', one inexact alarm, Taken, Skip and
  Snooze actions; the notification reads 'Medicine reminder / Time for your <time> dose', never the name or dose. None of it leaves the phone
  except by two opt-in ways. (1) Doctor summary: only when the owner taps it, picks a range (at
  most 90 days) and sections, reads the exact text and taps Send, Inflow sends that text (daily
  steps, sleep, heart rate; medicines with dose, schedule and taken/skipped/missed counts;
  journal entries with date, mood, tags and note; only the ticked sections, at most 40,000
  characters) through AI hub (a chat job: Groq or Gemini, whichever AI hub uses for chat; the hub
  keeps only counts, never the text) with a fixed system prompt; the native side recomputes the text and refuses when its
  SHA-256 differs from the preview; nothing is sent on a schedule or in the background; the reply
  is cleaned and shown as plain text; the PDF is saved only where the owner picks in the system
  file picker. (2) 'Include health in Ask AI' (meta `healthInAsk`, off by default): when on, Ask
  gets only daily step, sleep and heart rate numbers and per-medicine dose counts without names
  for at most 31 days, never journal text or medicine names. Health, medicine, dose and journal
  data never reach the 30-minute AI batch, reports, categorisation, Autopilot suggestions or the
  Autopilot provider's suggestion rows, except two things that are built in code and carry no
  name or dose: the next medicine time and today's steps, as lines in the `briefing` share to
  Halo and in the morning summary, only while 'Include medicines and steps in my morning
  briefing' (meta `healthInBriefing`) is on, off by default. `HealthTables`, `HealthForAsk` and
  `VitalsSqlWiringTest` enforce the rest by construction (the briefing reaches health only
  through `StoreBriefingHealth`; the summary, the ping and the Nexus shares name no health code
  or table), and autopilot-contract has `NEVER_SHARE_DATA`. The connect-client library
  (Apache-2.0, no Play Services) adds guava, protobuf-lite and coroutines-guava. A short lock
  grace (2 minutes, `src/lockGrace.ts`) keeps the app unlocked only while a system picker or
  permission screen is open; on return it judges the time away and locks if it was 2 minutes or
  more. Every runtime permission request runs inside that grace (`duringPermissionPrompt`), so the
  system dialog does not lock the app.
  One-time codes: every Unicode digit (Arabic-Indic, Persian, fullwidth, Devanagari) is folded to ASCII, and any Unicode space, dash or invisible mark inside a code is folded away (`OtpDetector.fold`), before the check and amount parsing. A stated code ("code is", OTP; the gap up to the code is at most 120 characters) counts when split by a space or dash, written with Urdu or Arabic digits or words, or placed next to an amount and a money verb (bank patterns excepted). Arabic and Urdu code words count (رمز, کود, کوڈ, with و, ال, بال, لل, ل before and ک, کم after); one space or dash between every digit counts next to a code word; a code word glued to its code ("code482913", "کوڈ۴۸۲۹۱۳") counts; PIN-reset and device-registered texts stay codes. Such a code is never sent to AI or Nexus and never shared. A Gmail email with no code word in the subject is dropped when its body states a code and is not a bank pattern. A code in a picked WhatsApp chat is still shown but never queued for AI (owner ruling). `OtpSweep` re-checks messages saved earlier (once per marker, now `otpStatedSweep4`) and sets `KEEP_HIDDEN` on a code it finds: never sent anywhere, never purged, still shown in Inflow.
  Other rules: the "Looks like a scam" prize reason needs a prize pattern (BISP, 8171, Benazir Income Support, Jeeto and similar); a bare Inam, Benazir or "wasool" in a personal text does not count. Dose times stay on the local wall clock, but a time zone change never fires or logs a dose twice, and a long trip east does not hide the next dose. Raast gives both legs of an own transfer one Tx ID: the money out and the money in stay two transactions (the lookup takes the direction too), paired as the owner's own, and a late copy of the money in is not a third. Text cuts (titles, briefing lines) never split an emoji.
  Lock screen: VISIBILITY_PRIVATE alone does not hide text, because Android shows it unless the owner turned off "Show sensitive content" (on by default), and an app cannot force a channel's lock-screen visibility. So personal detail is never in a notification that can show on a secure lock screen (`LockScreenNotice`). Reply and money suggestions, reports with amounts and bill reminders whose title is not one built in code (`SuggestionTitle`) are `VISIBILITY_SECRET`; bill and meeting suggestions carry only a kind and a date. Channels are not renamed, so the owner's sound settings stay. Prompts: `PromptText.drawn` strips invisible format characters (tag characters U+E0000-U+E007F, direction marks, zero-width spaces) from other people's text before any model call, but keeps ZWNJ and ZWJ; stored items and search keep the text as it came. A Deputy reply run (`SuggestionTask`) cleans the sender and caps the other person's text at 4,000 characters. Intake: email HTML is turned into text in linear time (`HtmlText`), and multipart mail is read at most 8 levels deep.

  Ask AI sums (`core/AskMoney.kt`): the AI only names which total is meant; the phone adds it up as the Money tab does
  and writes the answer. That total counts payments kept from the AI, so it must never go into a request. Any other
  answer with an amount that was not sent is not shown (`core/AmountCheck.kt`). Keeping a payment back covers ledger
  rows and totals: the bank's own SMS or email about it is a message like any other and may be sent.
  To-dos: the date comes from the message's own words (`core/StatedDates.kt`), never from the AI alone; an unclear one
  is left for the owner to set. 23:59 means a day with no time. A dated to-do rings at its time, one with only a day at
  08:00, and the notification never shows its title. Important drops what is done or out of date, but a security alert
  stays until the owner marks it Done.

  HTML and email text is cleaned of control characters before it is kept. Rows other apps share and files the apps import drop lone surrogates and format characters.

  Links to the other apps (P2; nothing here adds a network flow from Inflow). The link provider
  `com.haroon.inflow.autopilot` runs `requireSibling()` first on every path (signature permission
  plus same key), and every path is read-only. Shares: `health` (one row, no personal data) to
  any same-key app; `briefing` ({line_id, kind, text, at, personal}, at most 20 lines of at most
  60 characters, built in code from structured data (bills and events by kind and date,
  yesterday's money out, counts or owner tags from HomeNet, Strongroom, Deputy and Nexus), never
  message text, served from a cached snapshot so a query never runs a reader) to Halo alone (the
  calling uid's only package is `com.haroon.halo`), only while 'Show my morning briefing in Halo'
  (meta `briefingShare`) is on; `ask_items/<sinceId>` and `ask_ids/<sinceId>` to Nexus alone
  (`com.haroon.pdfeditor`), only while 'Let Nexus read my messages' (`nexusAsk`) is on: SMS and
  email only, no one-time codes, nothing kept from AI, never Strongroom or Inflow items, only
  items saved after AI was first turned on in Inflow (never on means nothing), text cut at 4000
  characters, 200 rows a page, and Nexus sends what it reads to Groq or Gemini, whichever AI hub uses, through AI hub
  (the switch says so); `debits/<sinceId>` to Nexus alone, only while 'Let Nexus
  match my receipts' (`nexusDebits`) is on: money out from the last 60 days, newest 500, own
  transfers left out, `account` a label with at most the last four digits. Any other caller, or a
  switch that is off, gets an empty cursor. All five switches (these three, 'Include medicines
  and steps in my morning briefing', 'Morning and evening summary') are off by default. The legacy
  `items/#` read (one message's text for a Deputy run, only while a live reply suggestion names
  it) answers only a caller whose uid holds exactly `com.haroon.deputy`; any other signed sibling
  gets an empty cursor. ADD_TODO (`com.haroon.inflow.action.ADD_TODO`): an exported activity
  behind the signature permission; `AppLinkActivityCaller` first, then the fingerprint on every
  start, then a screen; one to-do is added only on the owner's Add tap and the note is shown, not
  saved. ADD_TODOS is the same for a list (at most 20; the owner can untick any; all or none). Summary ('Morning and evening summary', meta `digest`): at 08:00 and 20:00 an inexact
  alarm posts a 'Daily summary' notification (morning: the briefing lines; evening: today's spend
  and tomorrow's bills and meetings; at most 5 lines), re-armed after boot by a not-exported
  receiver (RECEIVE_BOOT_COMPLETED; the same step also re-arms the medicine, bill and to-do reminders and the keep-alive alarm, `BootRearm`, and runs again after a new clock time or time zone); if any shown line is
  personal (spent, medicine, steps, who is home) it is `VISIBILITY_SECRET` and shows nothing on a
  secure lock screen, otherwise `VISIBILITY_PRIVATE` with a public version that holds only a
  count. CHANGED ping: the data-free `com.haroon.autopilot.CHANGED` broadcast to `com.haroon.halo`
  only (explicit, no extras, permission AUTOPILOT), sent when the briefing lines or the waiting
  suggestions change, at most once a minute, only after `AppLinkTarget.trustedReceiver`. Pay with
  Deputy: a button on a waiting bill that starts Deputy's `PROPOSE_TASK` draft with
  `startActivityForResult` (explicit intent, `AppLinkTarget.trustedActivity` first); it sends a
  fixed task sentence, the payee's saved name or sender in `context` only, the due date and the
  suggestion id, and no amount; Deputy starts nothing until the owner taps Start, and its
  confirmation gate is unchanged. Reader and sender rule (`AppLinkTarget`): before each read of
  another app's share (HomeNet `who_is_home`, Strongroom `expiry`, Deputy `waiting`, Nexus
  `today`; 2 s deadline, rows validated, failures skipped silently) Inflow calls
  `trustedProvider`, and before each start or broadcast `trustedActivity` or `trustedReceiver`;
  `SiblingTrustWiringTest` fails on a broadcast, bind or service start without it. Shares:
  `packages/autopilot-contract/src/inflow-shares.ts`.
  AI hub only (owner decision 2026-11-24): Inflow has no AI provider, API key, model, effort or address of its own and
  no key settings screen. The 30-minute batch (summaries, importance, to-dos, money and Autopilot suggestions),
  spending categories, the weekly and monthly reports, Ask AI and the Doctor summary all go to AI hub
  (`com.haroon.aihub`) as chat jobs through `ai-hub-client`, with exactly the text R44 already allows; the hub
  uses Groq or Gemini, whichever AI hub uses for chat (the owner can move chat to Gemini, and it also moves on to Gemini when every Groq key is rate-limited or missing), and keeps only counts. 'Use AI' in Settings
  is the owner's opt-in (the old 'a key is saved'): it sets aiSince the first time, and only items saved from
  then on are sent; a phone that had a key for the address its old model picker had chosen (Google's by default) stays on, any other stays off. Without the hub the screens say, in plain words with one
  button each: 'AI needs AI hub.' (Install AI hub opens the Store, which has no page link for one app), 'Allow
  Inflow in AI hub.' and 'Add a key in AI hub.' (Open AI hub), 'AI needs a newer AI hub.' (Update AI hub); no hub
  error text reaches a screen and a hub that is not ready keeps the queue and the report's tries. Keys saved
  before this change are deleted from `ai_keys` only after the first SUCCESSFUL hub chat (a real reply) on the
  phone, never on `available()` alone and never after a hub error; a stored marker (`aiHubWorked`) makes the
  cleanup run again at every start. A hub reply that names a model Inflow does not price counts at the
  dearest known price toward the daily limit. Health text (owner decision 2026-12-03: confirmed): the
  Doctor summary (on the owner's tap, after the preview) and Ask AI with 'Include health in Ask AI' on go
  through the hub, so the text reaches Groq or Gemini, whichever AI hub uses for chat; both switches stay off
  by default with consent copy 'Your health text goes to Groq or Gemini, whichever AI hub uses for chat,
  through AI hub. AI hub keeps only counts, never the text.' plus the free-tier Gemini warning (Google may
  use what Inflow sends to improve its products; billing avoids that), also shown under 'Use AI'. The background batch, categories and reports never carry health text (`HubRoutingTest`,
  `AskRunTest`). The health row's `ai_source` is `hub` while AI is on and `none` while off.
  After a reboot the boot receiver re-arms the medicine reminders as well as
  the summary, once each (`BootRearm`, waiting up to 8 s for the sweep), even with notification
  access off. The
  morning and evening summaries add "To do: A, B and N more" (due today and overdue; a summary that shows
  them is secret on a secure lock screen), and the `briefing` share gains a
  `todos` line, "N to-dos due today": a count only, not personal, never a title. Ask AI narrows
  its pick by the plan's words and sender (saved name or raw sender), after the never-send filter
  and before the limit, so it only ever sends fewer items; with no match it sends the newest as
  before and tells the model nothing matched. A waiting bill shows "Looks paid?" when the same
  amount went out in PKR within 7 days of its due date (not an own transfer, closest payment
  wins): Done is the owner's tap and moves only a bill that is still waiting, "Not yet" hides that
  payment for that bill (kept in meta, at most 200 pairs); nothing closes by itself.
  A keep-alive alarm (`KeepAliveAlarm`, a not-exported receiver, inexact
  `setAndAllowWhileIdle`, about every 3 hours, re-armed after each fire, at boot and by the
  heartbeat) posts nothing. It asks Android to rebind the notification listener when access is
  granted but the listener is not connected, and only while notification access is allowed runs a
  missed Gmail sync (last sync 15 minutes or older) and a missed AI batch (last run 30 minutes or
  older), through the usual one-shots (`GmailSync.schedule`, `AiRunner.runIfDue`), so nothing runs
  twice and the Use AI and never-send rules are the same. Bill reminders from "Run" are
  remembered in meta (`billReminders`, at most 50, the latest-due dropped first) and re-armed
  after a reboot or a force-stop (a reminder under 24 hours late fires a minute after boot, older
  ones are dropped).
  Money > Overview "Repeats" (`core/Recurring.kt`, `repeatHistory`): payees paid
  about monthly (gaps 25 to 35 days) or weekly (5 to 9), at least 3 times, amounts within 15%, payments
  at most 2 days apart count once; shows "Usually around the 12th, about Rs 8,000" (amount to 2
  significant figures) and "Next likely 12 Dec", hidden 10 days after the expected gap, own transfers
  left out, all history, computed on the phone. Search joins renamed contacts (`sender_names`), the chat
  name and the AI summary live (no schema change); Money > All search covers every month (`TxnSearch`:
  name, account, category, currency, amount as "8,000" or "Rs 8,050.50", Urdu digits). Reports: every
  number comes from the ledger (`ReportFigures`, from `between()` rows); the model gets only those
  figures and writes only insights (anything else it returns is ignored), with no transaction list,
  owner name or account in the prompt, and the old 1,000-transaction limit is gone. The numbers are
  saved first and are always there; with AI off, or a cap, hub error or bad reply, the report says "Numbers only" (and
  why, with AI on). Money > All
  "Export money as CSV" (This month, 3 months, This year, Everything): a plain-text warning, then the
  system file picker (`ACTION_CREATE_DOCUMENT`, a failed write deletes the half file); columns date,
  direction, amount, currency, counterparty (saved name), account (at most the last 4 digits),
  category, source, own transfer; RFC 4180 with a UTF-8 BOM, names starting with `=`, `+`, `-` or `@` get a
  leading apostrophe; no message text, ids, codes or health (`core/MoneyCsv.kt`; account masking moved to
  `core/AccountLabel.kt`).

  Likely scam chip: `core/ScamCheck.kt` marks an SMS "Looks like a scam" with local rules only
  (nothing is sent; ordinary phone numbers only, never short codes or named senders).
  ADD_MEDICINE (`com.haroon.inflow.action.ADD_MEDICINE`, declared in `app-link-contract`): an
  exported activity behind the signature permission. `AppLinkActivityCaller` first, then the
  fingerprint, then a screen; a medicine is saved only on the owner's Add tap, and the note is
  shown, not saved. Nothing about the owner's medicines leaves Inflow.
  "This Wi-Fi isn't trusted" shows on Pay with Deputy and on Home while TunnelWall's
  `shield` says Shields is on and the Wi-Fi is not trusted. It is read only while the screen is
  shown, through `trustedProvider` with a 2 s deadline, and fails closed (no line). It informs and
  never blocks Pay. LINK_RECEIPT (`com.haroon.inflow.action.LINK_RECEIPT`, declared in
  `app-link-contract`): the caller must be Nexus only (`AppLinkActivityCaller`), then the
  fingerprint, then a screen; the link is saved only on the owner's Link tap. Extras are only the
  Nexus item id and the transaction id (no amount, no shop text). Schema v11 `receipt_links`.
  "Receipt in Nexus" on a payment opens `pdfeditor://scan/<id>` by explicit intent after
  `trustedActivity`; Remove link is always offered. A bank message that replaces an AI-only
  payment carries its receipt link over.
  Search folding is shared by Nexus (`normalizeForSearch`), Inflow (`SearchText.fold`) and Clipboard (`ClipSearch`): heh forms and teh marbuta fold to ہ, ى and ي fold to ی, Arabic-Indic and Persian digits fold to ASCII, and the soft hyphen is dropped. `apps/clipboard/src/__tests__/search-vectors.json` is the one shared vector file. Library step 8 and Inflow schema v12 (`SearchRefold`, 500 items a turn) fold existing data again. Gmail: an email that fails to download is tried again on the next 3 syncs (`GmailRetry`), then given up and counted for Settings. The app-password error reads "An app password has 16 letters. Copy it again from your Google account." A month with no transactions is listed but never notifies. A late weekly report removes only the "so far" rows of the week it covers, so the new week's report stays.
- **clipboard** (`apps/clipboard`) — the owner's own clipboard history, replacing Gboard's
  1-hour delete. Android only, private Store only (`com.haroon.clipboard`). An
  AccessibilityService (`CaptureService` in `modules/clipboard-core`) saves copies in the
  background; a draggable bubble, shown only while the keyboard is open, pastes a clip into the
  focused field; swipe deletes with Undo. Clips are kept 7, 30 (default) or 90 days or 1 year,
  one-time codes 10 minutes (pinned or not, also after the clock was set back; a clip dated in the future goes at once), other pinned clips until deleted. A code counts in any script (Urdu, Arabic or full-width digits), wrapped in direction marks or no-break spaces, or split by a space, thin space or dash. The screen opens on the status notices, Search and the clips; how long to keep, pausing, apps never saved from and the Nexus switch are in a Settings sheet. Saved texts
  (`clips.label`) are outside the history: never shared with another app, swept or cleared. Smart actions: a
  text clip's row offers Open link (http/https), Call (dialer only, never places a call), Open
  map, Track parcel (the carrier's public page in the browser) and Copy IBAN (mod-97 checked),
  recognised on the phone only when the row is drawn, never for passwords, codes or clips marked
  sensitive, and run only on a tap; the tapped link, number, tracking number or address goes to
  the browser, dialer or map app. A recognised IBAN also offers Add to Inflow: it opens Inflow's
  `ADD_TODO` screen with `startActivityForResult` (title "Pay account" plus the IBAN, note "From
  Clipboard"), and Inflow adds nothing until the owner taps Add there. Any plain text clip also
  offers Add to Inflow (title: its first 200 characters, note "From Clipboard", no due date), never
  for passwords, one-time codes, sensitive clips, images, files or blank text. "Search clips" (Arabic
  and Urdu spellings folded, all words in any order, pinned first, 200 per page) runs in Kotlin
  (`ClipSearch`) and is checked against Library's normaliser by `search-vectors.json`. Selecting
  text in any app shows "Save to Clipboard" and "Pin to Clipboard" in the text-selection menu
  (`SaveTextActivity` and an alias, exported for `PROCESS_TEXT` `text/plain`, out of recents): a
  dialog shows the whole text (cut at 2,000 characters without splitting an emoji) and saves only
  when the owner taps Save or Pin; a one-time code is saved without its text; Strongroom is refused
  (needs a calling package, so the check is best effort). Links
  (`packages/app-link-contract`, provider `ClipLinkProvider` on `com.haroon.clipboard.applink`,
  signature permission AUTOPILOT): `health` (accessibility on/off, no listener, no AI, a
  heartbeat) for same-key apps; `pinned` (`{id, text, pinned_at, from_app}`, pinned text clips
  only; clips an app marks as passwords or sensitive, one-time codes (a clip that is only 4 to 8
  digits in any script, with at most one space or dash split), images and files never go, but a password copied from a web page or a code inside a
  longer message is stored as plain text and goes if pinned, which is why the setting says not to
  pin a password; text up to 2000 characters, 200 rows, paged by `pinned/<sinceId>`) served only
  to Nexus (`com.haroon.pdfeditor`, checked by calling package) and only while "Let Nexus read my
  pinned clips" is on (off by default). `pinned` re-runs the code check on every row before it is served, so a code an older build saved as text is left out. Image clips refuse every `com.haroon.clipboard` authority, with or without a `<user>@` prefix. Every read (an announced copy, opening the app, opening the bubble) goes through one gate (`ClipStore.read`, `maySave`): a copy no newer than the settled mark is refused. The mark (`settled_at`) is one time, written with `commit()`, for copies already saved, refused or passed by a pause. Nothing else is kept of a deleted clip (no hash, no text), and it does not return; a delete does not move the mark, so a copy not read yet is still saved. This is the one route from Clipboard to an app with
  internet: Nexus may send those clips to AI (Gemini embeddings, Groq answers) when the owner
  turns on Ask my life. Image clips: PNG, JPEG or WebP up to 25 MB (checked by their first bytes)
  are kept with a 160 px thumbnail and pasted back through a private, non-exported FileProvider
  that serves only the clips folder. Only `content://` sources are read, never Clipboard's own
  authorities. The read runs off the main thread with a 5 s limit, so a hostile app's stalled
  stream cannot freeze capture. Images never go in the `pinned` share. A full SQL page that filtering leaves empty (only codes) is never
  served as the end of the list: the share reads on to the next page and fails after 50 reads
  (`ClipLinks.PINNED_MAX_READS`), which Nexus counts as a failed read that deletes nothing. No INTERNET permission in release (debug only, for Metro). Kotlin owns
  capture, storage, expiry and the shares; RN only renders. Design: `docs/clipboard/DESIGN.md`;
  progress: `docs/handoffs/clipboard.md`.
  "Pause saving" (10 minutes, 1 hour, or until turned on; "Saving is paused" with
  Resume on the home screen; the bubble still pastes) and "Never save from these apps" (a picker over
  launcher apps through a `MAIN`/`LAUNCHER` `<queries>` entry, no `QUERY_ALL_PACKAGES`; Strongroom and
  Clipboard are not listed). `core/CapturePolicy.kt` is checked before the grab is posted, before the
  clipboard is read, in `captureFocused` and in `ClipStore.capture` and `saveShared`; an unknown source is
  allowed unless paused, until-resumed is stored as `Long.MAX_VALUE`, and "Save to Clipboard" shows a
  toast when paused or listed. A copy the policy refused is remembered (see the refused-copy mark above), so the app-open read does not save it.
  Image clips are saved (the capture's own fingerprint claim is not a repeat). The bubble is hidden while the phone is locked (`KeyguardManager.isKeyguardLocked`; no answer counts as locked), over the lock screen's password keyboard too, and lists the first 50 text clips, pinned first. An open list closes when the screen size changes. The whole-store prune runs at most once an hour (and at the first use in a process); in between only expired one-time codes are deleted, so a code still goes at exactly 10 minutes.
- **ai-hub** (`apps/ai-hub`, shown as "AI hub") — the one place on the phone where AI is
  configured: Gemini and Groq keys (several per service, hand-over to the next key, sealed with
  an Android Keystore key), a model per job, an on/off switch per app, and a
  signature-protected bound service that Store apps call. Android only, private Store only
  (`com.haroon.aihub`, Store id `ai-hub`, brand `aihub`). Kotlin owns logic
  (`modules/ai-hub-core`); RN only renders. No OpenAI, no Anthropic, no local LLM. The service
  is guarded by the signature permission `com.haroon.permission.AI_HUB`; `Callers.identify`
  checks every call. Keys never leave the hub: there is no API that returns a key, and none may
  be added. A key must be visible ASCII (a pasted key with an invisible character is refused when added and skipped by the key ring). A request nested deeper than 64 levels is a bad request. Unknown apps are denied by default; a same-signed app is served only after the owner
  turns it on in the hub, and a refused app is listed as pending (package and last time only, at
  most 20). Strongroom is always refused, and so is every `com.haroon.strongroom.*` package (test builds). The hub keeps per-app counts (calls, tokens, last used)
  and a per-call log of app, job, service and time (never prompt, reply or key; newest 200; the
  owner can clear it; kept as it is, owner decision 2026-12-03). Apps use it through
  `packages/ai-hub-client` (Kotlin `AiHubClient` plus TS `aiHub`; the AIDL copy is checked byte
  for byte against the hub's) and never log prompts or replies. The client reports `hub-missing`,
  `not-allowed`, `version` and `no-key` as the kinds an app may fall back on. Nexus, Inflow and
  Design Editor (phone) are hub-only (no key of their own, owner decision 2026-11-24);
  Deputy uses the hub first and keeps its own key as the fallback. Callers today: those four. Screen (Wave 26):
  "Get a free Gemini key" and "Get a free Groq key" open the provider's key page in the browser on a tap (the hub makes no
  request for it; the free Gemini warning sits under the link); apps asking to use AI show at the top as "<App> wants to
  use AI" with Allow (the same `setAppEnabled` as the Apps group; Strongroom and its test builds never show); Models opens
  with one line saying which service does each job and that chat moves to the other service when its own is busy or has
  no key. Request contract `apiVersion` 3:
  version 2 had embed `dimensions` and transcribe `segments`; version 3 adds, for chat and vision,
  `toolChoice` (auto, required, none), `reasoningEffort` (Groq only), a `service` pin (groq or
  gemini; a pinned request never falls back to the other service) and pictures inline in chat
  messages (`data:image/` URLs only, on every version), and its reply adds `raw` (the service's
  assistant message untouched, so Gemini's thought signatures survive a replay) and `service`. A
  chat with a picture or a signed history runs on Gemini only. Versions 1 and 2 are answered
  exactly as before (the new fields are ignored, no `raw`). The request cap stays 512 KB (UTF-8
  bytes; a big picture goes as the `vision` attachment, not inline). The hub declares `com.haroon.permission.AUTOPILOT` and exports
  `HubLinkProvider` on `com.haroon.aihub.applink`, serving only the `health` row
  (`appHealthShare('ai-hub')`: accessibility and listener null, `ai_source` none, `last_seen_at`),
  read-only, `AppLinkCaller` first; the `AI_HUB` permission on the service is untouched. The
  heartbeat is written when the hub opens or comes to the front and after a call it served to an
  allowed app, at most once a minute, never by a query; this lets a same-key app see roughly when
  the hub last served a call. Plan: `docs/ai-hub/PLAN.md`; progress: `docs/handoffs/ai-hub.md`.
  Transcribe requests take an optional `language` (`en`, `ur`, `ar`) on
  apiVersion 3; the hub sends it to Whisper only when present, any other value is refused, and a
  hub older than 3 fails such a request with `version`.
  Key health (`core/KeyHealth.kt`): each key shows Working, Limited until a
  time or Refused (HTTP 401 or 403, Gemini 400 "API key not valid") under a label of service plus the
  last 4 characters (same service and last 4 share a row; 50 keys kept; service holds recorded by the
  Worker), with a Test button that sends one 1-token chat call with that key alone to the same host as
  before; 400, 404 and 422 count as working, an unreachable host or 5xx records nothing; removing all
  keys clears the health. Still no API returns a key. Usage by day: per app, local day and job
  (calls, tokens, images, texts, audio seconds) for 30 days, shown as "Today" and "Last 30 days" on
  the Apps screen; lifetime totals and old files are unchanged; still counts only, never prompts
  or replies.
  Cancel stops sending: once a request is cancelled or the hub closes, a rate-limit wait ends and no further call is made, so a cancelled request is not sent or billed again. A 429 holds every service whose keys answered it (chat set to Groq with only a Gemini key holds Gemini), as well as the job's own service.
  A request whose app dies while it is open is treated as cancelled. A lost connection is `dropped`: the hub sends the
  request once more, once per request and only while nothing of the answer has arrived, since each answer is billed. A
  request the service calls too long is `too_large`, sent once. A read timeout is never sent again. The service is in the
  foreground only while a request is open. "Remove" (`removeApp`) is offered only for an app that is gone from the phone.
- **sieve** (`apps/sieve`) — the owner's ad blocker for Chrome (Manifest V3), sold through
  the Chrome Web Store (release state in `docs/handoffs/sieve.md`). Filter compiler and
  settings logic in `packages/sieve-core`; how to install and what is verified in
  `apps/sieve/README.md`. Design: `docs/superpowers/specs/2026-11-06-sieve-design.md`;
  plan: `docs/superpowers/plans/2026-11-06-sieve.md`; progress: `docs/handoffs/sieve.md`.
  An allowlist entry keeps its leading `www.` when what stays is a public suffix
  (`www.co.uk`). Download file names and category folders drop format characters (joiners,
  direction marks) and refuse `~` and Windows device names (`con`, `nul.txt`). `||*^` counts as too
  general. `build.mjs` warns when the lists on by default together pass Chrome's 1,000 regex rules.
  Backup is version 2 (it adds the Downloads settings). A notice says when the filter lists are
  old. An element picked in an incognito window is kept only for the private session (session
  storage, applied to private tabs only) and is never written to disk; it is dropped when the last
  private window closes.
- **autonomous-browsing** (`apps/autonomous-browsing`) — Electron desktop app for
  chat-authored browser automation routines, copied in from
  `~/Documents/browser-automation` on 2026-11-17 (tracked files only, no git
  history; the original stays standalone). A normal pnpm workspace member now; its
  `CLAUDE.md`, `README.md` and `AI_CONTEXT.md` use `pnpm --filter autonomous-browsing <script>`;
  its other docs (`ARCHITECTURE.md`, `evals/`, `docs/`) may still say `npm run`, read that the same way.
  It also has a dry run: `Dry run` next to `Run` walks a routine without acting. `classifyStep`
  (`src/shared/dry-run.ts`) labels each step kind read-only or mutating, and any kind it does not
  list counts as mutating and is skipped. `guardSession` (`src/main/automation/dry-run.ts`) wraps
  the session so a mutating step, or a hold for a person, throws `DryRunBlockedError`. For each
  step the walk looks the target up with a read-only assert and takes a screenshot through the
  existing `snapshot()`. The report (`report.md` plus `step-N.jpg`) is written to
  `userData/dry-runs/`. It leaves out typed text, chosen values and URL queries, makes no model
  call, and nothing leaves the machine. `navigate` is skipped, so the start page must already be
  open. Tests: `tests/dry-run.test.ts` (vitest, no Electron). A goal run's `submit` presses Enter only
  when the model's value is the boolean true; the text "false" does not.
  The AI Gateway key is no longer in the installer (`.env` removed from
  `extraResources`; updates kept). A packaged build uses only the key saved in Settings (TopBar >
  Settings), sealed with `safeStorage` into `userData/ai-key.bin` (0600; Linux `basic_text` refuses to
  save); the window sees only `{source, saved, unreadable, canSave}` and never the key; development
  still reads the environment and the dev `.env`. With no key a goal run is refused at enqueue ("No AI
  key is set. ..."); clean routine runs and dry runs are unchanged. Navigation is default-deny
  (`nav-scope.ts`): a run may go only to hosts of its routine's own `navigate` steps (owner
  parameters only, never extracted values), `definition.allowedHosts` (at most 20, validated, listed
  in the import review and the "Sites" panel) and `AUTOMATION_NAV_ALLOWLIST` (development
  only; empty in packaged builds); a host needs a dot (or is `localhost`) and must not be a public suffix; a
  URL with no host (`javascript:`, `data:`, `file:`) is blocked; a block ends the run with
  `NavigationBlockedError`, and a goal run holds for a person before a new site (Resume allows,
  Stop ends). Page-initiated navigation (clicks, posts, redirects) is not covered. OWNER ACTION:
  rotate the gateway key; installers built before this change carry it.

  Only the owner's lists (`allowedHosts`, `AUTOMATION_NAV_ALLOWLIST`) cover subdomains; a
  host a step names, a page a goal run was shown or a host the person approved covers exactly
  itself. A dry-run report writes an invalid or non-http(s) address as "Open an address that is not
  valid". A model's `wait` is capped at `MAX_WAIT_MS` (300,000 ms), and a tool field of the wrong
  type counts as missing.

  Scheduled routines: one schedule per routine, only while the app is open, and only for
  read-only routines (`scheduleBlockers`). The gate is checked at fire time and again when a queued
  run starts. The run makes zero model calls, never repairs a step or holds for a person (it stops
  as "needs you"), and notifies on a failure. A time missed by more than 2 minutes is skipped.
- **text-ocr** (`packages/text-ocr`) — Expo local module shared by Design Editor mobile and
  PDF Editor: Tesseract (English, Arabic and Urdu, bundled `tessdata_fast`; English unless the caller passes a language) plus a clipboard copy, Android only.
  Design Editor: long-press an image, "Copy text" (bridge event `recognizeText`). PDF Editor:
  "+" → "Scan text" (`app/scan-text.tsx`, system camera through expo-image-picker). The Scan
  branch's Phase 4 OCR in `pdf-scan` is separate and unchanged.
- **tools/phone-baseline** — a script you run by hand with a phone plugged in: cold start,
  battery and jank for each installed `com.haroon` app, saved as a dated JSON file. It installs and
  changes nothing, is not part of `pnpm test` (no `package.json`; test it with
  `node --test tools/phone-baseline/parse.test.ts`), and needs the device claim first. Never run
  on a phone yet. Usage: `tools/phone-baseline/README.md`.
- **home-widget** (`packages/home-widget`) — the one home-screen widget layout Deputy, Inflow and Nexus
  share (Android library in plain RemoteViews, no JS module, no third-party code). `WidgetLayout.plan`
  turns the size in dp and the font scale into a shape (column, row of buttons, row with text, card), a
  number of lines and buttons, and whether buttons are named; a change there must keep its "everything
  drawn fits" test and the paddings in `res/layout` in step. An app adds a pure content builder in its
  module's `core/` (`DeputyWidgetContent`, `InflowWidgetContent`, `NexusWidgetContent`), a
  `HomeWidgetProvider` in `android/` and `res/xml/<app>_widget.xml`; `HomeWidgets.refresh` redraws at
  most once a second. Colours are generated from `packages/ui/src/tokens.ts`
  (`pnpm --filter home-widget build:colors`; a test fails when they are stale). Widgets are
  `home_screen|not_keyguard`, their receivers are not exported, and a tap opens a screen: no widget
  saves, sends, starts a run or answers an approval (Deputy's Stop is the one direct action).
  Deputy: names the owner gave, never task text; taps go through `QuickDraftActivity`. Inflow: spent
  today, to-dos, bills, meetings and the number of suggestions, all behind the fingerprint once tapped;
  "Show amounts and names on the widget" (Settings > Your other apps, meta `widgetPrivate`, on by the
  owner's choice of 2026-12-25) turned off means amounts and titles are not even read; health is never on
  it. A tap goes through `WidgetOpenActivity`, which keeps the place in memory: Android replays
  MainActivity's own intent. Nexus: items due in 7 days from `files/widget.json` (60 days are written, so it stays
  right between openings), which no share serves; buttons go through
  `ShortcutActivity`'s fixed links. Deputy never reads an Inflow or Nexus view inside another app's
  screen (`ObservationBuilder`), nor takes a screenshot with one on it, so widget lines do not reach its
  AI provider. Design: `docs/superpowers/specs/2026-12-25-home-widgets-design.md`.
- **app-link-contract** (`packages/app-link-contract`) — how apps read from or start things in
  each other: typed read-only shares (`defineShare`) and actions that always show a screen
  (`defineAction`), both guarded by the one signature permission `com.haroon.permission.AUTOPILOT`.
  `packages/autopilot-contract` is built on it. Providers call `AppLinkCaller.allowed` (permission
  plus the same signing certificate); an action calls `AppLinkActivityCaller.allowed(activity)`
  first (calling package set and same certificate), which only passes when the caller used
  `startActivityForResult` from an Activity, so buttons that start another app's action live in
  app screens, never in notifications or services (a Deputy run can never start one). The Kotlin
  `AppLinkGuard`, `AppLinkCaller` and `AppLinkActivityCaller` are copied into each app's module
  with only the `package` line changed and `copies.test.ts` fails on drift. Declared links:
  `PROPOSE_TASK` (Deputy draft screen; `context` is untrusted and goes only in the untrusted
  block), `ADD_TODO` and `ADD_MEDICINE` (Inflow; both show a screen and save only on Add), `LINK_RECEIPT` (Inflow; Nexus only, saves only on Link), each app's one-row `health` share (`appHealthShare`: accessibility,
  listener, `ai_source` hub/own/none, a heartbeat the app writes; no personal data; the Store
  trusts Settings.Secure first) and the data-free `com.haroon.autopilot.CHANGED` ping to Halo only
  (no extras; Halo re-reads the shares). No secrets cross; other people's text is untrusted data
  in the receiving app and never skips Deputy's confirmation gate. Deputy's
  `RunSuggestionActivity` is the one grandfathered headless action; new ones must show a screen.
  `packages/app-link-contract/src/__tests__/wiring.test.ts` reads every app's source and fails when
  a provider, action, receiver, `<queries>` entry, health `app_id` or reader drifts from its fixture.
  Every app that reads another app's share must call `AppLinkTarget.trustedProvider` before each
  query, and every app that starts another app's activity or sends it a broadcast must make the
  intent explicit and call `AppLinkTarget.trustedActivity` or `AppLinkTarget.trustedReceiver`
  first. A false result means not installed: never query, never send, never fall back to an
  implicit intent. Each such app copies `packages/app-link-contract/android/AppLinkTarget.kt` and
  `AppLinkTargetTest.kt` in, changing only the `package` line, and declares `<queries><package>`
  for each sibling it reaches (TunnelWall: `app.netlens`). Links hold only between Store-signed releases (debug builds are not
  on the shared key). How-to, threat model and phone checks:
  `packages/app-link-contract/README.md`.

Backup: every Store app's manifest sets `allowBackup="false"` and points
`android:dataExtractionRules` at `res/xml/data_extraction_rules.xml`, which excludes root, file,
database, sharedpref and the `device_*` (direct-boot) domains from both cloud backup and device
transfer. `tools/release/src/__tests__/backup-rules.test.ts` fails for any releasable app that
lacks them; a re-run `expo prebuild` must keep them.
Exports are files the owner starts and saves through the system picker, not system backup: Nexus
"Export my notes" (Markdown), Inflow money CSV and Strongroom's sealed backup file. Each is a plain
warning first (the Strongroom file is sealed), nothing is written on a schedule, and `allowBackup` stays false.

Release notes live in `docs/release-notes/2.0.0/<id>.md`; pass one with `pnpm release <id> -m "$(cat <file>)"`
(`docs/app-store.md`). Shared flow fixtures, run by each app's tests, are in `packages/app-link-contract/fixtures/flows`.

Not here on purpose: `~/Documents/agent-harness` (deferred until its phase
branches are merged).

Planned (do not scaffold yet):
- macOS/Windows targets for NetLens (react-native-macos / Electron) — future scope.

## Network, storage and battery
Network. `tools/release/src/__tests__/network.test.ts` reads every app's and package's source and fails when a host appears that
it does not list with a reason, or when a listed host is gone, so this list and the code stay equal. Hosts intended beyond the
AI and sync ones named above: Design Editor's model downloads (huggingface.co, github.com and the owner's Store Worker, each file
checked by SHA-256); TunnelWall's public address check (checkip.amazonaws.com, on a tap) and the DNS servers inside the tunnel
(1.1.1.1 and 9.9.9.9, 149.112.112.112 on iOS); HomeNet's connectivity check (TCP to 1.1.1.1 and 8.8.8.8, port 53, on a tap, and about every 15 minutes in the background while its automatic checks are on; off by default).
Redirects are off in the OkHttp transports of AI hub and Deputy (a 3xx is an error reply, so a prompt is never re-sent to another
host). The Store sends "Store" as its User-Agent (not the phone model) and follows no redirects, in the update check and the APK
download. Timeouts: the Store's manifest and sign calls and Design Editor's Freesound search stop after 20 s (React Native's fetch
has none); the Store's background update check uses 15 s to connect and 30 s to read. Nexus has no INTERNET permission in release
(`apps/pdf-editor-mobile/android/app/src/release/AndroidManifest.xml` removes it; debug keeps it for Metro).
Storage. Nexus `library.db` (library step 7) sets `PRAGMA secure_delete = ON`, turns on FTS5 `secure-delete`, and runs
`wal_checkpoint(TRUNCATE)` after a delete, so deleted text leaves the file and the WAL. Once per install `tidyOnce`
(`packages/library-core/src/tidy.ts`) runs a VACUUM for rows deleted earlier, only with free space of twice the file, and shows
"Tidying your library" on the Library tab; writes wait until it ends. Inflow turns its recents screenshot off
(`setRecentsScreenshotEnabled(false)`). Halo's `probe.log` holds no app names, and an older log is deleted once (marker
`probe.log.wiped-v2`). Nexus stages files for the share sheet (CV, edited PDF) in `cache/export`, which the start-up sweep
clears; nothing else is written to the cache root but transcription pieces. TunnelWall on iOS marks its database
(`opentunnel.sqlite3` and its -wal and -shm) and the App Group preferences file out of iCloud and computer backup
(`BackupExclusion`; Swift not compiled in the cloud run).
Battery. The Store's update check retries soon only on 408, 429 or a 5xx; other answers wait for the next period
(`UpdateCheck.afterStatus`). Strongroom's 15-minute sync job cancels itself when sync is off or waiting for setup or a sign-in
(`keepsBackgroundJob`). TunnelWall's 1 Hz traffic meter ticks only while the app is on screen and JS listens for it
(`TrafficCadence`), so an Always-on tunnel with the app never opened does not tick.

## Android permissions
Each Android app's release manifest holds exactly the permissions on its line: what the app, its local modules,
the Expo modules it links and its Maven libraries ask for, less what the app drops with `tools:node="remove"`.
`tools/release/src/__tests__/permissions.test.ts` works the set out from source and fails when it differs from
the line, so a permission a new library brings in must be removed or written here. Runtime and special-access
permissions are asked for only on the screen or switch that needs them, never at start-up; a refusal leaves the
rest of the app working. A name that does not start with `com.` is `android.permission.<name>`.
HomeNet does not ask for CHANGE_WIFI_STATE, NEARBY_WIFI_DEVICES or VIBRATE (nothing used them; the first and last are
blocked in app.json). Nexus asks for approximate location together with precise in one request (Android 12 ignores precise alone),
then background. Strongroom, when the SMS permission is refused, shows "Codes from SMS need the SMS permission. Allow SMS for
Strongroom in App info, then turn this on again." and opens App info after a permanent refusal; the switch stays off.
- `apps/netlens`: `INTERNET`, `ACCESS_NETWORK_STATE`, `ACCESS_WIFI_STATE`, `CHANGE_WIFI_MULTICAST_STATE` (mDNS and SSDP), `POST_NOTIFICATIONS` (asked when a background check is turned on), `FOREGROUND_SERVICE`, `WAKE_LOCK`, `RECEIVE_BOOT_COMPLETED` (WorkManager), `com.haroon.permission.AUTOPILOT`.
- `apps/open_tunnel_vpn`: `INTERNET`, `ACCESS_NETWORK_STATE`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_SPECIAL_USE` (the VPN and firewall services), `POST_NOTIFICATIONS` (asked at a connect), `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION` (asked when Trusted Wi-Fi is turned on), `QUERY_ALL_PACKAGES` (the per-app VPN and firewall lists), `PACKAGE_USAGE_STATS` (special access, the firewall's data use), `RECEIVE_BOOT_COMPLETED` (ics-openvpn persists its keep-alive job; its boot receiver is removed), `com.haroon.permission.AUTOPILOT`.
- `apps/pdf-editor-mobile`: `ACCESS_NETWORK_STATE`, `CAMERA` (scan and photos, on the tap), `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MICROPHONE` (voice notes and Meeting, on the tap), `FOREGROUND_SERVICE_MEDIA_PLAYBACK` (expo-audio's lock-screen player service, never started), `POST_NOTIFICATIONS`, `VIBRATE` (scan haptics), `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`, `ACCESS_BACKGROUND_LOCATION` (place reminders, asked when the owner adds one), `RECEIVE_BOOT_COMPLETED` (place reminders set again after a restart), `USE_BIOMETRIC`, `USE_FINGERPRINT` (the saved signature, every time it is used), `com.haroon.permission.AI_HUB`, `com.haroon.permission.AUTOPILOT`. No internet permission in release: AI goes through AI hub.
- `apps/design-editor-mobile`: `INTERNET`, `READ_MEDIA_IMAGES`, `READ_MEDIA_VISUAL_USER_SELECTED` (the Photos tab's Allow button), `POST_NOTIFICATIONS` (asked when a media job starts), `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MEDIA_PROCESSING` (the media queue), `com.haroon.permission.AI_HUB`, `com.haroon.permission.AUTOPILOT`.
- `apps/store`: `INTERNET`, `ACCESS_NETWORK_STATE`, `POST_NOTIFICATIONS` (asked when the server is saved), `REQUEST_INSTALL_PACKAGES`, `UPDATE_PACKAGES_WITHOUT_USER_ACTION`, `QUERY_ALL_PACKAGES` (installed versions of every Store app), `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_DATA_SYNC`, `WAKE_LOCK`, `RECEIVE_BOOT_COMPLETED` (WorkManager update check), `com.haroon.permission.AUTOPILOT`.
- `apps/deputy`: `INTERNET`, `ACCESS_NETWORK_STATE`, `POST_NOTIFICATIONS`, `USE_FULL_SCREEN_INTENT` (the approval notice), `READ_CONTACTS`, `READ_CALENDAR`, `WRITE_CALENDAR` (asked the first time a task adds an event; reading finds the calendar and what is on at that time), `READ_MEDIA_IMAGES`, `READ_MEDIA_VISUAL_USER_SELECTED` (asked from Settings), `com.android.alarm.permission.SET_ALARM`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_SPECIAL_USE` (a running task), `WAKE_LOCK`, `RECEIVE_BOOT_COMPLETED` (WorkManager, repeating tasks), `com.haroon.permission.AI_HUB`, `com.haroon.permission.AUTOPILOT`.
- `apps/strongroom`: `INTERNET` (sync), `USE_BIOMETRIC`, `USE_FINGERPRINT`, `CAMERA` (QR scan, at scan time), `RECEIVE_SMS` (codes from SMS, the Settings switch), `POST_NOTIFICATIONS` (the keep-alive switch), `NFC`, `HIDE_OVERLAY_WINDOWS`, `QUERY_ALL_PACKAGES` (autofill reads the asking app's certificate), `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_SPECIAL_USE` (keep-alive), `com.haroon.permission.AUTOPILOT`.
- `apps/inflow`: `INTERNET` (imap.gmail.com), `READ_SMS`, `RECEIVE_SMS` (Setup's SMS step), `READ_MEDIA_IMAGES` (receipts from photos, the receipt sheet), `POST_NOTIFICATIONS` (Money, Medicines and To-dos), `RECEIVE_BOOT_COMPLETED` (summary and reminders), `USE_BIOMETRIC`, `USE_FINGERPRINT`, `health.READ_STEPS`, `health.READ_SLEEP`, `health.READ_HEART_RATE`, `com.haroon.permission.AI_HUB`, `com.haroon.permission.AUTOPILOT`.
- `apps/clipboard`: `com.haroon.permission.AUTOPILOT` (no INTERNET in release).
- `apps/halo`: `SYSTEM_ALERT_WINDOW`, `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS` (the audio visualizer), `POST_NOTIFICATIONS`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MEDIA_PLAYBACK`, `FOREGROUND_SERVICE_SPECIAL_USE`, `RECEIVE_BOOT_COMPLETED`, `WAKE_LOCK`, `PACKAGE_USAGE_STATS` (special access, per-app rules), `DUMP`, `BATTERY_STATS` (given only from a computer, for "Check battery access"; Halo has no internet permission and must keep it that way), `QUERY_ALL_PACKAGES` (labels and icons of the apps that notify, and the siblings), `BLUETOOTH_CONNECT` (headset battery, the Notch switch), `com.haroon.permission.AUTOPILOT`.
- `apps/ai-hub`: `INTERNET`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_DATA_SYNC` (only while a request is open), `USE_BIOMETRIC`, `USE_FINGERPRINT` (Jarvis's private answers), `com.haroon.permission.AUTOPILOT`.

## Shared UI (`packages/ui`, NEVER hand-roll colours or fonts in an app)
- Every app uses `@apps-hub/ui`. React Native: wrap the root in
  `<ThemeProvider brand="…">` and build screens from its components (`Screen`,
  `Header`, `Group`/`Row`, `Button`, `Field`, `Segmented`, `TabBar`, `Readout`,
  `Notice`, `Sheet`, …). HTML/Electron: load `web/tokens.css` + `web/base.css`
  and set `<html data-brand="…">`; use the `--c-*` variables and `.ui-*` classes.
- Tokens live in `src/tokens.ts` only. After changing them run
  `pnpm --filter @apps-hub/ui build:css`; the test fails if `web/tokens.css` is
  stale, and it enforces WCAG AA contrast for every brand in light and dark.
- Brands: netlens, opentunnel, store, pdf, design, deputy, strongroom, inflow, clipboard, notch, halo, sieve, aihub (hue + accent from each
  launcher icon). Light and dark follow the system.
- Copy is sentence case, active voice; errors say what happened and how to fix
  it. No emoji icons, no ALL-CAPS labels.
- `packages/ui/src/__tests__/screens-static.test.ts` reads every app screen and the Electron and
  extension pages and fails on a control with no role, name or label, a fixed tap target under
  44 dp without `hitSlop`, a page button that stays down without `aria-pressed`, a hand-written
  colour or font, an emoji, ALL-CAPS text or an error that says nothing. Its reviewed exceptions
  (QR code, Notch preview, PDF paper and ink, YouTube's page and others) each carry a reason.
  Autonomous Browsing keeps its own design system and is checked for names and labels only.
- Fonts: Atkinson Hyperlegible Next + Mono (OFL, vendored in `packages/ui/fonts`).

- Right-to-left: dividers use `marginStart`, `Text` and `Field` raise line height and align
  automatically for Arabic-script text (Urdu, Arabic). `UndoBar` and `useDeferredDelete` give a
  delete with Undo; a delete that throws restores the item and goes to `onError`; no app uses them yet.
- Contrast: the `accentOnSoft` token is accent text on `accentSoft` (Pill, Notice), 4.5:1
  in every brand and scheme; `faint` also reaches 4.5:1 on `bg` and `surface`.
- Accessibility: a pressable `Row` whose `trailing` holds a control (switch, button, `RecordMenu`) puts it beside the
  row's button, not inside it, because VoiceOver cannot reach a control inside a pressable. `display`, `title` and `readout`
  text stop growing at 1.5 times the system font scale (body is never capped). `Field` errors and danger `Notice`s are announced
  on iOS (`useAnnounce`; Android uses live regions). `Segmented` segments reach the 48 dp target. At a font scale of 1.3 or more a
  `Segmented` or two or more controls in a row's `trailing` move below the title (`stacksTrailing`). Directional icons, the HomeNet
  guest QR code, crop handles, timelines and the loading sweep are right-to-left safe (`rtlIconTransform`; QR codes and crop
  handles keep a fixed left-to-right order). `Row` takes `accessibilityState` for a selected or checked choice. Rules: `packages/ui/src/a11y.ts`.
## Tech Stack & Toolchain
- React Native 0.81.x + Expo SDK 54 + TypeScript 5.9.x (version-pinned to the
  stack proven in the pdf-editor mobile app).
- Node ≥ 22 (nvm), package manager: **pnpm** (pinned in root `package.json`
  `packageManager` field, enabled via `corepack enable pnpm`).
- Metro/monorepo: `node-linker=hoisted` (see root `.npmrc`) + `watchFolders` /
  `nodeModulesPaths` config in each app's `metro.config.js`.
- Android builds: JDK 21 (`$JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home`)
  + Android SDK (`ANDROID_HOME=/opt/homebrew/share/android-commandlinetools`,
  platform-tools, platforms;android-36, build-tools;36.0.0). Every Store app builds `arm64-v8a` only
  (`docs/toolchain.md`, "Android ABIs"); an x86_64 emulator needs `-PreactNativeArchitectures=x86_64`.
- iOS builds: Xcode + CocoaPods (`pod install` in `apps/netlens/ios`,
  `apps/open_tunnel_vpn/ios`).
- Local DB: `expo-sqlite` (pure FOSS): HomeNet's `netlens.db` and TunnelWall's node cache and
  relay history.

## Hard Architectural & OS Constraints — NetLens (NEVER VIOLATE)
1. **NO ARP TABLE SCRAPING:** Never read `/proc/net/arp`, never shell out to
   `ip neigh`. They fail with `EACCES` on Android 11+ and iOS. Host discovery
   is TCP-probe based only.
2. **TCP RST = HOST ALIVE:** In the TCP probe engine, `ECONNREFUSED` /
   `ConnectException` (connection refused) means the target IP is ONLINE and
   actively responded with a TCP RST. It MUST be classified as
   `isReachable = true` WITH the measured RTT. Only `SocketTimeoutException`
   (ETIMEDOUT) or `NoRouteToHostException` (EHOSTUNREACH/ENETUNREACH) means
   offline. This rule is enforced natively (Kotlin + Swift) and guarded by
   unit tests (`TcpProbeClassifierTest`).
3. **CONCURRENCY:** All subnet sweeps are bounded. Android: Kotlin
   `Semaphore(64)`. iOS: a fixed pool of 64 worker queues pulling from a shared
   cursor. Never launch 254 unthrottled socket operations simultaneously.
4. **MULTICAST LOCK:** On Android, always acquire `WifiManager.MulticastLock`
   before mDNS/SSDP discovery and release it in a `finally` block.
5. **F-DROID PURE FOSS:** Never add proprietary dependencies (no Firebase, no
   Google Play Services, no closed-source SDKs, no telemetry/crash-reporting).
   Audit licenses before adding any dependency (Expo, React Native,
   expo-modules: MIT).
6. **MODERN ANDROID APIS:** Use `ConnectivityManager.getActiveNetwork()` +
   `getLinkProperties()` for IP/Gateway detection. Never use deprecated
   `WifiManager.getConnectionInfo().ipAddress`.
7. **DEFAULT PROBE PORTS:** `[80, 443, 22, 445, 5353, 8080, 62078]` with a
   350 ms connect timeout per probe. Subnet sweeps are clamped to at most a
   `/24` around the host IP (NFR-1).

## Code Style & Workflow
- NetLens feature specs: `docs/netlens/PRD.md` (FR-1..FR-4, NFR-1..NFR-3
  acceptance criteria AC-1..AC-4), `docs/netlens/SPEC.md` (architecture,
  native module contracts, algorithms), `docs/netlens/PROMPTS.md` (phase
  prompts — execute one phase per session, strictly in order 1 → 4).
- Shared TS logic goes in `packages/core` (pure TypeScript, runnable from RN,
  Electron, or Node — no React/RN imports there).
- Native per-platform code lives in Expo local modules under the app
  (`apps/netlens/modules/netlens-core`) via Expo Modules API.
- Tests: TypeScript via `node --test` (type stripping, no Jest dependency).
  Native invariants via Gradle JVM unit tests
  (`:netlens-core:testDebugUnitTest`).

## Verification Commands (per phase; report ACTUAL output, never predicted)
```bash
pnpm test                       # all workspace package unit tests (TS)
pnpm typecheck                  # tsc --noEmit per package
# Native engine compile + unit tests:
cd apps/netlens/android && JAVA_HOME=$JAVA_HOME ./gradlew \
  :netlens-core:testDebugUnitTest :app:assembleDebug
cd apps/netlens/ios && xcodebuild -workspace NetLens.xcworkspace -scheme NetLens \
  -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' \
  -configuration Debug build CODE_SIGNING_ALLOWED=NO
# Native compile gate (TunnelWall):
cd apps/open_tunnel_vpn/android && JAVA_HOME=$JAVA_HOME ./gradlew \
  :open-tunnel-native:testDebugUnitTest :app:assembleDebug
# Native compile gate (Deputy):
cd apps/deputy/android && JAVA_HOME=$JAVA_HOME ./gradlew \
  :deputy-agent:testDebugUnitTest :app:assembleDebug
# Native compile gate (Strongroom):
cd apps/strongroom/android && JAVA_HOME=$JAVA_HOME ./gradlew \
  :strongroom-vault:testDebugUnitTest :app:assembleDebug
# Native compile gate (Inflow):
cd apps/inflow/android && JAVA_HOME=$JAVA_HOME ./gradlew \
  :inflow-core:testDebugUnitTest :app:assembleDebug
# Native compile gate (PDF Editor mobile; the Scan module's JVM tests):
cd apps/pdf-editor-mobile/android && JAVA_HOME=$JAVA_HOME ./gradlew \
  :pdf-scan:testDebugUnitTest :audio-chunks:testDebugUnitTest :nexus-links:testDebugUnitTest \
  :text-ocr:testDebugUnitTest :app:assembleDebug
# Native compile gate (Clipboard):
cd apps/clipboard/android && JAVA_HOME=$JAVA_HOME ./gradlew \
  :clipboard-core:testDebugUnitTest :app:assembleDebug
# Native compile gate (Store):
cd apps/store/android && JAVA_HOME=$JAVA_HOME ./gradlew \
  :store-installer:testDebugUnitTest :app:assembleDebug
# Native compile gate (Halo):
cd apps/halo/android && JAVA_HOME=$JAVA_HOME ./gradlew \
  :halo-engine:testDebugUnitTest :notch-island:testDebugUnitTest :app:assembleDebug
# Native compile gate (Design Editor mobile):
cd apps/design-editor-mobile/android && JAVA_HOME=$JAVA_HOME ./gradlew \
  :design-media:testDebugUnitTest :app:assembleDebug
# Sieve (Chrome extension; the e2e opens headless Chrome for Testing in a temporary profile):
pnpm --filter sieve build && pnpm --filter sieve test:e2e
node apps/sieve/test/perf.mjs   # about 10 minutes (one full run on 2026-11-08 took 9 min 48 s); allow up to 30 minutes, the hard timeout; real sites, needs the machine otherwise idle
# Electron apps (open real windows, so not part of `pnpm test`):
pnpm --filter pdf-editor-desktop test:e2e   # desktop + Electron + mobile-bridge suites
pnpm --filter design-editor test:e2e
# Chrome extension in real Chromium (build first; needs playwright-core, see its README):
pnpm --filter strongroom-extension build && pnpm --filter strongroom-extension test:e2e
# No Android SDK (cloud container): JVM-only check of a module's pure Kotlin, see tools/jvmcheck/README.md
/home/user/jvmcheck/run.sh <module>/android [TestClass]
# It compiles against Android stand-ins (tools/jvmcheck/stubs, signatures only, every method throws). The RESULT line ends in stubcalls=N: a test that reached a
# stand-in needs real Android, so list its file in tools/jvmcheck/exclude.txt (empty on 2026-12-02: every module reported stubcalls=0).
# Compile-only Android gate (no SDK needed): every module and every app's own android/app code against Robolectric's android-all (API 36),
# real expo-modules-core and react-android, and signature-only androidx stand-ins (tools/jvmcheck/android-stubs). Catches compile errors, runs no tests.
/home/user/jvmcheck/gate.sh --all <repo>      # or: gate.sh <module>/android … ; it prints GATE <name> errors=N per project
# Each module has fuzz suites (`*FuzzTest.kt`) among its JVM tests.
# Environment sanity:
pnpm run doctor                 # expo-doctor in every app that ships it (plain `pnpm doctor` is pnpm's own check, not this script)
```

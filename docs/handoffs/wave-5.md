# Wave 5: handoff

Wave 5 builds the last two ideas from `docs/ideas/round-3.md` that need no owner decision. Both were left out of Wave 4 only because Inflow and Deputy were busy then. The branch is `wave-5`, cut from `wave-4` at 569b3e24. Nothing is built yet: the 2026-12-02 session stopped at its context limit right after writing this brief.

## Scope

| Item | Apps | What |
|---|---|---|
| I11 "This Wi-Fi isn't trusted" before Pay | Inflow, Deputy (+ manifests) | Two places show one plain line: Inflow's Pay with Deputy button, and Deputy's confirmation gate for a payment. The line shows while TunnelWall's `shield` share says `on=1` and `untrusted_now=1`. It only informs and never blocks. |
| I12 Receipt round trip | Nexus, Inflow, app-link-contract, Store links map | After Nexus's confirmed "Match to Inflow", a new screen-first Inflow action `LINK_RECEIPT` asks the owner, then saves a link. The transaction then shows "Receipt in Nexus" and opens the receipt in Nexus. Inflow needs a schema bump. |

## Rulings

- **I11 reader rules:**
  - Read `shield` only through `AppLinkTarget.trustedProvider`, with a 2 s deadline, and validate the row.
  - Any refusal, missing provider, timeout or bad row means no line. It must never block or delay Pay or the gate.
  - Read only while the screen is shown, never in the background.
  - Add `<queries><package android:name="com.opentunnel.open_tunnel_vpn"/>` (TunnelWall's package; `com.haroon.opentunnel.applink` is only its provider authority) to both apps.
  - TunnelWall's provider must allow Inflow and Deputy as readers. Today it may serve only Halo, so check `packages/open-tunnel-core/src/shield-share.ts` and the TunnelWall provider.
  - Store `links-map.ts` gains the readers.
- **I11 in Deputy:** the line is outside the model's prompt. It is UI on the gate only, and the gate's decision logic is unchanged.
- **I12 action rules:**
  - `LINK_RECEIPT` is declared with `defineAction` in `packages/app-link-contract`, with fixture cases, like ADD_MEDICINE.
  - Inflow's activity checks `AppLinkActivityCaller` first, then the fingerprint, then shows a screen. It saves only on a tap.
  - It carries only an opaque Nexus item id and the matched transaction id. No amount and no shop text.
  - Nexus starts it only from its receipt screen, with `startActivityForResult` after `trustedActivity`.
  - "Receipt in Nexus" opens Nexus through an explicit intent after `trustedActivity`. If Nexus is gone, the row says so and offers removing the link.
  - The link coexists with Inflow's own screenshot receipts; both can show.
- **Schema:** the Inflow schema bump updates `tools/release/src/schemas.ts` and its migration tests.
- **Limits, same as Waves 1-4:**
  - No Android SDK here, and Google Maven is blocked.
  - Pure Kotlin goes through the JVM harness at `/home/user/jvmcheck/run.sh`; rebuild it if the container is new.
  - TS tests run normally.
  - Gates run in the worktree.
  - Commits are authored by the owner, with no Claude lines.
  - No push, release or phone.

## Works with the other apps

- **Gives:**
  - Inflow: a receipt link per transaction.
  - Deputy: nothing new.
- **Uses:**
  - TunnelWall's `shield` share.
  - Nexus's receipt items.
- **Channel:** I11 and I12 both use the existing AUTOPILOT channel.
- **Privacy:**
  - No Wi-Fi name or address crosses.
  - No amounts cross in `LINK_RECEIPT`.
  - Nothing starts without the owner's tap.
  - The lock screen is unchanged.

## Plan

Two agents in worktrees `/home/user/apps-hub-wt/w5-<name>` on branches `w5/<name>`, merged `--no-ff` into `wave-5`:
- **i11:** Inflow + Deputy + TunnelWall provider readers.
- **i12:** contract + Inflow + Nexus + Store.

Both touch Inflow (different files: the Pay row versus a new activity and schema). Run them in sequence, or give i12 the Inflow manifest and schema and i11 only the Pay UI.

Then:
1. Security review (opus) of both.
2. Fixes.
3. JVM harness on inflow-core, deputy-agent, open-tunnel-native and nexus-links.
4. `pnpm -r --no-bail test`, `pnpm typecheck` and `node --test tools/release/src/__tests__/*.test.ts`.
5. Docs pass: AGENTS.md, a phone-checks "Wave 5 (NOT RUN)" section, and the app handoffs.
6. Bundle.

## Still needs the owner (not in Wave 5)

- F12: scanning a 2FA QR code from a picture (Strongroom DESIGN §15.4).
- The Autonomous Browsing AI provider.
- Halo tiles and launcher shortcuts: a HyperOS phone check first.
- Whether to drop HomeNet's salted network ID from the export.

## Current state (2026-12-02, building in the same chat that wrote this brief)

- Agent brief for builders: `/tmp/claude-0/-home-user-apps-hub/db752e61-4761-5de6-9c8f-a6e8ce13360a/scratchpad/w5-common.md` (a copy of Wave 4's with the names changed). If that scratchpad is gone, Wave 4's handoff and this file's Rulings are enough.
- Worktrees made from `wave-5` at 8a1ed2f1: `/home/user/apps-hub-wt/w5-i11` (branch `w5/i11`) and `/home/user/apps-hub-wt/w5-i12` (branch `w5/i12`).
- File split so both run at once:
  - i12 owns Inflow's `AndroidManifest.xml`, its schema and store, and a new activity.
  - i11 owns only the Pay row UI in Inflow, plus Deputy and TunnelWall's provider. i11 sends the lead any Inflow manifest line it needs (the `<queries>` entry for `com.opentunnel.open_tunnel_vpn`), and the lead adds it at merge.
- Ledger: `w5-ledger.md` in the same scratchpad.

**Resume steps:**
1. For each of `w5/i11` and `w5/i12`, check `git log wave-5..w5/<n>`. If it has no commit, rebuild that item from Scope and Rulings.
2. Merge each into `wave-5`.
3. Then follow Plan steps 1-6 above.

**I11 review (2026-12-02):** no exploitable findings.
- **Important (still open):** Inflow's manifest needs the `com.opentunnel.open_tunnel_vpn` queries entry, or the line never shows. The lead adds it once w5/i12 is merged.
- **Minor, accepted and documented:** Deputy shows the line only on the in-app gate card. It is not on the notification's Approve or on the StopChip overlay.

**I12 merged; the Inflow manifest entry for TunnelWall is added (a07da173).** The I12 review (2026-12-02) found no Important issues. Three minors were sent to the i12 builder, together with "Remove link" while Nexus is installed. If `w5/i12` has no commit after ca7ff7ef, make these fixes:
- LinkReceiptActivity accepts only Nexus as the caller.
- Nexus re-checks Keep out just before Link in Inflow.
- A bank message that replaces an AI-only payment carries the receipt link over.

After those: full gates, the docs pass, then the bundle.

## Done (2026-12-02)

**Wave 5 is DONE.** I11 and I12 are merged, both reviews are fixed (I12 fix 183a4329, Inflow manifest a07da173), and the docs pass is 3bdc8d5b.

Gates in this worktree:
- `pnpm -r --no-bail test`: exit 0.
- `pnpm typecheck`: exit 0.
- Release tests: 74/0, with schemas.ts at Inflow v11.

JVM harness:

| Module | Result |
|---|---|
| inflow-core | 616/0 |
| deputy-agent | 148/0 |
| open-tunnel-native | 75/0 |
| nexus-links | 52/0 |
| store-installer | 24/0 |

Not compiled here:
- Inflow: LinkReceiptActivity.kt, SqlReceiptLinkStore.kt, InflowCoreModule.kt, InflowWifiModule.kt, android/ShieldWifi.kt, the manifest, and the v10 to v11 upgrade test (it needs sqlite).
- Deputy: DeputyAgentModule.kt, AgentRuntime.kt, android/ShieldWifi.kt, the manifest.
- TunnelWall: TunnelLinkProvider.kt and the manifest.

**Owner to-dos:**
- Run the Gradle gates on the Mac.
- Run the "Wave 5" phone checks.
- Release Inflow after TunnelWall: the shield readers need TunnelWall's new provider, and fail closed without it.

**Still needs the owner:** F12, the Autonomous Browsing AI provider, tiles and launcher shortcuts, and the HomeNet network ID.

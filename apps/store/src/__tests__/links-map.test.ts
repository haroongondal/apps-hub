import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as contract from '@apps-hub/app-link-contract';
import * as autopilot from '../../../../packages/autopilot-contract/src/index.ts';
import * as inflowShares from '../../../../packages/autopilot-contract/src/inflow-shares.ts';
import * as jarvisShares from '../../../../packages/autopilot-contract/src/jarvis-shares.ts';
import { ANDROID_PACKAGES } from '@apps-hub/store-manifest';
import { ACTION_LINKS, ALL_LINKS, APP_NAMES, SHARE_LINKS, appName, installedApps, shareKey, switchApps, viewLink } from '../links-map.ts';

const isShare = (v: unknown): v is { authority: string; path: string } =>
  typeof v === 'object' && v !== null && typeof (v as { authority?: unknown }).authority === 'string' && typeof (v as { path?: unknown }).path === 'string' && Array.isArray((v as { columns?: unknown }).columns);
const isAction = (v: unknown): v is { name: string; screen: boolean } =>
  typeof v === 'object' && v !== null && typeof (v as { name?: unknown }).name === 'string' && typeof (v as { screen?: unknown }).screen === 'boolean' && 'extras' in v;

// Shares and actions the two contract packages declare today. A HomeNet home_now share may or may not
// be declared yet; either way the table lists it, so this only checks that nothing declared is missing.
function declared() {
  const shares = new Set<string>();
  const actions = new Set<string>();
  for (const id of Object.keys(contract.HEALTH_AUTHORITIES)) {
    const s = contract.appHealthShare(id as contract.HealthAppId);
    shares.add(shareKey(s.authority, s.path));
  }
  for (const mod of [contract, autopilot, inflowShares, jarvisShares] as Record<string, unknown>[]) {
    for (const v of Object.values(mod)) {
      if (isShare(v)) shares.add(shareKey(v.authority, v.path));
      else if (isAction(v)) actions.add(v.name);
    }
  }
  actions.add(contract.CHANGED_PING.action);
  return { shares, actions };
}

test('the contract packages declare something to cover (guards the enumeration itself)', () => {
  const { shares, actions } = declared();
  assert.ok(shares.size >= 15, `only ${shares.size} shares found`);
  assert.ok(shares.has('com.haroon.inflow.autopilot/suggestions') && shares.has('com.haroon.inflow.autopilot/debits'));
  assert.ok(actions.has(contract.PROPOSE_TASK.name) && actions.has(contract.ADD_TODO.name) && actions.has(contract.CHANGED_PING.action));
});

test('every share and action the contract packages declare is in the table', () => {
  const { shares, actions } = declared();
  const listedShares = new Set(SHARE_LINKS.map((l) => shareKey(l.authority, l.path)));
  const listedActions = new Set(ACTION_LINKS.map((l) => l.key));
  for (const s of shares) assert.ok(listedShares.has(s), `share ${s} is declared but not in links-map.ts`);
  for (const a of actions) assert.ok(listedActions.has(a), `action ${a} is declared but not in links-map.ts`);
});

test('the table has one health row per app the contract knows, on the contract authority', () => {
  const health = SHARE_LINKS.filter((l) => l.path === 'health' && l.switches.length === 0);
  assert.deepEqual(health.map((l) => l.provider).sort(), Object.keys(contract.HEALTH_AUTHORITIES).sort());
  for (const l of health) {
    assert.equal(l.authority, contract.HEALTH_AUTHORITIES[l.provider as contract.HealthAppId]);
    assert.deepEqual(l.switches, []);
    assert.deepEqual(l.readers, ['store']);
  }
});

test('home_now is listed for TunnelWall behind the HomeNet switch, whether or not the contract declares it yet', () => {
  const l = SHARE_LINKS.find((x) => x.path === 'home_now');
  assert.ok(l);
  assert.equal(l.provider, 'netlens');
  assert.deepEqual(l.readers, ['open-tunnel']);
  assert.deepEqual(l.switches.map((x) => x.name), ['Share with my other Haroon apps', "Tell my other apps when I'm on my home Wi-Fi"]);
});

test('no duplicate keys, every app id and package is known, and every shared-on-switch share names a switch', () => {
  // A share read by two apps under different switches has one entry per reader group, so the key includes the readers.
  const keys = ALL_LINKS.map((l) => (l.kind === 'share' ? `${shareKey(l.authority, l.path)} ${l.readers.join(',')}` : l.key));
  assert.equal(new Set(keys).size, keys.length);
  for (const l of ALL_LINKS) {
    const ids = l.kind === 'share' ? [l.provider, ...l.readers, ...l.switches.map((s) => s.app)] : [l.target, ...l.starters];
    for (const id of ids) assert.ok(Object.hasOwn(APP_NAMES, id) && Object.hasOwn(ANDROID_PACKAGES, id), id);
    if (l.kind === 'share' && l.path !== 'health') assert.ok(l.switches.length > 0 || l.switches.every((x) => x.app !== l.provider) && l.note, l.path);
  }
  for (const a of ACTION_LINKS) assert.equal(a.asksFirst, !['CHANGED', 'OPEN_JARVIS'].includes(a.name));
});

test('viewLink says who, which switches, and what is not installed', () => {
  const installed = installedApps((pkg) => pkg === 'com.haroon.inflow');
  assert.equal(installed.store, true);
  assert.equal(installed.inflow, true);
  assert.equal(installed['pdf-editor'], false);
  const asks = SHARE_LINKS.find((l) => l.path === 'ask_items')!;
  const v = viewLink(asks, installed);
  assert.equal(v.who, 'From Inflow. Read by Nexus.');
  assert.deepEqual(v.switchLines, ['Inflow shares it only while on: Let Nexus read my messages', 'Nexus reads it only while on: Inflow messages (Ask my life)']);
  assert.deepEqual(v.missing, ['Nexus']);
  assert.deepEqual(viewLink(SHARE_LINKS[0]!, installed).switchLines, ['Always on']);
  const todo = viewLink(ACTION_LINKS.find((a) => a.name === 'ADD_TODO')!, installed);
  assert.match(todo.switchLines[0]!, /^Asks you first/);
  assert.match(viewLink(ACTION_LINKS.find((a) => a.name === 'CHANGED')!, installed).switchLines[0]!, /^No screen/);
  assert.match(viewLink(ACTION_LINKS.find((a) => a.name === 'ASK_NEXUS')!, installed).switchLines[0]!, /^Asks you first: Nexus/);
  // Jarvis starts to listen on that one tap, so the usual "does nothing until you tap" would be untrue.
  assert.deepEqual(viewLink(ACTION_LINKS.find((a) => a.name === 'OPEN_JARVIS')!, installed).switchLines, ['Starts to listen as soon as it opens. No text or screen of the app you were in goes with it']);
});

// The other direction: what each app's own code reads. A reader the table leaves out makes the "What your apps share"
// screen say less than really crosses (Halo reads TunnelWall's health row; Deputy reads the message a reply is about).
const APPS_DIR = join(import.meta.dirname, '../../..');
const src = (rel: string) => readFileSync(join(APPS_DIR, rel), 'utf8');
const all = (text: string, re: RegExp) => [...text.matchAll(re)];

function readsInCode(): { reader: string; key: string; file: string }[] {
  const out: { reader: string; key: string; file: string }[] = [];
  const add = (reader: string, file: string, authority: string, path: string) => out.push({ reader, key: shareKey(authority, path), file });

  const halo = 'halo/modules/halo-engine/android/src/main/java/expo/modules/haloengine/core/LinkShares.kt';
  for (const m of all(src(halo), /ReadShare\(\s*"[^"]*",\s*"([^"]+)",\s*"([^"]+)"/g)) add('halo', halo, m[1]!, m[2]!);

  const briefing = 'inflow/modules/inflow-core/android/src/main/java/expo/modules/inflowcore/core/BriefingReaders.kt';
  for (const m of all(src(briefing), /"content:\/\/([a-z.]+)\/(\w+)"/g)) add('inflow', briefing, m[1]!, m[2]!);

  // `const val AUTHORITY = "…"` with `content://$AUTHORITY/<path>`, a `PATH` const, or `row("<path>/…")`.
  const constReads = (reader: string, file: string) => {
    const text = src(file);
    const authority = /const val AUTHORITY = "([^"]+)"/.exec(text)?.[1];
    assert.ok(authority, `${file}: no AUTHORITY`);
    const paths = [
      ...all(text, /content:\/\/\$AUTHORITY\/(\w+)/g).map((m) => m[1]!),
      ...all(text, /const val PATH = "(\w+)"/g).map((m) => m[1]!),
      ...all(text, /row\("(\w+)\//g).map((m) => m[1]!),
    ];
    assert.ok(paths.length > 0, `${file}: no path read`);
    for (const p of paths) add(reader, file, authority, p);
  };
  constReads('inflow', 'inflow/modules/inflow-core/android/src/main/java/expo/modules/inflowcore/core/ShieldRead.kt');
  constReads('deputy', 'deputy/modules/deputy-agent/android/src/main/java/expo/modules/deputyagent/core/ShieldRead.kt');
  constReads('deputy', 'deputy/modules/deputy-agent/android/src/main/java/expo/modules/deputyagent/android/RunSuggestionActivity.kt');
  constReads('open-tunnel', 'open_tunnel_vpn/modules/open-tunnel-native/android/src/main/java/expo/modules/opentunnelnative/HomeNowRead.kt');

  const nexus = 'pdf-editor-mobile/modules/nexus-links/android/src/main/java/expo/modules/nexuslinks/core/Readers.kt';
  const nexusText = src(nexus);
  const inflowConst = /private const val INFLOW = "([^"]+)"/.exec(nexusText)?.[1];
  assert.ok(inflowConst);
  for (const m of all(nexusText, /Spec\((?:"([^"]+)"|INFLOW), "(\w+)"/g)) add('pdf-editor', nexus, m[1] ?? inflowConst, m[2]!);
  return out;
}

test('every share an app reads in its own code lists that app as a reader', () => {
  const reads = readsInCode();
  assert.ok(reads.length >= 15, `only ${reads.length} reads found`);
  for (const r of reads) {
    const links = SHARE_LINKS.filter((l) => shareKey(l.authority, l.path) === r.key);
    assert.ok(links.length > 0, `${r.file} reads ${r.key}, which links-map.ts does not list`);
    assert.ok(links.some((l) => l.readers.includes(r.reader)), `${r.file}: ${appName(r.reader)} reads ${r.key}, but links-map.ts lists only ${links.flatMap((l) => l.readers).join(', ')}`);
  }
});

// Halo reads TunnelWall's health row only while its red pulse is on (LinkReads in LinkReadLoop.kt reads it under shieldPulse), so its entry
// names that switch instead of sitting with the always-on rows Store reads.
test("Halo's read of TunnelWall's health row is behind Halo's red-pulse switch", () => {
  const rows = SHARE_LINKS.filter((l) => l.authority === 'com.haroon.opentunnel.applink' && l.path === 'health');
  assert.deepEqual(rows.map((l) => [l.readers, l.switches]), [
    [['store'], []],
    [['halo'], [{ app: 'halo', name: 'Red pulse when a network may not be safe' }]],
  ]);
  const reads = src('halo/modules/halo-engine/android/src/main/java/expo/modules/haloengine/core/LinkReadLoop.kt');
  assert.match(reads, /tunnelSeenAt = if \(l\.shieldPulse\)/);
});

// S4: the screen speaks in sentences, not contract names, and offers the app that holds each switch.
test('S4: rows are plain sentences with a way to each switch', () => {
  for (const l of ALL_LINKS) assert.doesNotMatch(l.title, /state only|carries no data|_| share\b/i, l.title);
  const asks = SHARE_LINKS.find((l) => l.path === 'ask_items')!;
  assert.deepEqual(switchApps(asks, installedApps(() => true)), ['inflow', 'pdf-editor']);
  assert.deepEqual(switchApps(asks, installedApps((pkg) => pkg === 'com.haroon.inflow')), ['inflow']);
  assert.deepEqual(switchApps(SHARE_LINKS[0]!, installedApps(() => true)), []);
  const screen = src('store/src/LinksScreen.tsx');
  assert.doesNotMatch(screen, /link\.path\.replace|link\.name/);
  assert.match(screen, /StoreInstaller\.openApp\(androidPackageFor\(id\)!\)/);
});

// What each sharing app's own provider does. A row must not promise a lock the code does not have.
const row = (path: string, reader?: string) => SHARE_LINKS.find((l) => l.path === path && (!reader || l.readers.includes(reader)))!;
const own = (l: (typeof SHARE_LINKS)[number]) => l.switches.filter((x) => x.app === l.provider).map((x) => x.name);

test("each row names every switch of the sharing app's own, and says when there is none or no check on who asks", () => {
  assert.deepEqual(own(row('suggestions')), []);
  assert.deepEqual(own(row('items')), []);
  assert.deepEqual(own(row('briefing')), ['Show my morning briefing in Halo']);
  for (const path of ['money_total', 'coming_up']) assert.deepEqual(own(row(path)), ['Let Jarvis read my totals and dates'], path);
  assert.deepEqual(own(row('broker_reading')), ['Let Jarvis show my broker account']);
  // Inflow's owner can choose "Without"; the broker account always needs the finger.
  for (const path of ['money_total', 'coming_up']) assert.match(row(path).title, /Shown after your fingerprint, unless you chose "Without" in Inflow; sent to no AI$/, path);
  assert.match(row('broker_reading').title, /Shown after your fingerprint, sent to no AI by Jarvis$/);
  assert.deepEqual(own(row('who_is_home')), ['Tell me who is home', 'Share with my other Haroon apps']);
  assert.deepEqual(own(row('new_devices')), ['Tell me when a new device joins', 'Share with my other Haroon apps']);
  assert.deepEqual(own(row('home_now')), ['Share with my other Haroon apps', "Tell my other apps when I'm on my home Wi-Fi"]);
  assert.deepEqual(SHARE_LINKS.filter((l) => l.anyApp).map((l) => l.path).sort(), ['expiry', 'health', 'home_now', 'new_devices', 'suggestions', 'today', 'waiting', 'who_is_home']);
  assert.ok(row('waiting').switches.some((x) => x.app === 'halo'), 'Halo reads Deputy only while a waiting switch is on');
  for (const path of ['ask_items', 'runs', 'pinned']) assert.match(row(path).title, /Gemini/, path);
  const lines = viewLink(row('suggestions'), installedApps(() => true)).switchLines.join(' ');
  assert.match(lines, /Inflow has no switch for this/);
  assert.match(lines, /any other of your apps that asked/);
  assert.doesNotMatch(src('store/src/LinksScreen.tsx'), /every switch listed|Both switches must be on|May be read/);
});

test('every switch a row names is worded as its app words it', () => {
  const dirs: Record<string, string> = { netlens: 'netlens', 'open-tunnel': 'open_tunnel_vpn', deputy: 'deputy', strongroom: 'strongroom', inflow: 'inflow', 'pdf-editor': 'pdf-editor-mobile', clipboard: 'clipboard', halo: 'halo' };
  const read = (dir: string): string => readdirSync(join(APPS_DIR, dir), { withFileTypes: true }).map((e) =>
    ['node_modules', 'android', '__tests__'].includes(e.name) ? '' : e.isDirectory() ? read(`${dir}/${e.name}`) : /\.tsx?$/.test(e.name) ? src(`${dir}/${e.name}`) : '').join('\n');
  for (const l of SHARE_LINKS) {
    for (const x of l.switches) {
      const text = read(dirs[x.app]!).replaceAll("\\'", "'");
      for (const name of x.name.replace(' (Ask my life)', '').split(/, | or (?=Waiting)/)) assert.ok(text.includes(name), `${x.app}: ${name}`);
    }
  }
});

// The CHANGED row opens nothing, so the group above it cannot say that each row opens a screen.
test("the actions footer allows for the row with no screen", () => {
  const screen = src("store/src/LinksScreen.tsx");
  assert.doesNotMatch(screen, /only opens a screen/);
  assert.match(screen, /One marked No screen only sends a signal/);
});

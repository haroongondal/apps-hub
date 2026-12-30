// Cross-app wiring, read from the source of every app: each share's provider, each action's activity, the CHANGED ping, the
// extras specs every sender and receiver copies into Kotlin, and the <queries> entries the reader and sender rules need.
// Each app binds its own side to a fixture; this file checks that the sides of different apps meet.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { ASK_NEXUS, ADD_FACE, ADD_MEDICINE, ADD_TODO, ADD_TODOS, auditManifest, CHANGED_PING, HEALTH_AUTHORITIES, LINK_PERMISSION, LINK_RECEIPT, OPEN_JARVIS, PROPOSE_TASK, SIBLING_PACKAGES } from '../index.ts';
import type { Action, ExtraSpec } from '../index.ts';

const repo = path.resolve(import.meta.dirname, '../../../..');
const read = (file: string) => fs.readFileSync(file, 'utf8');
const rel = (file: string) => path.relative(repo, file);

// Release app id to folder under apps/; the Store serves no share but reads every health row.
const APPS: Record<string, string> = {
  netlens: 'netlens',
  'open-tunnel': 'open_tunnel_vpn',
  deputy: 'deputy',
  strongroom: 'strongroom',
  inflow: 'inflow',
  'pdf-editor': 'pdf-editor-mobile',
  clipboard: 'clipboard',
  halo: 'halo',
  'design-editor': 'design-editor-mobile',
  'ai-hub': 'ai-hub',
  store: 'store',
};
const PACKAGES: Record<string, string> = { ...SIBLING_PACKAGES, store: 'com.haroon.store' };
const ACTIONS: Action<Record<string, ExtraSpec>>[] = [PROPOSE_TASK, ADD_TODO, ADD_TODOS, ADD_MEDICINE, LINK_RECEIPT, ADD_FACE, OPEN_JARVIS, ASK_NEXUS];
const SKIP = new Set(['node_modules', 'build', '.gradle', '.cxx', 'ios', '__tests__', 'test', 'androidTest', '.expo', 'dist']);

function walk(dir: string, keep: (name: string) => boolean, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, keep, out);
    else if (keep(e.name)) out.push(full);
  }
  return out;
}

const appDir = (id: string) => path.join(repo, 'apps', APPS[id]);
/** Kotlin and TypeScript an app ships (tests and the copied guard folder left out: they name every sibling). */
// The Store's links-map.ts only describes every link for a screen; it reaches nothing.
const sources = (id: string) =>
  walk(appDir(id), (n) => /\.(kt|ts|tsx)$/.test(n) && !n.endsWith('.d.ts') && n !== 'links-map.ts').filter((f) => !f.includes(`${path.sep}applink${path.sep}`));
const kotlin = (id: string) => sources(id).filter((f) => f.endsWith('.kt'));
const code = (id: string) => sources(id).map(read).join('\n');

const workspacePackages = Object.fromEntries(
  fs.readdirSync(path.join(repo, 'packages')).filter((d) => fs.existsSync(path.join(repo, 'packages', d, 'package.json')))
    .map((d) => [JSON.parse(read(path.join(repo, 'packages', d, 'package.json'))).name as string, path.join(repo, 'packages', d)]),
);
const uncomment = (xml: string) => xml.replace(/<!--[\s\S]*?-->/g, '');
/** Without comments and without <queries> blocks, whose <provider> and <intent> entries only ask to see another app. */
const components = (xml: string) => uncomment(xml).replace(/<queries>[\s\S]*?<\/queries>/g, '');
/** The app's own manifests plus those of the workspace packages it depends on (Gradle merges them into the app). */
function manifests(id: string): string[] {
  const own = walk(appDir(id), (n) => n === 'AndroidManifest.xml').filter((f) => !f.includes(`${path.sep}debug${path.sep}`));
  const deps = JSON.parse(read(path.join(appDir(id), 'package.json'))).dependencies ?? {};
  const linked = Object.keys(deps).filter((d) => workspacePackages[d]).flatMap((d) => walk(path.join(workspacePackages[d], 'android'), (n) => n === 'AndroidManifest.xml'));
  return [...own, ...linked];
}
const ownManifests = (id: string) => walk(appDir(id), (n) => n === 'AndroidManifest.xml').filter((f) => !f.includes(`${path.sep}debug${path.sep}`));

interface Tag { tag: string; attrs: Record<string, string>; body: string; file: string }
/** Elements named `tag` with their attributes and inner text (a small scanner, enough for these manifests). */
function elements(file: string, tag: string): Tag[] {
  const xml = tag === 'queries' ? uncomment(read(file)) : components(read(file));
  const out: Tag[] = [];
  for (const m of xml.matchAll(new RegExp(`<${tag}(?=[\\s/>])((?:"[^"]*"|[^>"])*?)(/?)>`, 'g'))) {
    const attrs = Object.fromEntries([...m[1].matchAll(/[\w.-]+:([\w.-]+)\s*=\s*"([^"]*)"/g)].map((a) => [a[1], a[2]]));
    let body = '';
    if (!m[2]) {
      const end = xml.indexOf(`</${tag}>`, m.index);
      body = end < 0 ? '' : xml.slice(m.index + m[0].length, end);
    }
    out.push({ tag, attrs, body, file });
  }
  return out;
}

const OWN_AUTHORITY: Record<string, string> = { ...HEALTH_AUTHORITIES };
const AUTHORITY_OWNER: Record<string, string> = Object.fromEntries(Object.entries(HEALTH_AUTHORITIES).map(([id, a]) => [a, id]));
const LINK_AUTHORITY = /com\.haroon\.[a-z]+\.applink\b|com\.haroon\.inflow\.autopilot\b/g;
const ACTION_LITERAL = /com\.haroon\.[a-z]+\.action\.[A-Z][A-Z_]*/g;

/** The release id of the app an action belongs to, by its package: AI hub's is `ai-hub`, not `aihub`. */
const targetOf = (action: { name: string }) => Object.keys(PACKAGES).find((k) => action.name.startsWith(`${PACKAGES[k]}.action.`));

/** The Jarvis button: its action is named in ai-hub-client alone, which also checks AI hub before it starts it. */
const usesJarvisLink = (id: string) => /\bjarvisLink\b/.test(code(id));

/** The sibling apps `id` reads from (another app's link authority in its code) or starts (another app's action, or the ping). */
function reaches(id: string): { reads: Set<string>; starts: Set<string> } {
  const text = code(id);
  const reads = new Set([...text.matchAll(LINK_AUTHORITY)].map((m) => AUTHORITY_OWNER[m[0]] ?? `unknown authority ${m[0]}`).filter((o) => o !== id));
  const starts = new Set<string>();
  for (const m of text.matchAll(ACTION_LITERAL)) {
    const action = ACTIONS.find((a) => a.name === m[0]);
    const target = action && targetOf(action);
    if (!target) starts.add(`unknown action ${m[0]}`);
    else if (target !== id) starts.add(target);
  }
  if (id !== 'halo' && text.includes(CHANGED_PING.action)) starts.add('halo');
  if (usesJarvisLink(id)) starts.add('ai-hub');
  return { reads, starts };
}

test('the scan finds the links it should (guards the source walk itself)', () => {
  assert.deepEqual([...reaches('halo').reads].sort(), ['deputy', 'inflow', 'netlens', 'open-tunnel']);
  assert.deepEqual([...reaches('pdf-editor').reads].sort(), ['clipboard', 'deputy', 'inflow']);
  assert.deepEqual([...reaches('pdf-editor').starts].sort(), ['ai-hub', 'deputy', 'inflow']);
  assert.deepEqual([...reaches('ai-hub').reads].sort(), ['deputy', 'inflow'], "Jarvis reads Inflow, Deputy's reading of the broker app, and no other app");
  assert.deepEqual([...reaches('ai-hub').starts].sort(), ['deputy', 'inflow', 'pdf-editor']);
  assert.deepEqual([...reaches('inflow').reads].sort(), ['deputy', 'netlens', 'open-tunnel', 'pdf-editor', 'strongroom']);
  assert.ok(manifests('inflow').some((f) => f.includes('ai-hub-client')), 'the app manifests include a linked workspace package');
});

test('every module manifest in every app passes the link audit (Deputy has its one grandfathered headless activity)', () => {
  const RUN = 'expo.modules.deputyagent.android.RunSuggestionActivity';
  for (const id of Object.keys(APPS)) {
    for (const file of ownManifests(id)) assert.deepEqual(auditManifest(read(file), { allowHeadless: id === 'deputy' ? [RUN] : [] }), [], rel(file));
  }
});

test('each link authority is served by exactly one exported provider, in the app it belongs to, behind the link permission on read and write', () => {
  const providers = Object.keys(APPS).flatMap((id) => ownManifests(id).flatMap((f) => elements(f, 'provider').map((p) => ({ id, p }))));
  for (const [owner, authority] of Object.entries(HEALTH_AUTHORITIES)) {
    const found = providers.filter(({ p }) => (p.attrs.authorities ?? '').split(';').includes(authority));
    assert.equal(found.length, 1, `${authority} is declared by ${found.length} providers`);
    const { id, p } = found[0];
    assert.equal(id, owner, `${authority} is declared in apps/${APPS[id]}`);
    assert.equal(p.attrs.exported, 'true', authority);
    assert.equal(p.attrs.readPermission ?? p.attrs.permission, LINK_PERMISSION, authority);
    assert.equal(p.attrs.writePermission ?? p.attrs.permission, LINK_PERMISSION, authority);
    assert.notEqual(p.attrs.grantUriPermissions, 'true', authority);
  }
  // No app declares a link-shaped authority the contract does not know.
  for (const { p } of providers) {
    for (const a of (p.attrs.authorities ?? '').split(';')) if (/\.applink$|\.autopilot$/.test(a)) assert.ok(AUTHORITY_OWNER[a], `unknown link authority ${a} in ${rel(p.file)}`);
  }
});

/** The body of `fun name(` in a Kotlin class text, up to the matching brace (or the `= expression` line). */
function fnBody(text: string, name: string): string | null {
  const m = new RegExp(`override fun ${name}\\(`).exec(text);
  if (!m) return null;
  let i = m.index;
  let depth = 0;
  // skip the parameter list
  for (; i < text.length; i++) {
    if (text[i] === '(') depth++;
    else if (text[i] === ')' && --depth === 0) break;
  }
  const rest = text.slice(i + 1);
  const open = rest.search(/[{=]/);
  if (rest[open] === '=') return rest.slice(open, rest.indexOf('\n', open));
  depth = 0;
  for (let j = open; j < rest.length; j++) {
    if (rest[j] === '{') depth++;
    else if (rest[j] === '}' && --depth === 0) return rest.slice(open + 1, j);
  }
  return null;
}

const firstStatements = (body: string) => body.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('//'));
const CONTEXT_LINE = /^val \w+ = context( \?: throw SecurityException\("[^"]*"\))?$/;

test('every link provider runs the caller check first in query, is read-only, and overrides nothing that skips the permission', () => {
  let checked = 0;
  for (const id of Object.keys(APPS)) {
    for (const file of ownManifests(id)) {
      for (const p of elements(file, 'provider')) {
        if (!(p.attrs.authorities ?? '').split(';').some((a) => AUTHORITY_OWNER[a])) continue;
        const simple = (p.attrs.name ?? '').split('.').pop()!;
        const moduleDir = path.dirname(path.dirname(path.dirname(file)));
        const candidates = walk(moduleDir, (n) => n === `${simple}.kt`).filter((f) => new RegExp(`class ${simple}\\b[^{]*:\\s*ContentProvider\\(\\)`).test(read(f)));
        assert.equal(candidates.length, 1, `provider class ${simple} for ${rel(file)}`);
        const text = read(candidates[0]);
        const who = rel(candidates[0]);
        const guard = /AppLinkCaller\.allowed\(|requireSibling\(\)/;
        const query = firstStatements(fnBody(text, 'query') ?? '');
        const first = query.find((l) => !CONTEXT_LINE.test(l));
        assert.match(first ?? '', guard, `${who}: query must check the caller before anything else, starts with ${JSON.stringify(first)}`);
        if (/requireSibling\(\)/.test(first ?? '')) assert.match(fnBody(text, 'requireSibling') ?? text.slice(text.indexOf('fun requireSibling')), /AppLinkCaller\.allowed\(/, who);
        assert.match(text, /import [\w.]+\.applink\.AppLinkCaller\b/, `${who} uses its own copy of AppLinkCaller`);
        for (const fn of ['insert', 'delete']) assert.match(fnBody(text, fn) ?? '', /^= throw UnsupportedOperationException/, `${who}: ${fn} must throw`);
        const update = fnBody(text, 'update') ?? '';
        // Inflow's legacy `update` on suggestions/# (README, "Reference host") is the one write path; it checks the caller first.
        if (id === 'inflow') assert.match(firstStatements(update)[0] ?? '', guard, `${who}: update must check the caller first`);
        else assert.match(update, /^= throw UnsupportedOperationException/, `${who}: update must throw`);
        for (const fn of ['call', 'openFile', 'openAssetFile', 'openTypedAssetFile', 'applyBatch', 'bulkInsert', 'refresh']) {
          assert.equal(fnBody(text, fn), null, `${who} overrides ${fn}, which the manifest permission does not fully cover`);
        }
        checked++;
      }
    }
  }
  assert.equal(checked, Object.keys(HEALTH_AUTHORITIES).length);
});

// An exported receiver can be sent an explicit broadcast by any app: the intent filter does not apply to it, and only a broadcast
// that names a protected action is refused to a third-party sender. So a receiver without a permission may listen only to protected
// system broadcasts, one that takes SMS needs BROADCAST_SMS (as Inflow's does), and each one checks the action before anything else.
const PROTECTED_WITHOUT_PERMISSION = new Set([
  'android.intent.action.BOOT_COMPLETED',
  'android.intent.action.LOCKED_BOOT_COMPLETED',
  'android.intent.action.MY_PACKAGE_REPLACED',
]);
const SMS_RECEIVED = 'android.provider.Telephony.SMS_RECEIVED';

test('every exported receiver is guarded: protected system broadcasts or a permission, SMS behind BROADCAST_SMS, and the action checked first', () => {
  let checked = 0;
  for (const id of Object.keys(APPS)) {
    for (const file of ownManifests(id)) {
      for (const r of elements(file, 'receiver')) {
        const filters = /<intent-filter\b/.test(r.body);
        if (r.attrs.exported !== 'true' && !(r.attrs.exported === undefined && filters)) continue;
        const simple = (r.attrs.name ?? '').split('.').pop()!;
        const actions = [...r.body.matchAll(/<action\b[^>]*android:name="([^"]+)"/g)].map((m) => m[1]);
        const where = `${simple} in ${rel(file)}`;
        assert.ok(actions.length > 0, `${where} is exported with no action to listen to`);
        if (actions.includes(SMS_RECEIVED)) assert.equal(r.attrs.permission, 'android.permission.BROADCAST_SMS', `${where} takes SMS from any app`);
        if (!r.attrs.permission) for (const a of actions) assert.ok(PROTECTED_WITHOUT_PERMISSION.has(a), `${where} listens to ${a} with no permission`);
        const moduleDir = path.dirname(path.dirname(path.dirname(file)));
        const candidates = walk(moduleDir, (n) => n === `${simple}.kt`).filter((f) => new RegExp(`class ${simple}\\b[^{]*:\\s*BroadcastReceiver\\(\\)`).test(read(f)));
        assert.equal(candidates.length, 1, `receiver class ${simple} for ${rel(file)}`);
        const first = firstStatements(fnBody(read(candidates[0]), 'onReceive') ?? '')[0] ?? '';
        assert.match(first, /^if \(intent\.action [!=]= /, `${rel(candidates[0])}: onReceive must check the action first, starts with ${JSON.stringify(first)}`);
        checked++;
      }
    }
  }
  assert.ok(checked >= 5, `only ${checked} exported receivers found (guards the scan itself)`);
});

test('each action is declared by exactly one activity, in its target app, exported behind the permission, and checks its caller first', () => {
  for (const action of ACTIONS) {
    const found = Object.keys(APPS).flatMap((id) => ownManifests(id).flatMap((f) => elements(f, 'activity').filter((a) => a.body.includes(`"${action.name}"`)).map((a) => ({ id, a }))));
    assert.equal(found.length, 1, `${action.name} has ${found.length} activities`);
    const { id, a } = found[0];
    assert.equal(id, targetOf(action), `${action.name} is declared in apps/${APPS[id]}`);
    assert.equal(a.attrs.exported, 'true', action.name);
    assert.equal(a.attrs.permission, LINK_PERMISSION, action.name);
    assert.doesNotMatch(a.attrs.theme ?? '', /NoDisplay|Translucent/, action.name);
    for (const other of ['service', 'receiver', 'activity-alias']) {
      for (const f of Object.keys(APPS).flatMap(ownManifests)) assert.ok(!elements(f, other).some((e) => e.body.includes(`"${action.name}"`)), `${other} with ${action.name} in ${rel(f)}`);
    }
    const simple = (a.attrs.name ?? '').split('.').pop()!;
    const files = kotlin(id).filter((f) => new RegExp(`class ${simple}\\b`).test(read(f)));
    assert.equal(files.length, 1, simple);
    const body = firstStatements(fnBody(read(files[0]), 'onCreate') ?? '');
    assert.match(body[0] ?? '', /^super\.onCreate\(/, `${simple}.onCreate`);
    assert.match(body[1] ?? '', /^if \(!AppLinkActivityCaller\.allowed\(this\)\)/, `${simple}.onCreate must check the caller right after super.onCreate`);
  }
});

const KOTLIN_TYPE: Record<string, ExtraSpec['type']> = { STRING: 'string', STRING_ARRAY: 'stringArray', LONG: 'long' };

/** Every `"key" to ExtraSpec(...)` map in a Kotlin file, each tied to the nearest action string written above it. */
function kotlinSpecs(file: string): { action: string; spec: Record<string, ExtraSpec> }[] {
  const text = read(file);
  const consts = Object.fromEntries([...text.matchAll(/const val ([A-Z_]+) = (\d+)\b/g)].map((m) => [m[1], Number(m[2])]));
  const out: { action: string; spec: Record<string, ExtraSpec> }[] = [];
  for (const block of text.matchAll(/mapOf\(\s*\n((?:\s*"\w+" to (?:AppLinkGuard\.)?ExtraSpec\([^)]*\),?\s*\n)+)\s*\)/g)) {
    const before = [...text.slice(0, block.index).matchAll(ACTION_LITERAL)];
    const action = before.at(-1)?.[0] ?? '(none)';
    const spec: Record<string, ExtraSpec> = {};
    for (const e of block[1].matchAll(/"(\w+)" to (?:AppLinkGuard\.)?ExtraSpec\((?:AppLinkGuard\.)?ExtraType\.(\w+)((?:,\s*\w+\s*=\s*\w+)*)\)/g)) {
      const s: Record<string, unknown> = { type: KOTLIN_TYPE[e[2]] ?? e[2] };
      for (const kv of e[3].matchAll(/(\w+)\s*=\s*(\w+)/g)) s[kv[1]] = kv[1] === 'required' ? kv[2] === 'true' : (consts[kv[2]] ?? Number(kv[2]));
      spec[e[1]] = s as unknown as ExtraSpec;
    }
    out.push({ action, spec });
  }
  return out;
}

test('every Kotlin copy of an action extras spec, sender or receiver, equals the contract', () => {
  const seen: string[] = [];
  for (const id of Object.keys(APPS)) {
    for (const file of kotlin(id).filter((f) => read(f).includes('ExtraSpec('))) {
      const specs = kotlinSpecs(file);
      const entries = (read(file).match(/ExtraSpec\(/g) ?? []).length;
      assert.equal(specs.reduce((n, s) => n + Object.keys(s.spec).length, 0), entries, `${rel(file)}: an ExtraSpec the scan did not read`);
      for (const { action, spec } of specs) {
        const contract = ACTIONS.find((a) => a.name === action);
        assert.ok(contract, `${rel(file)}: spec for unknown action ${action}`);
        assert.deepEqual(spec, contract.extras, `${rel(file)} ${action}`);
        seen.push(`${id} ${action}`);
      }
    }
  }
  // Senders: HomeNet, Inflow, Nexus, Design Editor and AI hub to Deputy; Clipboard, Nexus and AI hub to Inflow. Receivers: Deputy, Inflow.
  for (const s of ['netlens com.haroon.deputy.action.PROPOSE_TASK', 'inflow com.haroon.deputy.action.PROPOSE_TASK', 'pdf-editor com.haroon.deputy.action.PROPOSE_TASK',
    'design-editor com.haroon.deputy.action.PROPOSE_TASK', 'deputy com.haroon.deputy.action.PROPOSE_TASK', 'clipboard com.haroon.inflow.action.ADD_TODO',
    'pdf-editor com.haroon.inflow.action.ADD_TODO', 'inflow com.haroon.inflow.action.ADD_TODO', 'pdf-editor com.haroon.inflow.action.ADD_TODOS', 'inflow com.haroon.inflow.action.ADD_TODOS',
    'pdf-editor com.haroon.inflow.action.ADD_MEDICINE',
    'inflow com.haroon.inflow.action.ADD_MEDICINE', 'pdf-editor com.haroon.inflow.action.LINK_RECEIPT', 'inflow com.haroon.inflow.action.LINK_RECEIPT',
    'ai-hub com.haroon.deputy.action.PROPOSE_TASK', 'ai-hub com.haroon.inflow.action.ADD_TODO', 'ai-hub com.haroon.pdfeditor.action.ASK_NEXUS', 'pdf-editor com.haroon.pdfeditor.action.ASK_NEXUS']) {
    assert.ok(seen.includes(s), `no spec found for ${s}`);
  }
});

test('the CHANGED ping: one receiver (Halo, exported behind the permission), and every sender checks Halo and sends with the permission', () => {
  const receivers = Object.keys(APPS).flatMap((id) => ownManifests(id).flatMap((f) => elements(f, 'receiver').filter((r) => r.body.includes(`"${CHANGED_PING.action}"`)).map((r) => ({ id, r }))));
  assert.equal(receivers.length, 1);
  assert.equal(PACKAGES[receivers[0].id], CHANGED_PING.targetPackage);
  assert.equal(receivers[0].r.attrs.exported, 'true');
  assert.equal(receivers[0].r.attrs.permission, LINK_PERMISSION);
  const senders = Object.keys(APPS).filter((id) => id !== receivers[0].id && code(id).includes(CHANGED_PING.action));
  assert.deepEqual(senders.sort(), ['deputy', 'inflow', 'netlens', 'open-tunnel']);
  for (const id of senders) {
    const text = kotlin(id).map(read).join('\n');
    assert.match(text, /AppLinkTarget\.trustedReceiver\(/, id);
    assert.ok(text.includes('"com.haroon.halo"') || text.includes('SiblingPackages.HALO'), `${id} names Halo's package`);
    for (const line of text.split('\n').filter((l) => /\.sendBroadcast\(/.test(l))) assert.match(line, /sendBroadcast\(.*,\s*[\w.]*PERMISSION\)/, `${id}: ${line.trim()}`);
  }
});

test('every app that reads a share asks AppLinkTarget.trustedProvider, and every app that starts an action asks trustedActivity', () => {
  for (const id of Object.keys(APPS)) {
    const { reads, starts } = reaches(id);
    const text = kotlin(id).map(read).join('\n');
    if (reads.size) assert.match(text, /AppLinkTarget\.trustedProvider\(/, `${id} reads ${[...reads]}`);
    if ([...starts].some((t) => t !== 'halo' && t !== 'ai-hub')) assert.match(text, /AppLinkTarget\.trustedActivity\(/, `${id} starts ${[...starts]}`);
    for (const r of [...reads, ...starts]) assert.ok(!r.startsWith('unknown'), `${id}: ${r}`);
  }
  // The Store reads every health row; its authority comes from the contract at run time, so the scan above cannot see it.
  assert.match(kotlin('store').map(read).join('\n'), /AppLinkTarget\.trustedProvider\(/);
});

test('the Jarvis button is in Inflow, Deputy and Nexus alone, one shared part opened one shared way, and never in Strongroom', () => {
  const manifestText = (id: string) => manifests(id).map((f) => uncomment(read(f))).join('\n');
  assert.deepEqual(Object.keys(APPS).filter(usesJarvisLink).sort(), ['deputy', 'inflow', 'pdf-editor']);
  for (const id of Object.keys(APPS)) {
    assert.equal((code(id).match(/<JarvisButton jarvis=\{jarvisLink\} \/>/g) ?? []).length, usesJarvisLink(id) ? 1 : 0, `${id}: one button`);
    if (id !== 'ai-hub') assert.ok(!code(id).includes(OPEN_JARVIS.name) && !manifestText(id).includes(OPEN_JARVIS.name), `${id} opens Jarvis past ai-hub-client`);
    if (usesJarvisLink(id)) assert.match(manifestText(id), new RegExp(`<uses-permission android:name="${LINK_PERMISSION.replaceAll('.', '\\.')}"`), `${id} could not start it`);
  }
  // Strongroom holds the link permission too, so what keeps it out is that it has no way to ask, and AI hub's own list (JarvisLinksTest).
  const vault = JSON.parse(read(path.join(appDir('strongroom'), 'package.json')));
  assert.ok(!('ai-hub-client' in { ...vault.dependencies, ...vault.devDependencies }));
  assert.doesNotMatch(code('strongroom'), /jarvis/i);
  const client = walk(path.join(repo, 'packages/ai-hub-client'), (n) => n.endsWith('.kt')).map(read).join('\n');
  assert.equal(client.split(OPEN_JARVIS.name).length, 2, 'named once, in ai-hub-client');
  assert.match(client, /HubTrust\.jarvisScreen\(sameSigner, found\) \?: return null/);
});

test('every app can see the siblings it reads from or starts: a <queries> package entry, or QUERY_ALL_PACKAGES', () => {
  for (const id of Object.keys(APPS)) {
    const files = manifests(id);
    const all = files.some((f) => /<uses-permission\s+android:name="android\.permission\.QUERY_ALL_PACKAGES"(?![^>]*tools:node="remove")/.test(uncomment(read(f))));
    const visible = new Set(files.flatMap((f) => elements(f, 'queries').flatMap((q) => [...q.body.matchAll(/<package\s+android:name="([^"]+)"/g)].map((m) => m[1]))));
    const { reads, starts } = reaches(id);
    for (const sibling of [...reads, ...starts]) {
      assert.ok(all || visible.has(PACKAGES[sibling]), `apps/${APPS[id]} reaches ${sibling} (${PACKAGES[sibling]}) but cannot see it: add <queries><package android:name="${PACKAGES[sibling]}" /></queries>`);
    }
  }
});

test('the share authorities each app treats as its own are the contract ones (no app answers on a sibling authority)', () => {
  for (const [id, authority] of Object.entries(OWN_AUTHORITY)) {
    const declared = ownManifests(id).flatMap((f) => elements(f, 'provider')).flatMap((p) => (p.attrs.authorities ?? '').split(';')).filter((a) => AUTHORITY_OWNER[a]);
    assert.deepEqual(declared, [authority], id);
  }
});

// What each share serves: the fixture its provider's JVM test binds to, and the TS declaration it was made from (for the types).
const SERVED_FILES: [fixture: string, declaration: string, part?: string][] = [
  ['packages/autopilot-contract/fixtures/suggestions.share.json', 'packages/autopilot-contract/src/index.ts'],
  ['packages/autopilot-contract/fixtures/briefing.share.json', 'packages/autopilot-contract/src/inflow-shares.ts'],
  ['packages/autopilot-contract/fixtures/ask-items.share.json', 'packages/autopilot-contract/src/inflow-shares.ts'],
  ['packages/autopilot-contract/fixtures/ask-ids.share.json', 'packages/autopilot-contract/src/inflow-shares.ts'],
  ['packages/autopilot-contract/fixtures/debits.share.json', 'packages/autopilot-contract/src/inflow-shares.ts'],
  ['packages/autopilot-contract/fixtures/jarvis.json', 'packages/autopilot-contract/src/jarvis-shares.ts', 'money_total'],
  ['packages/autopilot-contract/fixtures/jarvis.json', 'packages/autopilot-contract/src/jarvis-shares.ts', 'coming_up'],
  ['apps/deputy/modules/deputy-agent/android/src/test/resources/applink/waiting.share.json', 'apps/deputy/src/links.ts'],
  ['apps/deputy/modules/deputy-agent/android/src/test/resources/applink/runs.share.json', 'apps/deputy/src/links.ts'],
  ['apps/clipboard/modules/clipboard-core/android/src/test/resources/applink/pinned.share.json', 'apps/clipboard/src/links.ts'],
  ['packages/core/fixtures/who-is-home.share.json', 'packages/core/src/home-shares.ts'],
  ['packages/core/fixtures/new-devices.share.json', 'packages/core/src/home-shares.ts'],
  ['packages/core/fixtures/home-now.share.json', 'packages/core/src/home-shares.ts'],
  ['packages/open-tunnel-core/fixtures/shield.share.json', 'packages/open-tunnel-core/src/shield-share.ts'],
  ['apps/strongroom/modules/strongroom-vault/android/src/test/resources/expiry.share.json', 'apps/strongroom/src/expiry-share.ts'],
  ['apps/pdf-editor-mobile/modules/nexus-links/fixtures/today.share.json', 'apps/pdf-editor-mobile/modules/nexus-links/src/provided.ts'],
];

interface Served { columns: string[]; types: Record<string, string>; maxRows: number }
function served(): Map<string, Served> {
  const out = new Map<string, Served>();
  for (const [fixture, declaration, part] of SERVED_FILES) {
    const whole = JSON.parse(read(path.join(repo, fixture)));
    const f = part ? whole[part] : whole;
    const src = read(path.join(repo, declaration));
    const at = src.indexOf(`path: '${f.path}'`);
    assert.ok(at >= 0, `${declaration} declares no path ${f.path}`);
    const cols = /columns: \{([^}]*)\}/.exec(src.slice(at))?.[1] ?? '';
    const types = Object.fromEntries([...cols.matchAll(/(\w+): '([\w?]+)'/g)].map((m) => [m[1], m[2]]));
    assert.deepEqual(Object.keys(types), f.columns, `${fixture} and ${declaration} disagree`);
    out.set(`${f.authority}/${f.path}`, { columns: f.columns, types, maxRows: f.maxRows });
  }
  const health = JSON.parse(read(path.join(repo, 'packages/app-link-contract/fixtures/app-health.share.json')));
  const healthTypes = { app_id: 'string', accessibility: 'int?', listener: 'int?', ai_source: 'string', last_seen_at: 'long?' };
  for (const a of Object.values(HEALTH_AUTHORITIES)) out.set(`${a}/health`, { columns: health.columns, types: healthTypes, maxRows: health.maxRows });
  return out;
}

interface Read { who: string; key: string; columns: string[]; types?: Record<string, string>; maxRows?: number }
function reads(): Read[] {
  const out: Read[] = [];
  const halo = JSON.parse(read(path.join(repo, 'apps/halo/modules/halo-engine/fixtures/link-shares.json')));
  for (const [name, s] of Object.entries<{ authority: string; path: string; columns: string[]; maxRows: number }>(halo)) {
    out.push({ who: `Halo ${name}`, key: `${s.authority}/${s.path}`, columns: s.columns, maxRows: s.maxRows });
  }
  const nexus = JSON.parse(read(path.join(repo, 'apps/pdf-editor-mobile/modules/nexus-links/fixtures/reader-shares.json')));
  for (const [name, s] of Object.entries<{ authority: string; path: string; columns: [string, string][]; maxRows: number }>(nexus)) {
    out.push({ who: `Nexus ${name}`, key: `${s.authority}/${s.path}`, columns: s.columns.map((c) => c[0]), types: Object.fromEntries(s.columns), maxRows: s.maxRows });
  }
  // Inflow's briefing readers: Col.LONG reads a non-null whole number, LONG_OPT a nullable one, TEXT a string.
  const briefing = read(path.join(repo, 'apps/inflow/modules/inflow-core/android/src/main/java/expo/modules/inflowcore/core/BriefingReaders.kt'));
  const uris = Object.fromEntries([...briefing.matchAll(/const val (\w+_URI) = "content:\/\/([^"]+)"/g)].map((m) => [m[1], m[2]]));
  const COL: Record<string, string> = { LONG: 'long', LONG_OPT: 'long?', TEXT: 'string' };
  for (const m of briefing.matchAll(/Reader\((\w+_URI), SiblingPackages\.\w+, mapOf\(([^)]*)\), (\d+)\)/g)) {
    const cols = [...m[2].matchAll(/"(\w+)" to Col\.(\w+)/g)];
    out.push({ who: `Inflow briefing ${m[1]}`, key: uris[m[1]], columns: cols.map((c) => c[1]), types: Object.fromEntries(cols.map((c) => [c[1], COL[c[2]]])), maxRows: Number(m[3]) });
  }
  for (const file of ['apps/inflow/modules/inflow-core/android/src/main/java/expo/modules/inflowcore/core/ShieldRead.kt', 'apps/deputy/modules/deputy-agent/android/src/main/java/expo/modules/deputyagent/core/ShieldRead.kt']) {
    const t = read(path.join(repo, file));
    const authority = /const val AUTHORITY = "([^"]+)"/.exec(t)?.[1];
    const p = /const val URI = "content:\/\/\$AUTHORITY\/(\w+)"/.exec(t)?.[1];
    out.push({ who: file, key: `${authority}/${p}`, columns: [...(/val COLUMNS = listOf\(([^)]*)\)/.exec(t)?.[1] ?? '').matchAll(/"(\w+)"/g)].map((c) => c[1]), maxRows: Number(/const val MAX_ROWS = (\d+)/.exec(t)?.[1]) });
  }
  const jarvis = read(path.join(repo, 'apps/ai-hub/src/jarvis/inflow.ts'));
  for (const [name, share] of [['MONEY', 'money_total'], ['COMING', 'coming_up']]) {
    out.push({ who: `Jarvis ${share}`, key: `com.haroon.inflow.autopilot/${share}`, columns: [...(new RegExp(`${name}_COLUMNS = \\[([^\\]]*)\\]`).exec(jarvis)?.[1] ?? '').matchAll(/'(\w+)'/g)].map((c) => c[1]), maxRows: Number(new RegExp(`${name}_MAX = (\\d+)`).exec(jarvis)?.[1]) });
  }
  const home = read(path.join(repo, 'apps/open_tunnel_vpn/modules/open-tunnel-native/android/src/main/java/expo/modules/opentunnelnative/HomeNowRead.kt'));
  out.push({
    who: 'TunnelWall HomeNowRead', key: `${/const val AUTHORITY = "([^"]+)"/.exec(home)?.[1]}/${/const val PATH = "([^"]+)"/.exec(home)?.[1]}`,
    columns: [...(/val COLUMNS = listOf\(([^)]*)\)/.exec(home)?.[1] ?? '').matchAll(/"(\w+)"/g)].map((c) => c[1]),
  });
  return out;
}

test('every share another app reads is served with the columns, nullability and row cap the reader expects', () => {
  const s = served();
  const all = reads();
  assert.ok(all.length >= 19, `only ${all.length} readers found`);
  for (const r of all) {
    const want = s.get(r.key);
    assert.ok(want, `${r.who} reads ${r.key}, which no provider serves`);
    assert.deepEqual([...r.columns].sort(), [...want.columns].sort(), `${r.who}: columns`);
    if (r.maxRows !== undefined) assert.ok(r.maxRows >= want.maxRows, `${r.who} keeps ${r.maxRows} rows of ${want.maxRows}: rows would be dropped`);
    for (const [c, t] of Object.entries(r.types ?? {})) {
      const sent: string = want.types[c];
      const base = (x: string) => x.replace('?', '').replace(/^int$/, 'long');
      assert.equal(base(t), base(sent), `${r.who}: ${c} is read as ${t}, served as ${sent}`);
      // A reader that wants a value where the provider may send null drops those rows.
      assert.ok(t.endsWith('?') || !sent.endsWith('?'), `${r.who}: ${c} is read as ${t} but may be null (${sent})`);
    }
  }
});

test('each health row names its own release id as app_id, which the Store requires', () => {
  for (const id of Object.keys(HEALTH_AUTHORITIES)) {
    const text = kotlin(id).map(read).join('\n');
    const ids = [...text.matchAll(/APP_ID = "([^"]+)"|arrayOf\("([a-z-]+)", (?:if \(|null)/g)].map((m) => m[1] ?? m[2]);
    assert.ok(ids.length > 0, `${id}: no health row app_id found`);
    assert.deepEqual([...new Set(ids)], [id], `${id} writes app_id ${ids}`);
  }
});

test('no served column names a kind of data that never crosses (NEVER_SHARE_DATA)', () => {
  const never: string[] = JSON.parse(read(path.join(repo, 'packages/autopilot-contract/fixtures/never-share-data.json')));
  for (const [key, s] of served()) for (const c of s.columns) for (const word of never) assert.ok(!c.includes(word), `${key} column ${c} names ${word}`);
});

test('each app carries the guard copies its role needs (copies.test.ts checks their content)', () => {
  // The JVM tests live under src/test, which `walk` skips, so look in the whole android tree here.
  const find = (dir: string, file: string): boolean => fs.readdirSync(dir, { withFileTypes: true }).some((e) =>
    e.isDirectory() ? !['node_modules', 'build', '.gradle', '.cxx'].includes(e.name) && find(path.join(dir, e.name), file) : e.name === file);
  const has = (id: string, file: string) => find(appDir(id), file);
  for (const id of Object.keys(APPS)) {
    const text = kotlin(id).map(read).join('\n');
    const need: string[] = [];
    if (OWN_AUTHORITY[id]) need.push('AppLinkGuard.kt', 'AppLinkCaller.kt');
    if (/AppLinkActivityCaller\.allowed\(/.test(text)) need.push('AppLinkActivityCaller.kt');
    if (/AppLinkTarget\.trusted\w+\(/.test(text)) need.push('AppLinkTarget.kt', 'AppLinkTargetTest.kt');
    for (const f of need) assert.ok(has(id, f), `apps/${APPS[id]} needs a copy of ${f}`);
  }
});

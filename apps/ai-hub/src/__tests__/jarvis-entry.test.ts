// Who can open Jarvis's card and what it may do without a tap (security review, 2026-12-29). Any app can start an exported screen, so only
// the private entry sends what was heard by itself.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { mayDo } from '../jarvis/entry.ts';

const APP = path.join(import.meta.dirname, '../..');
const MAIN = path.join(APP, 'android/app/src/main');
const read = (...p: string[]) => fs.readFileSync(path.join(...p), 'utf8');
const code = (s: string) => s.replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

const manifest = code(read(MAIN, 'AndroidManifest.xml'));
const activities = [...manifest.matchAll(/<activity\b([^>]*?)(?:\/>|>([\s\S]*?)<\/activity>)/g)].map((m) => {
  const attr = (name: string) => new RegExp(`android:${name}="([^"]*)"`).exec(m[1])?.[1];
  return { name: attr('name'), exported: attr('exported'), affinity: attr('taskAffinity'), mode: attr('launchMode'), permission: attr('permission'), enabled: attr('enabled'), actions: [...(m[2] ?? '').matchAll(/<action android:name="([^"]*)"/g)].map((a) => a[1]) };
});
const activity = (name: string) => {
  const found = activities.filter((a) => a.name === name);
  assert.equal(found.length, 1, name);
  return found[0];
};
const own = code(read(MAIN, 'java/com/haroon/aihub/JarvisActivity.kt'));
const assist = code(read(MAIN, 'java/com/haroon/aihub/JarvisAssistActivity.kt'));
const link = code(read(MAIN, 'java/com/haroon/aihub/JarvisLinkActivity.kt'));
const tile = code(read(MAIN, 'java/com/haroon/aihub/JarvisTileService.kt'));
const native = code(read(APP, 'modules/ai-hub-core/android/src/main/java/expo/modules/aihubcore/JarvisModule.kt'));
const card = code(read(APP, 'src/jarvis/JarvisCard.tsx'));

test('only the private entry on an unlocked phone sends by itself, and nothing listens on a locked one', () => {
  assert.deepEqual(mayDo(true, false), { listen: true, send: true });
  assert.deepEqual(mayDo(false, false), { listen: true, send: false });
  for (const o of [true, false]) assert.deepEqual(mayDo(o, true), { listen: false, send: false });
  for (const unknown of [undefined, null, 1, 'true', {}]) assert.equal(mayDo(unknown, false).send, false, 'unknown means another app');
});

test('the entry that sends is not exported and has no intent filter; the open one only answers the assist gesture', () => {
  assert.deepEqual(activity('.JarvisActivity').exported, 'false');
  assert.deepEqual(activity('.JarvisActivity').actions, []);
  assert.equal(activity('.JarvisAssistActivity').exported, 'true');
  assert.deepEqual(activity('.JarvisAssistActivity').actions, ['android.intent.action.ASSIST']);
  assert.deepEqual(activities.filter((a) => a.exported !== 'false').map((a) => [a.name, a.permission]), [['.MainActivity', undefined], ['.JarvisAssistActivity', undefined], ['.JarvisLinkActivity', 'com.haroon.permission.AUTOPILOT']]);
  assert.doesNotMatch(manifest, /<activity-alias\b/, 'an alias could export the private entry');
  // Their own tasks: closing one never takes the other along, and each has one card at most.
  assert.notEqual(activity('.JarvisActivity').affinity, activity('.JarvisAssistActivity').affinity);
  for (const n of ['.JarvisActivity', '.JarvisAssistActivity']) assert.equal(activity(n).mode, 'singleTask', n);
});

test('which entry it is comes from the screen itself, never from what started it', () => {
  assert.match(own, /open val own: Boolean get\(\) = true/);
  assert.match(assist, /class JarvisAssistActivity : JarvisActivity\(\) \{\s*override val own: Boolean get\(\) = false\s*\}/);
  for (const [name, src] of [['JarvisActivity', own], ['JarvisAssistActivity', assist], ['JarvisModule', native]]) {
    assert.doesNotMatch(src, /\bintent\s*(?:\?\.|\.)\s*(?:extras|action|data|component|getStringExtra|getBooleanExtra|clipData)|\bgetReferrer|\breferrer\b|getLaunchedFrom|callingPackage/, name);
  }
  assert.match(own, /intent = Intent\(this, javaClass\)[\s\S]*super\.onCreate\(null\)/, 'what another app put in is dropped before React sees it');
  assert.match(own, /super\.onNewIntent\(Intent\(this, javaClass\)\)/);
});

test('the tile, the shortcut and the row in AI hub name the private entry', () => {
  assert.match(tile, /unlockAndRun \{ open\(\) \}/);
  assert.match(tile, /Intent\(this, JarvisActivity::class\.java\)/);
  assert.match(tile, /PendingIntent\.FLAG_IMMUTABLE/);
  assert.match(read(MAIN, 'res/xml/shortcuts.xml'), /android:targetClass="com\.haroon\.aihub\.JarvisActivity"/);
  assert.match(native, /const val ACTIVITY = "com\.haroon\.aihub\.JarvisActivity"/);
});

test('the Jarvis button of Inflow, Deputy and Nexus comes in behind the link permission and the check of who asks, and brings nothing', () => {
  const a = activity('.JarvisLinkActivity');
  assert.deepEqual([a.exported, a.actions], ['true', ['com.haroon.aihub.action.OPEN_JARVIS']]);
  assert.equal(a.mode, undefined, 'any other launch mode starts a new task, and Android then drops who asked');
  const body = link.slice(link.indexOf('override fun onCreate'));
  const at = (s: string) => {
    assert.ok(body.includes(s), s);
    return body.indexOf(s);
  };
  assert.ok(at('super.onCreate(') < at('if (!AppLinkActivityCaller.allowed(this)) return finish()'));
  assert.ok(at('AppLinkActivityCaller.allowed(this)') < at('JarvisLinks.BUTTONS[callingPackage] ?: return finish()'), 'signed like AI hub, and one of the three');
  assert.ok(at('JarvisLinks.BUTTONS[callingPackage]') < at('Intent(this, JarvisActivity::class.java)'));
  assert.equal(body.match(/startActivity\(/g)?.length, 1);
  // Nothing that came with the start is read, and nothing is put on the card's start.
  assert.doesNotMatch(link, /\bintent\b|getIntent|xtra|clipData|referrer|\.data\b/);
});

test("over Inflow nothing shows through the card: Inflow can't draw its lock screen while it is behind", () => {
  assert.match(own, /window\.setBackgroundDrawable\(ColorDrawable\(if \(JarvisCard\.turn\.from\(JarvisCard\.turn\.number\) == "inflow"\) Color\.BLACK else Color\.TRANSPARENT\)\)/);
  assert.equal(own.match(/setBackgroundDrawable/g)?.length, 1);
  // For every card, after it got its number: opened again from the tile, an open card is see-through again.
  assert.match(own, /JarvisCard\.show\(this\)\s*intent = Intent\(this, javaClass\)\s*super\.onCreate\(null\)\s*cover\(\)/);
  assert.match(own, /onNewIntent[\s\S]*?JarvisCard\.show\(this\)\s*cover\(\)/);
});

test('that way in is off until AI hub has a Groq key: looked at when AI hub starts and after every change to the keys', () => {
  assert.equal(activity('.JarvisLinkActivity').enabled, 'false');
  const store = code(read(APP, 'modules/ai-hub-core/android/src/main/java/expo/modules/aihubcore/android/JarvisButton.kt'));
  assert.match(store, /const val ACTIVITY = "com\.haroon\.aihub\.JarvisLinkActivity"/);
  assert.match(store, /val groq = KeyVault\.get\(context\)\.list\(\)\.any \{ serviceOf\(it\) == Service\.GROQ \}/);
  // DEFAULT is the manifest's word for it, which is off.
  assert.match(store, /if \(groq\) PackageManager\.COMPONENT_ENABLED_STATE_ENABLED else PackageManager\.COMPONENT_ENABLED_STATE_DEFAULT,/);
  assert.equal(store.match(/COMPONENT_ENABLED_STATE_/g)?.length, 2);
  assert.match(code(read(MAIN, 'java/com/haroon/aihub/MainApplication.kt')), /override fun onCreate\(\) \{[\s\S]*JarvisButton\.sync\(this\)/);
  const core = code(read(APP, 'modules/ai-hub-core/android/src/main/java/expo/modules/aihubcore/AiHubCoreModule.kt'));
  // Each line that changes the vault, and the sync that follows it.
  for (const change of ['vault.add(value)', 'vault.remove(index)', 'vault.clear()']) {
    assert.equal(core.split(change).length, 2, change);
    assert.match(core.slice(core.indexOf(change) + change.length), /^\s*JarvisButton\.sync\(context\)/, change);
  }
  assert.equal(core.match(/vault\.(?!list\(\))\w+\(/g)?.length, 3, 'a new way to change the keys needs its own sync');
});

test('nothing shows or listens over the lock screen', () => {
  for (const src of [manifest, own, assist, link, tile, native]) assert.doesNotMatch(src, /showWhenLocked|showOnLockScreen|turnScreenOn|FLAG_SHOW_WHEN_LOCKED|FLAG_DISMISS_KEYGUARD|requestDismissKeyguard/i);
  assert.match(native, /AsyncFunction\("listen"\)[^\n]*\n\s*if \(locked\(\)\) return@AsyncFunction promise\.resolve\(null\)/);
});

test('the card asks the rule before it listens or sends by itself, and a second start begins with an empty card', () => {
  assert.match(card, /if \(may\(\)\.listen\) void speak\(\)/);
  assert.match(card, /if \(may\(\)\.send\) await send\(heard\.text\)/);
  // The other sends are the owner's: the Ask button and the keyboard's send key.
  assert.equal(card.match(/\bsend\(/g)?.length, 3);
  assert.match(card, /<Card key=\{current\} own=\{own === true\} card=\{current\} \/>/);
});

test('a card that is over leaves nothing in Recents, also when it waited behind Nexus or Deputy', () => {
  for (const n of ['.JarvisActivity', '.JarvisAssistActivity']) {
    const tag = [...manifest.matchAll(/<activity\b[^>]*>/g)].map((m) => m[0]).find((t) => t.includes(`"${n}"`)) ?? '';
    assert.match(tag, /android:excludeFromRecents="true"/, n);
    assert.match(tag, /android:autoRemoveFromRecents="true"/, `${n}: Back before the card is drawn ends it without finishAndRemoveTask`);
    assert.doesNotMatch(tag, /noHistory/, `${n}: it would never hear the speech window or the other app`);
  }
  assert.match(own, /if \(isChangingConfigurations\) return\s*if \(JarvisCard\.waiting\) look\(WaitBehind\(\)\) else finishAndRemoveTask\(\)/);
  assert.match(own, /behind\.next\(alone\(\)\)\?\.let \{ look\(behind, it\) \} \?: finishAndRemoveTask\(\)/);
  assert.match(own, /it\.id == taskId && it\.numActivities == 1/);
  for (const back of ['onStart', 'onDestroy']) assert.match(own, new RegExp(`override fun ${back}\\(\\) \\{[^}]*main\\.removeCallbacksAndMessages\\(null\\)`), `${back}: in sight again or gone, nothing closes it later`);
});

test('what became of a tap stands in the row that was tapped, not under the group, where nobody saw it', () => {
  const group = code(read(APP, 'src/jarvis/JarvisGroup.tsx'));
  assert.match(group, /title="Add a button to Quick Settings" subtitle=\{said\('tile', 'Opens Jarvis over any app'\)\}/);
  assert.match(group, /subtitle=\{said\(\s*'assistant',/);
  assert.match(group, /accessibilityLiveRegion="polite"/, 'spoken as well');
  assert.doesNotMatch(group, /<Notice/);
});

test('without a network the card says so at once, and a request nobody answered in 20 s ends there and shows in Recent requests', () => {
  const worker = code(read(APP, 'modules/ai-hub-core/android/src/main/java/expo/modules/aihubcore/android/Worker.kt'));
  assert.match(worker, /own = context\.packageName/);
  assert.match(worker, /Provider\([^\n]*patient = p\.pkg != own\)/, 'only for Jarvis: the other apps are tried again as before (ProviderTest)');
  const hub = code(read(APP, 'modules/ai-hub-core/android/src/main/java/expo/modules/aihubcore/android/OwnHub.kt'));
  assert.match(hub, /REPLY_MS = 20_000L/);
  // Cancelled before it is told, so it is never sent again; it may have been billed.
  assert.match(hub, /service\.cancel\(request\.requestId\)\s*note\(context, "timeout"\)\s*throw failure\("timeout"/);
  assert.equal(hub.match(/service\.submit\(/g)?.length, 1);
  assert.match(hub, /fun note\([\s\S]*Outcome\(error = kind\)\.row\(context\.packageName, Job\.CHAT, Service\.GROQ,[\s\S]*update\("call_log"\)/);
});

test('the box never cuts a long sentence: it is refused with a word before it is sent (jarvis.test.ts)', () => {
  assert.doesNotMatch(card, /maxLength|MAX_SENTENCE/);
});

test('a card that was replaced can do nothing any more: every call that acts names its card, and the native side checks it', () => {
  assert.match(own, /JarvisCard\.show\(this\)[\s\S]*super\.onCreate\(null\)/);
  assert.match(own, /putInt\("card", JarvisCard\.turn\.number\)/);
  assert.match(own, /onNewIntent[\s\S]*JarvisCard\.show\(this\)\s*cover\(\)\s*JarvisCard\.onRestart\?\.invoke\(own, JarvisCard\.turn\.number\)/, 'opened again counts as a new card');
  const body = (name: string) => native.slice(native.indexOf(`Function("${name}")`), native.indexOf('Function("', native.indexOf(`Function("${name}")`) + 10));
  assert.match(body('listen'), /card: Int[\s\S]*val activity = JarvisCard\.activity\(card\) \?: return@AsyncFunction promise\.resolve\(null\)/);
  assert.match(body('handOver'), /card: Int[\s\S]*val activity = JarvisCard\.activity\(card\) \?: return@AsyncFunction promise\.resolve\(JarvisLinks\.CANCELLED\)/);
  assert.match(body('closeCard'), /card: Int[\s\S]*JarvisCard\.activity\(card\)\?\.let/);
  // An old window's answer comes back under the old card's code.
  assert.match(native, /startActivityForResult\(intent, JarvisCard\.turn\.speechCode\)/);
  assert.match(native, /startActivityForResult\(intent, JarvisCard\.turn\.handOverCode\)/);
});

test('Inflow and Deputy are read only for a card that is open to them, and the rows stay back when that card is gone or the phone was locked', () => {
  const body = (name: string) => native.slice(native.indexOf(`Function("${name}")`), native.indexOf('Function("', native.indexOf(`Function("${name}")`) + 10));
  assert.match(body('readInflow'), /card: Int[^>]*->\s*ifOpen\(card, JarvisCard\.turn::inflowOpen\) \{ JarvisReader\.inflow\([^\n]*\) \}\s*\}/);
  assert.match(body('readBroker'), /card: Int -> ifOpen\(card, JarvisCard\.turn::unlocked\) \{ JarvisReader\.broker\(context\) \} \}/, 'the fingerprint itself, whatever Inflow says');
  assert.equal(native.match(/JarvisReader\.\w+\(/g)?.length, 3, 'one way in for each, and the question below');
  const guard = native.slice(native.indexOf('private suspend fun ifOpen('), native.indexOf('private fun locked()'));
  assert.match(guard, /fun may\(\) = open\(card\) && inSight\(card\) && !locked\(\)\s*if \(!may\(\)\) return LOCKED\s*val reply = read\(\)\s*return if \(may\(\)\) reply else LOCKED/, 'checked first, and again once the other app has answered');
  assert.equal(native.match(/turn\.unlock\(/g)?.length, 1, 'one way to unlock');
  // CardTurnTest drives the decision itself (CardTurn.unlock); here is what it is fed.
  assert.match(body('unlock'), /activity == null \|\| locked\(\) -> OwnerAnswer\.NOT_ASKED\s*else -> Fingerprint\.ask\(activity\)/);
  assert.ok(body('unlock').includes('mapOf("ok" to JarvisCard.turn.unlock(card, answer, inSight(card), locked()), "message" to answer.message)\n'));
  assert.match(native, /private fun inSight\(card: Int\) = \(JarvisCard\.activity\(card\) as\? FragmentActivity\)\?\.lifecycle\?\.currentState\?\.isAtLeast\(Lifecycle\.State\.STARTED\) == true\n/);
  assert.match(own, /override fun onStop\(\) \{\s*super\.onStop\(\)\s*JarvisCard\.left\(this\)/, 'out of sight locks it again');
});

test('only Inflow can say that no fingerprint is needed, for the card in sight on an unlocked phone that has a lock; anything else means ask', () => {
  const body = native.slice(native.indexOf('Function("asks")'), native.indexOf('AsyncFunction("readInflow")'));
  // The addresses it asks hold no figure, and only a clear word counts (InflowSharesTest, CardTurnTest).
  assert.match(body, /if \(!JarvisCard\.turn\.holds\(card\) \|\| locked\(\)\) return@Coroutine JarvisSwitch\.FINGERPRINT\s*val says = JarvisReader\.asks\(context, app\)/);
  assert.match(body, /val open = JarvisCard\.turn\.openInflow\(card, says == JarvisSwitch\.NOTHING && secure\(\), inSight\(card\), locked\(\)\)\s*if \(says == JarvisSwitch\.NOTHING && !open\) JarvisSwitch\.FINGERPRINT else says/);
  assert.equal(native.match(/openInflow\(/g)?.length, 1);
  assert.match(native, /private fun secure\(\) = [^\n]*\.isDeviceSecure\n/);
});

test('totals and dates start with a tap on the card or with the words that were sent, never when it opens', () => {
  const starts = card.split('\n').filter((l) => /\b(?:moneyAnswer|comingAnswer)\(/.test(l));
  assert.equal(starts.length, 3, 'the two buttons, and the month and category');
  for (const line of starts) assert.match(line, /onPress=\{\(\) => void work\(|onChange=\{\(next\) => void work\(/);
  assert.equal(card.match(/useEffect\(/g)?.length, 3, 'the restart, the clean-up, and listening');
});

test('no text promises a fingerprint for money and dates, which Inflow may not need; the broker account always does', () => {
  assert.doesNotMatch(card, /fingerprint/);
  const footer = /footer="([^"]+)"/.exec(read(APP, 'src/jarvis/JarvisGroup.tsx'))?.[1] ?? '';
  assert.match(footer, /Your broker account always needs your fingerprint; money and dates need it unless you chose Without in Inflow\./);
});

test("the prompt says yes in one place: when Android says that it was the owner", () => {
  const prompt = code(read(APP, 'modules/ai-hub-core/android/src/main/java/expo/modules/aihubcore/android/Fingerprint.kt'));
  const turn = code(read(APP, 'modules/ai-hub-core/android/src/main/java/expo/modules/aihubcore/core/CardTurn.kt'));
  assert.match(prompt, /override fun onAuthenticationSucceeded\([^)]*\) \{\s*if \(cont\.isActive\) cont\.resume\(OwnerAnswer\.YES\)\s*\}/);
  assert.match(prompt, /override fun onAuthenticationError\([^)]*\) \{\s*if \(cont\.isActive\) cont\.resume\(OwnerAnswer\.error\(errorCode\)\)\s*\}/);
  assert.equal(prompt.match(/cont\.resume/g)?.length, 2);
  // A yes can be made nowhere else: the constructor is private, and only these lines name it.
  assert.equal([prompt, native].join('\n').match(/OwnerAnswer\.YES/g)?.length, 2, 'the prompt, and a card that is open already');
  assert.match(native, /JarvisCard\.turn\.unlocked\(card\) -> OwnerAnswer\.YES/);
  assert.match(turn, /class OwnerAnswer private constructor\(/);
  assert.equal(turn.match(/OwnerAnswer\(true/g)?.length, 1);
});

test('no native function is handed to a button as it is: it would get the press event as an argument and throw', () => {
  const core = read(APP, 'modules/ai-hub-core/src/index.ts');
  const names = [...core.matchAll(/^export (?:const|function) (\w+)/gm)].map((m) => m[1]);
  assert.ok(names.includes('clearCalls') && names.includes('jarvis'));
  const bare = new RegExp(`\\bon[A-Z]\\w*=\\{\\s*(?:${names.join('|')})(?:\\.\\w+)?\\s*\\}`, 'g');
  assert.match('onClose={jarvis.closeCard}', bare);
  const screens = ['App.tsx', ...fs.readdirSync(path.join(APP, 'src')).map((f) => `src/${f}`), ...fs.readdirSync(path.join(APP, 'src/jarvis')).map((f) => `src/jarvis/${f}`)].filter((f) => f.endsWith('.tsx'));
  assert.ok(screens.length >= 8);
  for (const f of screens) assert.deepEqual(read(APP, f).match(bare) ?? [], [], f);
});

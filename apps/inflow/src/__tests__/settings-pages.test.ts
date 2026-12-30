// Wave 27 (ux-audit I5 and I7): the next medicine in Coming up, and Settings as four pages.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import type { DoseRow } from '../../modules/inflow-core/src/index.ts';
import { homeHealthLines, nextMedicineLine } from '../medicines.ts';
import { setupRows } from '../setup.ts';
import { JARVIS_CHOICES, SETTINGS_PAGES, settingsPageSubtitle } from '../settingsPages.ts';

const src = (f: string) => readFileSync(join(import.meta.dirname, '..', f), 'utf8');
const NOW = new Date(2026, 11, 2, 10, 0).getTime();
const at = (h: number) => new Date(2026, 11, 2, h).getTime();
const dose = (h: number, status: DoseRow['status']): DoseRow => ({ medicineId: 7, dueAt: at(h), windowEnd: at(h + 2), status, markedAt: null });

test('I5: a medicine still due today shows as its own Coming up row with a time only', () => {
  assert.equal(nextMedicineLine([dose(8, 'taken'), dose(21, 'upcoming')], NOW), 'Next medicine 21:00');
  assert.equal(nextMedicineLine([dose(9, 'pending')], NOW), 'Medicine due now (09:00)');
  assert.equal(nextMedicineLine([dose(8, 'taken'), dose(9, 'skipped')], NOW), null, 'nothing left today: no row');
  assert.equal(nextMedicineLine([dose(6, 'pending')], NOW), null, 'a window that has closed is not due');
  assert.equal(nextMedicineLine([], NOW), null);
  // The Health row then shows steps instead of repeating the medicine time.
  assert.deepEqual(homeHealthLines([dose(21, 'upcoming')], 4210, NOW), { medicine: 'Next medicine 21:00', health: '4,210 steps today' });
  assert.deepEqual(homeHealthLines([dose(8, 'taken')], 4210, NOW), { medicine: null, health: '4,210 steps today' });
});

test('I5: the row opens Medicines, sits in Coming up, and carries no name or dose', () => {
  const home = src('HomeScreen.tsx');
  const coming = home.slice(home.indexOf('<Group title="Coming up">'), home.indexOf('</Group>', home.indexOf('<Group title="Coming up">')));
  assert.match(coming, /medicineLine !== null && <Row title=\{medicineLine\} onPress=\{onOpenMedicines\}/);
  assert.match(src('../App.tsx'), /onOpenMedicines=\{\(\) => push\(\{ kind: 'medicines' \}\)\}/);
  assert.doesNotMatch(src('medicines.ts').slice(src('medicines.ts').indexOf('export function nextMedicineLine')), /\.name\b|\.dose\b/);
});

test('I7: Settings opens with four rows, Setup first, and says how many setup steps are left', () => {
  assert.deepEqual(SETTINGS_PAGES.map((p) => p.title), ['Setup', 'AI and Autopilot', 'Your other apps', 'Saved data']);
  const rows = setupRows({ accessGranted: false, batteryUnrestricted: false, smsGranted: true } as Parameters<typeof setupRows>[0]);
  assert.match(settingsPageSubtitle('setup', rows), /^\d+ steps? to do\./);
  const done = setupRows({ accessGranted: true, batteryUnrestricted: true, smsGranted: true } as Parameters<typeof setupRows>[0]);
  assert.equal(settingsPageSubtitle('setup', done), 'Permissions, your name and Gmail');
  const s = src('SettingsScreen.tsx');
  assert.match(s, /SETTINGS_PAGES\.map\(\(p\) => \(\s*<Row key=\{p\.key\}/);
  for (const page of ['setup', 'ai', 'links', 'data']) assert.equal(s.split(`{page === '${page}' && (`).length, 2, page);
});

test('I7: Ask AI\'s Turn on AI opens the AI page, where Use AI is first', () => {
  const s = src('SettingsScreen.tsx');
  assert.match(s, /useState<SettingsPage \| null>\(at === 'ai' \? 'ai' : null\)/);
  const ai = s.slice(s.indexOf("{page === 'ai' && ("));
  assert.match(ai, /^\{page === 'ai' && \(\s*<>\s*<AiSettings \/>/);
});

test('Jarvis has one control with three choices, and what "Without" gives away stands under it before anyone picks it', () => {
  assert.deepEqual(JARVIS_CHOICES.map((c) => [c.key, c.label]), [['off', 'Off'], ['fingerprint', 'With my fingerprint'], ['without', 'Without']]);
  const s = src('SettingsScreen.tsx');
  const links = s.slice(s.indexOf("{page === 'links' && ("), s.indexOf("{page === 'data' && ("));
  const group = links.slice(links.indexOf('<Group title="Jarvis in AI hub"'));
  assert.equal(group.match(/<Segmented/g)?.length, 1, 'one control for money and for what is coming up');
  assert.match(group, /<Segmented accessibilityLabel="Let Jarvis read my totals and dates" options=\{JARVIS_CHOICES\} value=\{jarvisReads\} onChange=\{\(k\) => change\(\(\) => InflowCore\.setJarvisReads\(k\)\)\} \/>/);
  assert.match(s, /useState<JarvisChoice>\('off'\)/, 'until it is read');
  const under = /footer="([^"]+)"/.exec(group)?.[1] ?? '';
  assert.match(under, /^Without: anyone holding your unlocked phone can see these totals and dates through Jarvis\./);
  assert.match(under, /So can an app you allowed to read the screen or press buttons for you\./);
  const above = /subtitle="([^"]+)"/.exec(group)?.[1] ?? '';
  assert.match(above, /Jarvis sends none of it to an AI\.$/);
  assert.doesNotMatch(above, /fingerprint/, 'true for all three choices');
  // The words the native side saves by; one it doesn't know would switch Jarvis off.
  const kotlin = src('../modules/inflow-core/android/src/main/java/expo/modules/inflowcore/core/JarvisShares.kt');
  for (const c of JARVIS_CHOICES) assert.ok(kotlin.includes(`"${c.key}"`), c.key);
});

test('I7: every switch, row and footer text is word for word the one the long page had', () => {
  const now = new Set(src('SettingsScreen.tsx').match(/(?:title|accessibilityLabel|subtitle|footer)="[^"]*"/g));
  for (const t of BEFORE) assert.ok(now.has(t), t);
});

const BEFORE = [
  "accessibilityLabel=\"Include health in Ask AI\"",
  "accessibilityLabel=\"Include medicines and steps in my morning briefing\"",
  "accessibilityLabel=\"Let Nexus match my receipts\"",
  "accessibilityLabel=\"Let Nexus read my messages\"",
  "accessibilityLabel=\"Morning and evening summary\"",
  "accessibilityLabel=\"Show my morning briefing in Halo\"",
  "footer=\"Choose which apps Inflow saves from and how long it keeps their notifications.\"",
  "footer=\"Inflow never sends these to the AI.\"",
  "footer=\"Photos, videos and files that WhatsApp shows in its notifications are saved here, encrypted, and kept as long as the message.\"",
  "subtitle=\"Adds your next medicine time and today's steps to the morning summary and to the briefing Halo shows. Off keeps health numbers out of both.\"",
  "subtitle=\"Choose what Inflow suggests and which chats it reads\"",
  "subtitle=\"Halo can read these lines on this phone. Nothing leaves the phone.\"",
  "subtitle=\"Inflow posts what is due and what you spent at 08:00 and 20:00, and in the morning who is home and news from your other apps. Nothing leaves the phone.\"",
  "subtitle=\"Nexus can see the money you spent in the last 60 days to match receipts. Nothing leaves the phone.\"",
  "subtitle=\"Nexus keeps a copy of your text messages and emails to answer your questions, and sends them to Groq or Gemini, whichever AI hub uses, through AI hub. One-time codes are left out. Only messages from after you turned on AI in Inflow.\"",
  "subtitle=\"What is waiting and what you ran or skipped\"",
  "title=\"Apps\"",
  "title=\"Autopilot\"",
  "title=\"Health in Ask AI\"",
  "title=\"Include health in Ask AI\"",
  "title=\"Include medicines and steps in my morning briefing\"",
  "title=\"Kept from AI\"",
  "title=\"Let Nexus match my receipts\"",
  "title=\"Let Nexus read my messages\"",
  "title=\"Morning and evening summary\"",
  "title=\"Morning briefing\"",
  "title=\"Nexus\"",
  "title=\"Renamed senders\"",
  "title=\"Saved media\"",
  "title=\"Settings\"",
  "title=\"Setup\"",
  "title=\"Show my morning briefing in Halo\"",
  "title=\"Stop saving?\"",
  "title=\"Suggestions\"",
];

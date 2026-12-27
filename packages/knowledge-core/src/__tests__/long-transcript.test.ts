import assert from 'node:assert/strict';
import test from 'node:test';

import { composeMinutes, type MinutesDraft } from '../minutes.ts';
import { runParts } from '../parts.ts';
import { extractMessages } from '../prompts.ts';
import { AiError, type Segment } from '../types.ts';
import { setup } from './helpers.ts';

// Groq refuses a bigger chat with HTTP 413 (budget.ts), so nothing here may go over it.
const REFUSED_OVER = 12_000;
const WORDS = 'budget launch plan spring team supplier boxes website photo market price order design week meeting customer'.split(' ');

/** About 6,300 made-up words in 420 lines of 6 seconds: a 40 minute meeting. One line in every `every` gives somebody a task. */
const meeting = (every = 30): Segment[] =>
  Array.from({ length: 420 }, (_, i) => ({
    text:
      i % every === every - 1
        ? `Person ${i} will finish the task number ${i} for the ${WORDS[i % 16]} team, and will tell everyone here.`
        : `Line ${i} is about the ${Array.from({ length: 10 }, (_, k) => WORDS[(i * 7 + k * 3) % 16]).join(' ')}.`,
    locator: { startSec: i * 6, endSec: i * 6 + 6 },
  }));
const tasksOf = (segments: Segment[]) => segments.flatMap((s, i) => (/will finish/.test(s.text) ? [i] : []));
const tasks = tasksOf(meeting());
const words = meeting().reduce((n, s) => n + s.text.split(/\s+/).length, 0);

const linesOf = (user: string) => [...user.matchAll(/^\[(\d+)\] (.*)$/gm)].map((m) => ({ id: Number(m[1]), text: m[2] }));
const long = 'and this sentence goes on with the many details that were said about it in the room'.repeat(3);

/** Answers like a model that lists every task it reads, refuses what is too big, and notes how many calls run at once. */
function service(o: { fail?: (user: string) => AiError | null; joins?: 'ok' | 'lossy' | 'broken' } = {}) {
  const calls: { user: string; join: boolean }[] = [];
  let open = 0;
  const seen = { atOnce: 0, biggest: 0 };
  const chat = async (system: string, user: string) => {
    const join = /merge/i.test(system);
    calls.push({ user, join });
    seen.atOnce = Math.max(seen.atOnce, ++open);
    seen.biggest = Math.max(seen.biggest, system.length + user.length);
    await new Promise((r) => setTimeout(r, 0));
    open--;
    if (system.length + user.length > REFUSED_OVER) throw new AiError('too_long', 'too long');
    const err = o.fail?.(user);
    if (err) throw err;
    if (join) {
      if (o.joins === 'broken') return 'not json';
      const { parts } = JSON.parse(user.slice(user.indexOf('\n') + 1, user.lastIndexOf('\n'))) as { parts: MinutesDraft[] };
      const actions = parts.flatMap((p) => p.actions);
      return JSON.stringify({ summary: 'The whole meeting.', decisions: parts.flatMap((p) => p.decisions), actions: o.joins === 'lossy' ? actions.slice(1) : actions });
    }
    const lines = linesOf(user);
    return JSON.stringify({
      summary: `Lines ${lines[0].id} to ${lines.at(-1)!.id}.`,
      decisions: [],
      actions: lines.filter((l) => /will finish/.test(l.text)).map((l) => ({ text: `Finish task ${l.id} ${long}`, owner: `Person ${l.id}`, due: null, cite: [l.id] })),
    });
  };
  return { chat, calls, seen };
}
const fast = { retryDelayMs: 0 };
const cited = (m: { actions: { cites: { segment: number }[] }[] }) => m.actions.map((a) => a.cites[0].segment);

test('the fixture is a 40 minute meeting of about 6,300 words', () => {
  assert.ok(words > 5_800 && words < 6_800, String(words));
});

test('a 40 minute meeting gives every task once, in order, at its moment, with no request too big and one at a time', async () => {
  const s = service();
  const m = await composeMinutes(meeting(), s.chat, fast);
  assert.ok(s.seen.biggest <= REFUSED_OVER, `the biggest request was ${s.seen.biggest}`);
  assert.equal(s.seen.atOnce, 1);
  assert.deepEqual(cited(m), tasks);
  assert.ok(m.actions.every((a) => a.cites[0].startSec === a.cites[0].segment * 6));
  assert.equal(m.missing, undefined);
  assert.equal(m.summary, 'The whole meeting.');
});

test('a busy meeting, whose parts are too full to be joined in one request, still gives every task', async () => {
  const s = service();
  const m = await composeMinutes(meeting(5), s.chat, fast);
  assert.ok(s.seen.biggest <= REFUSED_OVER, `the biggest request was ${s.seen.biggest}`);
  assert.deepEqual(cited(m), tasksOf(meeting(5)));
  assert.equal(m.summary, 'The whole meeting.');
});

test('a task the joining step leaves out is put back', async () => {
  assert.deepEqual(cited(await composeMinutes(meeting(), service({ joins: 'lossy' }).chat, fast)), tasks);
});

test('a joining step that keeps failing still gives the minutes of every part', async () => {
  const m = await composeMinutes(meeting(), service({ joins: 'broken' }).chat, fast);
  assert.deepEqual(cited(m), tasks);
  assert.match(m.summary, /^Lines 0 to \d+\. Lines \d+/);
});

test('a part the service calls too long is halved until it fits', async () => {
  const s = service({ fail: (user) => (linesOf(user).length > 40 ? new AiError('too_long', 'too long') : null) });
  const m = await composeMinutes(meeting(), s.chat, fast);
  assert.deepEqual(cited(m), tasks);
  assert.equal(m.missing, undefined);
});

test('one part that fails does not lose the others, and the minutes name the stretch that is missing', async () => {
  const s = service({ fail: (user) => (linesOf(user).some((l) => l.id === 200) ? new AiError('bad_reply', 'x') : null) });
  const m = await composeMinutes(meeting(), s.chat, fast);
  assert.equal(m.missing?.length, 1);
  const [gap] = m.missing!;
  assert.ok(gap.startSec <= 200 * 6 && gap.endSec >= 200 * 6 + 6);
  assert.deepEqual(cited(m), tasks.filter((t) => t * 6 < gap.startSec || t * 6 >= gap.endSec));
});

test('later parts see the last lines before them, without a number to cite', async () => {
  const s = service();
  await composeMinutes(meeting(), s.chat, fast);
  const [first, second] = s.calls;
  const last = linesOf(first.user).at(-1)!;
  assert.ok(second.user.includes(last.text));
  assert.ok(!linesOf(second.user).some((l) => l.id === last.id));
});

test('a retry sends only the parts that are missing, and an owner error stops at once', async () => {
  const { kn, add, drain, db } = await setup();
  const item = await add('Meeting', meeting(), 'audio');
  await drain();
  let down = true;
  const s = service({ fail: (user) => (down && linesOf(user).some((l) => l.id === 200) ? new AiError('rate', 'busy') : null) });
  await assert.rejects(kn.makeMinutes(item.id, s.chat, fast), (e: unknown) => e instanceof AiError && e.kind === 'rate');
  const first = s.calls.length;
  assert.ok(first > 1);
  down = false;
  await kn.makeMinutes(item.id, s.chat, fast);
  const again = s.calls.slice(first).filter((c) => !c.join);
  assert.ok(linesOf(again[0].user).some((l) => l.id === 200), 'it goes on from the part that failed');
  assert.deepEqual(cited((await kn.minutes(item.id))!.minutes), tasks);
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM kn_parts'))?.n, 0, 'finished parts are not kept once the minutes are saved');
});

test('the missing stretch of saved minutes can be made alone', async () => {
  const { kn, add, drain } = await setup();
  const item = await add('Meeting', meeting(), 'audio');
  await drain();
  let down = true;
  const s = service({ fail: (user) => (down && linesOf(user).some((l) => l.id === 200) ? new AiError('bad_reply', 'x') : null) });
  assert.equal((await kn.makeMinutes(item.id, s.chat, fast)).missing?.length, 1);
  const first = s.calls.length;
  down = false;
  const m = await kn.makeMinutes(item.id, s.chat, fast);
  assert.equal(s.calls.slice(first).filter((c) => !c.join).length, 1);
  assert.equal(m.missing, undefined);
  assert.deepEqual(cited(m), tasks);
});

test('keeping a recording out of Nexus deletes the finished parts too', async () => {
  const { kn, add, drain, db } = await setup();
  const item = await add('Meeting', meeting(), 'audio');
  await drain();
  const s = service({ fail: (user) => (linesOf(user).some((l) => l.id === 200) ? new AiError('rate', 'busy') : null) });
  await assert.rejects(kn.makeMinutes(item.id, s.chat, fast));
  assert.notEqual((await db.first('SELECT COUNT(*) AS n FROM kn_parts'))?.n, 0);
  await kn.exclude(item.id);
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM kn_parts'))?.n, 0);
});

const sizeOf = (segments: string[]) => extractMessages(segments, () => '0'.repeat(16)).reduce((n, m) => n + m.content.length, 0);
const ideasOf = (segments: string[]) => ({
  concepts: [{ label: 'Tasks', aliases: [] }],
  atoms: segments.flatMap((t, segment) => (/will finish/.test(t) ? [{ text: t, segment, concepts: ['Tasks'] }] : [])),
  relations: [],
});

test('the ideas of a 40 minute meeting are found in parts, each idea at its own moment', async () => {
  const { kn, ai, add, drain } = await setup();
  let biggest = 0;
  ai.onExtract = (segments) => {
    biggest = Math.max(biggest, sizeOf(segments));
    if (sizeOf(segments) > REFUSED_OVER) throw new AiError('too_long', 'too long');
    return ideasOf(segments);
  };
  const item = await add('Meeting', meeting(), 'audio');
  await drain();
  assert.ok(biggest <= REFUSED_OVER, `the biggest request was ${biggest}`);
  assert.equal((await kn.job(item.id))?.status, 'done');
  assert.deepEqual((await kn.ideas(item.id)).map((i) => (i.locator as { startSec: number }).startSec), tasks.map((t) => t * 6));
});

test('ideas: a part that fails is tried again alone, and after the last try the rest is kept and the stretch is named', async () => {
  const { kn, ai, add, drain, db } = await setup();
  let sent = 0;
  let down = true;
  ai.onExtract = (segments) => {
    sent++;
    if (down && segments.some((t) => t.startsWith('Line 200 '))) throw new AiError('bad_reply', 'unreadable');
    return ideasOf(segments);
  };
  const item = await add('Meeting', meeting(), 'audio');
  await drain();
  const job = await kn.job(item.id);
  assert.equal(job?.status, 'done');
  assert.match(job?.error ?? '', /^No ideas from \d+:\d\d to \d+:\d\d/);
  const found = (await kn.ideas(item.id)).length;
  assert.ok(found > 0 && found < tasks.length);

  const before = sent;
  down = false;
  await kn.retry(item.id);
  await drain();
  assert.equal(sent - before, 1, 'only the missing part is sent');
  assert.equal((await kn.ideas(item.id)).length, tasks.length);
  assert.equal((await kn.job(item.id))?.error, null);
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM kn_parts'))?.n, 0);
});

const timeout = () => new AiError('timeout', 'The AI service took too long.');
const partOf = (user: string) => linesOf(user)[0]?.id ?? -1;

test('a part that times out is sent once, never again by itself, and the others go on', async () => {
  let hit = 0;
  const s = service({ fail: (user) => (linesOf(user).some((l) => l.id === 200) ? (hit++, timeout()) : null) });
  const m = await composeMinutes(meeting(), s.chat, fast);
  assert.equal(hit, 1);
  assert.equal(m.missing?.length, 1);
});

test('two timeouts in a row end the run: nothing more is sent, and what is finished is kept', async () => {
  const all = service({ fail: timeout });
  await assert.rejects(composeMinutes(meeting(), all.chat, fast), (e: unknown) => e instanceof AiError && e.kind === 'timeout');
  assert.equal(all.calls.length, 2);

  const later = service({ fail: (user) => (partOf(user) > 0 ? timeout() : null) });
  const m = await composeMinutes(meeting(), later.chat, fast);
  assert.equal(later.calls.length, 3, 'one part read, two timeouts');
  assert.equal(m.missing?.length, 1);
  assert.equal(m.missing![0].endSec, 420 * 6, 'the rest is named as missing');
  assert.ok(m.actions.length > 0 && m.actions.every((a) => a.cites[0].startSec < m.missing![0].startSec));
});

test('minutes with a stretch missing never replace whole ones of the same recording', async () => {
  const { kn, add, drain } = await setup();
  const item = await add('Meeting', meeting(), 'audio');
  await drain();
  await kn.makeMinutes(item.id, service().chat, fast);
  await assert.rejects(kn.makeMinutes(item.id, service({ fail: (user) => (linesOf(user).some((l) => l.id === 200) ? timeout() : null) }).chat, fast), /minutes you had are kept/);
  assert.equal((await kn.minutes(item.id))!.minutes.missing, undefined);
  assert.deepEqual(cited((await kn.minutes(item.id))!.minutes), tasks);
});

test('ideas: a timeout is not tried again by the queue; the ideas found are kept with a note, or the job says why it failed', async () => {
  const { kn, ai, add, drain } = await setup();
  let sent = 0;
  ai.onExtract = (segments) => {
    sent++;
    if (segments.some((t) => t.startsWith('Line 200 '))) throw timeout();
    return ideasOf(segments);
  };
  const item = await add('Meeting', meeting(), 'audio');
  await drain();
  assert.equal((await kn.job(item.id))?.status, 'done');
  assert.match((await kn.job(item.id))?.error ?? '', /^No ideas from/);
  const once = sent;
  ai.onExtract = () => {
    sent++;
    throw timeout();
  };
  const note = await add('Note', 'a short note');
  await drain();
  assert.equal(sent - once, 1);
  assert.deepEqual([(await kn.job(note.id))?.status, (await kn.job(note.id))?.error], ['failed', 'The AI service took too long.']);
});

test('two tasks said in one line are two tasks: the one the joining step leaves out is put back, a reworded one is not doubled', async () => {
  const one = 'Book the photographer for the launch';
  const two = 'Send the new date to the marketing team';
  const joinedAs = async (actions: { text: string; cite: number[] }[]) => {
    const chat = async (system: string, user: string) => {
      const first = linesOf(user)[0]?.id;
      if (/merge/i.test(system)) return JSON.stringify({ summary: 'All.', decisions: [], actions: actions.map((a) => ({ ...a, owner: null, due: null })) });
      const said = first === 0 ? [one, two].map((text) => ({ text, owner: null, due: null, cite: [5] })) : [];
      return JSON.stringify({ summary: `From ${first}.`, decisions: [], actions: said });
    };
    return (await composeMinutes(meeting(), chat, fast)).actions.map((a) => a.text);
  };
  assert.deepEqual(await joinedAs([{ text: one, cite: [5] }]), [one, two]);
  assert.deepEqual(await joinedAs([{ text: two, cite: [5] }]), [two, one]);
  assert.deepEqual(await joinedAs([{ text: 'Book a photographer for the launch', cite: [5] }, { text: 'Send marketing the new date', cite: [5] }]), ['Book a photographer for the launch', 'Send marketing the new date']);
  assert.deepEqual(await joinedAs([{ text: `${one}, and send the new date to the marketing team`, cite: [5] }]), [`${one}, and send the new date to the marketing team`]);
});

// About 60 minutes, so there are five parts or more.
const hour = () => Array.from({ length: 620 }, (_, i) => ({ ...meeting()[i % 420], locator: { startSec: i * 6, endSec: i * 6 + 6 } }));

test('a retry that times out again still shows every part that is finished, and names only the stretch that is missing', async () => {
  const { kn, add, drain } = await setup();
  const item = await add('Meeting', hour(), 'audio');
  await drain();
  const firsts: number[] = [];
  await composeMinutes(hour(), service({ fail: (user) => (firsts.push(partOf(user)), null) }).chat, fast);
  const parts = firsts.filter((n) => n >= 0);
  assert.ok(parts.length >= 5, String(parts.length));
  const bad = (user: string) => partOf(user) === parts[1] || partOf(user) === parts[2];

  const first = await kn.makeMinutes(item.id, service({ fail: (user) => (bad(user) ? new AiError('bad_reply', 'x') : null) }).chat, fast);
  const gap = { startSec: parts[1] * 6, endSec: parts[3] * 6 };
  assert.deepEqual(first.missing, [gap]);
  const retry = service({ fail: (user) => (bad(user) ? timeout() : null) });
  const again = await kn.makeMinutes(item.id, retry.chat, fast);
  assert.deepEqual(again.missing, [gap]);
  assert.deepEqual(cited(again), cited(first));
  assert.equal(retry.calls.length, 2, 'nothing is sent after the second timeout, not even to join the parts');
});

test('the halves of a part that was too long are found again after a stop, without sending the whole part', async () => {
  const saved = new Map<string, string>();
  const store = { read: async (k: string) => saved.get(k) ?? null, write: async (k: string, v: string) => void saved.set(k, v) };
  const parts = [[1, 2, 3, 4], [5, 6], [7, 8], [9, 10, 11, 12]];
  const run = async (fail: (part: number[]) => AiError | null) => {
    const sent: string[] = [];
    const out = await runParts<number, number>({
      parts,
      source: (part) => part.join(),
      send: async (part) => {
        sent.push(part.join());
        const err = fail(part);
        if (err) throw err;
        return part.length;
      },
      revive: (v) => v as number,
      store,
    });
    return { sent, done: out.done.map((d) => d.part.join()), missed: out.missed.map((m) => m.part.join()) };
  };
  const long = (part: number[]) => (part.length > 2 ? new AiError('too_long', 'x') : null);
  const middle = (part: number[]) => part[0] === 5 || part[0] === 7;
  assert.deepEqual((await run((p) => long(p) ?? (middle(p) ? new AiError('bad_reply', 'x') : null))).done, ['1,2', '3,4', '9,10', '11,12']);
  assert.deepEqual(await run((p) => long(p) ?? (middle(p) ? timeout() : null)), { sent: ['5,6', '7,8'], done: ['1,2', '3,4', '9,10', '11,12'], missed: ['5,6', '7,8'] });
});

test('ideas: a retry that times out again keeps the ideas of every finished part', async () => {
  const { kn, ai, add, drain } = await setup();
  const starts: string[] = [];
  let mode: 'learn' | 'fail' | 'timeout' = 'fail';
  let order = 0;
  ai.onExtract = (segments) => {
    if (!starts.includes(segments[0])) starts.push(segments[0]);
    const n = starts.indexOf(segments[0]);
    order++;
    if (n === 1 || n === 2) throw mode === 'timeout' ? timeout() : new AiError('bad_reply', 'x');
    return ideasOf(segments);
  };
  const item = await add('Meeting', hour().map((s, i) => ({ ...s, text: `${i}: ${s.text}` })), 'audio');
  await drain();
  assert.ok(starts.length >= 5, String(starts.length));
  const [ideas, note] = [await kn.ideas(item.id), (await kn.job(item.id))?.error];
  assert.match(note ?? '', /^No ideas from/);
  mode = 'timeout';
  order = 0;
  await kn.retry(item.id);
  await drain();
  assert.equal(order, 2);
  assert.deepEqual(await kn.ideas(item.id), ideas);
  assert.equal((await kn.job(item.id))?.error, note);
});

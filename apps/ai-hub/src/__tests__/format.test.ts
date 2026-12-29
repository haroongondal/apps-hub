import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appLine, clockText, formatCount, jobCountsText, keyHealthText, keysUnreadable, periodText, lastUsedText, plainError, recentRows, requestText, servicesFor, tokensText, usageText } from '../format.ts';

test('formatCount shortens thousands and millions', () => {
  assert.equal(formatCount(0), '0');
  assert.equal(formatCount(999), '999');
  assert.equal(formatCount(1000), '1k');
  assert.equal(formatCount(1234), '1.2k');
  assert.equal(formatCount(2_500_000), '2.5M');
});

test('formatCount rounds up into the next unit instead of showing 1000k', () => {
  assert.equal(formatCount(999_949), '999.9k');
  assert.equal(formatCount(999_950), '1M');
  assert.equal(formatCount(999_999), '1M');
  assert.equal(formatCount(1_000_000), '1M');
  assert.equal(formatCount(1_049_999), '1M');
  assert.equal(formatCount(1_050_000), '1.1M');
});

test('lastUsedText speaks in the largest whole unit', () => {
  const now = 10 * 86_400_000;
  assert.equal(lastUsedText(0, now), 'Never used');
  assert.equal(lastUsedText(now - 30_000, now), 'Used just now');
  assert.equal(lastUsedText(now - 5 * 60_000, now), 'Used 5 min ago');
  assert.equal(lastUsedText(now - 3 * 3_600_000, now), 'Used 3 h ago');
  assert.equal(lastUsedText(now - 86_400_000, now), 'Used 1 day ago');
  assert.equal(lastUsedText(now - 3 * 86_400_000, now), 'Used 3 days ago');
});

test('usageText covers no calls, one call and many', () => {
  assert.equal(usageText({ calls: 0, inputTokens: 0, outputTokens: 0 }), 'No calls yet');
  assert.equal(usageText({ calls: 1, inputTokens: 120, outputTokens: 7 }), '1 call, 120 tokens in, 7 out');
  assert.equal(usageText({ calls: 12, inputTokens: 3400, outputTokens: 1200 }), '12 calls, 3.4k tokens in, 1.2k out');
});

test('plainError keeps only the module message', () => {
  const wrapped = new Error("Call to function 'AiHubCore.addKey' has been rejected.\n→ Caused by: Enter a model id.");
  assert.equal(plainError(wrapped), 'Enter a model id.');
  assert.equal(plainError(new Error('Plain.')), 'Plain.');
  assert.equal(plainError(new Error('')), 'Something went wrong. Try again.');
  const java = new Error("Call to function 'AiHubCore.addKey' has been rejected.\n→ Caused by: java.lang.IllegalArgumentException: This doesn't look like a Gemini key.");
  assert.equal(plainError(java), "This doesn't look like a Gemini key.");
  assert.equal(plainError(new Error('kotlin.IllegalStateException: Your saved keys couldn\'t be opened.')), "Your saved keys couldn't be opened.");
  assert.equal(plainError(new Error('Use a newer app: java.lang.Exception: kept')), 'Use a newer app: java.lang.Exception: kept');
});

test('keysUnreadable spots the vault message', () => {
  assert.ok(keysUnreadable("Your saved keys couldn't be opened. Try again."));
  assert.ok(!keysUnreadable('Enter a model id.'));
});

test('servicesFor matches what each job can run on', () => {
  assert.deepEqual(servicesFor('chat'), ['groq', 'gemini']);
  assert.deepEqual(servicesFor('vision'), ['gemini']);
  assert.deepEqual(servicesFor('embed'), ['gemini']);
  assert.deepEqual(servicesFor('transcribe'), ['groq']);
});

test('requestText names the job, the service and when, never what was asked', () => {
  const now = 10 * 86_400_000;
  assert.equal(requestText({ job: 'chat', service: 'groq', time: now - 5 * 60_000 }, now), 'Chat with Groq. Used 5 min ago');
  assert.equal(requestText({ job: 'vision', service: 'gemini', time: now - 10_000 }, now), 'Images with Gemini. Used just now');
});

test('requestText says why a request failed: kind, HTTP status and whether the other service was tried', () => {
  const now = 10 * 86_400_000;
  const time = now - 10_000;
  assert.equal(
    requestText({ job: 'chat', service: 'groq', time, error: 'bad_request', code: 413 }, now),
    'Chat with Groq failed just now: request rejected (HTTP 413)',
  );
  assert.equal(requestText({ job: 'chat', service: 'groq', time, error: 'too_large', code: 413 }, now), 'Chat with Groq failed just now: request too long (HTTP 413)');
  assert.equal(
    requestText({ job: 'chat', service: 'gemini', time, error: 'server', code: 503, fellBack: true }, now),
    'Chat with Gemini failed just now: service error (HTTP 503), other service tried too',
  );
  assert.equal(
    requestText({ job: 'embed', service: 'gemini', time, error: 'server', code: 200, detail: 'fields data, data 1 of 8 texts' }, now),
    'Search with Gemini failed just now: service error (HTTP 200), fields data, data 1 of 8 texts',
  );
  assert.equal(requestText({ job: 'embed', service: 'gemini', time, error: 'offline' }, now), 'Search with Gemini failed just now: no connection');
  assert.equal(requestText({ job: 'chat', service: 'groq', time, error: 'dropped' }, now), 'Chat with Groq failed just now: connection lost');
  assert.equal(requestText({ job: 'chat', service: 'groq', time, error: 'something_new' }, now), 'Chat with Groq failed just now: unexpected error');
  assert.equal(requestText({ job: 'chat', service: 'groq', time: now - 5 * 60_000, error: 'timeout' }, now), 'Chat with Groq failed 5 min ago: timed out');
});

test('keyHealthText names ok, limited with a clock time, refused and unknown', () => {
  const now = Date.parse('2026-12-02T10:00:00');
  const until = Date.parse('2026-12-02T14:20:00');
  assert.equal(clockText(until), '14:20');
  assert.equal(keyHealthText(undefined, now), 'Not checked yet');
  assert.equal(keyHealthText({ state: 'unknown' }, now), 'Not checked yet');
  assert.equal(keyHealthText({ state: 'ok', at: now - 5 * 60_000 }, now), 'Working. Checked 5 min ago');
  assert.equal(keyHealthText({ state: 'limited', at: now, until }, now), 'Limited until 14:20');
  assert.equal(keyHealthText({ state: 'limited', at: now, until: now - 1 }, now), 'Limited');
  assert.equal(keyHealthText({ state: 'limit_passed', at: now - 1 }, now), 'Was limited. The wait is over, not tried since');
  assert.equal(keyHealthText({ state: 'refused', at: now, code: 401 }, now), 'Refused (HTTP 401). Check this key');
  assert.equal(keyHealthText({ state: 'refused', at: now }, now), 'Refused. Check this key');
});

test('jobCountsText and periodText count by job in plain words', () => {
  const base = { calls: 0, inputTokens: 0, outputTokens: 0, images: 0, texts: 0, audioSeconds: 0 };
  assert.equal(jobCountsText('chat', { ...base, calls: 1, inputTokens: 1200, outputTokens: 40 }), '1 call, 1.2k in, 40 out');
  assert.equal(jobCountsText('vision', { ...base, calls: 2, inputTokens: 10, outputTokens: 5, images: 2 }), '2 calls, 10 in, 5 out, 2 images');
  assert.equal(jobCountsText('embed', { ...base, calls: 2, texts: 40 }), '2 calls, 40 texts');
  assert.equal(jobCountsText('transcribe', { ...base, calls: 1, audioSeconds: 150 }), '1 call, 3 min of audio');
  assert.equal(jobCountsText('transcribe', { ...base, calls: 1, audioSeconds: 0 }), '1 call');
  assert.equal(periodText(undefined), 'No calls');
  assert.equal(periodText({ ...base, byJob: {} }), 'No calls');
  assert.equal(
    periodText({ ...base, calls: 3, byJob: { embed: { ...base, calls: 2, texts: 40 }, chat: { ...base, calls: 1, inputTokens: 5, outputTokens: 1 } } }),
    'Chat 1 call, 5 in, 1 out. Search 2 calls, 40 texts',
  );
});

test('an app row counts requests in plain words; tokens have their own text for Advanced', () => {
  const now = 10 * 86_400_000;
  const base = { calls: 0, inputTokens: 0, outputTokens: 0, images: 0, texts: 0, audioSeconds: 0, byJob: {} };
  const used = {
    calls: 12, inputTokens: 3400, outputTokens: 1200, lastUsed: now - 5 * 60_000,
    today: { ...base, calls: 1, byJob: { chat: { ...base, calls: 1, inputTokens: 5, outputTokens: 1 } } },
    last30: { ...base, calls: 9, byJob: { chat: { ...base, calls: 9, inputTokens: 50, outputTokens: 10 } } },
  };
  assert.equal(appLine(used, now), '1 request today, 9 in the last 30 days. Used 5 min ago.');
  assert.doesNotMatch(appLine(used, now), /token/);
  assert.equal(appLine({ ...used, calls: 0, lastUsed: 0, today: base, last30: base }, now), 'No requests yet.');
  assert.equal(tokensText(used), '12 calls, 3.4k tokens in, 1.2k out.\nToday: Chat 1 call, 5 in, 1 out.\nLast 30 days: Chat 9 calls, 50 in, 10 out.');
});

test('recent requests show the five newest; See all shows the rest and Show fewer closes them', () => {
  const list = [1, 2, 3, 4, 5, 6, 7];
  assert.deepEqual(recentRows([], false), { first: [], rest: [], toggle: null });
  assert.deepEqual(recentRows(list.slice(0, 5), false), { first: [1, 2, 3, 4, 5], rest: [], toggle: null });
  // Left open while the list shrank: nothing to toggle.
  assert.deepEqual(recentRows([1], true), { first: [1], rest: [], toggle: null });
  assert.deepEqual(recentRows(list, false), { first: [1, 2, 3, 4, 5], rest: [], toggle: { title: 'See all 7', subtitle: '2 more not shown' } });
  assert.deepEqual(recentRows(list, true), { first: [1, 2, 3, 4, 5], rest: [6, 7], toggle: { title: 'Show fewer' } });
});

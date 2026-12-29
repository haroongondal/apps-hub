import assert from 'node:assert/strict';
import { test } from 'node:test';

import { AiError, type Job } from '@apps-hub/knowledge-core';

import { canRetry, captureTitle, citationLabel, clockTime, jobLabel, memoryDetail, minutesDetail, actionError, missingLine, noteTitle, seekTo, sourceText } from '../nexus/labels.ts';

const job = (over: Partial<Job>): Job => ({ itemId: 'x', stage: 'text', status: 'queued', attempts: 0, error: null, updatedAt: 0, ...over });
const none = { ideas: 0, links: 0 };

test('a note is titled by its first non-empty line, without a heading mark', () => {
  assert.equal(noteTitle('\n\n# Event sourcing\nbody'), 'Event sourcing');
  assert.equal(noteTitle('   \n'), 'Untitled note');
  const long = noteTitle('x'.repeat(200));
  assert.equal(Array.from(long).length, 80);
  assert.ok(long.endsWith('…'));
});

test('voice notes and photos are titled by when they were captured', () => {
  const at = new Date(2026, 10, 18, 9, 5);
  assert.equal(captureTitle('audio', at), 'Voice note, 18 Nov 09:05');
  assert.equal(captureTitle('image', at), 'Photo, 18 Nov 09:05');
});

test('the card says what the queue is doing, in plain words', () => {
  assert.deepEqual(jobLabel(null, 'note', 'ready', none), { label: 'Not processed yet', tone: 'neutral' });
  assert.equal(jobLabel(job({}), 'audio', 'ready', none).label, 'Transcribing…');
  assert.equal(jobLabel(job({ stage: 'graph', status: 'running' }), 'note', 'ready', none).label, 'Finding ideas…');
  assert.deepEqual(jobLabel(job({}), 'note', 'no-key', none), { label: 'Add a key in AI hub', tone: 'warn' });
  assert.equal(jobLabel(job({}), 'note', 'missing', none).label, 'AI needs AI hub');
  assert.equal(jobLabel(job({}), 'note', 'not-allowed', none).label, 'Allow Nexus in AI hub');
  assert.equal(jobLabel(job({ error: 'Offline.' }), 'note', 'ready', none).label, 'Offline.');
  assert.equal(jobLabel(job({ error: 'Offline.', status: 'running' }), 'audio', 'ready', none).label, 'Transcribing…'); // back online, working again
  assert.deepEqual(jobLabel(job({ stage: 'done', status: 'done' }), 'pdf', 'missing', { ideas: 1, links: 6 }), { label: '1 idea, 6 links', tone: 'ok' });
  assert.equal(jobLabel(job({ stage: 'done', status: 'done' }), 'pdf', 'ready', { ideas: 2, links: 0 }).label, '2 ideas');
  assert.equal(jobLabel(job({ stage: 'done', status: 'done' }), 'note', 'ready', none).label, 'Ready'); // a short note has no ideas, and that is fine
  assert.equal(jobLabel(job({ status: 'failed', error: 'HTTP 400' }), 'note', 'ready', none).tone, 'danger');
  assert.deepEqual(jobLabel(null, 'pdf', 'ready', none, true), { label: 'Not in Nexus', tone: 'neutral' }); // kept out wins over any stale job
});

test('a text that is too long is called that, and a lost connection too', () => {
  const long = new AiError('too_long', 'This is too long for the AI service to take in one go.');
  assert.match(actionError(long), /too long/);
  assert.doesNotMatch(actionError(long), /connection/);
  assert.match(jobLabel(job({ status: 'failed', error: long.message }), 'audio', 'ready', none).label, /too long/);
  assert.equal(actionError(new AiError('timeout', 'The AI service took too long.')), 'The AI service took too long. Wait a moment, then try again.');
  assert.equal(actionError(new AiError('dropped', 'The connection was lost. Nexus tries again.')), 'The connection was lost. Wait a moment, then try again.');
});

test('ideas found with a stretch missing name it', () => {
  const done = job({ stage: 'done', status: 'done', error: 'No ideas from 10:00 to 20:00.' });
  assert.deepEqual(jobLabel(done, 'audio', 'ready', { ideas: 4, links: 1 }), { label: '4 ideas, 1 link. No ideas from 10:00 to 20:00.', tone: 'warn' });
  assert.equal(canRetry(done), true);
  assert.equal(canRetry(job({ stage: 'done', status: 'done' })), false);
  assert.equal(canRetry(job({ status: 'failed', error: 'x' })), true);
  assert.equal(canRetry(null), false);
});

test('minutes name the stretches they leave out', () => {
  assert.equal(missingLine([{ startSec: 600, endSec: 1200 }]), '10:00 to 20:00');
  assert.equal(missingLine([{ startSec: 0, endSec: 60 }, { startSec: 3600, endSec: 3700 }]), '0:00 to 1:00 and 1:00:00 to 1:01:40');
});

test('minutes times read m:ss under an hour and h:mm:ss after', () => {
  assert.equal(clockTime(0), '0:00');
  assert.equal(clockTime(65.9), '1:05');
  assert.equal(clockTime(3599), '59:59');
  assert.equal(clockTime(3600), '1:00:00');
  assert.equal(clockTime(3 * 3600 + 7 * 60 + 9), '3:07:09');
  assert.equal(clockTime(-2), '0:00');
});

test('a minutes line says who, when it is due and where it was said, and seeks to its first cite', () => {
  const cites = [
    { segment: 4, startSec: 62 },
    { segment: 9, startSec: 3700 },
  ];
  assert.equal(minutesDetail({ text: 'Send the plan', owner: 'Sam', due: 'by Friday', cites }), 'Sam · by Friday · 1:02, 1:01:40');
  assert.equal(minutesDetail({ text: 'Budget agreed', cites: [cites[0]] }), '1:02');
  assert.equal(seekTo({ text: 'x', cites }), 62);
});

test('a waiting item says "Waiting for a connection" only while the phone has none', () => {
  const waiting = job({ error: 'Waiting for a connection' });
  assert.deepEqual(jobLabel(waiting, 'note', 'ready', none, false, true), { label: 'Waiting for a connection', tone: 'warn' });
  assert.equal(jobLabel(waiting, 'note', 'ready', none, false, false).tone, 'accent', 'back online it is simply next in line');
  assert.equal(jobLabel(job({ error: 'Waiting for AI hub to answer' }), 'note', 'ready', none, false, false).label, 'Waiting for AI hub to answer');
});

test('a minutes failure says what happened and how to fix it', () => {
  assert.match(actionError(new AiError('rate', 'AI hub is busy. Nexus tries again in a moment.')), /wait a minute, then try again/i);
  assert.equal(actionError(new AiError('auth', 'Add a key in AI hub')), 'Add a key in AI hub');
  assert.match(actionError(new AiError('unanswered', 'Waiting for AI hub to answer')), /did not answer.*try again/i);
  assert.equal(actionError(new AiError('server', 'The AI service took too long. Nexus tries again.')), 'The AI service took too long. Wait a moment, then try again.');
  assert.equal(actionError(new AiError('bad_reply', 'AI hub sent the wrong number of embeddings. Nexus tries again.')), 'AI hub sent the wrong number of embeddings. Wait a moment, then try again.');
  assert.equal(actionError(new AiError('bad_reply', 'Nexus could not get readable minutes from the AI service after 3 tries. Try again later.')), 'Nexus could not get readable minutes from the AI service after 3 tries. Try again later.');
  assert.match(actionError(new AiError('offline', 'x')), /did not answer.*try again/i);
  assert.match(actionError(new AiError('offline', 'x')), /no connection/);
  assert.doesNotMatch(actionError(new AiError('unanswered', 'x')), /no connection/);
  assert.equal(jobLabel(job({ status: 'failed', error: 'The AI service took too long. Nexus tries again.' }), 'note', 'ready', none).label, "Couldn't process it: The AI service took too long.");
  assert.match(jobLabel(job({ status: 'failed', error: 'Waiting for AI hub to answer' }), 'note', 'ready', none).label, /AI hub never answered/);
  assert.equal(jobLabel(job({ error: 'Waiting for AI hub to answer' }), 'note', 'ready', none).label, 'Waiting for AI hub to answer');
  assert.equal(actionError(new Error('This recording is too short to make minutes from.')), 'This recording is too short to make minutes from.');
});

const cite = (o: Partial<Parameters<typeof citationLabel>[0]>) => ({ n: 2, itemId: 'i', title: 'Message from Bank, 3 Nov', kind: 'note' as const, locator: null, text: 't', origin: null, ...o });

test('a citation names a source item by where it came from and any other item by its title', () => {
  assert.equal(citationLabel(cite({ origin: 'From Inflow message, 3 Nov' })), '2 · From Inflow message, 3 Nov');
  assert.equal(citationLabel(cite({ title: 'Trip plan' })), '2 · Trip plan');
  assert.equal(citationLabel(cite({ title: 'Call', locator: { startSec: 62, endSec: 70 } })), '2 · Call, 1:02');
});

test('a source item shows its text without the label line it was saved with', () => {
  assert.equal(sourceText('From Inflow message, 3 Nov, from Bank\n\nYour card ending 1234 was used.'), 'Your card ending 1234 was used.');
  assert.equal(sourceText('Deputy finished it.\n\nFrom the notes'), 'Deputy finished it.\n\nFrom the notes');
});

test('a memory says where it came from, who changed it and whether it is about health', () => {
  const source = { itemId: 'a', title: 'Clinic letter', kind: 'pdf' as const, locator: { page: 2 } };
  assert.equal(memoryDetail({ own: false, health: true, source }), 'From Clinic letter, p. 2 · Health');
  assert.equal(memoryDetail({ own: true, health: false, source: { ...source, locator: null } }), 'Changed by you, from Clinic letter');
  assert.equal(memoryDetail({ own: true, health: false, source: null }), undefined);
});

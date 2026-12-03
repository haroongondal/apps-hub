import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// content.segments sends a recording or a picture to the AI service. The queue checks Keep out before it calls segments,
// but anything segments awaits before the upload (reading the language file) is a moment the owner can keep the item
// out, so the upload must check again with nothing awaited in between. expo-file-system does not load in node, so this
// reads the source.
const content = readFileSync(join(import.meta.dirname, '..', 'nexus', 'content.ts'), 'utf8');
const segments = content.slice(content.indexOf('async segments(item, check)'), content.indexOf('async saved('));

// The awaits in the branch that starts at `branch`, from its start or its last check up to `call`.
function awaitsBefore(branch: string, call: string): string[] {
  const from = segments.indexOf(branch);
  const at = segments.indexOf(call, from);
  assert.ok(from > 0 && at > from, `${call} is in the ${branch} branch`);
  const before = segments.slice(from, at).replace(/\bawait\s*$/, ''); // the await of the call itself
  const lastCheck = before.lastIndexOf('await check?.()');
  return (before.slice(lastCheck < 0 ? 0 : lastCheck + 'await check?.()'.length).match(/\bawait\b[^;\n]*/g) ?? []);
}

test('a small recording is uploaded only after a fresh Keep out check', () => {
  assert.deepEqual(awaitsBefore("if (item.kind === 'audio')", 'return upload(file, ext, language)'), []);
});

test('a picture is read with nothing awaited since the queue checked Keep out', () => {
  assert.deepEqual(awaitsBefore("if (item.kind === 'image')", 'ai.readImage(file)'), []);
});

test('a long recording passes the check on, which runs before each cut and upload', () => {
  assert.match(segments, /transcribeFiles\(item\.id, \[\{ file, offsetMs: 0 \}\], check, language\)/);
});

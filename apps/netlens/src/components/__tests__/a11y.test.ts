import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

const read = (rel: string) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');

test('the guest Wi-Fi QR code is drawn left to right even on a right-to-left phone, so it is never mirrored', () => {
  const qr = read('../QrCode.tsx');
  // The modules are placed with `left`, which React Native flips to the right edge in Urdu or Arabic.
  assert.match(qr, /left: \(run\.col \+ QUIET_ZONE\) \* cell/);
  assert.match(qr, /style=\{\{ width: size, height: size, backgroundColor: PAPER, alignSelf: 'center', direction: 'ltr' \}\}/);
});

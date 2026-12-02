import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SPEECH_LANGUAGES, speechLanguageId, speechTag } from '../speechLanguage.ts';

test('the three choices carry their own-script labels and recognizer tags', () => {
  assert.deepEqual(
    SPEECH_LANGUAGES.map((l) => [l.id, l.label, l.tag]),
    [['en', 'English', 'en-US'], ['ur', 'اردو', 'ur-PK'], ['ar', 'عربي', 'ar']],
  );
});

test('an unknown or missing id falls back to English', () => {
  assert.equal(speechLanguageId(undefined), 'en');
  assert.equal(speechLanguageId('fr'), 'en');
  assert.equal(speechLanguageId('ur'), 'ur');
  assert.equal(speechTag('xx'), 'en-US');
  assert.equal(speechTag('ar'), 'ar');
});

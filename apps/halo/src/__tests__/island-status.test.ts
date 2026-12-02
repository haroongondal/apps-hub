import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accessLine, notchStatus, STATUS_ROW } from '../island/status.ts';

test('the status follows the accessibility service', () => {
  assert.equal(notchStatus(true), 'on');
  assert.equal(notchStatus(false), 'off');
});

test('the access line says what to do when access is off', () => {
  assert.equal(accessLine(true), 'Notch can show now playing and calls.');
  assert.ok(accessLine(false).includes('Turn it on'));
});

test('enabled in Settings but not running is stopped', () => {
  assert.equal(notchStatus(false, true), 'stopped');
  assert.equal(notchStatus(false, false), 'off');
  assert.equal(notchStatus(true, true), 'on');
  assert.equal(notchStatus(true, false), 'on');
});

test('every status has a row and the stopped one names Autostart', () => {
  assert.ok(STATUS_ROW.stopped.subtitle.includes('Autostart'));
  assert.equal(STATUS_ROW.on.title, 'On');
  assert.equal(STATUS_ROW.off.title, 'Off');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { forDevice } from '../sheet-result.ts';

const ping = { ip: '192.168.1.20', port: 80, rtts: [4, 5, 6] };

test("a ping for the device the sheet showed before does not show on the next device's sheet", () => {
  // Ping on the TV, close the sheet, open the printer: the TV's times land while the printer is shown.
  assert.equal(forDevice(ping, '192.168.1.31'), null);
});

test('the ping shows on the device it was measured for', () => {
  assert.equal(forDevice(ping, '192.168.1.20'), ping);
});

test('nothing shows with no sheet open or no result', () => {
  assert.equal(forDevice(ping, null), null);
  assert.equal(forDevice(null, '192.168.1.20'), null);
});

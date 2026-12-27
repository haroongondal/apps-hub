import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { BUNDLED_SONGS, reelIntro, reelSong, songForStyle, songTurn, type BundledSong } from '../reel/bundled-songs.ts';

const DIR = path.join(import.meta.dirname, '../../assets/songs');
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const bundled = (name: string, style: BundledSong['style']): BundledSong =>
  ({ name, style, author: 'Someone', page: 'https://example.org/song', licence: 'CC0 1.0', durationS: 90, volume: 1, file: `${name}.mp3`, load: () => 1 });
const file = (name: string) => ({ uri: `file:///songs/${name}.mp3`, name, durationS: 90 });

test('a style takes its songs in turn, the same one for the same reel; another style\'s song before silence', () => {
  const songs = [bundled('Slow', 'calm'), bundled('Fast', 'upbeat'), bundled('Slower', 'calm')];
  assert.deepEqual([0, 1, 2, 3].map(turn => songForStyle(songs, 'calm', turn)?.name), ['Slow', 'Slower', 'Slow', 'Slower']);
  assert.equal(songForStyle(songs, 'calm', 1), songForStyle(songs, 'calm', 1));
  assert.equal(songForStyle(songs, 'cinematic', 1)?.name, 'Fast');
  assert.equal(songForStyle([], 'calm', 5), null);
  const played = new Set(['calm', 'upbeat', 'cinematic'].flatMap(s => [0, 1].map(turn => songForStyle(BUNDLED_SONGS, s as BundledSong['style'], turn)?.file)));
  assert.equal(played.size, 6, 'none of the six is left out');
});

test('the turn is read from the phone as untrusted text', () => {
  assert.equal(songTurn('7'), 7);
  for (const odd of ['', 'x', '-1', '1.5', '1e99', undefined]) assert.equal(songTurn(odd), 0, String(odd));
});

test('the owner\'s song wins over the bundled one, and Remove means no music at all', () => {
  assert.equal(reelSong(null, file('bundled'))?.name, 'bundled');
  assert.equal(reelSong(file('mine'), file('bundled'))?.name, 'mine');
  assert.equal(reelSong('none', file('bundled')), null);
  assert.equal(reelSong(null, null), null);
});

test('the page promises music only when the app has songs', () => {
  assert.match(reelIntro(1), /a moving video with music\./);
  assert.doesNotMatch(reelIntro(0), /music/);
  const screen = read('../../app/reel.tsx');
  assert.match(screen, /subtitle=\{reelIntro\(BUNDLED_SONGS\.length\)\}/);
  assert.doesNotMatch(screen, /with music/);
});

test('all six are offered by name wherever a person adds music, above the free song search', () => {
  const panel = read('../media/FreeSongs.tsx');
  const both = panel.slice(panel.indexOf('export function FreeSongs('));
  assert.match(both, /<AppSongs onPick=\{onPick\} \/>\s*<FreesoundSearch onPick=\{onPick\} \/>/);
  assert.match(panel, /BUNDLED_SONGS\.map\(/);
  for (const screen of ['../../app/reel.tsx', '../../app/video.tsx']) assert.match(read(screen), /<FreeSongs onPick=/);
});

test('every song is the approved file, with its author, page, licence and hash beside it, and the app can load it', () => {
  const licences = read('../../assets/songs/LICENSES.md');
  const { resolver } = createRequire(import.meta.url)('../../metro.config.js') as { resolver: { assetExts: string[] } };
  const manifest = read('../reel/bundled-songs.ts');
  assert.deepEqual(BUNDLED_SONGS.map(s => s.file).sort(), readdirSync(DIR).filter(f => f !== 'LICENSES.md').sort());
  for (const s of BUNDLED_SONGS) {
    const row = licences.split('\n').find(l => l.startsWith(`| ${s.file} |`));
    assert.ok(row, s.file);
    for (const x of [s.name, s.author, s.page, s.licence, createHash('sha256').update(readFileSync(path.join(DIR, s.file))).digest('hex')]) assert.ok(row.includes(x), `${s.file}: ${x}`);
    assert.ok(resolver.assetExts.includes(path.extname(s.file).slice(1)), `Metro bundles ${s.file}`);
    assert.ok(manifest.includes(`require('../../assets/songs/${s.file}')`), s.file);
  }
});

// An Ogg Vorbis file says its rate in its first page and its exact length in its last.
function oggLengthS(f: string): number {
  const b = readFileSync(path.join(DIR, f)), id = b.indexOf('\x01vorbis', 0, 'latin1'), last = b.lastIndexOf('OggS', undefined, 'latin1');
  assert.ok(b.toString('latin1', 0, 4) === 'OggS' && id > 0 && id < 64 && b[id + 11] === 2, `${f} is stereo Ogg Vorbis`);
  return Number(b.readBigInt64LE(last + 6)) / b.readUInt32LE(id + 12);
}

// The rule: a song lasts a minute, the longest fixed reel, or it is a loop. A shorter song starts again inside a reel (planReel,
// musicPieces), which is only unheard when its end runs into its beginning and the length given here is exact to the sample.
test('a bundled song is a minute or longer, or a loop that joins its own beginning without a gap', () => {
  assert.deepEqual(BUNDLED_SONGS.filter(s => s.loop).map(s => s.file), ['snowfall.ogg']);
  for (const s of BUNDLED_SONGS) {
    assert.ok(s.durationS >= 60 || s.loop, `${s.file}: ${s.durationS} s`);
    if (s.file.endsWith('.ogg')) assert.ok(s.loop ? oggLengthS(s.file) === s.durationS : Math.abs(oggLengthS(s.file) - s.durationS) < 0.01, `${s.file}: ${oggLengthS(s.file)} s`);
  }
});

// ---- measured on a Mac, whose own afconvert decodes both kinds; elsewhere these are skipped ----
const mac = existsSync('/usr/bin/afconvert') ? false : 'needs afconvert (macOS)';
function decode(f: string): { left: Float64Array; right: Float64Array } {
  const dir = mkdtempSync(path.join(tmpdir(), 'song-'));
  try {
    execFileSync('/usr/bin/afconvert', ['-f', 'WAVE', '-d', 'LEI16@44100', path.join(DIR, f), path.join(dir, 'a.wav')]);
    const b = readFileSync(path.join(dir, 'a.wav'));
    let p = 12;
    while (b.toString('latin1', p, p + 4) !== 'data') p += 8 + b.readUInt32LE(p + 4);
    const n = Math.min(b.readUInt32LE(p + 4), b.length - p - 8) >> 2;
    const ch = (o: number) => Float64Array.from({ length: n }, (_, i) => b.readInt16LE(p + 8 + i * 4 + o) / 32768);
    return { left: ch(0), right: ch(2) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
// Loudness as broadcasters measure it (ITU-R BS.1770): an ear-like filter, 0.4 s blocks, quiet blocks left out. In LUFS.
function loudness(chs: Float64Array[]): number {
  const filter = (x: Float64Array, [b0, b1, b2, a1, a2]: number[]) => {
    const y = new Float64Array(x.length);
    for (let i = 0, x1 = 0, x2 = 0, y1 = 0, y2 = 0; i < x.length; i++) { const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v; }
    return y;
  };
  const stage = (hz: number, q: number, b: (k: number, q: number) => number[]) => { const k = Math.tan((Math.PI * hz) / 44_100), a0 = 1 + k / q + k * k; return [...b(k, q), 2 * (k * k - 1) / a0, (1 - k / q + k * k) / a0]; };
  const shelf = stage(1681.974450955533, 0.7071752369554196, (k, q) => { const a0 = 1 + k / q + k * k, vh = 10 ** (3.999843853973347 / 20), vb = vh ** 0.4996667741545416; return [(vh + vb * k / q + k * k) / a0, 2 * (k * k - vh) / a0, (vh - vb * k / q + k * k) / a0]; });
  const high = stage(38.13547087602444, 0.5003270373238773, () => [1, -2, 1]);
  const heard = chs.map(c => filter(filter(c, shelf), high)), blocks: number[] = [];
  for (let i = 0; i + 17_640 <= heard[0].length; i += 4410) { let e = 0; for (const c of heard) for (let j = i; j < i + 17_640; j++) e += c[j] * c[j]; blocks.push(e / 17_640); }
  const db = (v: number) => -0.691 + 10 * Math.log10(v), mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  const loud = blocks.filter(v => db(v) > -70), floor = db(mean(loud)) - 10;
  return db(mean(loud.filter(v => db(v) > floor)));
}

test('the six sound equally loud at the volume each is given, and none is pushed into distortion', { skip: mac }, () => {
  const levels = BUNDLED_SONGS.map(s => {
    const { left, right } = decode(s.file);
    assert.ok(Math.abs(left.length / 44_100 - s.durationS) < 0.1, `${s.file} lasts ${left.length / 44_100} s`);
    const peak = Math.max(left.reduce((m, v) => Math.max(m, Math.abs(v)), 0), right.reduce((m, v) => Math.max(m, Math.abs(v)), 0));
    assert.ok(s.volume > 0 && s.volume <= 1.5 && peak * s.volume <= 1, `${s.file}: peak ${peak} at ${s.volume}`);
    return loudness([left, right]) + 20 * Math.log10(s.volume);
  });
  const spread = Math.max(...levels) - Math.min(...levels);
  assert.ok(spread <= 2, `${spread.toFixed(1)} dB apart: ${levels.map((l, i) => `${BUNDLED_SONGS[i].file} ${l.toFixed(1)}`).join(', ')}`);
});

test('a loop has no silence at its ends and no click where it starts again', { skip: mac }, () => {
  for (const s of BUNDLED_SONGS.filter(x => x.loop)) {
    const { left, right } = decode(s.file), n = left.length;
    assert.equal(n / 44_100, s.durationS, 'exact, so the pieces touch');
    const quiet = (i: number) => Math.abs(left[i]) < 0.003 && Math.abs(right[i]) < 0.003;
    let ends = 0;
    for (let i = 0; quiet(i); i++) ends++;
    for (let i = n - 1; quiet(i); i--) ends++;
    assert.ok(ends / 44_100 < 0.01, `${ends / 44_100} s of silence`);
    let step = 0;
    for (let i = 1; i < n; i++) step = Math.max(step, Math.abs(left[i] - left[i - 1]));
    assert.ok(Math.abs(left[0] - left[n - 1]) < step / 2, 'a smaller jump than the music itself makes');
  }
});

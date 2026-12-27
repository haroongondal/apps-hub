import type { AudioSource, ReelPreset } from '@apps-hub/media-core';

// Songs that ship inside the app, so a reel has music without choosing any: six CC0 songs the owner approved on 2026-12-27.
// assets/songs/LICENSES.md holds each one's author, page, licence and hash. loop: its end runs into its beginning. volume levels
// them, because as recorded they are up to 12 dB apart (bundled-songs.test.ts measures it).
export interface BundledSong {
  file: string; name: string; author: string; page: string; licence: 'CC0 1.0'; style: ReelPreset; durationS: number; volume: number; loop?: true;
  load: () => number;
}
export const BUNDLED_SONGS: BundledSong[] = [
  {
    file: 'snowfall.ogg', name: 'Snowfall', author: 'Kistol', page: 'https://opengameart.org/content/snowfall', licence: 'CC0 1.0',
    style: 'calm', durationS: 49.5, volume: 1.29, loop: true, load: () => require('../../assets/songs/snowfall.ogg'),
  },
  {
    file: 'chill-lofi-inspired.mp3', name: 'Chill lofi inspired', author: 'omfgdude', page: 'https://opengameart.org/content/chill-lofi-inspired', licence: 'CC0 1.0',
    style: 'calm', durationS: 123.1, volume: 0.8, load: () => require('../../assets/songs/chill-lofi-inspired.mp3'),
  },
  {
    file: 'happy-ukelele-island-surfing-theme.mp3', name: 'Happy Ukelele Island Surfing Theme', author: 'Tarush Singhal',
    page: 'https://opengameart.org/content/happy-ukelele-island-surfing-theme', licence: 'CC0 1.0',
    style: 'upbeat', durationS: 135.8, volume: 1, load: () => require('../../assets/songs/happy-ukelele-island-surfing-theme.mp3'),
  },
  {
    file: 'funked-up.mp3', name: 'Funked Up', author: 'Joth', page: 'https://opengameart.org/content/funked-up', licence: 'CC0 1.0',
    style: 'upbeat', durationS: 66.2, volume: 0.48, load: () => require('../../assets/songs/funked-up.mp3'),
  },
  {
    file: 'the-field-of-dreams.mp3', name: 'The Field Of Dreams', author: 'pauliuw', page: 'https://opengameart.org/content/the-field-of-dreams', licence: 'CC0 1.0',
    style: 'cinematic', durationS: 84.6, volume: 1.5, load: () => require('../../assets/songs/the-field-of-dreams.mp3'),
  },
  {
    file: 'beautiful-forest-orchestra.ogg', name: 'Beautiful Forest', author: 'nene', page: 'https://opengameart.org/content/beautiful-forest-orchestra', licence: 'CC0 1.0',
    style: 'cinematic', durationS: 70, volume: 0.71, load: () => require('../../assets/songs/beautiful-forest-orchestra.ogg'),
  },
];

// turn: a number that goes up with each reel, so a style's songs take turns while one reel keeps its own.
export function songForStyle(songs: BundledSong[], style: ReelPreset, turn: number): BundledSong | null {
  const own = songs.filter(s => s.style === style), from = own.length ? own : songs;
  return from[turn % from.length] ?? null;
}

export const songTurn = (text: string | undefined): number => (/^\d{1,9}$/.test(text ?? '') ? Number(text) : 0);

// A song on its way into a reel or a video; volume as in the plan, 1 when left out.
export interface AppSong extends AudioSource { volume?: number }

// chosen: the owner's own song, or 'none' after Remove.
export const reelSong = (chosen: AppSong | 'none' | null, bundled: AppSong | null): AppSong | null =>
  chosen === 'none' ? null : chosen ?? bundled;

export const reelIntro = (songs: number): string =>
  `Design Editor picks your best photos, leaves out receipts and screenshots, and makes a moving video${songs ? ' with music' : ''}. Everything stays on your phone.`;

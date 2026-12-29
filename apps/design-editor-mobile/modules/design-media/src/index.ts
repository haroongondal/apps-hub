import { requireNativeModule } from 'expo-modules-core';
import type { Job, MediaInfo, Output, RawShare } from '@apps-hub/media-core';

// SPEC §7.1: Phase 1 core plus the Phase 4 calls below.
export interface CodecInfo {
  name: string; mime: string; encoder: boolean; hardware: boolean; vendor: boolean;
  bitrateModes: ('cq' | 'vbr' | 'cbr' | 'cbr_fd')[]; maxWidth: number; maxHeight: number; maxFps1080?: number; hdrEditing: boolean;
}
export interface AttemptLog { attempt: number; plannedBytes: number; actualBytes: number; seconds: number; mode: 'vbr' | 'cbr' }
// tool, inputName and the times let the Queue screen draw a row after the app process was killed and restarted.
export interface NativeJobStatus {
  id: string; state: Job['state']; progress: number; attempt: number; outputs: Output[]; error?: string; attempts: AttemptLog[];
  tool: Job['plan']['tool']; inputName: string; startedAt?: number; finishedAt?: number;
}
export interface JobProgressEvent { id: string; fraction: number; attempt: number }
export interface QueueEvent { jobs: NativeJobStatus[] }
// takeShare: copies of what other apps shared since the last call (already in the app's own folder); overCap and blocked count streams left out.
export interface ShareRead { items: RawShare[]; overCap: number; blocked: number }
// takeDesign: the one design file (.json) another app shared or opened with Design Editor, copied into the app's own folder;
// problem is blocked, too_big, no_space, not_design or unreadable (then uri is ''). null when none is waiting.
export interface DesignRead { uri: string; name: string; bytes: number; problem: string | null }
export interface VisionToolEntry { tool: 'person' | 'object' | 'upscale'; name: string; url: string; bytes: number; ready: boolean }
export interface VisionProgressEvent { id: string; fraction: number }
export type CleanupKind = 'blurry' | 'copies' | 'lookalikes' | 'screenshots' | 'dark';
export interface CleanupPhoto { uri: string; name: string; bytes: number; takenAt: number; ticked: boolean; best: boolean }
export interface CleanupGroup { kind: CleanupKind; key: string; photos: CleanupPhoto[]; bytes: number } // bytes of the photos suggested for removal (all of them, or all but the keeper)
export interface CleanupResult {
  groups: CleanupGroup[]; blur: { min: number; max: number; default: number }; lookalike: { default: number; strict: number }; indexed: number;
}
// The reel picker's raw candidate (ReelCandidates.kt); toReelCandidate in the app turns vec and faces into ReelCandidate.
export interface RawReelCandidate {
  uri: string; takenAt: number; width: number; height: number; mime: string; folder: string; camera: boolean; screenSized: boolean;
  sharpness: number | null;
  pixels: { paper: number; colour: number; edges: number; rhythm: number; flat: number } | null;
  kinds: { document: number; screen: number; graphic: number; people: number; place: number; event: number } | null;
  relevance: number | null;
  verdict: { blurry: boolean; dark: boolean; group: string | null; best: boolean } | null;
  vec: string | null; // base64 of the 512 int8 CLIP values
  faces: number[][] | null; // [x, y, w, h] shares of the displayed photo; null until looked for
  area: number[] | null; // the picture without the black bars baked in around it, in the same shares; null when there are none
}
export interface RemovedPhoto { uri: string; name: string; bytes: number; trashedAt: number; expiresAt: number }

// Phase 3 additions (SPEC §14.3): the page's saveFile for reals — designs written through
// MediaStore where the Files app shows them. saveJson returns the display path; saveExport the
// same for image/vector/pdf exports. base64 crosses the RN bridge already (page refuse cap 30 MB).
export interface DesignMediaModule {
  probe(uri: string): Promise<MediaInfo>;
  codecReport(): Promise<CodecInfo[]>;
  persistAccess(uri: string): Promise<boolean>;
  pickVideos(room: number): Promise<string[]>; // Android's photo picker, videos only, at most `room`; [] when the person backs out; access is kept
  freeBytes(): Promise<number>;
  encoderStats(): Promise<Record<string, number[]>>;
  enqueue(jobsJson: string, cbrOnly: boolean): Promise<string[]>;
  cancel(id: string): Promise<void>;
  queue(): Promise<NativeJobStatus[]>;
  // Phase 4 (SPEC §7.1). None of these ever deletes an output file (data-safety rule 1).
  keyframeAtOrBefore(uri: string, timeS: number): Promise<number>;
  thumbnails(uri: string, timesS: number[], width: number, folder?: string): Promise<string[]>; // file:// JPEGs in the app cache; each call replaces the folder's last set
  clearThumbs(folder: string): Promise<void>; // deletes a picture folder and everything in it
  waveform(uri: string, buckets: number): Promise<number[]>; // peak 0..1 per slice of the first sound; [] when there is none
  previewFrame(uri: string, timeS: number, width: number): Promise<string>; // one file:// JPEG, replaced by the next call
  resume(): Promise<void>; // re-queues paused and interrupted jobs
  clearQueue(): Promise<void>; // stops the running job, drops waiting ones, empties the list; outputs stay
  removeJob(id: string): Promise<void>; // drops one finished, stopped, paused or interrupted row from the list; a running or waiting job stays, and outputs stay
  share(outputUri: string): Promise<void>; // ACTION_SEND with a read grant
  open(outputUri: string): Promise<void>; // ACTION_VIEW
  // Photo search: the pinned model files, the index job and the search itself. Nothing here uses the network.
  photoModels(): Promise<{ name: string; url: string; bytes: number; ready: boolean }[]>;
  installPhotoModel(name: string): Promise<boolean>; // checks a finished download, then keeps it; false when it is damaged
  startPhotoIndex(): Promise<string>; // the job id; the one already waiting when there is one
  photoIndexState(): Promise<{ indexed: number; modelsReady: boolean; waiting: 'heat' | 'battery' | null; lastScan: number }>; // waiting: why a running scan is holding back; lastScan: ms when the last scan finished, 0 if never
  photoGalleryChanged(): Promise<boolean>; // true when photos changed since the last finished scan, or none has finished
  searchPhotos(query: string): Promise<string[]>; // content URIs, best first, at most 60
  similarPhotos(uri: string): Promise<string[]>; // photos that look like this one, not including it
  releasePhotoSearch(): Promise<void>; // frees the text model's memory
  photoDayCounts(fromMs: number, toMs: number): Promise<{ day: number; count: number }[]>; // photos per local day (day: local midnight in ms) in [fromMs, toMs), every photo counted; Android only (the screen asks only there)
  photosTaken(fromMs: number, toMs: number, uris: string[] | null): Promise<{ uri: string; takenAt: number }[]>; // gallery photos taken in [fromMs, toMs), oldest first, at most 500 spread across the window; uris narrows to those
  // The reel picker: photos in [fromMs, toMs) (or just uris), at most 500, newest kept, oldest first, each measured on the
  // phone (cached in the app's folder); query scores relevance when the search tool is installed. Nothing leaves the phone.
  reelCandidates(fromMs: number, toMs: number, uris: string[] | null, query: string | null): Promise<RawReelCandidate[]>;
  // The song's beats, found on the phone from its first 180 s and cached in the app's folder (core/Beats.kt); null when the
  // file has no sound or is under 8 s. media-core's beatGridFrom checks the numbers before the planner uses them.
  reelBeats(uri: string): Promise<{ bpm: number; beats: number[]; downbeat: number; confidence: number; bestStartS: number } | null>;
  // A copy of a gallery photo in the app's cache for the reel: `area` of it (null: all), turned clockwise by 0, 90, 180 or
  // 270, and with fitW and fitH (0: none) shown whole in a frame of that size over a blurred copy. The photo is not changed.
  reelCopy(uri: string, turn: number, area: number[] | null, fitW: number, fitH: number): Promise<{ uri: string; width: number; height: number }>;
  reelFaces(uris: string[]): Promise<{ uri: string; faces: number[][] }[]>; // FaceDetector on a 512 px copy, at most 200 photos
  // Hand-offs: each opens a screen in the other app, where the owner decides. Deputy's answer is one of handed_over, cancelled, not_installed, refused, busy.
  proposeDeputyTask(task: string, apps: string[]): Promise<'handed_over' | 'cancelled' | 'not_installed' | 'refused' | 'busy'>;
  sendToNexus(uris: string[]): Promise<'sent' | 'not_installed'>; // 1 to 10 gallery photos, read-only grants, Nexus asks before it adds them
  // An always-on face for Halo: `text` is the face file (app-link-contract README, ADD_FACE). Halo shows it and adds it only on the owner's tap.
  // 'missing': Halo is not on this phone; 'old': it is, but cannot take a face yet; 'refused': not the owner's Halo, or it could not use the file.
  sendFaceToHalo(text: string): Promise<'added' | 'cancelled' | 'missing' | 'old' | 'refused' | 'failed'>;
  // Design with AI's two buttons: opens the Store or AI hub's own screen, nothing is sent. target is 'store' or 'aihub'; any other word is refused.
  // 'refused' also covers an app on the phone that is not signed with the owner's key.
  openApp(target: string): Promise<'opened' | 'not_installed' | 'refused'>;
  // Clean up: groups from the photo index. A photo leaves the gallery only through Android's own trash dialog.
  cleanupGroups(options?: { blurThreshold?: number; lookalikeCosine?: number }): Promise<CleanupResult>; // photos still in the gallery only
  reelQuality(uris: string[]): Promise<{ uri: string; blurry: boolean; dark: boolean; group: string | null; best: boolean }[]>; // for a reel: Clean up's blur, dark and copy or look-alike verdict per indexed photo; unindexed photos are left out
  trashPhotos(uris: string[]): Promise<{ moved: number; uris: string[]; noted: boolean }>; // opens Android's dialog; 0 and [] when the owner says no; uris: the ones sent, for Undo; noted false: in Android's trash but not in Recently removed
  recentlyRemoved(): Promise<RemovedPhoto[]>; // trashed here in the last 30 days and still in Android's trash
  restorePhotos(uris: string[]): Promise<{ restored: number; uris: string[] }>; // opens Android's dialog; 0 and [] when the owner says no
  dismissCleanup(kind: CleanupKind, uris: string[]): Promise<void>; // "Keep all": never shown in that kind again
  undismissCleanup(kind: CleanupKind, uris: string[]): Promise<void>; // undoes dismissCleanup for just these photos
  clearCleanupDismissals(): Promise<void>; // brings every dismissed photo back
  // Quick edits: cut-out and upscale models. Same download-then-install steps as the photo models above.
  visionTools(): Promise<VisionToolEntry[]>;
  installVisionModel(name: string): Promise<boolean>; // file name, like installPhotoModel
  runVision(id: string, op: 'cutout' | 'upscale', src: string, option: string): Promise<string>; // option 'person'|'object' or '2'|'4'; returns the PNG's absolute path
  cancelVision(id: string): Promise<void>;
  takeShare(): Promise<ShareRead>; // from the intent the app was opened with, or the one that arrived while it was open
  saveJson(name: string, text: string, filePath: string | null): Promise<string>;
  saveExport(name: string, ext: string, base64: string): Promise<string>;
  takeDesign(): Promise<DesignRead | null>;
  // Free songs (src/media/FreeSongs.tsx): Play streams the Freesound preview Add would download (refused for any other
  // host), one at a time, stopped when the app goes to the background; Paste reads the clipboard only on that tap.
  playSong(id: string, url: string): Promise<void>;
  stopSong(): Promise<void>;
  pasteText(): Promise<string | null>; // short plain text (at most 200 characters) or null
  shareSaved(path: string): Promise<void>; // the share sheet for the file saveJson or saveExport saved last (that path only), with a read grant
  addListener(name: 'onJobProgress', fn: (e: JobProgressEvent) => void): { remove(): void };
  addListener(name: 'onQueue', fn: (e: QueueEvent) => void): { remove(): void };
  addListener(name: 'onShare', fn: () => void): { remove(): void };
  addListener(name: 'onDesign', fn: () => void): { remove(): void };
  addListener(name: 'onVisionProgress', fn: (e: VisionProgressEvent) => void): { remove(): void };
  addListener(name: 'onSongPreview', fn: (e: SongPreviewEvent) => void): { remove(): void };
}

export interface SongPreviewEvent { id: string; state: 'loading' | 'playing' | 'ended' | 'error' | 'stopped' }

export default requireNativeModule<DesignMediaModule>('DesignMedia');
export { CompositionView, type CompositionViewHandle, type CompositionViewProps } from './CompositionView';

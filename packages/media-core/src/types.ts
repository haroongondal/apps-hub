export type Platform = 'mac' | 'android';
export type Tool = 'size' | 'quality' | 'clip' | 'audio' | 'gif' | 'convert' | 'frame' | 'volume' | 'reverse' | 'stabilize' | 'compose' | 'image' | 'music';
export type Codec = 'h264' | 'hevc' | 'vp8' | 'vp9' | 'av1' | 'mpeg4' | 'prores'
  | 'aac' | 'alac' | 'mp3' | 'opus' | 'vorbis' | 'ac3' | 'eac3' | 'flac' | 'pcm' | 'dts' | 'truehd' | 'other';

export interface Track {
  index: number;            // container track index (FFprobe stream index / MediaExtractor track)
  kind: 'video' | 'audio' | 'other';
  codec: Codec;
  // width and height are the shown size: the probe has already applied rotation, so never turn them again.
  width?: number; height?: number; fps?: number; rotation?: 0 | 90 | 180 | 270; hdr?: boolean;
  channels?: number; sampleRate?: number; language?: string; bitrate?: number;
}
export interface MediaInfo {
  id: string;               // Mac: main-process input id; Android: the content:// URI
  name: string; bytes: number; durationS: number;
  container: 'mp4' | 'mov' | 'mkv' | 'webm' | 'mp3' | 'm4a' | 'ogg' | 'wav' | 'flac' | 'image' | 'other';
  tracks: Track[];
}
export type Encoder = 'hw-h264' | 'hw-hevc' | 'x264';          // hw = MediaCodec or VideoToolbox
export interface Rung { shortSide: number; fps: number }

export interface SizePlan {
  tool: 'size'; targetBytes: number; encoder: Encoder; rung: Rung;
  width: number; height: number; videoBps: number; audio: { mode: 'copy' } | { mode: 'aac'; bps: number } | { mode: 'none' };
  overheadBytes: number; plannedVideoBytes: number; plannedBytes: number;
  attempt: 1 | 2 | 3; margin: number;
  fpsCap: number;           // min(source fps, maxFps). Retry walks the ladder with it, so it must travel with the plan
}
export type Refusal =
  | { ok: false; reason: 'too-long'; maxDurationS: number }
  | { ok: false; reason: 'no-video' | 'gave-up' | 'invalid'; detail?: string };
export type Planned<P> = { ok: true; plan: P } | Refusal;

export interface ClipPlan { tool: 'clip'; mode: 'copy' | 'exact'; startS: number; endS: number; keyframeS: number; container: string; ext: string; tracks: number[] }
export interface AudioPlan { tool: 'audio'; trackIndex: number; mode: 'copy' | 'raw' | 'wav' | 'aac'; container: 'mp4' | 'ogg' | 'webm' | 'mka' | 'raw'; ext: string; bps?: number }
export interface GifPlan { tool: 'gif'; startS: number; endS: number; width: number; fps: number; targetBytes?: number; attempt: number }
// video is absent for the audio-only targets. encoder 'copy' keeps the stream; quality is VideoToolbox -q:v, or CRF for vp9.
export interface ConvertPlan { tool: 'convert'; mode: 'remux' | 'transcode'; container: string; ext: string; video?: { encoder: Encoder | 'vp9' | 'copy'; quality: number }; audio?: { codec: Codec; bps?: number; copy: boolean } }
export type ConvertTarget = 'mp4' | 'mov' | 'mkv' | 'webm' | 'm4a' | 'mp3' | 'opus' | 'flac' | 'wav';
export interface QualityPlan { tool: 'quality'; encoder: Encoder; rung: Rung; width: number; height: number; quality: number /* VT -q:v, or bpp on Android */ }
// One frame at timeS as a PNG or JPEG still. Video only; the sound is never read.
export interface FramePlan { tool: 'frame'; timeS: number; format: 'png' | 'jpg'; ext: 'png' | 'jpg' }
// volume: video 'copy' when the codec fits MP4, else 'hw-h264'; absent for audio only.
export interface LoudnessMeasure { inputI: number; inputTp: number; inputLra: number; inputThresh: number; offset: number }
export interface VolumePlan { tool: 'volume'; mode: 'normalize' | 'gain'; gainDb: number; video?: 'copy' | 'hw-h264'; ext: 'mp4' | 'm4a'; measured?: LoudnessMeasure }
// reverse holds the whole clip in memory, so the planner caps its length and size (see reverse.ts).
export interface ReversePlan { tool: 'reverse'; sound: boolean; quality: number; ext: 'mp4' }
export interface StabilizePlan { tool: 'stabilize'; level: 'minimum' | 'recommended' | 'most'; search: number; quality: number; ext: 'mp4' }
// "Make a video": every clip travels inside the plan, so the queue, retry and resume need nothing new.
// still: a photo shown for outS - inS seconds (a reel), sent only when true so older plans stay the same.
// fps: the video's own frame rate. A clip no faster than the plan's keeps its frames; older plans omit it and keep the cap.
export interface ComposeClip { uri: string; name: string; inS: number; outS: number; hasAudio: boolean; volume: number; still?: true; fps?: number }
// startS is the place on the video's timeline; inS and outS are times in the audio file, already cut to the video's end.
export interface ComposeMusic { uri: string; name: string; inS: number; outS: number; startS: number; volume: number }
export interface ComposePlan { tool: 'compose'; clips: ComposeClip[]; music: ComposeMusic[]; width: number; height: number; fps: number; videoBps: number; plannedBytes: number; ext: 'mp4'; reel?: ReelBlock }
// A reel's motion, sent only for a reel (reel-plan.ts). shots and the clips are the same length; transitions[i] joins clip i and
// clip i + 1. Rectangles are [x, y, w, h] as shares of the photo's displayed size: the part of the photo the frame shows.
export type ReelEase = 'inout' | 'out' | 'linear';
export type ReelLook = 'natural' | 'warm' | 'vivid' | 'film' | 'mono';
// The two dips are only in plans saved before 2026-12-27; they are drawn as plain cuts.
export type ReelTransitionKind = 'cut' | 'dip-black' | 'dip-white' | 'crossfade' | 'slide' | 'zoom' | 'whip';
export interface ReelShot { from: number[]; to: number[]; ease: ReelEase; title?: true }
export interface ReelBlock {
  version: 1; look: ReelLook; shots: ReelShot[]; transitions: { kind: ReelTransitionKind; durS: number }[];
  title?: { text: string; sub: string; font: 'atkinson' | 'atkinson-bold' | 'playfair'; durS: number };
  outro?: { durS: number; color: 'black' | 'white' };
  fadeInS: number; fadeOutS: number;
}
export interface PhotoIndexPlan { tool: 'photo-index' }
// Lossless: PNG is re-packed, JPEG loses its metadata. The picture's pixels never change.
export interface ImagePlan { tool: 'image'; format: 'png' | 'jpg'; ext: 'png' | 'jpg' }
// A song under the clip's sound (mix) or in place of it. The song is cut at the clip's end and never loops.
export interface MusicPlan { tool: 'music'; mix: boolean; gainDb: number; video: 'copy' | 'hw-h264'; durationS: number; ext: 'mp4' }
export type Plan = SizePlan | QualityPlan | ClipPlan | AudioPlan | GifPlan | ConvertPlan | FramePlan | VolumePlan | ReversePlan | StabilizePlan | ComposePlan | PhotoIndexPlan | ImagePlan | MusicPlan;

export type JobState = 'queued' | 'running' | 'done' | 'failed' | 'cancelled' | 'interrupted' | 'paused';
export interface Output { name: string; ref: string /* Mac path or Android content URI */; bytes: number; note?: string /* "converted to AAC" */ }
export interface Job {
  id: string; inputId: string; inputName: string; plan: Plan; state: JobState;
  progress: number /* 0..1 of the current attempt */; attempt: number;
  outputs: Output[]; error?: string; startedAt?: number; finishedAt?: number;
}
export type QueueEvent =
  | { type: 'enqueue'; jobs: Job[] } | { type: 'start'; id: string; at: number }
  | { type: 'progress'; id: string; fraction: number } | { type: 'retry'; id: string; plan: Plan }
  | { type: 'done'; id: string; outputs: Output[]; at: number } | { type: 'fail'; id: string; error: string; at: number }
  | { type: 'cancel'; id: string | 'all' } | { type: 'interrupt' } | { type: 'pause'; reason: 'time-limit' } | { type: 'resume' };

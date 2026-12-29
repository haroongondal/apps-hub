import { defineAction } from './action.ts';
import type { ActionResult } from './action.ts';

// `context` is untrusted (other people's text or AI output): Deputy puts it only in the untrusted block.
export const PROPOSE_TASK = defineAction({
  app: 'deputy',
  name: 'PROPOSE_TASK',
  screen: true,
  extras: {
    task: { type: 'string', max: 300, required: true },
    context: { type: 'string', max: 2000 },
    apps: { type: 'stringArray', max: 20 },
    ref: { type: 'long' },
  },
  description: "Opens Deputy's draft screen with a proposed task; nothing runs until the owner starts it there",
});

export const PROPOSE_TASK_RESULTS = {
  handed_over: { status: 'done', code: 'handed_over' },
  cancelled: { status: 'cancelled', code: 'cancelled' },
} as const satisfies Record<string, ActionResult>;

export const ADD_TODO = defineAction({
  app: 'inflow',
  name: 'ADD_TODO',
  screen: true,
  extras: {
    title: { type: 'string', max: 200, required: true },
    dueAt: { type: 'long' },
    note: { type: 'string', max: 500 },
    source: { type: 'string', max: 40 },
  },
  description: 'Opens Inflow with a filled-in to-do; it is saved only when the owner taps Add',
});

export const ADD_TODO_RESULTS = {
  added: { status: 'done', code: 'added' },
  cancelled: { status: 'cancelled', code: 'cancelled' },
} as const satisfies Record<string, ActionResult>;

// Several to-dos with one unlock and one Add. `dueAts` is absent (none has a time) or exactly as long as `titles`: item n is the time of
// title n, epoch ms written in digits, or '' for no time. Inflow refuses a blank title, any other due text and unequal lengths.
// Its own action, not extra extras on ADD_TODO: an older Inflow refuses an unknown extra, but simply has no ADD_TODOS (`unavailable`).
export const ADD_TODOS = defineAction({
  app: 'inflow',
  name: 'ADD_TODOS',
  screen: true,
  extras: {
    titles: { type: 'stringArray', max: 20, required: true },
    dueAts: { type: 'stringArray', max: 20 },
    source: { type: 'string', max: 40 },
  },
  description: 'Opens Inflow with a list of filled-in to-dos; they are saved together only when the owner taps Add',
});

export const ADD_TODOS_RESULTS = {
  added: { status: 'done', code: 'added' },
  cancelled: { status: 'cancelled', code: 'cancelled' },
} as const satisfies Record<string, ActionResult>;

// Inbound only: another app hands Inflow a medicine to add; nothing about the owner's medicines leaves Inflow (NEVER_SHARE_DATA).
// `timesPerDay` (1 to 4) fills in usual times when `times` ("HH:MM", at most 4) is absent. `note` is shown on the screen, not saved.
export const ADD_MEDICINE = defineAction({
  app: 'inflow',
  name: 'ADD_MEDICINE',
  screen: true,
  extras: {
    name: { type: 'string', max: 80, required: true },
    dose: { type: 'string', max: 40 },
    timesPerDay: { type: 'long' },
    times: { type: 'stringArray', max: 4 },
    note: { type: 'string', max: 200 },
    source: { type: 'string', max: 40 },
  },
  description: 'Opens Inflow with a filled-in medicine; it is saved only when the owner taps Add',
});

export const ADD_MEDICINE_RESULTS = {
  added: { status: 'done', code: 'added' },
  cancelled: { status: 'cancelled', code: 'cancelled' },
} as const satisfies Record<string, ActionResult>;

// After Nexus's confirmed "Match to Inflow" on a receipt: Inflow links that Nexus item to that money-out transaction, only on the owner's Link tap.
// Two opaque ids only, never an amount or shop text: `nexusItem` is a Nexus library item id (16 lower-case base-36 characters) and `txnId` the
// id of the transaction Nexus read from Inflow's `debits` share. Inflow shows the transaction from its own data and refuses any other shape.
export const LINK_RECEIPT = defineAction({
  app: 'inflow',
  name: 'LINK_RECEIPT',
  screen: true,
  extras: {
    nexusItem: { type: 'string', max: 16, required: true },
    txnId: { type: 'long', required: true },
  },
  description: 'Opens Inflow on one payment and links a Nexus receipt to it; the link is saved only when the owner taps Link',
});

export const LINK_RECEIPT_RESULTS = {
  linked: { status: 'done', code: 'linked' },
  cancelled: { status: 'cancelled', code: 'cancelled' },
} as const satisfies Record<string, ActionResult>;

/** The shape Inflow accepts for `nexusItem` (library-core's ITEM_ID). */
export const NEXUS_ITEM_ID = /^[0-9a-z]{16}$/;

// The Jarvis button in Inflow, Deputy and Nexus. No extras, ever: nothing of the open app goes along. Senders use `jarvisLink` in ai-hub-client.
export const OPEN_JARVIS = defineAction({
  app: 'aihub',
  name: 'OPEN_JARVIS',
  screen: true,
  extras: {},
  description: "Opens Jarvis's card over the app; it starts to listen, and what it adds or hands over is still confirmed on the other app's own screen",
});

// A design made in Design Editor becomes a theme of Halo's always-on screen, only on the owner's tap in Halo. No extras: the face is one
// file (README, "ADD_FACE and the face file") in the intent's ClipData, readable through the one-time grant that goes with it.
export const ADD_FACE = defineAction({
  app: 'halo',
  name: 'ADD_FACE',
  screen: true,
  extras: {},
  description: 'Opens Halo with a preview of a face for the always-on screen; it is saved only when the owner taps Add',
});

export const ADD_FACE_RESULTS = {
  added: { status: 'done', code: 'added' },
  cancelled: { status: 'cancelled', code: 'cancelled' },
  refused: { status: 'failed', code: 'refused' },
} as const satisfies Record<string, ActionResult>;

// A question about notes or documents that the owner put to Jarvis: their own sentence, never what the AI made of it. Nexus takes it from AI hub alone.
export const ASK_NEXUS = defineAction({
  app: 'pdfeditor',
  name: 'ASK_NEXUS',
  screen: true,
  extras: { question: { type: 'string', max: 300, required: true } },
  description: 'Opens Nexus with the question in its Ask box; nothing is asked until the owner taps Ask, and words already typed there stay',
});

/** `handed_over`: the question is in Nexus, not asked. */
export const ASK_NEXUS_RESULTS = {
  handed_over: { status: 'done', code: 'handed_over' },
} as const satisfies Record<string, ActionResult>;

// Data-free on purpose: no extras ever, so receivers re-read the shares, which keep their own guard.
export const CHANGED_PING = Object.freeze({
  action: 'com.haroon.autopilot.CHANGED',
  targetPackage: 'com.haroon.halo',
});

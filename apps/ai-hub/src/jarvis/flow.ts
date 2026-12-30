// One sentence from start to end, with the phone behind a port so that tests run it. Jarvis changes nothing itself: a to-do, a question or a
// task ends on Inflow's, Nexus's or Deputy's own screen, where the owner taps.
import { plainError } from '../format.ts';
import type { InflowReply } from './inflow.ts';
import { ADD_TODO, ASK_NEXUS, MAX_SENTENCE, PROPOSE_TASK, pickFrom, requestJson, type HandOff } from './pick.ts';
import { brokerAnswer, comingAnswer, moneyAnswer, type MoneyAsk } from './private.ts';
import { FACT_NAMES, factLines, whenText, type PhoneFacts } from './say.ts';

export interface Port {
  /** Groq, through AI hub's own service. */
  ask(requestJson: string): Promise<string>;
  facts(): PhoneFacts;
  /** Opens the other app's screen: `added`, `handed_over`, `cancelled`, `not_installed` or `refused`. */
  handOver(action: HandOff, extras: Record<string, unknown>): Promise<string>;
  /** What the owner chose in that app: Jarvis is off, needs the fingerprint, or needs nothing. It may be asked before `unlock`, as nothing else comes back. */
  asks(app: 'inflow' | 'deputy'): Promise<'off' | 'fingerprint' | 'nothing'>;
  /** The fingerprint, once for the card that is open. A null message: the owner closed the prompt. */
  unlock(): Promise<{ ok: boolean; message: string | null }>;
  /** Inflow's answer for Jarvis; the native side reads nothing before `unlock` said yes or `asks` said `nothing`. */
  readInflow(share: 'money_total' | 'coming_up', from: number, to: number): Promise<InflowReply>;
  /** Deputy's last reading of the broker app, always after `unlock`. */
  readBroker(): Promise<InflowReply>;
  /** The app the card is over, when its own Jarvis button opened it. It stays on the phone. */
  from?: 'inflow' | 'deputy' | 'nexus' | null;
}

export interface Answer {
  lines: string[];
  /** What Jarvis took the sentence to mean. */
  understood?: string;
  tone?: 'danger';
  /** An app that can help, as a button (`broker`: Deputy, to read the broker app). Nothing is opened before the owner taps it. */
  offer?: 'deputy' | 'inflow' | 'broker';
  /** The total this answers, so that its month and category can be changed with a tap. */
  money?: MoneyAsk;
  /** Nothing is left to say. */
  close?: boolean;
}

/** The words on the button for an `offer`. Over that very app it only goes back. */
export function offerLabel(offer: NonNullable<Answer['offer']>, from: Port['from']): string {
  if (offer === 'deputy') return 'Open Deputy with this';
  if (offer === 'broker') return 'Let Deputy read it';
  return from === offer ? 'Back to Inflow' : 'Open Inflow';
}

const bad = (line: string): Answer => ({ lines: [line], tone: 'danger' });

export async function ask(sentence: string, port: Port, now: number): Promise<Answer> {
  const said = sentence.trim();
  if (!said) return bad('Say or type something first.');
  if (said.length > MAX_SENTENCE) return bad(`That is too long. Shorten it to ${MAX_SENTENCE} characters.`);
  try {
    const pick = pickFrom(await port.ask(requestJson(said, now)), said, now);
    switch (pick.tool) {
      case 'phone_now':
        return { lines: factLines(pick.about, port.facts(), now), understood: `You asked about ${FACT_NAMES[pick.about] ?? 'this phone'}` };
      case 'money_total':
        return await moneyAnswer(pick.ask, port, now);
      case 'coming_up':
        return await comingAnswer(pick.ask, port, now);
      case 'broker_account':
        return await brokerAnswer(port, now);
      case 'add_todo': {
        const extras = { title: pick.title, ...(pick.dueAt === null ? null : { dueAt: pick.dueAt }) };
        const understood = `To-do: ${pick.title}${pick.dueAt === null ? '' : `, ${whenText(pick.dueAt, now)}`}`;
        const outcome = await port.handOver(ADD_TODO, extras);
        if (outcome === 'added') return { lines: ['Added to your to-dos in Inflow.'], understood, close: port.from === 'inflow' };
        return { ...notDone('Inflow', outcome, 'Nothing was added.'), understood };
      }
      case 'ask_nexus': {
        const outcome = await port.handOver(ASK_NEXUS, { question: said });
        return outcome === 'handed_over' ? { lines: ['The question is in Nexus. Tap Ask there.'], close: true } : notDone('Nexus', outcome, 'Nothing was asked.');
      }
      case 'ask_deputy':
        return await toDeputy(said, port);
      case 'something_else':
        if (pick.app) return { lines: ['Inflow can answer that. Ask it there.'], offer: pick.app };
        return { lines: ["Jarvis can't answer that. It can add up your payments, say what is coming up, show your broker account, tell you about this phone, add a to-do, put a question to Nexus, or hand what you said to Deputy."], offer: 'deputy' };
      case 'unclear':
        return bad(pick.why);
    }
  } catch (e) {
    const code = (e as { code?: unknown } | null)?.code;
    if (code === 'timeout') return bad("No answer came. Check the phone's connection, then try again.");
    if (code === 'offline') return bad("You are offline, so Jarvis can't work out what you said. The three buttons below still work.");
    return bad(plainError(e));
  }
}

/** The owner's own sentence, word for word, as a draft. Nothing starts until they tap Start in Deputy. */
export async function toDeputy(sentence: string, port: Port): Promise<Answer> {
  const outcome = await port.handOver(PROPOSE_TASK, { task: sentence.trim() });
  return outcome === 'handed_over' ? { lines: ['Handed to Deputy.'], close: true } : notDone('Deputy', outcome, 'Nothing was started.');
}

export const READ_BROKER = 'Read my broker account';
/** The draft that gives Jarvis a new reading. The owner starts it, and Deputy can only look in that app. */
export const readWithDeputy = (port: Port): Promise<Answer> => toDeputy(READ_BROKER, port);

function notDone(app: string, outcome: string, nothing: string): Answer {
  if (outcome === 'cancelled') return { lines: [nothing] };
  if (outcome === 'not_installed') return bad(`${app} isn't installed, or it is too old. Get it from the Store.`);
  return bad(`${app} didn't take it. ${nothing} Try again.`);
}

/** Without any AI, so it works offline too. */
export const phoneAnswer = (facts: PhoneFacts, now: number): Answer => ({ lines: factLines('all', facts, now) });

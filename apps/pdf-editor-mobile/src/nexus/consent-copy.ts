// What the owner is told before text leaves the phone. AI hub sends chat to Groq or to Gemini (the owner's choice there, or when every Groq key is rate-limited or refused); embeddings, images and receipt photos always go to Gemini, recordings to Groq. Same sentence as Inflow and Design Editor.
export const CHAT_TO = 'Groq or Gemini, whichever AI hub uses for chat';

export const MINUTES_REPLACE = `Nexus sends the transcript through AI hub to ${CHAT_TO}, again, and replaces the minutes you have now.`;

export const MINUTES_FOOTER = `Nexus sends this transcript through AI hub to ${CHAT_TO}, to write a summary, the decisions and the action items, each with the time it was said. To make the minutes searchable, it sends them to Gemini, also through AI hub. Nexus has no keys of its own.`;

export const MINUTES_HINT = `Sends the transcript to ${CHAT_TO}, through AI hub`;

export const SETTINGS_LEAVES = `Nexus has no AI keys of its own. Everything it sends goes through AI hub, which passes it to Groq or Gemini. To let Ask search your notes and PDFs, Nexus sends their text to Gemini, and it sends your photos to Gemini to read them. Your question goes to Gemini first, to find what it is about; a follow-up may go with the question before it. To find ideas and facts about you, answer questions, make minutes and write CVs, it sends text to ${CHAT_TO}. A note too short for ideas is sent for facts too, unless it holds a password or a code, or was shared from another app. The AI also reads notes you imported for facts, and Nexus asks whether you wrote them before it keeps any. Your voice recordings go to Groq to be transcribed. For each Ask my life source you switch on, Nexus sends its messages, pinned clips or Deputy runs to Gemini to make them searchable, and the parts that match to ${CHAT_TO} when you ask. When you ask what Nexus knows about you, it also sends your name from About you and your saved CVs to ${CHAT_TO}; a question about your CV or career, or one that follows it, sends your saved CVs. With a follow-up question it also sends the last questions and answers of that chat, up to six; those about health only when the question is about health too, or when you tap Include it. The chat stays on this phone until you tap New chat. Lines from What Nexus knows that match a question go with it to ${CHAT_TO}, whatever it is about; those about health go only with a question about health. The phone reads the text of your scans itself for Library search, and that text stays here. When you tap Read for Ask on a scan, Nexus sends its page pictures to Gemini to read their text, and that text then goes where a PDF's does; scans of cards are never sent. When you tap Read as receipt, Nexus sends that photo to Gemini and the text read from it to ${CHAT_TO}. While Show what is due today is on, your other apps can read the titles of things due today, and nothing leaves your phone. Your files stay on this phone. Without AI hub nothing is sent.`;

export const MEMORY_LEAVES = `Nexus finds facts about you in what you add to your library, never in messages from your other apps or in notes shared from them. The AI also reads notes you imported for facts, and Nexus asks whether you wrote them before it keeps any. These lines stay on this phone. Those that match a question go with it, through AI hub, to ${CHAT_TO}. Lines about health go only with a question about health.`;

/** Asked before older items are read. `requests` is what the queue will really send. */
export const readForFacts = (items: number, requests: number): string =>
  `Nexus sends the text of ${items === 1 ? 'one item' : `${items} items`} through AI hub to ${CHAT_TO}, in ${requests === 1 ? 'one request' : `about ${requests} requests`}. With a free key that can take hours; it goes on whenever Nexus is open. Ideas and links stay as they are.`;

/** Under what is left to read, while questions are off. */
export const heldNotes = (n: number): string =>
  `${n === 1 ? 'One note is' : `${n} notes are`} left out and not sent to look for facts. Nexus does not know who wrote ${n === 1 ? 'it' : 'them'}, and it may not ask while “Ask me when something is unclear” is off.`;

export const ASK_KEEPS = `When a switch is on, Nexus keeps a copy of that text inside Nexus. It sends the text to Gemini to make it searchable, and sends the parts that match to ${CHAT_TO} when you ask about it, both through AI hub. Nothing is sent while a switch is off. One-time codes, health data and Strongroom are never read. Turning a switch off deletes what Nexus kept.`;

/** Asked before a file of notes is imported. */
export const IMPORT_LEAVES = `Each note is added to Nexus. Its text then goes through AI hub: to Gemini to make it searchable, and to ${CHAT_TO}, to find ideas and facts about you. Nexus asks whether you wrote a note before it keeps a fact from it. Notes already here are skipped.`;

export const RECEIPT_START = `Nexus sends this photo to Gemini, and the text read from it to ${CHAT_TO}, all through AI hub, to read it.`;

/** Asked once per scan, before its first page picture leaves the phone. */
export const SCAN_SEARCHABLE = `The page pictures go to Gemini, through AI hub, to read their text. Then Nexus treats that text like a PDF's: Gemini makes it searchable and ${CHAT_TO} finds its ideas, all through AI hub. Scans of cards are never sent. Library search does not need this: your phone reads scans for it by itself.`;

export const CV_NEW_HINT = `Nexus uses only what you write here and sends it through AI hub to ${CHAT_TO}.`;

export const CV_IMPORT_NOTE = `The text is read on this phone. Nothing is sent until you tap Create CV, and then Nexus sends it through AI hub to ${CHAT_TO}.`;

export const CV_CHANGE_FOOTER = `AI changes the text, adds or removes sections, and keeps the rest as it is. It sends the whole CV through AI hub to ${CHAT_TO}.`;

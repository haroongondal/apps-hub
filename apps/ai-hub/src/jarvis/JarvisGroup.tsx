import React, { useState } from 'react';
import { Group, Row, Text } from '@apps-hub/ui';
import { jarvis } from 'ai-hub-core';
import { useRefreshOnForeground } from '../useRefreshOnForeground.ts';

const TILE_TEXT = {
  added: 'Done. Swipe down from the top and tap Jarvis in any app.',
  not_added: 'Nothing was added.',
  unsupported: 'This phone does not let apps add the button. Swipe down from the top, tap the edit button and drag Jarvis in.',
};
const NO_SETTINGS = 'This phone did not open that page. Look in its settings for Default apps, then Digital assistant app.';

/** The ways to open Jarvis. Choosing it as the phone's assistant is only ever done by the owner, on Android's own page. */
export function JarvisGroup() {
  const [assistant, setAssistant] = useState(() => jarvis.isAssistant());
  const [message, setMessage] = useState<{ row: 'tile' | 'assistant'; text: string } | null>(null);
  useRefreshOnForeground(() => setAssistant(jarvis.isAssistant()));

  // In the row that was tapped: under the group it was below the visible part of the page.
  const said = (row: 'tile' | 'assistant', usual: string) =>
    message?.row === row ? (
      <Text variant="meta" accessibilityLiveRegion="polite">
        {message.text}
      </Text>
    ) : (
      usual
    );
  const tile = (result: keyof typeof TILE_TEXT) => setMessage({ row: 'tile', text: TILE_TEXT[result] });

  return (
    <Group
      title="Jarvis"
      footer="What you say or type goes to Groq. What Jarvis finds on your phone goes nowhere. Your voice goes to the phone's speech app, often Google's. Money and dates come from Inflow, and your broker account from what Deputy last read, only once you allow it there. Your broker account always needs your fingerprint; money and dates need it unless you chose Without in Inflow. Jarvis never sends, pays or deletes: Inflow, Nexus and Deputy ask you on their own screens."
    >
      <Row title="Open Jarvis" subtitle="Ask about your money, your stocks, what is coming up or this phone, add a to-do, put a question to Nexus, or hand a task to Deputy" onPress={() => jarvis.openCard()} />
      <Row title="Add a button to Quick Settings" subtitle={said('tile', 'Opens Jarvis over any app')} onPress={() => void jarvis.addTile().then(tile, () => tile('unsupported'))} />
      <Row
        title={assistant ? "Jarvis is this phone's assistant" : "Make Jarvis this phone's assistant"}
        subtitle={said(
          'assistant',
          assistant
            ? 'The assistant gesture opens Jarvis. There you check the words and tap Ask. Tap here to change it.'
            : "Opens the phone's settings: choose AI hub under Digital assistant app. It takes the place of Gemini or Google. Jarvis can't see your screen.",
        )}
        onPress={() => setMessage(jarvis.openAssistantSettings() ? null : { row: 'assistant', text: NO_SETTINGS })}
      />
    </Group>
  );
}

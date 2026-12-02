import React, { useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, Notice, Text, space } from '@apps-hub/ui';
import { deputyOutcomeMessage, routerRestartProposal, type DeputyProposalOutcome } from '@apps-hub/core';
import { createDeputyBinding } from 'netlens-core';

// Opens a draft in Deputy from this screen; Deputy starts nothing until the owner taps Start there.
export function DeputyRestartCard() {
  const deputy = useRef(createDeputyBinding()).current;
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<DeputyProposalOutcome | null>(null);
  const message = outcome === null ? null : deputyOutcomeMessage(outcome);

  const propose = async (): Promise<void> => {
    setBusy(true);
    setOutcome(null);
    setOutcome(await deputy.proposeDeputyTask(routerRestartProposal()));
    setBusy(false);
  };

  return (
    <View style={{ gap: space.sm }}>
      <Button
        label="Restart the router with Deputy"
        variant="secondary"
        block
        busy={busy}
        onPress={() => void propose()}
        accessibilityHint="Opens Deputy with the restart task ready for you to check"
      />
      <Text variant="meta" tone="muted">
        Deputy shows you the task first. Nothing happens until you tap Start in Deputy.
      </Text>
      {message !== null ? <Notice tone={outcome === 'handed_over' ? 'ok' : 'warn'}>{message}</Notice> : null}
    </View>
  );
}

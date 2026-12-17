import { Button, space } from '@apps-hub/ui';
import { useEffect, useRef, useState } from 'react';
import { Alert, Share, View } from 'react-native';

import { errorMessage } from '../library/use-library';
import { canCopy, copyText } from './copy-text';

/** Share and Copy for text the owner can already read on the screen. Nothing leaves until a tap, and then only where the owner sends it. */
export function TextActions({ text, title }: { text: () => string; title: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const share = () => {
    Share.share({ message: text(), title }).catch((err) => Alert.alert('Could not share it', errorMessage(err)));
  };
  const copy = () => {
    copyText(text())
      .then(() => {
        setCopied(true);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), 2000);
      })
      .catch((err) => Alert.alert('Could not copy it', errorMessage(err)));
  };

  return (
    <View style={{ flexDirection: 'row', gap: space.sm }}>
      <Button label="Share" size="sm" variant="secondary" onPress={share} accessibilityHint={`Shares the ${title.toLowerCase()} as text`} />
      {canCopy ? <Button label={copied ? 'Copied' : 'Copy'} size="sm" variant="secondary" onPress={copy} accessibilityHint={`Copies the ${title.toLowerCase()} as text`} /> : null}
    </View>
  );
}

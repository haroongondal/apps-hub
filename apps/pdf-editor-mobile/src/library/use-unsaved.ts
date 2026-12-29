import { useEffect } from 'react';
import { Alert } from 'react-native';

import { holdOpen } from './leave.ts';

/** True: leave. Android shows one alert at a time, so another one can take this one's place: that means stay. */
export const askLeave = (title: string, message: string): Promise<boolean> =>
  new Promise((answer) =>
    Alert.alert(
      title,
      message,
      [
        { text: 'Stay', style: 'cancel', onPress: () => answer(false) },
        { text: 'Leave', style: 'destructive', onPress: () => answer(true) },
      ],
      { onDismiss: () => answer(false) },
    ),
  );

/** While `unsaved`, a link from outside asks before it closes this screen. The screen's own Back stays as it is. */
export function useUnsaved(unsaved: boolean, title: string, message: string) {
  useEffect(() => (unsaved ? holdOpen(() => askLeave(title, message)) : undefined), [unsaved, title, message]);
}

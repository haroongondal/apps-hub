import { router, useNavigation } from 'expo-router';
import { useEffect } from 'react';
import { Alert, BackHandler } from 'react-native';

import { holdOpen, mayGoBack } from './leave.ts';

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

/** Closes the screen in front, for Android's Back and the arrow or cross in its header. Asks first when it holds something typed. */
export const goBack = () =>
  void mayGoBack().then((yes) => {
    if (!yes) return;
    if (router.canGoBack()) router.back();
    else router.replace('/');
  });

/** While `unsaved`, a link from outside asks before it closes this screen. While `typed`, Back asks too; it is given when not all that is unsaved was typed. */
export function useUnsaved(unsaved: boolean, title: string, message: string, typed = unsaved) {
  const navigation = useNavigation();
  useEffect(() => {
    if (!unsaved) return;
    const onBack = () => typed && navigation.isFocused();
    const release = holdOpen(() => askLeave(title, message), onBack, `${title}\n${message}`);
    const press = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!onBack()) return false;
      goBack();
      return true;
    });
    return () => {
      release();
      press.remove();
    };
  }, [unsaved, typed, title, message, navigation]);
}

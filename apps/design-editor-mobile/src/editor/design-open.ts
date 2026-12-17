import DesignMedia from 'design-media';
import * as FileSystem from 'expo-file-system/legacy';
import { router, useRootNavigationState } from 'expo-router';
import { useEffect } from 'react';

import { plainError } from '../media/errors';
import { receiveDesign, type DesignDeps } from './design-intake.ts';

const deps: DesignDeps = {
  take: () => DesignMedia.takeDesign(),
  read: uri => FileSystem.readAsStringAsync(uri),
  remove: uri => FileSystem.deleteAsync(uri, { idempotent: true }),
};

// A design file that opened the app, or arrived while it was open, ends on the "Open this design?" screen.
// Nothing opens from here; the owner taps Open there.
export function useDesignIntake() {
  const ready = !!useRootNavigationState()?.key;
  useEffect(() => {
    if (!ready) return;
    const run = () => receiveDesign(deps).then(
      got => {
        if (!got) return;
        const params = got.kind === 'offer'
          ? { uri: got.uri, title: got.title, bytes: String(got.bytes), pages: String(got.pages), at: String(Date.now()) }
          : { note: got.note, at: String(Date.now()) };
        router.navigate({ pathname: '/open-design', params });
      },
      e => router.navigate({ pathname: '/open-design', params: { note: plainError(e, "Couldn't open that file. Share it again."), at: String(Date.now()) } }),
    );
    void run();
    const subscription = DesignMedia.addListener('onDesign', run);
    return () => subscription.remove();
  }, [ready]);
}

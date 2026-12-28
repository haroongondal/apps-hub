import { File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';

import { signatureStore } from './signature-store';

const marker = new File(Paths.document, 'signature_saved');

export const signature = signatureStore({
  vault: SecureStore,
  marker: {
    exists: () => marker.exists,
    set: () => marker.write('1'),
    clear: () => {
      if (marker.exists) marker.delete();
    },
  },
});

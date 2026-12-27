// S1: each app's own launcher icon, at most 128 px, copied from its assets. An id with none shows its first letter.
import type { ImageSourcePropType } from 'react-native';

export const APP_ICONS: Readonly<Record<string, ImageSourcePropType>> = {
  'netlens': require('../assets/icons/netlens.png'),
  'open-tunnel': require('../assets/icons/open-tunnel.png'),
  'pdf-editor': require('../assets/icons/pdf-editor.png'),
  'design-editor': require('../assets/icons/design-editor.png'),
  'store': require('../assets/icons/store.png'),
  'deputy': require('../assets/icons/deputy.png'),
  'strongroom': require('../assets/icons/strongroom.png'),
  'inflow': require('../assets/icons/inflow.png'),
  'clipboard': require('../assets/icons/clipboard.png'),
  'halo': require('../assets/icons/halo.png'),
  'ai-hub': require('../assets/icons/ai-hub.png'),
};

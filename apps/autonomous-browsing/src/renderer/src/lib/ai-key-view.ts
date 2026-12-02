import type { AiKeyStatus } from '../../../shared/types'

export function aiKeyLine(status: AiKeyStatus): string {
  if (status.source === 'environment') {
    return 'This development build is using the key from its environment. A key saved here is used only when that is not set.'
  }
  if (status.unreadable) {
    return 'A key is saved, but this computer can no longer unlock it. Replace it or remove it.'
  }
  if (status.source === 'stored') {
    return 'A key is saved. This computer keeps it locked away (Keychain on a Mac), and it is never shown again.'
  }
  if (!status.canSave) {
    return 'This computer cannot lock a key away, so none can be saved here. Goal runs and repairs will not work.'
  }
  return 'No key is saved. Automations that need no model still run; goal runs and repairs need a key.'
}

export function saveLabel(status: AiKeyStatus): string {
  return status.saved ? 'Replace key' : 'Save key'
}

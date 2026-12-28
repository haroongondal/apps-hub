import { Directory, File } from 'expo-file-system';
import * as FileSystem from 'expo-file-system/legacy';
import * as ImagePicker from 'expo-image-picker';
import { PdfScan, type Quad } from 'pdf-scan';

import { exportDir } from '../library/paths';
import { pathToUri } from '../scan/files-expo';

const WHOLE: Quad = [0, 0, 1, 0, 1, 1, 0, 1];
const LONG_SIDE = 1600;

/** A photo of a signature on paper, cut to the paper and with the paper made white, as JPEG base64. Null when the camera was left. */
export async function signaturePhoto(): Promise<string | null> {
  if (!(await ImagePicker.requestCameraPermissionsAsync()).granted) throw new Error('Allow the camera for Nexus in Android settings to photograph your signature.');
  const taken = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'] });
  const shot = taken.assets?.[0]?.uri;
  if (taken.canceled || !shot) return null;
  // Nothing of it stays: this folder goes at the end, and every start clears cache/export if the app is killed here.
  const folder = new Directory(exportDir(), 'signature');
  try {
    folder.create({ intermediates: true, idempotent: true });
    const upright = new File(folder, 'photo.jpg').uri;
    const { quad } = await PdfScan.importImage(shot, upright);
    const { jpg } = await PdfScan.processPage({ src: upright, quad: quad ?? WHOLE, rotation: 0, filter: 'auto', out: new File(folder, 'paper').uri, maxLongSide: LONG_SIDE });
    return await FileSystem.readAsStringAsync(pathToUri(jpg), { encoding: FileSystem.EncodingType.Base64 });
  } catch {
    throw new Error('The photo could not be read. Take it again with the paper filling the picture.');
  } finally {
    const photo = new File(shot);
    if (photo.exists) photo.delete();
    if (folder.exists) folder.delete();
  }
}

import { Directory, File, Paths } from 'expo-file-system';

export const libraryRoot = () => new Directory(Paths.document, 'library');
export const itemDir = (itemId: string) => new Directory(libraryRoot(), itemId);
export const itemFile = (itemId: string, name: string) => new File(itemDir(itemId), name);
export const exportDir = () => new Directory(Paths.cache, 'export');
/** Where Expo's picker puts its copies of camera and gallery pictures. */
export const pickedDir = () => new Directory(Paths.cache, 'ImagePicker');

export const entryName = (entry: File | Directory) =>
  decodeURIComponent(entry.uri.replace(/\/+$/, '').split('/').pop() ?? '');

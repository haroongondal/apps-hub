// Android hands Expo Router the address a VIEW intent carries. A design file opened from Files arrives as a content://
// address, which is not a screen: start on the home screen (initial) or stay where the owner is, and let
// useDesignIntake show "Open this design?". Every other address (designeditor:// links) goes through unchanged.
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string | null {
  if (/^(content|file):/i.test(path)) return initial ? '/' : null;
  return path;
}

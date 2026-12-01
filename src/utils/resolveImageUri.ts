import * as FileSystem from 'expo-file-system/legacy';

/**
 * Converts a stored imageUri to an absolute path using the current documentDirectory.
 * - Relative ("plantlens/xyz.jpg"): prepends current documentDirectory.
 * - Old absolute with /Documents/ segment: rebases to current documentDirectory,
 *   surviving iOS app-container path changes after updates.
 * - Any other absolute path: returned as-is.
 */
export function resolveImageUri(stored: string): string {
  if (!stored) return '';
  const docDir = FileSystem.documentDirectory ?? '';
  if (!stored.startsWith('/') && !stored.startsWith('file://')) {
    // Relative path (new format)
    return docDir + stored;
  }
  // Absolute — extract the part after /Documents/ so it rebases correctly
  const idx = stored.indexOf('/Documents/');
  if (idx !== -1) {
    return docDir + stored.slice(idx + '/Documents/'.length);
  }
  return stored;
}

/**
 * Converts an absolute documentDirectory path to a portable relative path.
 * "file:///…/Documents/plantlens/x.jpg" → "plantlens/x.jpg"
 */
export function toRelativeImagePath(uri: string): string {
  if (!uri || (!uri.startsWith('/') && !uri.startsWith('file://'))) return uri;
  const idx = uri.indexOf('/Documents/');
  if (idx !== -1) return uri.slice(idx + '/Documents/'.length);
  return uri;
}

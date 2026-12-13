/**
 * Where captured audio lives until it has been transcribed.
 *
 * expo-av records into the cache directory, which iOS and Android may clear
 * when space runs low. Each finished audio chunk is moved straight into the
 * documents directory (kept until the app deletes it), one folder per capture,
 * so a recording survives the app closing, crashing or going offline.
 */

import { Directory, File, Paths } from 'expo-file-system';

const ROOT = 'ghosty-captures';

function captureDirectory(captureId: string) {
  return new Directory(Paths.document, ROOT, captureId);
}

/** Move a finished recording into the capture's durable folder; returns the new URI. */
export function keepChunk(tempUri: string, captureId: string, index: number): string {
  const folder = captureDirectory(captureId);
  folder.create({ idempotent: true, intermediates: true });
  const destination = new File(folder, `chunk-${String(index).padStart(3, '0')}.m4a`);
  if (destination.exists) destination.delete();
  new File(tempUri).move(destination);
  return destination.uri;
}

/**
 * The URI a kept chunk has now. iOS can move the app's data folder when the app
 * is updated, so a saved absolute URI is rebuilt under the current documents folder.
 */
export function currentChunkUri(uri: string): string {
  const marker = `/${ROOT}/`;
  const at = uri.indexOf(marker);
  if (at === -1) return uri;
  const parts = uri.slice(at + marker.length).split('/').filter(Boolean);
  try {
    return new File(Paths.document, ROOT, ...parts).uri;
  } catch {
    return uri;
  }
}

export function chunkExists(uri: string): boolean {
  try {
    return new File(uri).exists;
  } catch {
    return false;
  }
}

/** Delete every file kept for a capture (after it synced, or when discarded). */
export function deleteCaptureFiles(captureId: string) {
  try {
    const folder = captureDirectory(captureId);
    if (folder.exists) folder.delete();
  } catch {
    // Nothing to delete.
  }
}

/** Capture folders on disk, used to clean up anything the queue no longer knows about. */
export function listCaptureFolders(): string[] {
  try {
    const root = new Directory(Paths.document, ROOT);
    if (!root.exists) return [];
    return root
      .list()
      .filter((entry): entry is Directory => entry instanceof Directory)
      .map((folder) => folder.name);
  } catch {
    return [];
  }
}

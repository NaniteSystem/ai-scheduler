import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

/**
 * Getting a generated file out of the app.
 *
 * On the web an `<a download>` is the whole story. Inside the Android WebView it
 * is not: nothing registers a DownloadListener, and a blob: URL cannot be
 * fetched natively anyway, so that same click saved nothing at all — an export
 * button that quietly did nothing on the one platform where the data has no
 * other copy. On Android the file is written to the app's cache and handed to
 * the system share sheet, which is what lets it reach Drive, Files or a message
 * without asking for storage permissions.
 */
export type SaveResult = 'saved' | 'cancelled' | 'failed';

export async function saveTextFile(text: string, filename: string, mime: string): Promise<SaveResult> {
  if (!Capacitor.isNativePlatform()) {
    const blob = new Blob([text], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
    return 'saved';
  }

  try {
    // Cache rather than Documents: no storage permission, and the share sheet
    // is what decides where the copy the user keeps actually lands.
    const written = await Filesystem.writeFile({
      path: filename,
      data: text,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
    });
    await Share.share({ title: filename, files: [written.uri] });
    return 'saved';
  } catch (error) {
    // Dismissing the share sheet throws too, and that is not a failure worth
    // showing an error for.
    const message = String((error as Error)?.message ?? error).toLowerCase();
    if (message.includes('cancel') || message.includes('abort')) return 'cancelled';
    return 'failed';
  }
}

import { Capacitor } from '@capacitor/core';

// True inside the Android apps (Capacitor shell), false in a normal browser.
export function isNativeApp() {
  try { return Capacitor.isNativePlatform(); } catch { return false; }
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onloadend = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(r.error || new Error('Could not read file'));
    r.readAsDataURL(blob);
  });
}

// Saves a file the user asked for (CSV, PDF, ZIP…).
//  • Browser: the usual download.
//  • Android app: a hidden <a download> link does nothing inside a WebView, so the file is
//    written to the app cache and the Android share sheet opens (Save to Files, WhatsApp,
//    Gmail, Drive…).
export async function saveBlob(blob, filename) {
  const safeName = String(filename).replace(/[\\/:*?"<>|]+/g, '_');

  if (!isNativeApp()) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = safeName;
    a.click();
    URL.revokeObjectURL(url);
    return;
  }

  const [{ Filesystem, Directory }, { Share }] = await Promise.all([
    import('@capacitor/filesystem'),
    import('@capacitor/share'),
  ]);
  const data = await blobToBase64(blob);
  const { uri } = await Filesystem.writeFile({ path: safeName, data, directory: Directory.Cache });
  try {
    await Share.share({ title: safeName, files: [uri], dialogTitle: 'Save or share' });
  } catch (e) {
    // Closing the share sheet without choosing anything is not an error.
    if (!/cancel/i.test(String(e?.message || e))) throw e;
  }
}

// Drop-in replacement for the old "create a hidden <a download> link and click it" pattern.
// Never throws (shows an alert instead), so it can be used from any handler, async or not.
export function downloadBlob(blob, filename) {
  return saveBlob(blob, filename).catch(e => {
    console.error(e);
    alert('Could not save the file.');
  });
}

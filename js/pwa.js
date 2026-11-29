// Installable app: registers the service worker (offline play) and keeps Chrome's install prompt for the
// "Install the app" button on the calendar.
// On localhost the service worker is off, so edits always show at once; add ?sw to the URL to test it there.

let installPrompt = null;
const listeners = new Set();

export const canInstall = () => !!installPrompt;
export const onInstallChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const changed = () => listeners.forEach((fn) => fn());

export async function install() {
  if (!installPrompt) return false;
  const prompt = installPrompt;
  installPrompt = null;
  changed();
  prompt.prompt();
  const { outcome } = await prompt.userChoice.catch(() => ({ outcome: 'dismissed' }));
  return outcome === 'accepted';
}

export function setupPwa() {
  // Ask the browser to keep the saved progress: storage marked "persistent" isn't cleared automatically when the
  // phone runs low on space (it still goes if he clears the site's data himself). Chrome usually grants it to
  // installed apps; asking again on later visits is harmless and silent.
  navigator.storage?.persist?.().catch(() => {});
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();          // show our own button instead of Chrome's mini bar
    installPrompt = event;
    changed();
  });
  window.addEventListener('appinstalled', () => { installPrompt = null; changed(); });

  if (!('serviceWorker' in navigator)) return;
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  if (local && !new URLSearchParams(location.search).has('sw')) {
    navigator.serviceWorker.getRegistrations().then((regs) => regs.forEach((r) => r.unregister())).catch(() => {});
    return;
  }
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('sw.js', { scope: './' });
      await navigator.serviceWorker.ready;
      // Save the door pictures in the background, unless the phone is saving data.
      if (!navigator.connection?.saveData) (reg.active ?? navigator.serviceWorker.controller)?.postMessage('warm');
    } catch { /* the app still works online */ }
  });
}

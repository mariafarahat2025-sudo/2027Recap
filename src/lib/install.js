// Tracks the browser's install prompt for the PWA.
let deferred = null;
let installed = false;
const listeners = new Set();

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e;
    listeners.forEach((fn) => fn());
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    installed = true;
    listeners.forEach((fn) => fn());
  });
}

function notify() {
  listeners.forEach((fn) => fn());
}

export function onInstallChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function installState() {
  const standalone =
    installed ||
    (typeof window !== 'undefined' &&
      (window.matchMedia?.('(display-mode: standalone)').matches === true || window.navigator.standalone === true));
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const ios = /iphone|ipad|ipod/i.test(ua);
  return { standalone, canPrompt: Boolean(deferred), ios };
}

export async function promptInstall() {
  if (!deferred) return 'unavailable';
  const evt = deferred;
  deferred = null;
  try {
    evt.prompt();
    const choice = await evt.userChoice;
    notify();
    return choice?.outcome === 'accepted' ? 'accepted' : 'dismissed';
  } catch {
    notify();
    return 'dismissed';
  }
}

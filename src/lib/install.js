// Tracks the browser's install prompt for the PWA.
let deferred = null;
let installed = false;
const listeners = new Set();

function emit() {
  listeners.forEach((fn) => fn());
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e;
    emit();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    installed = true;
    emit();
  });
}

export function isStandalone() {
  if (typeof window === 'undefined') return false;
  return (
    installed ||
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  );
}

export function canPromptInstall() {
  return Boolean(deferred);
}

export async function promptInstall() {
  if (!deferred) return false;
  const evt = deferred;
  deferred = null;
  emit();
  evt.prompt();
  try {
    const choice = await evt.userChoice;
    if (choice?.outcome === 'accepted') installed = true;
  } catch {
    /* dismissed */
  }
  return choice?.outcome === 'accepted';
}

export function onInstallChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

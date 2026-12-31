const VAPID_CACHE = 'yr365_vapid';

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

export function pushSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

export async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return null;
  try {
    return await navigator.serviceWorker.register('/sw.js');
  } catch {
    return null;
  }
}

/** Subscribe this browser to daily reminders, keeping the subscription tied to the current VAPID key. */
export async function enablePush(publicKey, reminderTime) {
  if (!pushSupported()) throw new Error('This browser does not support notifications.');
  const reg = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;
  const permission = await Promise.race([
    Notification.requestPermission(),
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error('The notification prompt did not answer. Allow notifications in your browser site settings, then try again.')), 12000),
    ),
  ]);
  if (permission !== 'granted') throw new Error('Notifications are blocked in your browser settings.');

  let sub = await reg.pushManager.getSubscription();
  const cachedKey = localStorage.getItem(VAPID_CACHE);
  if (sub && cachedKey && cachedKey !== publicKey) {
    await sub.unsubscribe();
    sub = null;
  }
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    });
  }
  localStorage.setItem(VAPID_CACHE, publicKey);
  return sub.toJSON();
}

export async function disablePush() {
  if (!pushSupported()) return;
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  if (sub) await sub.unsubscribe();
  localStorage.removeItem(VAPID_CACHE);
}

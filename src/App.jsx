import { useCallback, useEffect, useState } from 'react';
import { api } from './lib/api.js';
import { registerServiceWorker } from './lib/push.js';
import Auth from './components/Auth.jsx';
import Onboarding from './components/Onboarding.jsx';
import Today from './components/Today.jsx';
import Capture from './components/Capture.jsx';
import Recap from './components/Recap.jsx';
import Settings from './components/Settings.jsx';

// Shows an inside-the-app nudge at the chosen reminder time when push
// notifications are not available (unsupported browser or permission denied).
function useInAppReminder(me) {
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (!me?.user?.settings?.started) {
      setShow(false);
      return undefined;
    }
    const check = () => {
      const s = me.user.settings;
      const hhmm = new Date().toTimeString().slice(0, 5);
      const pushLive = 'Notification' in window && Notification.permission === 'granted';
      let dismissed = null;
      try {
        dismissed = localStorage.getItem('yr365_remind_dismissed');
      } catch {
        dismissed = null;
      }
      setShow(!pushLive && !me.todayClip && dismissed !== me.today && hhmm >= (s.reminderTime || '20:00'));
    };
    check();
    const t = setInterval(check, 30000);
    return () => clearInterval(t);
  }, [me]);

  const dismiss = () => {
    try {
      localStorage.setItem('yr365_remind_dismissed', me.today);
    } catch {
      // ignore storage failures
    }
    setShow(false);
  };

  return [show, dismiss];
}

export default function App() {
  const [remind, dismissRemind] = useInAppReminder(me);
  const [me, setMe] = useState(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('today');
  const [capturing, setCapturing] = useState(false);
  const [toast, setToast] = useState('');

  const refresh = useCallback(async () => {
    try {
      setMe(await api.me());
    } catch (err) {
      if (err.status === 401) setMe(null);
    }
  }, []);

  useEffect(() => {
    registerServiceWorker();
    refresh().finally(() => setLoading(false));
  }, [refresh]);

  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(''), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  async function logout() {
    await api.logout().catch(() => {});
    setMe(null);
    setTab('today');
  }

  if (loading) {
    return (
      <div className="splash">
        <div className="brand-mark">1″</div>
        <p className="muted">Loading your year…</p>
      </div>
    );
  }

  if (!me) return <Auth onAuth={setMe} />;

  if (!me.user.settings.started) {
    return (
      <Onboarding
        me={me}
        onDone={(next) => {
          setMe(next);
          setToast(`Your ${next.year} has started.`);
        }}
      />
    );
  }

  return (
    <div className="app">
      <main className="main">
        {remind && (
          <div className="reminder-banner" role="status">
            <span>⏰ It’s {me.user.settings.reminderTime} — today’s second isn’t filmed yet.</span>
            <button type="button" onClick={dismissRemind} aria-label="Dismiss reminder">
              ✕
            </button>
          </div>
        )}
        {tab === 'today' && <Today me={me} onOpenCapture={() => setCapturing(true)} />}
        {tab === 'recap' && <Recap me={me} />}
        {tab === 'settings' && <Settings me={me} onMe={setMe} onLogout={logout} />}
      </main>

      <nav className="nav">
        <button className={tab === 'today' ? 'on' : ''} onClick={() => setTab('today')} type="button">
          <span>●</span>Today
        </button>
        <button className={tab === 'recap' ? 'on' : ''} onClick={() => setTab('recap')} type="button">
          <span>▦</span>Recap
        </button>
        <button className={tab === 'settings' ? 'on' : ''} onClick={() => setTab('settings')} type="button">
          <span>⚙</span>Settings
        </button>
      </nav>

      {capturing && (
        <Capture
          hasClipToday={Boolean(me.todayClip)}
          onClose={() => setCapturing(false)}
          onSaved={(res) => {
            setMe(res.me);
            setCapturing(false);
            setToast(res.clip.locked ? 'Saved — sealed until your year ends 🎁' : 'Added to your recap ✓');
          }}
        />
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

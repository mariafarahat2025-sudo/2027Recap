import { useCallback, useEffect, useState } from 'react';
import { api } from './lib/api.js';
import { registerServiceWorker } from './lib/push.js';
import { seasonOf } from './lib/season.js';
import Auth from './components/Auth.jsx';
import Onboarding from './components/Onboarding.jsx';
import Today from './components/Today.jsx';
import Calendar from './components/Calendar.jsx';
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
  const [me, setMe] = useState(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('today');
  const [capture, setCapture] = useState(null); // { date, hasClip } | null
  const [tick, setTick] = useState(0);
  const [toast, setToast] = useState('');
  const [remind, dismissRemind] = useInAppReminder(me);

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

  // Seasonal theme: the whole app takes the colours of the current season.
  const started = Boolean(me?.user?.settings?.started);
  const today = me?.today;
  useEffect(() => {
    if (!started || !today) return;
    const season = seasonOf(today);
    document.documentElement.dataset.season = season.key;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', season.themeColor || '#07090f');
  }, [started, today]);

  async function logout() {
    await api.logout().catch(() => {});
    setMe(null);
    setTab('today');
    setCapture(null);
  }

  function openCaptureForToday() {
    setCapture({ date: null, hasClip: Boolean(me.todayClip) });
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

  const season = seasonOf(me.today);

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
        {tab === 'today' && <Today me={me} onOpenCapture={openCaptureForToday} />}
        {tab === 'calendar' && (
          <Calendar
            me={me}
            tick={tick}
            onMe={setMe}
            onToast={setToast}
            onCapture={(date, hasClip) => setCapture({ date, hasClip })}
          />
        )}
        {tab === 'recap' && <Recap me={me} tick={tick} />}
        {tab === 'settings' && <Settings me={me} onMe={setMe} onLogout={logout} />}
      </main>

      <nav className="nav">
        <button className={tab === 'today' ? 'on' : ''} onClick={() => setTab('today')} type="button">
          <span>●</span>Today
        </button>
        <button className={tab === 'calendar' ? 'on' : ''} onClick={() => setTab('calendar')} type="button">
          <span>▦</span>Calendar
        </button>
        <button className={tab === 'recap' ? 'on' : ''} onClick={() => setTab('recap')} type="button">
          <span>🎬</span>Recaps
        </button>
        <button className={tab === 'settings' ? 'on' : ''} onClick={() => setTab('settings')} type="button">
          <span>⚙</span>Settings
        </button>
      </nav>

      {capture && (
        <Capture
          date={capture.date}
          hasClip={capture.hasClip}
          onClose={() => setCapture(null)}
          onSaved={(res) => {
            setMe(res.me);
            setCapture(null);
            setTick((t) => t + 1);
            const target = capture.date;
            if (res.clip.locked) {
              setToast('Saved — sealed until your year ends 🎁');
            } else if (target && target !== res.me.today) {
              setToast('Saved for that day ✓');
            } else {
              setToast('Added to your recap ✓');
            }
          }}
        />
      )}

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
      <span className="season-flag" aria-hidden="true">
        {season.emoji}
      </span>
    </div>
  );
}

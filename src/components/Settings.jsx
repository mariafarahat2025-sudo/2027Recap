import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { enablePush, disablePush, pushSupported } from '../lib/push.js';
import { canPromptInstall, isStandalone, onInstallChange, promptInstall } from '../lib/install.js';

export default function Settings({ me, onMe, onLogout }) {
  const s = me.user.settings;
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [canInstall, setCanInstall] = useState(canPromptInstall());
  const standalone = isStandalone();

  useEffect(() => onInstallChange(() => setCanInstall(canPromptInstall())), []);

  async function installApp() {
    setError('');
    setMessage('');
    const accepted = await promptInstall();
    setCanInstall(canPromptInstall());
    if (accepted) setMessage('Installed — look for 2027Recap on your home screen 🎉');
  }

  async function patch(payload) {
    setError('');
    setBusy(true);
    try {
      const next = await api.updateSettings(payload);
      onMe(next);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function changeReveal(mode) {
    if (mode === s.revealMode) return;
    if (mode === 'open' && s.revealMode === 'surprise') {
      const ok = window.confirm(
        'Switching to “Show me” unlocks all of your clips right away, mid-year. Switch anyway?',
      );
      if (!ok) return;
    }
    await patch({ revealMode: mode });
  }

  async function toggleReminders() {
    setError('');
    setMessage('');
    setBusy(true);
    try {
      if (s.remindersEnabled) {
        await disablePush();
        onMe(await api.unsubscribePush());
        setMessage('Daily reminder turned off.');
      } else {
        const sub = await enablePush(me.vapidPublicKey, s.reminderTime);
        onMe((await api.subscribePush({ subscription: sub, reminderTime: s.reminderTime })).me);
        setMessage(`Daily reminder on — we’ll nudge you at ${s.reminderTime} if you haven’t filmed.`);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function testPush() {
    setError('');
    setMessage('');
    setBusy(true);
    try {
      await api.testPush();
      setMessage('Test notification sent.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function changeTime(value) {
    await patch({ reminderTime: value });
    if (s.remindersEnabled && me.vapidPublicKey) {
      try {
        const sub = await enablePush(me.vapidPublicKey, value);
        onMe((await api.subscribePush({ subscription: sub, reminderTime: value })).me);
      } catch {
        /* the new time is saved; push resubscribe not critical */
      }
    }
  }

  return (
    <div className="settings">
      <header className="topbar">
        <div>
          <p className="tiny muted">{me.user.email}</p>
          <h2>Settings</h2>
        </div>
      </header>

      <section className="card">
        <h3>How you watch your year</h3>
        <div className="options">
          <button
            className={`option ${s.revealMode === 'surprise' ? 'selected' : ''}`}
            type="button"
            disabled={busy}
            onClick={() => changeReveal('surprise')}
          >
            <span className="option-emoji">🎁</span>
            <span className="option-body">
              <strong>Surprise me</strong>
              <em>Sealed until Jan 1 {me.year + 1}.</em>
            </span>
          </button>
          <button
            className={`option ${s.revealMode === 'open' ? 'selected' : ''}`}
            type="button"
            disabled={busy}
            onClick={() => changeReveal('open')}
          >
            <span className="option-emoji">👀</span>
            <span className="option-body">
              <strong>No, show me</strong>
              <em>Watch any clip, anytime.</em>
            </span>
          </button>
        </div>
      </section>

      <section className="card">
        <h3>Daily reminder</h3>
        <label className="field">
          <span>Reminder time</span>
          <input type="time" value={s.reminderTime} onChange={(e) => changeTime(e.target.value)} disabled={busy} />
        </label>
        {pushSupported() ? (
          <>
            <button className={`btn ${s.remindersEnabled ? 'ghost' : 'primary'} full`} onClick={toggleReminders} disabled={busy} type="button">
              {s.remindersEnabled ? 'Turn reminder off' : 'Turn reminder on'}
            </button>
            {s.remindersEnabled && (
              <button className="link-btn" onClick={testPush} disabled={busy} type="button">
                Send a test notification
              </button>
            )}
            <p className="tiny muted">
              Reminders arrive as notifications on this device, even when the app is closed.
            </p>
          </>
        ) : (
          <p className="tiny muted">
            This browser doesn’t support push notifications. You’ll still see a reminder banner inside the app at{' '}
            {s.reminderTime}.
          </p>
        )}
      </section>

      <section className="card">
        <h3>Install the app</h3>
        {standalone ? (
          <p className="muted">You’re already using the installed app. 🎉</p>
        ) : (
          <>
            <p className="muted">
              Add 2027Recap to your home screen for a full-screen, app-like experience — reminders work better too.
            </p>
            {canInstall ? (
              <button className="btn primary full" onClick={installApp} type="button">
                ⬇ Install 2027Recap
              </button>
            ) : (
              <p className="tiny muted">
                On iPhone/iPad: tap <strong>Share</strong> → <strong>Add to Home Screen</strong>. On Android/Chrome: open
                the browser menu → <strong>Install app</strong> (or “Add to Home screen”).
              </p>
            )}
          </>
        )}
      </section>

      {message && <p className="ok">{message}</p>}
      {error && <p className="error">{error}</p>}

      <button className="btn ghost full" onClick={onLogout} type="button">
        Log out
      </button>
    </div>
  );
}

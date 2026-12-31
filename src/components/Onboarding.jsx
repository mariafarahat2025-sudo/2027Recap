import { useState } from 'react';
import { api } from '../lib/api.js';
import { enablePush } from '../lib/push.js';

export default function Onboarding({ me, onDone }) {
  const year = me.year;
  const [revealMode, setRevealMode] = useState(null);
  const [reminderTime, setReminderTime] = useState('20:00');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function start() {
    if (!revealMode) return;
    setError('');
    setBusy(true);
    try {
      let next = await api.startYear({ revealMode, reminderTime });
      // Ask for notification permission right after the year starts, then store the subscription.
      try {
        const sub = await enablePush(next.vapidPublicKey, reminderTime);
        next = (await api.subscribePush({ subscription: sub, reminderTime })).me;
        localStorage.setItem('yr365_push', 'on');
      } catch {
        // Permission denied or unsupported: the reminder still shows inside the app.
      }
      onDone(next);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="onboard">
      <div className="onboard-head">
        <span className="pill">Start My Year</span>
        <h1>
          Your {year} recap
          <br />
          starts with one second.
        </h1>
        <p className="muted">
          Every day you take a 1–10 second video. We collect them in order, all year, and hand you the finished
          recap automatically.
        </p>
      </div>

      <div className="choice-title">First, how do you want to watch it?</div>
      <div className="options">
        <button
          className={`option ${revealMode === 'surprise' ? 'selected' : ''}`}
          onClick={() => setRevealMode('surprise')}
          type="button"
        >
          <span className="option-emoji">🎁</span>
          <span className="option-body">
            <strong>Surprise me</strong>
            <em>Clips stay sealed. You see the whole year at once on Jan 1 {year + 1}.</em>
          </span>
        </button>
        <button
          className={`option ${revealMode === 'open' ? 'selected' : ''}`}
          onClick={() => setRevealMode('open')}
          type="button"
        >
          <span className="option-emoji">👀</span>
          <span className="option-body">
            <strong>No, show me</strong>
            <em>Watch today’s clip and any past clip whenever you want, mid-year included.</em>
          </span>
        </button>
      </div>

      <label className="field">
        <span>Daily reminder time</span>
        <input type="time" value={reminderTime} onChange={(e) => setReminderTime(e.target.value)} />
        <em className="tiny muted">We’ll nudge you at this time if you haven’t filmed today’s second.</em>
      </label>

      {error && <p className="error">{error}</p>}

      <button className="btn primary full" disabled={!revealMode || busy} onClick={start} type="button">
        {busy ? 'Starting…' : revealMode === 'surprise' ? 'Start my year — surprise me' : 'Start my year'}
      </button>
      <p className="tiny muted center">You can change all of this later in Settings.</p>
    </div>
  );
}

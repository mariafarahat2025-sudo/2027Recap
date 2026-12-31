import { useMemo } from 'react';
import { seasonOf } from '../lib/season.js';

function daysInYear(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 366 : 365;
}

function dayOfYear(dateStr) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  const start = new Date(`${dateStr.slice(0, 4)}-01-01T00:00:00Z`);
  return Math.floor((d - start) / 86400000) + 1;
}

function prettyDate(dateStr) {
  return new Date(`${dateStr}T00:00:00Z`).toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

export default function Today({ me, onOpenCapture }) {
  const { year, today, todayClip } = me;
  const total = daysInYear(year);
  const day = useMemo(() => dayOfYear(today), [today]);
  const pct = Math.round((day / total) * 100);
  const sealed = Boolean(todayClip?.locked);
  const season = seasonOf(today);

  return (
    <div className="today">
      <header className="topbar">
        <div>
          <p className="tiny muted">
            {season.emoji} {prettyDate(today)}
          </p>
          <h2>Hey {me.user.name}</h2>
        </div>
        <span className="pill">
          {year} · Day {day}
        </span>
      </header>

      <div className="hero">
        <button className={`daily-btn ${todayClip ? 'done' : ''}`} onClick={onOpenCapture} type="button">
          <span className="daily-ring" />
          <span className="daily-icon">{todayClip ? '✓' : '●'}</span>
          <span className="daily-label">Today’s Second</span>
          <span className="daily-sub">{todayClip ? 'Tap to replace today’s clip' : 'Tap to film 1–10 seconds'}</span>
        </button>

        <div className="stats">
          <div className="stat">
            <strong>{me.streak}</strong>
            <span>day streak</span>
          </div>
          <div className="stat">
            <strong>{me.yearClipCount}</strong>
            <span>clips in {year}</span>
          </div>
          <div className="stat">
            <strong>{pct}%</strong>
            <span>year gone</span>
          </div>
        </div>
      </div>

      <section className="card today-card">
        <div className="row between center-v">
          <strong>Today’s clip</strong>
          {todayClip && <span className="tag">{todayClip.source === 'gallery' ? 'from gallery' : 'from camera'}</span>}
        </div>

        {!todayClip && (
          <p className="muted">
            Nothing for today yet. Film your second now — it gets added to your {year} recap automatically.
          </p>
        )}

        {todayClip && sealed && (
          <p className="muted">
            Saved and sealed. 🎁 Surprise mode is on, so today’s clip ({todayClip.duration}s) unlocks on Jan 1 {year + 1}
            with the rest of your year.
          </p>
        )}

        {todayClip && !sealed && (
          <video className="today-video" src={todayClip.url} controls playsInline preload="metadata" />
        )}
      </section>

      {sealed && (
        <p className="tiny muted center">
          Want to peek? You can switch to “Show me” in Settings at any time.
        </p>
      )}
    </div>
  );
}

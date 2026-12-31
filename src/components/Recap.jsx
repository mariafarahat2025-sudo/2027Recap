import { useEffect, useState, useRef } from 'react';
import { api } from '../lib/api.js';

function fmt(ts) {
  const ms = Math.max(0, ts - Date.now());
  const d = Math.floor(ms / 86400000);
  const h = Math.floor((ms % 86400000) / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  return `${d}d ${h}h ${m}m`;
}

function dayLabel(dateStr) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  return {
    day: d.getUTCDate(),
    month: d.toLocaleDateString(undefined, { month: 'short', timeZone: 'UTC' }),
    weekday: d.toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' }),
  };
}

export default function Recap({ me }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [index, setIndex] = useState(null);
  const videoRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    api
      .recap(me.year)
      .then((res) => !cancelled && setData(res))
      .catch((err) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
  }, [me.year, me.yearClipCount, me.user.settings.revealMode]);

  if (error) return <p className="error">{error}</p>;
  if (!data) return <p className="muted center pad">Loading your year…</p>;

  const clips = data.clips;
  const opened = index !== null && clips[index];

  function next() {
    if (index === null) return;
    if (index + 1 >= clips.length) setIndex(null);
    else setIndex(index + 1);
  }

  return (
    <div className="recap">
      <header className="topbar">
        <div>
          <p className="tiny muted">{data.revealMode === 'surprise' ? 'Surprise me' : 'Show me'}</p>
          <h2>My {data.year} recap</h2>
        </div>
        <span className="pill">{clips.length} clips</span>
      </header>

      {data.locked ? (
        <section className="card locked-card">
          <div className="lock-emoji">🎁</div>
          <h3>Sealed until January 1, {data.year + 1}</h3>
          <p className="muted">
            You’ve banked {clips.length} {clips.length === 1 ? 'clip' : 'clips'} ({Math.round(data.totalSeconds)}s) so
            far. Everything unlocks together in
          </p>
          <div className="countdown">{fmt(data.unlockAt)}</div>
          <p className="tiny muted">
            Switch your reveal mode in Settings to watch them now instead.
          </p>
        </section>
      ) : clips.length === 0 ? (
        <section className="card locked-card">
          <div className="lock-emoji">🎬</div>
          <h3>Nothing here yet</h3>
          <p className="muted">Take your first second today and it shows up here right away.</p>
        </section>
      ) : (
        <>
          <section className="card recap-summary">
            <div>
              <strong>{clips.length}</strong>
              <span>days filmed</span>
            </div>
            <div>
              <strong>{Math.round(data.totalSeconds)}s</strong>
              <span>of your year</span>
            </div>
            <button className="btn primary" onClick={() => setIndex(0)} type="button">
              ▶ Play recap
            </button>
          </section>

          <div className="grid">
            {clips.map((clip, i) => {
              const l = dayLabel(clip.date);
              return (
                <button
                  key={clip.id}
                  className="tile"
                  type="button"
                  onClick={() => setIndex(i)}
                  aria-label={`Play clip from ${clip.date}`}
                >
                  <video src={`${clip.url}#t=0.4`} muted playsInline preload="metadata" />
                  <span className="tile-info">
                    <b>
                      {l.month} {l.day}
                    </b>
                    <em>{clip.duration}s</em>
                  </span>
                </button>
              );
            })}
          </div>
        </>
      )}

      {opened && (
        <div className="player" role="dialog" aria-modal="true">
          <div className="player-top">
            <span>{dayLabel(opened.date).weekday}, {dayLabel(opened.date).month} {dayLabel(opened.date).day}</span>
            <span>
              {index + 1} / {clips.length}
            </span>
            <button className="icon-btn" onClick={() => setIndex(null)} aria-label="Close player">
              ✕
            </button>
          </div>
          <video
            key={opened.id}
            ref={videoRef}
            className="player-video"
            src={opened.url}
            autoPlay
            playsInline
            controls
            onEnded={next}
          />
          <div className="player-controls">
            <button className="btn ghost" type="button" onClick={() => setIndex(Math.max(0, index - 1))} disabled={index === 0}>
              ← Prev
            </button>
            <button className="btn ghost" type="button" onClick={next} disabled={index + 1 >= clips.length}>
              Next →
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

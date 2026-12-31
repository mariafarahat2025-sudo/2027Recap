import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { canRecordRecap, recordRecap } from '../lib/recapVideo.js';

function dayLabel(dateStr) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function prettyDate(dateStr) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  return d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
}

const slug = (s) =>
  String(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'recap';

export default function Recap({ me, tick = 0 }) {
  const [data, setData] = useState(null);
  const [recaps, setRecaps] = useState([]);
  const [selected, setSelected] = useState('full');
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [index, setIndex] = useState(null);
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');
  const [picked, setPicked] = useState([]);
  const [busy, setBusy] = useState('');
  const [recording, setRecording] = useState(null);

  const load = useCallback(async () => {
    try {
      const [yearData, recapList] = await Promise.all([api.recap(me.year), api.recaps()]);
      setData(yearData);
      setRecaps(recapList.recaps || []);
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }, [me.year]);

  useEffect(() => {
    load();
  }, [load, me.yearClipCount, me.locked, me.user.settings.revealMode, me.todayClip?.id, tick]);

  useEffect(() => {
    if (selected !== 'full' && recaps.length && !recaps.some((r) => r.id === selected)) {
      setSelected('full');
    }
  }, [recaps, selected]);

  if (error && !data) return <p className="error">{error}</p>;
  if (!data) return <p className="muted center tiny">Loading your recap…</p>;

  const custom = selected === 'full' ? null : recaps.find((r) => r.id === selected) || null;
  const view = custom
    ? {
        locked: custom.locked,
        clips: custom.clips || [],
        totalSeconds: custom.totalSeconds || 0,
        title: custom.title,
      }
    : {
        locked: data.locked,
        clips: data.clips || [],
        totalSeconds: data.totalSeconds || 0,
        title: `My ${data.year} recap`,
      };

  const clips = view.clips;
  const current = index !== null ? clips[index] : null;
  const allClips = data.clips || [];
  const recordable = clips.filter((c) => c.url);
  const canRecord = canRecordRecap();

  function openCreator() {
    setError('');
    setTitle('');
    setPicked(allClips.map((c) => c.id));
    setCreating(true);
  }

  function togglePick(id) {
    setPicked((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
  }

  async function createRecap() {
    const name = title.trim();
    if (!name) {
      setError('Give your recap a title.');
      return;
    }
    if (!picked.length) {
      setError('Pick at least one clip for this recap.');
      return;
    }
    setBusy('create');
    setError('');
    setMsg('');
    try {
      const res = await api.createRecap({ title: name, clipIds: picked, year: me.year });
      setRecaps((list) => [res.recap, ...list]);
      setSelected(res.recap.id);
      setCreating(false);
      setTitle('');
      setPicked([]);
      setIndex(null);
      setMsg(`“${res.recap.title}” is ready ✨`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function removeRecap(recap) {
    if (!window.confirm(`Delete the recap “${recap.title}”? Your clips stay safe in your ${me.year}.`)) return;
    setBusy('delete');
    setError('');
    setMsg('');
    try {
      await api.deleteRecap(recap.id);
      setRecaps((list) => list.filter((r) => r.id !== recap.id));
      setSelected('full');
      setIndex(null);
      setMsg('Recap deleted — your clips are still in your year.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function saveVideo(list, name) {
    if (!list.length) {
      setError('There are no clips in this recap yet.');
      return;
    }
    if (!canRecord) {
      setError('This browser can’t build a recap video. Open a day in the calendar and tap “Save this clip” instead.');
      return;
    }
    setBusy('record');
    setError('');
    setMsg('');
    setRecording({ done: 0, total: list.length });
    try {
      const blob = await recordRecap(list, {
        onProgress: ({ index: i, total }) => setRecording({ done: i + 1, total }),
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const ext = (blob.type || '').includes('mp4') ? 'mp4' : 'webm';
      a.href = url;
      a.download = `${slug(name)}.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 15000);
      setMsg('Recap video saved to your downloads 🎬');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
      setRecording(null);
    }
  }

  return (
    <div className="recap">
      <header className="topbar">
        <div>
          <p className="tiny muted">Collected automatically, all year</p>
          <h2>Your recaps</h2>
        </div>
        <span className="pill">{me.year}</span>
      </header>

      <div className="chip-row">
        <button
          type="button"
          className={`chip ${selected === 'full' ? 'on' : ''}`}
          onClick={() => {
            setSelected('full');
            setIndex(null);
          }}
        >
          Full {me.year}
        </button>
        {recaps.map((r) => (
          <button
            key={r.id}
            type="button"
            className={`chip ${selected === r.id ? 'on' : ''}`}
            onClick={() => {
              setSelected(r.id);
              setIndex(null);
            }}
          >
            {r.locked ? '🔒 ' : '🎬 '}
            {r.title}
          </button>
        ))}
        <button type="button" className="chip new" onClick={openCreator} disabled={!allClips.length}>
          ＋ New recap
        </button>
      </div>

      {view.locked ? (
        <section className="card locked-card">
          <span className="lock-emoji">🔒</span>
          <strong>{view.title} is sealed</strong>
          <p className="muted">
            {clips.length} {clips.length === 1 ? 'clip is' : 'clips are'} inside, kept secret until Jan 1{' '}
            {Number(me.year) + 1}. Want to peek early? Switch to “Show me” in Settings.
          </p>
          {custom && (
            <button className="btn danger full" type="button" disabled={busy === 'delete'} onClick={() => removeRecap(custom)}>
              {busy === 'delete' ? 'Deleting…' : '🗑 Delete this recap'}
            </button>
          )}
        </section>
      ) : (
        <section className="card summary-card">
          <div className="row between center-v">
            <div>
              <strong>{view.title}</strong>
              <p className="tiny muted">
                {clips.length} clips · {view.totalSeconds}s total
              </p>
            </div>
            {custom && <span className="tag">custom</span>}
          </div>
          <div className="row summary-actions">
            <button className="btn primary grow" type="button" disabled={!clips.length || busy === 'record'} onClick={() => setIndex(0)}>
              ▶ Play
            </button>
            <button
              className="btn ghost grow"
              type="button"
              disabled={!clips.length || busy === 'record'}
              onClick={() => saveVideo(recordable, custom ? custom.title : `full-${me.year}`)}
            >
              {busy === 'record' ? 'Recording…' : '⬇ Save video'}
            </button>
          </div>
          <p className="tiny muted">
            “Save video” plays your clips back and downloads them as one file — keep this tab open while it records.
          </p>
          {custom && (
            <button className="btn danger full" type="button" disabled={busy === 'delete'} onClick={() => removeRecap(custom)}>
              {busy === 'delete' ? 'Deleting…' : '🗑 Delete this recap'}
            </button>
          )}
        </section>
      )}

      {msg && <p className="ok">{msg}</p>}
      {error && <p className="error">{error}</p>}

      {!view.locked && clips.length > 0 && (
        <div className="grid recap-grid">
          {clips.map((c, i) => (
            <button key={c.id} type="button" className="tile" onClick={() => setIndex(i)} aria-label={`Play ${dayLabel(c.date)}`}>
              {c.url ? (
                <video src={`${c.url}#t=0.4`} muted playsInline preload="metadata" />
              ) : (
                <span className="tile-placeholder">🔒</span>
              )}
              <span className="tile-day">{dayLabel(c.date)}</span>
            </button>
          ))}
        </div>
      )}

      {current && (
        <div className="sheet-backdrop" role="dialog" aria-modal="true" aria-label="Playing clip">
          <div className="sheet player-sheet">
            <div className="sheet-head">
              <div>
                <strong>{dayLabel(current.date)}</strong>
                <p className="tiny muted">{prettyDate(current.date)}</p>
              </div>
              <button className="icon-btn" type="button" onClick={() => setIndex(null)} aria-label="Close player">
                ✕
              </button>
            </div>
            <video
              key={current.id}
              className="player-video"
              src={current.url}
              controls
              autoPlay
              playsInline
              onEnded={() => {
                if (index < clips.length - 1) setIndex(index + 1);
              }}
            />
            <div className="row between center-v">
              <button
                className="btn ghost grow"
                type="button"
                disabled={index === 0}
                onClick={() => setIndex(index - 1)}
              >
                ‹ Previous
              </button>
              <span className="tiny muted">
                {index + 1} / {clips.length}
              </span>
              <button
                className="btn ghost grow"
                type="button"
                disabled={index >= clips.length - 1}
                onClick={() => setIndex(index + 1)}
              >
                Next ›
              </button>
            </div>
          </div>
        </div>
      )}

      {creating && (
        <div className="sheet-backdrop" role="dialog" aria-modal="true" aria-label="New recap">
          <div className="sheet">
            <div className="sheet-head">
              <strong>New recap</strong>
              <button className="icon-btn" type="button" onClick={() => setCreating(false)} aria-label="Close">
                ✕
              </button>
            </div>
            <p className="muted">
              Make as many recaps as you like — one for a trip, one for the best moments, one for the whole year.
            </p>
            <label className="field">
              <span>Title</span>
              <input
                type="text"
                value={title}
                maxLength={60}
                placeholder="e.g. Best of vacation"
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            <div className="row between center-v pick-head">
              <strong className="tiny">
                Pick clips ({picked.length}/{allClips.length})
              </strong>
              <div className="row">
                <button className="link-btn" type="button" onClick={() => setPicked(allClips.map((c) => c.id))}>
                  All
                </button>
                <button className="link-btn" type="button" onClick={() => setPicked([])}>
                  None
                </button>
              </div>
            </div>
            <div className="pick-list">
              {allClips.map((c) => {
                const on = picked.includes(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    className={`pick ${on ? 'on' : ''}`}
                    onClick={() => togglePick(c.id)}
                    aria-pressed={on}
                  >
                    <span className="pick-box">{on ? '✓' : ''}</span>
                    <span className="pick-date">{dayLabel(c.date)}</span>
                    <span className="tiny muted">
                      {c.duration}s{c.locked ? ' · 🔒 sealed' : ''}
                    </span>
                  </button>
                );
              })}
            </div>
            <button className="btn primary full" type="button" disabled={busy === 'create'} onClick={createRecap}>
              {busy === 'create' ? 'Creating…' : `Create recap (${picked.length} clips)`}
            </button>
          </div>
        </div>
      )}

      {busy === 'record' && (
        <div className="sheet-backdrop" role="status" aria-live="polite">
          <div className="sheet rec-progress">
            <span className="lock-emoji">🎬</span>
            <strong>Building your recap video…</strong>
            <p className="muted">
              Recording clip {recording?.done || 1} of {recording?.total || recordable.length} in real time. Keep this
              tab open.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

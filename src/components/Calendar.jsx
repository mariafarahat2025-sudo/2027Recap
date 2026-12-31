import { useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api.js';
import { seasonOf } from '../lib/season.js';

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const DOW = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

const pad = (n) => String(n).padStart(2, '0');
const iso = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;

function prettyDay(dateStr) {
  return new Date(`${dateStr}T00:00:00Z`).toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

function shortDay(dateStr) {
  return new Date(`${dateStr}T00:00:00Z`).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

export default function Calendar({ me, onMe, onCapture, onToast, tick = 0 }) {
  const year = me.year;
  const today = me.today;
  const season = seasonOf(today);
  const [month, setMonth] = useState(Number(today.slice(5, 7)) - 1);
  const [data, setData] = useState(null);
  const [openDay, setOpenDay] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .recap(year)
      .then((res) => !cancelled && setData(res))
      .catch((err) => !cancelled && onToast?.(err.message));
    return () => {
      cancelled = true;
    };
  }, [year, me.yearClipCount, me.locked, me.user.settings.revealMode, me.todayClip?.id, tick, onToast]);

  const clipByDate = useMemo(() => {
    const map = new Map();
    (data?.clips || []).forEach((c) => map.set(c.date, c));
    return map;
  }, [data]);

  async function removeClip(clip) {
    if (!window.confirm(`Remove the clip from ${shortDay(clip.date)}? You can always film or add a new one for that day.`)) {
      return;
    }
    setBusy(true);
    try {
      const res = await api.deleteClip(clip.id);
      onMe?.(res.me);
      setOpenDay(null);
      onToast?.('Clip removed — that day is free again.');
      const fresh = await api.recap(year);
      setData(fresh);
    } catch (err) {
      onToast?.(err.message);
    } finally {
      setBusy(false);
    }
  }

  const isDecember = month === 11;
  const firstDow = new Date(Date.UTC(year, month, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const cells = [];
  for (let i = 0; i < firstDow; i += 1) cells.push(null);
  for (let d = 1; d <= daysInMonth; d += 1) cells.push(d);

  const filmedThisMonth = (data?.clips || []).filter((c) => c.date.startsWith(`${year}-${pad(month + 1)}-`)).length;
  const openClip = openDay ? clipByDate.get(openDay) || null : null;
  const openDayNum = openDay ? Number(openDay.slice(8, 10)) : 0;
  const openIsAdvent = Boolean(openDay && openDay.slice(5, 7) === '12' && openDayNum <= 24);

  return (
    <div className="calendar">
      <header className="topbar">
        <div>
          <p className="tiny muted season-line">
            {season.emoji} {season.label} · {season.tagline}
          </p>
          <h2>My {year} calendar</h2>
        </div>
        <span className="pill">{me.yearClipCount} filmed</span>
      </header>

      <div className="month-bar">
        <button
          className="icon-btn"
          type="button"
          onClick={() => setMonth((m) => Math.max(0, m - 1))}
          disabled={month === 0}
          aria-label="Previous month"
        >
          ‹
        </button>
        <div className="month-title">
          <strong>
            {MONTHS[month]} {year}
          </strong>
          <span className="tiny muted">
            {filmedThisMonth} {filmedThisMonth === 1 ? 'clip' : 'clips'} this month
          </span>
        </div>
        <button
          className="icon-btn"
          type="button"
          onClick={() => setMonth((m) => Math.min(11, m + 1))}
          disabled={month === 11}
          aria-label="Next month"
        >
          ›
        </button>
      </div>

      {isDecember && (
        <div className="advent-banner">
          <span className="advent-emoji">🎄</span>
          <div>
            <strong>Advent calendar is open</strong>
            <p className="tiny muted">
              A door for every day of December. Days you’ve lived are open — tap one to play, replace or remove its
              clip. Doors ahead stay sealed until their morning.
            </p>
          </div>
        </div>
      )}

      <section className={`card cal-card ${isDecember ? 'advent' : ''}`}>
        <div className="cal-dow">
          {DOW.map((d, i) => (
            <span key={i}>{d}</span>
          ))}
        </div>
        <div className="cal-grid">
          {cells.map((d, i) => {
            if (d === null) return <span key={`e${i}`} className="cal-empty" />;
            const date = iso(year, month, d);
            const isToday = date === today;
            const future = date > today;
            const clip = clipByDate.get(date);
            const adventDoor = isDecember && d <= 24;
            const cls = ['cal-cell'];
            if (isToday) cls.push('today');
            if (future) cls.push('future');
            if (clip) cls.push('has-clip');
            if (clip?.locked) cls.push('sealed');
            if (adventDoor) cls.push('door', future ? 'door-shut' : 'door-open');

            const onClick = () => {
              if (future) {
                onToast?.(adventDoor ? `Door ${d} opens on Dec ${d}.` : `${shortDay(date)} hasn’t happened yet.`);
                return;
              }
              setOpenDay(date);
            };

            return (
              <button
                key={date}
                type="button"
                className={cls.join(' ')}
                onClick={onClick}
                aria-label={`${shortDay(date)}${clip ? ', clip filmed' : future ? ', upcoming' : ', no clip yet'}`}
              >
                {clip && !clip.locked && <video src={`${clip.url}#t=0.4`} muted playsInline preload="metadata" />}
                {adventDoor && <span className="door-orn">{future ? '✨' : clip ? '🎞️' : '🎁'}</span>}
                <span className="cal-num">{d}</span>
                {clip?.locked && <span className="cal-lock">🔒</span>}
                {clip && !clip.locked && <span className="cal-check">✓</span>}
                {!clip && !future && !adventDoor && <span className="cal-plus">＋</span>}
              </button>
            );
          })}
        </div>
        <div className="cal-legend tiny muted">
          <span>
            <i className="dot filmed" /> filmed
          </span>
          <span>
            <i className="dot empty" /> empty
          </span>
          <span>
            <i className="dot today" /> today
          </span>
        </div>
      </section>

      {!data && <p className="muted center tiny">Loading your {year} calendar…</p>}

      {openDay && (
        <div className="sheet-backdrop" role="dialog" aria-modal="true" aria-label={`Clip for ${prettyDay(openDay)}`}>
          <div className="sheet day-sheet">
            <div className="sheet-head">
              <div>
                <strong>{prettyDay(openDay)}</strong>
                <p className="tiny muted">
                  {openIsAdvent ? `Advent door ${openDayNum} · ` : ''}
                  {year}
                </p>
              </div>
              <button className="icon-btn" type="button" onClick={() => setOpenDay(null)} aria-label="Close day">
                ✕
              </button>
            </div>

            {openClip && !openClip.locked && (
              <>
                <video key={openClip.id} className="day-video" src={openClip.url} controls playsInline preload="metadata" />
                <p className="tiny muted center">
                  {openClip.duration}s · {openClip.source === 'gallery' ? 'from your camera roll' : 'filmed with camera'}
                </p>
              </>
            )}

            {openClip && openClip.locked && (
              <div className="day-empty">
                <span className="lock-emoji">🔒</span>
                <strong>Sealed for {openClip.duration}s</strong>
                <p className="tiny muted">
                  Surprise mode is on — it unlocks with the rest of {year} on Jan 1 {year + 1}. Switch to “Show me” in
                  Settings to watch it now.
                </p>
              </div>
            )}

            {!openClip && (
              <div className="day-empty">
                <span className="lock-emoji">🎬</span>
                <strong>Nothing filmed for this day yet</strong>
                <p className="tiny muted">
                  Forgot that day? Add a 1–10 second clip from your camera roll, or film one for it now.
                </p>
              </div>
            )}

            <button
              className="btn primary full"
              type="button"
              onClick={() => onCapture(openDay, Boolean(openClip))}
            >
              {openClip ? '🎥 Replace this clip (camera or gallery)' : '🎥 Add a clip to this day (camera or gallery)'}
            </button>

            {openClip && !openClip.locked && (
              <a className="btn ghost full dl-link" href={openClip.url} download={openClip.filename || `recap-${openDay}.webm`}>
                ⬇ Save this clip
              </a>
            )}

            {openClip && (
              <button className="btn danger full" type="button" disabled={busy} onClick={() => removeClip(openClip)}>
                {busy ? 'Removing…' : '🗑 Remove clip from this day'}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

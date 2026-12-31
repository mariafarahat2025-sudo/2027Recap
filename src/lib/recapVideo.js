// Renders an edited recap (ordered clips, trims, captions, optional dates) into one video file.
// Works by drawing each clip onto a canvas and recording the canvas with MediaRecorder.

const W = 720;
const H = 1280;
const FPS = 30;

export function canRecordRecap() {
  if (typeof document === 'undefined' || typeof HTMLCanvasElement === 'undefined') return false;
  if (typeof MediaRecorder === 'undefined' || typeof HTMLCanvasElement.prototype.captureStream !== 'function') return false;
  return MIME_CANDIDATES.some((t) => MediaRecorder.isTypeSupported(t));
}

const MIME_CANDIDATES = [
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
  'video/mp4',
];

function pickMime() {
  for (const t of MIME_CANDIDATES) {
    if (MediaRecorder.isTypeSupported(t)) return t;
  }
  return '';
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function shortDate(dateStr) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return '';
  return `${DAYS[d.getUTCDay()]} · ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

export function longDate(dateStr) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return '';
  const month = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][d.getUTCMonth()];
  return `${month} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawCover(ctx, source, sw, sh) {
  if (!sw || !sh) return;
  const scale = Math.max(W / sw, H / sh);
  const dw = sw * scale;
  const dh = sh * scale;
  ctx.drawImage(source, (W - dw) / 2, (H - dh) / 2, dw, dh);
}

function wrapLines(ctx, text, maxWidth) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, 3);
}

function drawClipOverlay(ctx, item, opts) {
  // soft bottom gradient so captions stay readable on any footage
  const grad = ctx.createLinearGradient(0, H - 420, 0, H);
  grad.addColorStop(0, 'rgba(4, 6, 12, 0)');
  grad.addColorStop(1, 'rgba(4, 6, 12, 0.62)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, H - 420, W, 420);

  const caption = opts.showCaptions ? String(item.caption || '').trim() : '';
  let bottom = H - 90;

  if (opts.showDates && item.date) {
    const label = shortDate(item.date);
    if (label) {
      ctx.font = '600 30px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      const tw = ctx.measureText(label).width;
      const pw = tw + 56;
      const ph = 60;
      const px = (W - pw) / 2;
      const py = bottom - ph;
      ctx.fillStyle = 'rgba(8, 10, 20, 0.62)';
      roundRect(ctx, px, py, pw, ph, 30);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, W / 2, py + ph / 2 + 1);
      bottom = py - 22;
    }
  }

  if (caption) {
    ctx.font = '700 42px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const lines = wrapLines(ctx, caption, W - 130);
    for (let i = lines.length - 1; i >= 0; i -= 1) {
      const y = bottom;
      ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
      ctx.shadowBlur = 14;
      ctx.lineWidth = 8;
      ctx.strokeStyle = 'rgba(6, 8, 16, 0.55)';
      ctx.strokeText(lines[i], W / 2, y);
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(lines[i], W / 2, y);
      bottom -= 54;
    }
  }
}

function drawIntro(ctx, opts, itemCount, totalSec, localMs, durMs) {
  const t = Math.min(1, localMs / durMs);
  const grad = ctx.createLinearGradient(0, 0, W, H);
  const hue = (Date.now() / 40) % 360;
  grad.addColorStop(0, `hsl(${(hue + 260) % 360} 48% 12%)`);
  grad.addColorStop(1, `hsl(${(hue + 320) % 360} 52% 24%)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // drifting glow
  const glow = ctx.createRadialGradient(W * (0.3 + 0.4 * t), H * (0.25 + 0.3 * t), 10, W * 0.5, H * 0.4, W * 0.9);
  glow.addColorStop(0, 'rgba(255, 210, 120, 0.38)');
  glow.addColorStop(1, 'rgba(255, 210, 120, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 150px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  ctx.fillText(String(opts.year || 2027), W / 2, H * 0.46);

  ctx.font = '600 44px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  const title = String(opts.title || `My ${opts.year || 2027} recap`).slice(0, 40);
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.fillText(title, W / 2, H * 0.46 + 86);

  ctx.font = '500 32px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.fillText(`${itemCount} clip${itemCount === 1 ? '' : 's'} · ${Math.round(totalSec)}s`, W / 2, H * 0.46 + 150);

  ctx.font = '600 34px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillText('1 second a day', W / 2, H * 0.9);
}

function loadVideo(url) {
  return new Promise((resolve, reject) => {
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.crossOrigin = 'anonymous';
    v.src = url;
    const timer = setTimeout(() => reject(new Error('A clip took too long to load.')), 30000);
    v.onloadeddata = () => {
      clearTimeout(timer);
      resolve(v);
    };
    v.onerror = () => {
      clearTimeout(timer);
      reject(new Error('A clip could not be loaded.'));
    };
  });
}

function seekTo(video, time) {
  return new Promise((resolve, reject) => {
    const target = Math.max(0, Math.min(time, Number.isFinite(video.duration) ? video.duration - 0.02 : time));
    if (Math.abs(video.currentTime - target) < 0.03) {
      resolve();
      return;
    }
    const timer = setTimeout(() => reject(new Error('A clip took too long to seek.')), 10000);
    video.onseeked = () => {
      clearTimeout(timer);
      video.onseeked = null;
      resolve();
    };
    video.currentTime = target;
  });
}

/**
 * Record an edited recap.
 * items: [{ url, date, duration, trimStart, trimEnd, caption }]
 * options: { showDates, showCaptions, intro, title, year, fade }
 * hooks: { onProgress(fraction 0..1), onStage(text) }
 */
export async function recordRecap(items, options = {}, hooks = {}) {
  const list = (items || []).filter((it) => it && it.url);
  if (!list.length) throw new Error('Add at least one clip to the recap before saving.');
  if (!canRecordRecap()) throw new Error('This browser can’t record a video file. Try Chrome, Edge or Safari.');

  const opts = {
    showDates: false,
    showCaptions: true,
    intro: true,
    fade: true,
    title: '',
    year: 2027,
    ...options,
  };

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  const plans = list.map((it) => {
    const full = Number(it.duration) > 0.1 ? Number(it.duration) : 1;
    const start = Math.min(Math.max(0, Number(it.trimStart) || 0), Math.max(0, full - 0.2));
    const end = Math.min(Math.max(start + 0.2, Number(it.trimEnd) || full), full);
    return { item: it, start, end, dur: Math.max(0.2, end - start) };
  });

  const INTRO_MS = 1500;
  const totalSec = plans.reduce((sum, p) => sum + p.dur, 0);
  const totalMs = (opts.intro ? INTRO_MS : 0) + totalSec * 1000;

  const stream = canvas.captureStream(FPS);
  const mime = pickMime();
  const recorder = new MediaRecorder(stream, {
    ...(mime ? { mimeType: mime } : {}),
    videoBitsPerSecond: 4_500_000,
  });
  const chunks = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size) chunks.push(e.data);
  };
  const stopped = new Promise((resolve) => {
    recorder.onstop = () => resolve();
  });

  let aborted = false;
  const stop = () => {
    aborted = true;
  };
  hooks.onCancel?.(stop);

  recorder.start(900);
  let elapsedBefore = 0;
  const report = (ms) => hooks.onProgress?.(Math.min(1, Math.max(0, (elapsedBefore + ms) / totalMs)));

  try {
    // 1) optional animated intro card
    if (opts.intro) {
      hooks.onStage?.('Intro card');
      const t0 = performance.now();
      let done = false;
      while (!done && !aborted) {
        const local = performance.now() - t0;
        drawIntro(ctx, opts, plans.length, totalSec, local, INTRO_MS);
        report(local);
        if (local >= INTRO_MS) done = true;
        await new Promise((r) => requestAnimationFrame(r));
      }
      elapsedBefore += INTRO_MS;
    }

    // 2) each edited clip in order
    for (let i = 0; i < plans.length && !aborted; i += 1) {
      const plan = plans[i];
      const { item, start, end, dur } = plan;
      hooks.onStage?.(`Clip ${i + 1} of ${plans.length}`);
      hooks.onClip?.(i);
      let video;
      try {
        video = await loadVideo(item.url);
        if (video.readyState < 2) {
          await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('A clip took too long to load.')), 15000);
            video.onloadeddata = () => {
              clearTimeout(timer);
              resolve();
            };
          });
        }
        await seekTo(video, start);
        await video.play().catch(() => {});
      } finally {
        if (!video) continue;
      }

      const t0 = performance.now();
      while (!aborted) {
        const local = performance.now() - t0;
        const localSec = local / 1000;
        ctx.fillStyle = '#07090f';
        ctx.fillRect(0, 0, W, H);
        if (video.readyState >= 2) {
          drawCover(ctx, video, video.videoWidth, video.videoHeight);
        }
        drawClipOverlay(ctx, item, opts);
        if (opts.fade) {
          const FADE = 170;
          if (local < FADE) {
            ctx.fillStyle = `rgba(6, 8, 16, ${(1 - local / FADE) * 0.85})`;
            ctx.fillRect(0, 0, W, H);
          } else if (dur * 1000 - local < FADE) {
            ctx.fillStyle = `rgba(6, 8, 16, ${(1 - (dur * 1000 - local) / FADE) * 0.85})`;
            ctx.fillRect(0, 0, W, H);
          }
        }
        report(local);
        const finishedByTime = video.currentTime >= end - 0.01 || video.ended;
        const finishedByClock = localSec >= dur + 0.05;
        if (finishedByTime || finishedByClock) break;
        await new Promise((r) => requestAnimationFrame(r));
      }

      try {
        video.pause();
        video.removeAttribute('src');
        video.load();
      } catch {
        /* ignore cleanup errors */
      }
      elapsedBefore += dur * 1000;
      report(0);
    }

    // brief tail so the last frame is fully flushed
    await new Promise((r) => setTimeout(r, 220));
  } finally {
    if (recorder.state !== 'inactive') recorder.stop();
    await stopped;
    stream.getTracks().forEach((t) => t.stop());
  }

  if (aborted) throw new Error('Recording cancelled.');
  const blob = new Blob(chunks, { type: mime || 'video/webm' });
  if (!blob.size) throw new Error('The browser produced an empty video. Try again.');
  hooks.onProgress?.(1);
  return { blob, mime: mime || 'video/webm' };
}

export function fileExtensionFor(mime) {
  if (String(mime).includes('mp4')) return 'mp4';
  return 'webm';
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

// Builds a single downloadable recap video from the user's clips by replaying them
// on a canvas and recording the canvas (plus audio when available) in real time.

const W = 720;
const H = 1280;

export function canRecordRecap() {
  return (
    typeof window !== 'undefined' &&
    typeof MediaRecorder !== 'undefined' &&
    typeof HTMLCanvasElement !== 'undefined' &&
    typeof HTMLCanvasElement.prototype.captureStream === 'function'
  );
}

function caption(dateStr) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  return d
    .toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
    .toUpperCase();
}

function pickMime() {
  const options = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
  return options.find((t) => MediaRecorder.isTypeSupported?.(t)) || '';
}

export async function recordRecap(clips, { onProgress } = {}) {
  if (!canRecordRecap()) {
    throw new Error('This browser can’t build a recap video. Save single clips from the calendar instead.');
  }
  const playable = clips.filter((c) => c && c.url);
  if (!playable.length) throw new Error('Nothing to record yet.');

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const stream = canvas.captureStream(30);

  let audioCtx = null;
  let audioDest = null;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) {
      audioCtx = new AC();
      audioDest = audioCtx.createMediaStreamDestination();
      audioDest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
    }
  } catch {
    audioCtx = null;
    audioDest = null;
  }

  const mime = pickMime();
  const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  const chunks = [];
  rec.ondataavailable = (e) => {
    if (e.data && e.data.size) chunks.push(e.data);
  };
  const stopped = new Promise((resolve) => {
    rec.onstop = resolve;
  });
  rec.start(1000);

  try {
    for (let i = 0; i < playable.length; i += 1) {
      const clip = playable[i];
      onProgress?.({ index: i, total: playable.length });
      // eslint-disable-next-line no-await-in-loop
      await recordOne(ctx, clip, audioCtx, audioDest);
    }
  } finally {
    try {
      rec.stop();
    } catch {
      /* already stopped */
    }
    await stopped;
    try {
      stream.getTracks().forEach((t) => t.stop());
    } catch {
      /* ignore */
    }
    if (audioCtx) audioCtx.close().catch(() => {});
  }

  const blob = new Blob(chunks, { type: rec.mimeType || 'video/webm' });
  if (!blob.size) throw new Error('The recap video came out empty. Please try again.');
  return blob;
}

function recordOne(ctx, clip, audioCtx, audioDest) {
  return new Promise((resolve) => {
    const v = document.createElement('video');
    v.playsInline = true;
    v.preload = 'auto';
    v.muted = false;
    v.src = clip.url;

    let wired = false;
    let raf = 0;
    let done = false;
    let timer = 0;

    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      cancelAnimationFrame(raf);
      try {
        v.pause();
      } catch {
        /* ignore */
      }
      v.removeAttribute('src');
      resolve();
    };

    const draw = () => {
      ctx.fillStyle = '#07090f';
      ctx.fillRect(0, 0, W, H);
      if (v.videoWidth && v.videoHeight) {
        const scale = Math.max(W / v.videoWidth, H / v.videoHeight);
        const dw = v.videoWidth * scale;
        const dh = v.videoHeight * scale;
        ctx.drawImage(v, (W - dw) / 2, (H - dh) / 2, dw, dh);
      }
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(0, H - 170, W, 170);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.font = '700 46px ui-sans-serif, system-ui, -apple-system, sans-serif';
      ctx.fillText(caption(clip.date), W / 2, H - 78);
      if (!done) raf = requestAnimationFrame(draw);
    };

    const start = () => {
      draw();
      const p = v.play();
      const fallback = () => {
        v.muted = true;
        v.play().catch(() => finish());
      };
      if (p?.catch) p.catch(fallback);
    };

    v.onloadeddata = () => {
      if (!wired && audioCtx && audioDest) {
        wired = true;
        try {
          const src = audioCtx.createMediaElementSource(v);
          src.connect(audioDest);
          audioCtx.resume?.().catch(() => {});
        } catch {
          /* audio is optional */
        }
      }
      start();
    };
    v.onended = finish;
    v.onerror = finish;
    // Safety net in case a clip never fires "ended".
    timer = setTimeout(finish, (Number(clip.duration) + 5) * 1000);
  });
}

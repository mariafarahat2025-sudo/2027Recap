import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';

const MIN_SEC = 1;
const MAX_SEC = 10;
const MAX_BYTES = 50 * 1024 * 1024;

function pickMime() {
  if (typeof MediaRecorder === 'undefined') return '';
  const options = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
  return options.find((t) => MediaRecorder.isTypeSupported(t)) || '';
}

function shortDate(dateStr) {
  return new Date(`${dateStr}T00:00:00Z`).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

export default function Capture({ onClose, onSaved, hasClip, date = null }) {
  const dayLabel = date ? shortDate(date) : null;
  const [step, setStep] = useState('choose'); // choose | camera | review | uploading
  const [error, setError] = useState('');
  const [cameraError, setCameraError] = useState('');
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [review, setReview] = useState(null);

  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const recorderRef = useRef(null);
  const chunksRef = useRef([]);
  const startRef = useRef(0);
  const tickRef = useRef(null);
  const galleryRef = useRef(null);
  const reviewUrlRef = useRef(null);

  function stopStream() {
    clearInterval(tickRef.current);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
  }

  useEffect(() => {
    return () => {
      stopStream();
      if (reviewUrlRef.current) URL.revokeObjectURL(reviewUrlRef.current);
    };
  }, []);

  useEffect(() => {
    if (step !== 'camera') return undefined;
    let cancelled = false;
    setCameraError('');
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('This browser can’t open the camera. Use the gallery option instead.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: true,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      } catch (err) {
        const reason =
          err?.name === 'NotAllowedError'
            ? 'Camera access was blocked'
            : err?.name === 'NotFoundError'
              ? 'No camera was found'
              : 'The camera could not start';
        setCameraError(`${reason}. Pick a video from your gallery instead.`);
      }
    })();
    return () => {
      cancelled = true;
      stopStream();
    };
  }, [step]);

  function startRecording() {
    const stream = streamRef.current;
    if (!stream || typeof MediaRecorder === 'undefined') return;
    setError('');
    const mime = pickMime();
    const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    recorderRef.current = rec;
    chunksRef.current = [];
    rec.ondataavailable = (e) => {
      if (e.data && e.data.size) chunksRef.current.push(e.data);
    };
    rec.onstop = () => {
      clearInterval(tickRef.current);
      const seconds = (Date.now() - startRef.current) / 1000;
      const duration = Math.min(MAX_SEC, Math.max(MIN_SEC, seconds));
      const blob = new Blob(chunksRef.current, { type: rec.mimeType || 'video/webm' });
      stopStream();
      setRecording(false);
      if (!blob.size) {
        setError('Nothing was recorded. Try again.');
        return;
      }
      const url = URL.createObjectURL(blob);
      reviewUrlRef.current = url;
      setReview({ blob, duration, source: 'camera', url });
      setStep('review');
    };
    rec.start();
    startRef.current = Date.now();
    setElapsed(0);
    setRecording(true);
    tickRef.current = setInterval(() => {
      const e = (Date.now() - startRef.current) / 1000;
      setElapsed(e);
      if (e >= MAX_SEC) {
        try {
          rec.stop();
        } catch {
          /* already stopped */
        }
      }
    }, 100);
  }

  function stopRecording() {
    if (elapsed < MIN_SEC) {
      setError('Hold on a moment — a clip needs to be at least 1 second long.');
      return;
    }
    setError('');
    try {
      recorderRef.current?.stop();
    } catch {
      /* noop */
    }
  }

  function onPickFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    if (file.type && !file.type.startsWith('video/')) {
      setError('That isn’t a video. Pick a clip from your camera roll.');
      return;
    }
    if (file.size > MAX_BYTES) {
      setError('That video is over 50 MB. Please pick a shorter clip (1–10 seconds).');
      return;
    }
    const url = URL.createObjectURL(file);
    const probe = document.createElement('video');
    probe.preload = 'metadata';
    probe.muted = true;

    const accept = (d) => {
      if (!Number.isFinite(d)) {
        setError('Could not read that video’s length. Try another clip.');
        return;
      }
      if (d < MIN_SEC - 0.25) {
        setError('That video is shorter than 1 second.');
        return;
      }
      if (d > MAX_SEC + 0.6) {
        setError(`That clip is ${Math.round(d)}s long. Recaps only take clips up to ${MAX_SEC} seconds.`);
        return;
      }
      if (reviewUrlRef.current) URL.revokeObjectURL(reviewUrlRef.current);
      reviewUrlRef.current = url;
      setReview({ blob: file, duration: Math.min(MAX_SEC, Math.max(MIN_SEC, d)), source: 'gallery', url });
      setStep('review');
    };

    probe.onloadedmetadata = () => {
      if (Number.isFinite(probe.duration)) accept(probe.duration);
      else {
        // Some camera-roll files report Infinity until seeked to the end.
        probe.ontimeupdate = () => {
          probe.ontimeupdate = null;
          probe.currentTime = 0;
          accept(probe.duration);
        };
        probe.currentTime = 1e6;
      }
    };
    probe.onerror = () => setError('That video couldn’t be read. Try a different clip.');
    probe.src = url;
  }

  async function save() {
    if (!review) return;
    setStep('uploading');
    setError('');
    try {
      const res = await api.uploadClip(review.blob, review.duration, review.source, date);
      onSaved(res);
    } catch (err) {
      setError(err.message);
      setStep('review');
    }
  }

  function retake() {
    if (reviewUrlRef.current) {
      URL.revokeObjectURL(reviewUrlRef.current);
      reviewUrlRef.current = null;
    }
    setReview(null);
    setError('');
    setStep(review?.source === 'gallery' ? 'choose' : 'camera');
  }

  return (
    <div className="sheet-backdrop" role="dialog" aria-modal="true" aria-label={dayLabel ? `Clip for ${dayLabel}` : 'Add today’s second'}>
      <div className="sheet">
        <div className="sheet-head">
          <strong>
            {step === 'review' ? 'Looking good?' : dayLabel ? `Clip for ${dayLabel}` : 'Today’s Second'}
          </strong>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        {step === 'choose' && (
          <div className="choose">
            <p className="muted">
              {dayLabel
                ? hasClip
                  ? `Replacing the clip you already have for ${dayLabel}.`
                  : `Nothing filmed for ${dayLabel} yet — film it now or grab one from your camera roll.`
                : hasClip
                  ? 'You already have a clip for today — adding another replaces it.'
                  : 'Film it right now, or grab one from your camera roll if you forgot earlier.'}
            </p>
            <button className="choice primary-choice" onClick={() => setStep('camera')} type="button">
              <span className="choice-emoji">🎥</span>
              <span>
                <strong>Camera</strong>
                <em>Record 1–10 seconds right now</em>
              </span>
              <span className="badge">Main</span>
            </button>
            <button className="choice" onClick={() => galleryRef.current?.click()} type="button">
              <span className="choice-emoji">🖼️</span>
              <span>
                <strong>Gallery</strong>
                <em>Pick a 1–10 second clip from your camera roll</em>
              </span>
            </button>
            <input ref={galleryRef} type="file" accept="video/*" className="hidden" onChange={onPickFile} />
            {error && <p className="error">{error}</p>}
          </div>
        )}

        {step === 'camera' && (
          <div className="camera">
            <div className="viewfinder">
              <video ref={videoRef} muted playsInline autoPlay className="mirror" />
              {recording && (
                <>
                  <div className="rec-dot">● REC</div>
                  <div className="timer">{elapsed.toFixed(1)}s / {MAX_SEC}s</div>
                  <div className="meter">
                    <span style={{ width: `${Math.min(100, (elapsed / MAX_SEC) * 100)}%` }} />
                  </div>
                </>
              )}
              {!recording && !cameraError && <div className="hint">Center yourself, then hit record</div>}
            </div>

            {cameraError ? (
              <div className="camera-fallback">
                <p className="error">{cameraError}</p>
                <button className="btn primary full" type="button" onClick={() => galleryRef.current?.click()}>
                  Choose from gallery
                </button>
                <input ref={galleryRef} type="file" accept="video/*" className="hidden" onChange={onPickFile} />
              </div>
            ) : recording ? (
              <button className="btn rec-stop full" type="button" onClick={stopRecording}>
                Stop ({Math.max(0, MIN_SEC - elapsed).toFixed(1)}s min)
              </button>
            ) : (
              <button className="btn primary full" type="button" onClick={startRecording} disabled={!streamRef.current}>
                ● Record
              </button>
            )}
            {error && <p className="error">{error}</p>}
            <button className="link-btn" type="button" onClick={() => { stopStream(); setStep('choose'); }}>
              Back to options
            </button>
          </div>
        )}

        {(step === 'review' || step === 'uploading') && review && (
          <div className="review">
            <video src={review.url} controls playsInline className="preview" />
            <p className="tiny muted center">
              {review.duration.toFixed(1)}s · {review.source === 'gallery' ? 'from your camera roll' : 'recorded now'}
            </p>
            {error && <p className="error">{error}</p>}
            <button className="btn primary full" type="button" onClick={save} disabled={step === 'uploading'}>
              {step === 'uploading' ? 'Saving…' : dayLabel ? `Save clip for ${dayLabel}` : 'Add to my recap'}
            </button>
            <button className="link-btn" type="button" onClick={retake} disabled={step === 'uploading'}>
              {review.source === 'gallery' ? 'Pick a different clip' : 'Record again'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

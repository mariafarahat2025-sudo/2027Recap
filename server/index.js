import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import webpush from 'web-push';
import { fileURLToPath } from 'node:url';
import { DATA_DIR, MEDIA_DIR, data, save, userMediaDir, removeClipFile, defaultSettings, publicUser } from './store.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const PORT = Number(process.env.PORT) || 3000;

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

const MAX_CLIP_SEC = 10;
const MIN_CLIP_SEC = 1;
const MAX_BYTES = 60 * 1024 * 1024;
const COOKIE = 'yr_session';
const SESSION_DAYS = 60;
const JOURNEY_YEAR = 2027;
const MAX_RECAPS = 20;
const MAX_CAPTION = 80;
const MAX_ITEMS = 400;

/* ---------------------------------- helpers --------------------------------- */

const uid = (n = 12) => crypto.randomBytes(n).toString('hex');

function localDate(offsetMin = 0, ts = Date.now()) {
  return new Date(ts - offsetMin * 60000).toISOString().slice(0, 10);
}

function localTime(offsetMin = 0, ts = Date.now()) {
  return new Date(ts - offsetMin * 60000).toISOString().slice(11, 16);
}

function unlockAt(year, offsetMin = 0) {
  return Date.UTC(year + 1, 0, 1) + offsetMin * 60000;
}

// The journey year is fixed to JOURNEY_YEAR: until that calendar year arrives,
// the journey follows the same month/day mapped onto JOURNEY_YEAR.
function journeyYear(offsetMin = 0, ts = Date.now()) {
  return Math.max(Number(localDate(offsetMin, ts).slice(0, 4)), JOURNEY_YEAR);
}

function journeyDate(offsetMin = 0, ts = Date.now()) {
  const date = localDate(offsetMin, ts);
  const year = journeyYear(offsetMin, ts);
  return Number(date.slice(0, 4)) === year ? date : `${year}${date.slice(4)}`;
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPassword(password, user) {
  const { hash } = hashPassword(password, user.salt);
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(user.passwordHash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// The device key is a password-derived verifier kept on the user's own device.
// It lets an account be rebuilt after the server loses its data.
function deviceKeyOk(key, user) {
  if (typeof key !== 'string' || key.length < 24 || key.length > 200 || !user?.dkey) return false;
  return verifyPassword(key, { salt: user.dkey.salt, passwordHash: user.dkey.hash });
}

function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function setSessionCookie(res, token, req) {
  const secure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = [
    `${COOKIE}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${SESSION_DAYS * 86400}`,
  ];
  if (secure) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

function currentUser(req) {
  const token = parseCookies(req)[COOKIE];
  if (!token) return null;
  const session = data().sessions[token];
  if (!session) return null;
  if (session.expiresAt < Date.now()) {
    delete data().sessions[token];
    save();
    return null;
  }
  return data().users.find((u) => u.id === session.userId) || null;
}

function requireAuth(req, res, next) {
  const user = currentUser(req);
  if (!user) return res.status(401).json({ error: 'Not signed in' });
  req.user = user;
  next();
}

function emailValid(email) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
}

function offsetFrom(req, fallback = 0) {
  const raw = req.headers['x-tz-offset'] ?? req.body?.timezoneOffset;
  const n = Number(raw);
  return Number.isFinite(n) && Math.abs(n) <= 900 ? n : fallback;
}

function clipLocked(user, clip, now = Date.now()) {
  const offset = user.settings.timezoneOffset || 0;
  const year = Number(clip.date.slice(0, 4));
  return user.settings.revealMode === 'surprise' && now < unlockAt(year, offset);
}

function clipView(user, clip) {
  const locked = clipLocked(user, clip);
  return {
    id: clip.id,
    date: clip.date,
    duration: clip.duration,
    source: clip.source,
    createdAt: clip.createdAt,
    locked,
    url: locked ? null : `/api/clips/${clip.id}/video`,
    filename: `recap-${clip.date}.${String(clip.file || '').split('.').pop() || 'webm'}`,
  };
}

function validTime(str) {
  return typeof str === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(str);
}

function detectVideo(buf, contentType) {
  if (!buf || buf.length < 12) return null;
  const isWebm = buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
  const isMp4 = buf.slice(4, 8).toString('latin1') === 'ftyp';
  let ext = null;
  if (isWebm) ext = 'webm';
  else if (isMp4) ext = (contentType || '').includes('quicktime') ? 'mov' : 'mp4';
  return ext;
}

/* ----------------------------------- auth ----------------------------------- */

app.get('/api/health', (req, res) => res.json({ ok: true, service: '2027recap' }));

function newUser({ email, password, name, deviceKey }) {
  const normalized = email.trim().toLowerCase();
  const { salt, hash } = hashPassword(password);
  const user = {
    id: uid(8),
    email: normalized,
    name: (typeof name === 'string' && name.trim().slice(0, 40)) || normalized.split('@')[0],
    salt,
    passwordHash: hash,
    dkey: typeof deviceKey === 'string' && deviceKey.length >= 24 ? hashPassword(deviceKey) : null,
    createdAt: Date.now(),
    lastNotifiedDate: null,
    settings: defaultSettings(),
  };
  data().users.push(user);
  return user;
}

function startSession(user, req, res) {
  const token = uid(32);
  data().sessions[token] = { userId: user.id, expiresAt: Date.now() + SESSION_DAYS * 86400000 };
  save();
  setSessionCookie(res, token, req);
}

app.post('/api/auth/signup', (req, res) => {
  const { email, password, name, deviceKey } = req.body || {};
  if (!emailValid(email)) return res.status(400).json({ error: 'Please enter a valid email address.' });
  if (typeof password !== 'string' || password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  }
  const normalized = email.trim().toLowerCase();
  if (data().users.some((u) => u.email === normalized)) {
    return res.status(409).json({ error: 'An account with that email already exists.', code: 'exists' });
  }
  const user = newUser({ email, password, name, deviceKey });
  startSession(user, req, res);
  res.status(201).json({ user: publicUser(user) });
});

app.post('/api/auth/login', (req, res) => {
  const { email, password, deviceKey } = req.body || {};
  const normalized = String(email || '').trim().toLowerCase();
  const user = data().users.find((u) => u.email === normalized);
  const passOk = Boolean(user) && typeof password === 'string' && verifyPassword(password, user);
  const keyOk = Boolean(user) && deviceKeyOk(deviceKey, user);
  if (!passOk && !keyOk) {
    return res.status(401).json({
      error: user ? 'Wrong password for this email.' : 'No account with that email was found.',
      code: user ? 'bad_password' : 'no_account',
    });
  }
  if (user && !user.dkey && typeof deviceKey === 'string' && deviceKey.length >= 24) {
    user.dkey = hashPassword(deviceKey);
  }
  startSession(user, req, res);
  res.json({ user: publicUser(user) });
});

// Recovery: server data resets on every redeploy, so a returning user's account can
// be rebuilt with the same email + password when the request comes from the device
// that still holds the original vault key.
app.post('/api/auth/recover', (req, res) => {
  const { email, password, name, deviceKey } = req.body || {};
  if (!emailValid(email)) return res.status(400).json({ error: 'Please enter a valid email address.' });
  if (typeof password !== 'string' || password.length < 6) {
    return res.status(400).json({ error: 'Enter the password you signed up with (6+ characters).' });
  }
  const normalized = email.trim().toLowerCase();
  const existing = data().users.find((u) => u.email === normalized);
  if (existing) {
    const keyOk = deviceKeyOk(deviceKey, existing);
    if (!keyOk && !verifyPassword(password, existing)) {
      return res.status(401).json({ error: 'Wrong email or password.', code: 'bad_password' });
    }
    if (!existing.dkey && typeof deviceKey === 'string' && deviceKey.length >= 24) {
      existing.dkey = hashPassword(deviceKey);
    }
    startSession(existing, req, res);
    return res.json({ user: publicUser(existing), restored: false });
  }
  if (typeof deviceKey !== 'string' || deviceKey.length < 24) {
    return res.status(409).json({ error: 'No account found for that email. Create one instead.', code: 'no_account' });
  }
  const user = newUser({ email, password, name, deviceKey });
  startSession(user, req, res);
  res.status(201).json({ user: publicUser(user), restored: true });
});

app.post('/api/auth/logout', (req, res) => {
  const token = parseCookies(req)[COOKIE];
  if (token && data().sessions[token]) {
    delete data().sessions[token];
    save();
  }
  clearSessionCookie(res);
  res.json({ ok: true });
});

/* ------------------------------------ me ------------------------------------ */

function meView(user) {
  const s = user.settings;
  const offset = s.timezoneOffset || 0;
  const today = journeyDate(offset);
  const year = journeyYear(offset);
  const clips = data().clips.filter((c) => c.userId === user.id);
  const yearClips = clips.filter((c) => c.date.startsWith(`${year}-`));
  const todayClip = clips.find((c) => c.date === today) || null;
  const unlock = unlockAt(year, offset);
  return {
    user: publicUser(user),
    today,
    year,
    todayClip: todayClip ? clipView(user, todayClip) : null,
    clipCount: clips.length,
    yearClipCount: yearClips.length,
    streak: streakOf(yearClips, today),
    locked: s.revealMode === 'surprise' && Date.now() < unlock,
    unlockAt: unlock,
    vapidPublicKey: vapid.publicKey,
    pushSubscribed: hasSub(user.id),
  };
}

function streakOf(clips, today) {
  const dates = new Set(clips.map((c) => c.date));
  let streak = 0;
  let cursor = new Date(`${today}T00:00:00Z`);
  if (!dates.has(today)) cursor.setUTCDate(cursor.getUTCDate() - 1);
  while (dates.has(cursor.toISOString().slice(0, 10))) {
    streak += 1;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return streak;
}

app.get('/api/me', requireAuth, (req, res) => res.json(meView(req.user)));

/* -------------------------------- start my year ------------------------------ */

app.post('/api/year/start', requireAuth, (req, res) => {
  const { revealMode, reminderTime } = req.body || {};
  if (revealMode !== 'surprise' && revealMode !== 'open') {
    return res.status(400).json({ error: 'Choose "Surprise me" or "No, show me".' });
  }
  const s = req.user.settings;
  s.started = true;
  s.revealMode = revealMode;
  s.timezoneOffset = offsetFrom(req, s.timezoneOffset || 0);
  s.year = journeyYear(s.timezoneOffset);
  if (validTime(reminderTime)) s.reminderTime = reminderTime;
  save();
  res.json(meView(req.user));
});

app.patch('/api/settings', requireAuth, (req, res) => {
  const s = req.user.settings;
  const { revealMode, reminderTime, timezoneOffset, remindersEnabled, theme } = req.body || {};
  if (revealMode !== undefined) {
    if (revealMode !== 'surprise' && revealMode !== 'open') {
      return res.status(400).json({ error: 'Invalid reveal mode.' });
    }
    s.revealMode = revealMode;
  }
  if (reminderTime !== undefined) {
    if (!validTime(reminderTime)) return res.status(400).json({ error: 'Reminder time must be HH:MM.' });
    s.reminderTime = reminderTime;
  }
  if (timezoneOffset !== undefined) {
    const n = Number(timezoneOffset);
    if (Number.isFinite(n) && Math.abs(n) <= 900) s.timezoneOffset = n;
  }
  if (remindersEnabled !== undefined) s.remindersEnabled = Boolean(remindersEnabled);
  if (theme !== undefined) {
    if (!['auto', 'light', 'dark'].includes(theme)) return res.status(400).json({ error: 'Theme must be auto, light or dark.' });
    s.theme = theme;
  }
  save();
  res.json(meView(req.user));
});

/* ----------------------------------- clips ---------------------------------- */

app.post(
  '/api/clips',
  requireAuth,
  express.raw({ type: () => true, limit: MAX_BYTES }),
  (req, res) => {
    const user = req.user;
    const offset = offsetFrom(req, user.settings.timezoneOffset || 0);
    user.settings.timezoneOffset = offset;
    const today = journeyDate(offset);
    const thisYear = journeyYear(offset);
    let date = today;

    // Optional x-date header: add or replace a clip for an earlier day of the journey year.
    const requested = req.headers['x-date'];
    if (requested !== undefined && requested !== '') {
      if (typeof requested !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(requested)) {
        return res.status(400).json({ error: 'That clip date is not valid.' });
      }
      const parsed = new Date(`${requested}T00:00:00Z`);
      if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== requested) {
        return res.status(400).json({ error: 'That clip date is not valid.' });
      }
      if (Number(requested.slice(0, 4)) !== thisYear) {
        return res.status(400).json({ error: `Clips can only be added to your ${thisYear} year.` });
      }
      if (requested > today) {
        return res.status(400).json({ error: 'That day has not happened yet.' });
      }
      date = requested;
    }

    const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!body.length) return res.status(400).json({ error: 'No video was received.' });

    const duration = Number(req.headers['x-duration']);
    if (!Number.isFinite(duration) || duration < MIN_CLIP_SEC - 0.2) {
      return res.status(400).json({ error: 'Your video needs to be at least 1 second long.' });
    }
    if (duration > MAX_CLIP_SEC + 0.5) {
      return res.status(400).json({ error: `Videos must be ${MAX_CLIP_SEC} seconds or shorter.` });
    }

    const source = req.headers['x-source'] === 'gallery' ? 'gallery' : 'camera';
    const ext = detectVideo(body, req.headers['content-type']);
    if (!ext) return res.status(400).json({ error: 'That file does not look like a video.' });

    const existing = data().clips.find((c) => c.userId === user.id && c.date === date);
    if (existing) removeClipFile(existing), data().clips.splice(data().clips.indexOf(existing), 1);

    const id = uid(8);
    const file = `${id}.${ext}`;
    fs.writeFileSync(path.join(userMediaDir(user.id), file), body);

    const clip = {
      id,
      userId: user.id,
      date,
      year: Number(date.slice(0, 4)),
      duration: Math.round(Math.min(MAX_CLIP_SEC, Math.max(MIN_CLIP_SEC, duration)) * 10) / 10,
      source,
      file,
      bytes: body.length,
      createdAt: Date.now(),
    };
    data().clips.push(clip);
    save();
    res.status(201).json({ clip: clipView(user, clip), me: meView(user) });
  },
);

app.get('/api/clips/:id/video', requireAuth, (req, res) => {
  const clip = data().clips.find((c) => c.id === req.params.id && c.userId === req.user.id);
  if (!clip) return res.status(404).json({ error: 'Clip not found.' });
  if (clipLocked(req.user, clip)) {
    return res.status(403).json({ error: 'Locked until your year is over. Surprise mode is on.' });
  }
  const filePath = path.join(MEDIA_DIR, clip.userId, clip.file);
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'Video file is missing.' });
  res.sendFile(filePath, { headers: { 'Cache-Control': 'private, max-age=3600' } });
});

app.delete('/api/clips/:id', requireAuth, (req, res) => {
  const user = req.user;
  const clip = data().clips.find((c) => c.id === req.params.id && c.userId === user.id);
  if (!clip) return res.status(404).json({ error: 'Clip not found.' });
  removeClipFile(clip);
  data().clips = data().clips.filter((c) => c.id !== clip.id);
  for (const recap of data().recaps || []) {
    if (recap.userId !== user.id) continue;
    recap.clipIds = (recap.clipIds || []).filter((id) => id !== clip.id);
    if (Array.isArray(recap.items)) recap.items = recap.items.filter((it) => it.clipId !== clip.id);
  }
  if (user.fullEdit && Array.isArray(user.fullEdit.items)) {
    user.fullEdit.items = user.fullEdit.items.filter((it) => it.clipId !== clip.id);
  }
  save();
  res.json({ ok: true, me: meView(user) });
});

function recapHandler(req, res) {
  const user = req.user;
  const offset = user.settings.timezoneOffset || 0;
  const year = Number(req.params.year) || journeyYear(offset);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    return res.status(400).json({ error: 'Invalid year.' });
  }
  const clips = data()
    .clips.filter((c) => c.userId === user.id && c.date.startsWith(`${year}-`))
    .sort((a, b) => a.date.localeCompare(b.date));
  const unlock = unlockAt(year, offset);
  const locked = user.settings.revealMode === 'surprise' && Date.now() < unlock;
  res.json({
    year,
    revealMode: user.settings.revealMode,
    locked,
    unlockAt: unlock,
    totalSeconds: clips.reduce((sum, c) => sum + c.duration, 0),
    clips: clips.map((c) => clipView(user, c)),
  });
}

app.get('/api/recap', requireAuth, recapHandler);
app.get('/api/recap/:year', requireAuth, recapHandler);

/* ------------------------------ custom recaps ------------------------------- */

function customRecapView(user, recap) {
  const clips = (recap.clipIds || [])
    .map((id) => data().clips.find((c) => c.id === id && c.userId === user.id))
    .filter(Boolean)
    .sort((a, b) => a.date.localeCompare(b.date));
  const unlock = unlockAt(recap.year, user.settings.timezoneOffset || 0);
  const locked = user.settings.revealMode === 'surprise' && Date.now() < unlock;
  return {
    id: recap.id,
    year: recap.year,
    title: recap.title,
    createdAt: recap.createdAt,
    locked,
    unlockAt: unlock,
    clipCount: clips.length,
    totalSeconds: clips.reduce((sum, c) => sum + c.duration, 0),
    clips: clips.map((c) => clipView(user, c)),
  };
}

app.get('/api/recaps', requireAuth, (req, res) => {
  const list = (data().recaps || [])
    .filter((r) => r.userId === req.user.id)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((r) => customRecapView(req.user, r));
  res.json({ recaps: list });
});

app.post('/api/recaps', requireAuth, (req, res) => {
  const user = req.user;
  const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 60) : '';
  if (!title) return res.status(400).json({ error: 'Give your recap a title.' });
  const offset = user.settings.timezoneOffset || 0;
  const year = Number(req.body?.year) || journeyYear(offset);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    return res.status(400).json({ error: 'Invalid year.' });
  }
  const mine = (data().recaps || []).filter((r) => r.userId === user.id);
  if (mine.length >= MAX_RECAPS) {
    return res.status(409).json({ error: `You can keep up to ${MAX_RECAPS} recaps. Delete one to make room.` });
  }
  const yearClips = data()
    .clips.filter((c) => c.userId === user.id && c.date.startsWith(`${year}-`))
    .sort((a, b) => a.date.localeCompare(b.date));
  let ids;
  if (Array.isArray(req.body?.clipIds)) {
    const allowed = new Set(yearClips.map((c) => c.id));
    ids = [...new Set(req.body.clipIds.filter((id) => allowed.has(id)))];
    if (!ids.length) return res.status(400).json({ error: 'Pick at least one clip from this year.' });
  } else {
    ids = yearClips.map((c) => c.id);
  }
  if (!ids.length) {
    return res.status(400).json({ error: 'Film at least one second before making a recap.' });
  }
  const recap = { id: uid(6), userId: user.id, year, title, clipIds: ids, createdAt: Date.now() };
  if (!Array.isArray(data().recaps)) data().recaps = [];
  data().recaps.push(recap);
  save();
  res.status(201).json({ recap: customRecapView(user, recap) });
});

app.delete('/api/recaps/:id', requireAuth, (req, res) => {
  const recap = (data().recaps || []).find((r) => r.id === req.params.id && r.userId === req.user.id);
  if (!recap) return res.status(404).json({ error: 'Recap not found.' });
  data().recaps = data().recaps.filter((r) => r.id !== recap.id);
  save();
  res.json({ ok: true });
});

/* ------------------------------- notifications ------------------------------- */

const VAPID_FILE = path.join(DATA_DIR, 'vapid.json');
let vapid;
if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
  vapid = { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY };
} else {
  try {
    vapid = JSON.parse(fs.readFileSync(VAPID_FILE, 'utf8'));
  } catch {
    vapid = webpush.generateVAPIDKeys();
    fs.writeFileSync(VAPID_FILE, JSON.stringify(vapid));
  }
}
webpush.setVapidDetails('mailto:hello@2027recap.app', vapid.publicKey, vapid.privateKey);

function hasSub(userId) {
  return data().subs.some((s) => s.userId === userId);
}

app.get('/api/notifications/key', requireAuth, (req, res) => res.json({ publicKey: vapid.publicKey }));

app.post('/api/notifications/subscribe', requireAuth, (req, res) => {
  const sub = req.body?.subscription;
  if (!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth) {
    return res.status(400).json({ error: 'Invalid push subscription.' });
  }
  const s = req.user.settings;
  s.timezoneOffset = offsetFrom(req, s.timezoneOffset || 0);
  if (validTime(req.body?.reminderTime)) s.reminderTime = req.body.reminderTime;
  s.remindersEnabled = true;
  const list = data().subs.filter((x) => x.userId !== req.user.id);
  list.push({ userId: req.user.id, subscription: sub, createdAt: Date.now() });
  data().subs = list;
  save();
  res.json({ ok: true, me: meView(req.user) });
});

app.post('/api/notifications/unsubscribe', requireAuth, (req, res) => {
  data().subs = data().subs.filter((x) => x.userId !== req.user.id);
  req.user.settings.remindersEnabled = false;
  save();
  res.json({ ok: true, me: meView(req.user) });
});

async function sendReminder(user, body) {
  const entry = data().subs.find((x) => x.userId === user.id);
  if (!entry) return false;
  const payload = JSON.stringify({
    title: 'Your second is waiting',
    body,
    url: '/',
    tag: 'daily-reminder',
  });
  try {
    await webpush.sendNotification(entry.subscription, payload);
    return true;
  } catch (err) {
    if (err?.statusCode === 404 || err?.statusCode === 410) {
      data().subs = data().subs.filter((x) => x.userId !== user.id);
      save();
    }
    console.warn('[push] failed:', err?.statusCode || err?.message);
    return false;
  }
}

app.post('/api/notifications/test', requireAuth, async (req, res) => {
  if (!hasSub(req.user.id)) return res.status(400).json({ error: 'Enable reminders first.' });
  const ok = await sendReminder(req.user, "This is how your daily reminder will look. Time to take today's second?");
  if (!ok) return res.status(502).json({ error: 'The push service rejected the test notification.' });
  res.json({ ok: true });
});

/* ---------------------------- reminder scheduler ---------------------------- */

export async function runReminders(now = Date.now()) {
  for (const user of data().users) {
    const s = user.settings;
    if (!s.started || !s.remindersEnabled || !hasSub(user.id)) continue;
    const offset = s.timezoneOffset || 0;
    const date = journeyDate(offset, now);
    if (user.lastNotifiedDate === date) continue;
    if (data().clips.some((c) => c.userId === user.id && c.date === date)) continue;
    if (localTime(offset, now) < s.reminderTime) continue;
    const sent = await sendReminder(user, `Take your ${MIN_CLIP_SEC}–${MAX_CLIP_SEC} second video for ${date} before the day is gone.`);
    if (sent) {
      user.lastNotifiedDate = date;
      save();
    }
  }
}

setInterval(() => {
  runReminders().catch((err) => console.warn('[reminders]', err?.message));
}, 60000).unref?.();

/* ----------------------------- static client app ---------------------------- */

if (fs.existsSync(DIST)) {
  app.use(express.static(DIST, { index: false, maxAge: '1h' }));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(DIST, 'index.html'));
  });
} else {
  app.get('/', (req, res) => res.status(200).send('2027Recap API is running. Client build missing.'));
}

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

app.use((err, req, res, next) => {
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'That video is too large. Keep clips short (1–10 seconds).' });
  }
  console.error('[error]', err?.message);
  res.status(err?.status || 500).json({ error: 'Something went wrong on our side.' });
});

if (process.env.NODE_ENV !== 'test') {
  app.listen(PORT, '0.0.0.0', () => console.log(`2027Recap listening on http://0.0.0.0:${PORT}`));
}

export default app;

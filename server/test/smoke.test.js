/* Smoke test for the 2027Recap API: auth, start-my-year, clips, recap lock. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'recap-'));
process.env.DATA_DIR = tmp;
process.env.NODE_ENV = 'test';

const { default: app } = await import('../index.js');

const server = app.listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;

let cookie = '';
const OFFSET = String(new Date().getTimezoneOffset());

async function call(pathname, { method = 'GET', body, headers = {}, raw } = {}) {
  const res = await fetch(base + pathname, {
    method,
    headers: {
      'x-tz-offset': OFFSET,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...headers,
    },
    body: raw ?? (body ? JSON.stringify(body) : undefined),
  });
  const set = res.headers.getSetCookie?.() ?? [];
  if (set.length) cookie = set.map((c) => c.split(';')[0]).join('; ');
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* non-json */
  }
  return { status: res.status, json, text };
}

const today = new Date(Date.now() - Number(OFFSET) * 60000).toISOString().slice(0, 10);
const year = Number(today.slice(0, 4));

// WebM-ish payload: EBML magic header + filler so the server sees a real container.
const video = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(2048, 7)]);

try {
  // 1. Signup + session
  let r = await call('/api/auth/signup', { method: 'POST', body: { email: 'maya@example.com', password: 'secret123', name: 'Maya' } });
  assert.equal(r.status, 201, 'signup should succeed');
  assert.equal(r.json.user.email, 'maya@example.com');
  assert.ok(cookie.includes('yr_session'), 'session cookie set');

  r = await call('/api/auth/signup', { method: 'POST', body: { email: 'maya@example.com', password: 'secret123' } });
  assert.equal(r.status, 409, 'duplicate email rejected');

  r = await call('/api/me');
  assert.equal(r.status, 200);
  assert.equal(r.json.user.settings.started, false, 'year not started yet');
  assert.equal(r.json.year, year);
  assert.equal(r.json.today, today);

  // 2. Start My Year — Surprise me
  r = await call('/api/year/start', { method: 'POST', body: { revealMode: 'surprise', reminderTime: '20:00' } });
  assert.equal(r.status, 200);
  assert.equal(r.json.user.settings.started, true);
  assert.equal(r.json.user.settings.revealMode, 'surprise');
  assert.equal(r.json.locked, true, 'surprise mode locks the year');

  // 3. Clip duration validation
  r = await call('/api/clips', {
    method: 'POST',
    raw: video,
    headers: { 'Content-Type': 'video/webm', 'x-duration': '14', 'x-source': 'gallery' },
  });
  assert.equal(r.status, 400, 'over-10s clip rejected');

  r = await call('/api/clips', {
    method: 'POST',
    raw: video,
    headers: { 'Content-Type': 'video/webm', 'x-duration': '0.2', 'x-source': 'camera' },
  });
  assert.equal(r.status, 400, 'sub-1s clip rejected');

  r = await call('/api/clips', {
    method: 'POST',
    raw: Buffer.from('not a video at all, really'),
    headers: { 'Content-Type': 'video/webm', 'x-duration': '3', 'x-source': 'camera' },
  });
  assert.equal(r.status, 400, 'non-video bytes rejected');

  // 4. Upload a 1.4s camera clip
  r = await call('/api/clips', {
    method: 'POST',
    raw: video,
    headers: { 'Content-Type': 'video/webm', 'x-duration': '1.4', 'x-source': 'camera' },
  });
  assert.equal(r.status, 201, 'valid clip accepted');
  const clip = r.json.clip;
  assert.equal(clip.date, today);
  assert.equal(clip.duration, 1.4);
  assert.equal(clip.source, 'camera');
  assert.equal(clip.locked, true, 'clip hidden in surprise mode');
  assert.equal(clip.url, null);
  assert.equal(r.json.me.todayClip.id, clip.id);
  assert.equal(r.json.me.yearClipCount, 1);
  assert.equal(r.json.me.streak, 1);

  // 5. Locked clip video is refused
  r = await call(`/api/clips/${clip.id}/video`);
  assert.equal(r.status, 403, 'locked video refused');

  r = await call(`/api/recap/${year}`);
  assert.equal(r.status, 200);
  assert.equal(r.json.locked, true);
  assert.equal(r.json.clips.length, 1);

  // 6. Gallery clip replaces today's clip and is stored
  r = await call('/api/clips', {
    method: 'POST',
    raw: video,
    headers: { 'Content-Type': 'video/webm', 'x-duration': '6', 'x-source': 'gallery' },
  });
  assert.equal(r.status, 201);
  assert.equal(r.json.clip.source, 'gallery');
  assert.equal(r.json.me.yearClipCount, 1, 'one clip per day');
  const replaced = r.json.clip;

  // 7. Switch to "Show me": clips become playable
  r = await call('/api/settings', { method: 'PATCH', body: { revealMode: 'open' } });
  assert.equal(r.status, 200);
  assert.equal(r.json.locked, false);

  r = await call(`/api/recap/${year}`);
  assert.equal(r.json.locked, false);
  assert.equal(r.json.clips[0].locked, false);

  r = await call(`/api/clips/${replaced.id}/video`);
  assert.equal(r.status, 200, 'unlocked video downloadable');
  assert.equal(Number(r.headers?.get?.('content-length') ?? video.length), video.length);

  // 8. Reminder settings + subscribe validation
  r = await call('/api/settings', { method: 'PATCH', body: { reminderTime: '07:30' } });
  assert.equal(r.json.user.settings.reminderTime, '07:30');

  r = await call('/api/settings', { method: 'PATCH', body: { reminderTime: '99:99' } });
  assert.equal(r.status, 400);

  r = await call('/api/notifications/subscribe', { method: 'POST', body: { subscription: { endpoint: 'x' } } });
  assert.equal(r.status, 400, 'malformed subscription rejected');

  r = await call('/api/notifications/key');
  assert.equal(r.status, 200);
  assert.ok(r.json.publicKey.length > 20, 'vapid public key exposed');

  // 9. Logout / login / auth guard
  r = await call('/api/auth/logout', { method: 'POST' });
  assert.equal(r.status, 200);
  r = await call('/api/me');
  assert.equal(r.status, 401, 'logged out session rejected');

  r = await call('/api/auth/login', { method: 'POST', body: { email: 'maya@example.com', password: 'wrongpass' } });
  assert.equal(r.status, 401);

  r = await call('/api/auth/login', { method: 'POST', body: { email: 'maya@example.com', password: 'secret123' } });
  assert.equal(r.status, 200);
  r = await call('/api/me');
  assert.equal(r.status, 200);
  assert.equal(r.json.yearClipCount, 1, 'data survives re-login');

  console.log('smoke.test.js: all API checks passed');
} finally {
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}

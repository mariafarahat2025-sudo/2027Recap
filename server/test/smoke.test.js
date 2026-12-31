/* Smoke test for the 2027Recap API: auth, rectangular 2027 journey, clips (per-date replace + delete),
   recap lock, custom recaps, and cross-account isolation. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'recap-'));
process.env.DATA_DIR = tmp;
process.env.NODE_ENV = 'test';

const { default: app } = await import('../index.js');

const server = app.listen(0, '0.0.0.0');
await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;

let cookie = '';
const OFFSET = String(new Date().getTimezoneOffset());

async function call(pathname, { method = 'GET', body, headers = {}, raw, jar } = {}) {
  const activeCookie = jar === null ? '' : jar ?? cookie;
  const res = await fetch(base + pathname, {
    method,
    headers: {
      'x-tz-offset': OFFSET,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(activeCookie ? { Cookie: activeCookie } : {}),
      ...headers,
    },
    body: raw ?? (body ? JSON.stringify(body) : undefined),
  });
  const set = res.headers.getSetCookie?.() ?? [];
  const nextCookie = set.length ? set.map((c) => c.split(';')[0]).join('; ') : activeCookie;
  if (jar === undefined && set.length) cookie = nextCookie;
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* non-json */
  }
  return { status: res.status, json, text, cookie: nextCookie };
}

// The journey year is always 2027; before 2027 the same month/day maps onto 2027.
const realToday = new Date(Date.now() - Number(OFFSET) * 60000).toISOString().slice(0, 10);
const year = Math.max(Number(realToday.slice(0, 4)), 2027);
const today = realToday.startsWith(`${year}-`) ? realToday : `${year}${realToday.slice(4)}`;
const prevDay = new Date(`${today}T00:00:00Z`);
prevDay.setUTCDate(prevDay.getUTCDate() - 1);
const pastRaw = prevDay.toISOString().slice(0, 10);
const past = pastRaw.startsWith(`${year}-`) ? pastRaw : null;
const nextDay = new Date(`${today}T00:00:00Z`);
nextDay.setUTCDate(nextDay.getUTCDate() + 1);
const tomorrow = nextDay.toISOString().slice(0, 10);

// WebM-ish payload: EBML magic header + filler so the server sees a real container.
const video = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(2048, 7)]);
const upload = (extra = {}, raw = video) =>
  call('/api/clips', {
    method: 'POST',
    raw,
    headers: { 'Content-Type': 'video/webm', 'x-duration': '2', 'x-source': 'camera', ...extra },
  });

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
  assert.equal(r.json.year, year, 'journey year is 2027 or later mapping');
  assert.equal(r.json.today, today, 'journey date mapped');

  // 2. Start My Year — Surprise me
  r = await call('/api/year/start', { method: 'POST', body: { revealMode: 'surprise', reminderTime: '20:00' } });
  assert.equal(r.status, 200);
  assert.equal(r.json.user.settings.started, true);
  assert.equal(r.json.year, 2027, 'started year fixed to 2027');
  assert.equal(r.json.locked, true, 'surprise mode locks the year');

  // 3. Clip validation
  r = await upload({ 'x-duration': '14', 'x-source': 'gallery' });
  assert.equal(r.status, 400, 'over-10s clip rejected');
  r = await upload({ 'x-duration': '0.2' });
  assert.equal(r.status, 400, 'sub-1s clip rejected');
  r = await upload({}, Buffer.from('not a video at all, really'));
  assert.equal(r.status, 400, 'non-video bytes rejected');

  // 4. Upload a 1.4s camera clip for today
  r = await upload({ 'x-duration': '1.4' });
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

  // 5. Locked clip video is refused; recap shows it sealed
  r = await call(`/api/clips/${clip.id}/video`);
  assert.equal(r.status, 403, 'locked video refused');
  r = await call(`/api/recap/${year}`);
  assert.equal(r.json.locked, true);
  assert.equal(r.json.clips.length, 1);

  // 6. Gallery clip replaces today's clip
  r = await upload({ 'x-duration': '6', 'x-source': 'gallery' });
  assert.equal(r.status, 201);
  assert.equal(r.json.clip.source, 'gallery');
  assert.equal(r.json.me.yearClipCount, 1, 'one clip per day');
  const replaced = r.json.clip;

  // 7. Calendar back-fill: add a clip to an earlier day, replace it, reject bad dates
  for (const bad of ['nope', '2020-13-40', `${year - 1}-06-01`, tomorrow]) {
    r = await upload({ 'x-date': bad });
    assert.equal(r.status, 400, `x-date ${bad} rejected`);
  }
  const fill = await upload({ 'x-date': past ?? today, 'x-duration': '3' });
  assert.equal(fill.status, 201, 'clip added to an earlier day');
  assert.equal(fill.json.clip.date, past ?? today);
  assert.equal(fill.json.me.yearClipCount, past ? 2 : 1);
  const filledId = fill.json.clip.id;

  // replacing that day keeps one clip on it
  const fillAgain = await upload({ 'x-date': past ?? today, 'x-duration': '4' });
  assert.equal(fillAgain.status, 201);
  assert.equal(fillAgain.json.clip.date, past ?? today);
  assert.equal(fillAgain.json.me.yearClipCount, past ? 2 : 1, 'replace keeps one clip per day');
  assert.notEqual(fillAgain.json.clip.id, filledId);
  r = await call(`/api/clips/${filledId}/video`);
  assert.equal(r.status, 404, 'replaced clip is gone');
  const backfilled = fillAgain.json.clip;

  // 8. Switch to "Show me": clips become playable
  r = await call('/api/settings', { method: 'PATCH', body: { revealMode: 'open' } });
  assert.equal(r.json.locked, false);
  r = await call(`/api/recap/${year}`);
  assert.equal(r.json.clips.length, past ? 2 : 1);
  assert.ok(r.json.clips.every((c) => !c.locked && c.url), 'all clips playable in open mode');
  r = await call(`/api/clips/${replaced.id}/video`);
  assert.equal(r.status, 200, 'unlocked video downloadable');
  assert.equal(Number(r.headers?.get?.('content-length') ?? video.length), video.length);

  // 9. Custom recaps: create/select clips/list/validate/delete
  r = await call('/api/recaps');
  assert.deepEqual(r.json.recaps, [], 'no recaps yet');
  r = await call('/api/recaps', { method: 'POST', body: { title: '   ' } });
  assert.equal(r.status, 400, 'empty title rejected');
  r = await call('/api/recaps', { method: 'POST', body: { title: 'Nope', clipIds: ['does-not-exist'] } });
  assert.equal(r.status, 400, 'unknown clip ids rejected');
  r = await call('/api/recaps', { method: 'POST', body: { title: 'Best bits', clipIds: [replaced.id] } });
  assert.equal(r.status, 201, 'custom recap created');
  const custom = r.json.recap;
  assert.equal(custom.title, 'Best bits');
  assert.equal(custom.clipCount, 1);
  assert.equal(custom.clips[0].id, replaced.id);
  assert.equal(custom.locked, false);
  r = await call('/api/recaps', { method: 'POST', body: { title: 'The whole year' } });
  assert.equal(r.status, 201, 'full-year recap created without clipIds');
  const full = r.json.recap;
  assert.equal(full.clipCount, past ? 2 : 1);
  r = await call('/api/recaps');
  assert.equal(r.json.recaps.length, 2, 'more than one recap can exist');
  assert.deepEqual(r.json.recaps.map((x) => x.title).sort(), ['Best bits', 'The whole year']);

  // 10. Delete a clip from the calendar: removed from recap data and recaps
  r = await call(`/api/clips/${backfilled.id}`, { method: 'DELETE' });
  assert.equal(r.status, 200, 'clip deleted');
  assert.equal(r.json.me.yearClipCount, past ? 1 : 0);
  r = await call(`/api/recap/${year}`);
  assert.equal(r.json.clips.length, past ? 1 : 0);
  r = await call('/api/recaps');
  const fullAfter = r.json.recaps.find((x) => x.id === full.id);
  assert.equal(fullAfter.clipCount, past ? 1 : 0, 'deleted clip pruned from recaps');
  r = await call(`/api/clips/${backfilled.id}`, { method: 'DELETE' });
  assert.equal(r.status, 404, 'second delete is 404');

  // 11. Another account cannot touch Maya's clips or recaps
  const other = await call('/api/auth/signup', {
    method: 'POST',
    body: { email: 'kai@example.com', password: 'secret123' },
    jar: null,
  });
  const otherJar = other.cookie;
  r = await call('/api/recaps', { jar: otherJar });
  assert.equal(r.json.recaps.length, 0, 'other account sees its own recaps only');
  r = await call(`/api/recaps/${custom.id}`, { method: 'DELETE', jar: otherJar });
  assert.equal(r.status, 404, 'other account cannot delete Maya’s recap');
  r = await call(`/api/clips/${replaced.id}`, { method: 'DELETE', jar: otherJar });
  assert.equal(r.status, 404, 'other account cannot delete Maya’s clip');
  r = await call(`/api/recaps/${custom.id}`, { method: 'DELETE' });
  assert.equal(r.status, 200, 'owner deletes own recap');
  r = await call('/api/recaps');
  assert.equal(r.json.recaps.length, 1, 'only one recap left');

  // 12. Reminder settings + subscribe validation
  r = await call('/api/settings', { method: 'PATCH', body: { reminderTime: '07:30' } });
  assert.equal(r.json.user.settings.reminderTime, '07:30');
  r = await call('/api/settings', { method: 'PATCH', body: { reminderTime: '99:99' } });
  assert.equal(r.status, 400);
  r = await call('/api/notifications/subscribe', { method: 'POST', body: { subscription: { endpoint: 'x' } } });
  assert.equal(r.status, 400, 'malformed subscription rejected');
  r = await call('/api/notifications/key');
  assert.ok(r.json.publicKey.length > 20, 'vapid public key exposed');

  // 13. Logout / login / auth guard
  r = await call('/api/auth/logout', { method: 'POST' });
  assert.equal(r.status, 200);
  r = await call('/api/me');
  assert.equal(r.status, 401, 'logged out session rejected');
  r = await call('/api/auth/login', { method: 'POST', body: { email: 'maya@example.com', password: 'wrongpass' } });
  assert.equal(r.status, 401);
  r = await call('/api/auth/login', { method: 'POST', body: { email: 'maya@example.com', password: 'secret123' } });
  assert.equal(r.status, 200);
  r = await call('/api/me');
  assert.equal(r.json.yearClipCount, past ? 1 : 0, 'data survives re-login');

  console.log('smoke.test.js: all API checks passed');
} finally {
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}

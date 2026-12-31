const OFFSET = () => String(new Date().getTimezoneOffset());

async function parse(res) {
  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (!res.ok) {
    const err = new Error(body?.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return body;
}

async function request(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'x-tz-offset': OFFSET(),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return parse(res);
}

export const api = {
  me: () => request('/api/me'),
  signup: (payload) => request('/api/auth/signup', { method: 'POST', body: payload }),
  login: (payload) => request('/api/auth/login', { method: 'POST', body: payload }),
  logout: () => request('/api/auth/logout', { method: 'POST' }),
  startYear: (payload) => request('/api/year/start', { method: 'POST', body: payload }),
  updateSettings: (payload) => request('/api/settings', { method: 'PATCH', body: payload }),
  recap: (year) => request(`/api/recap/${year}`),
  recaps: () => request('/api/recaps'),
  createRecap: (payload) => request('/api/recaps', { method: 'POST', body: payload }),
  deleteRecap: (id) => request(`/api/recaps/${id}`, { method: 'DELETE' }),
  deleteClip: (id) => request(`/api/clips/${id}`, { method: 'DELETE' }),
  pushKey: () => request('/api/notifications/key'),
  subscribePush: (payload) => request('/api/notifications/subscribe', { method: 'POST', body: payload }),
  unsubscribePush: () => request('/api/notifications/unsubscribe', { method: 'POST' }),
  testPush: () => request('/api/notifications/test', { method: 'POST' }),

  async uploadClip(blob, duration, source, date) {
    const res = await fetch('/api/clips', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': blob.type || 'video/webm',
        'x-duration': String(duration),
        'x-source': source,
        'x-tz-offset': OFFSET(),
        ...(date ? { 'x-date': date } : {}),
      },
      body: blob,
    });
    return parse(res);
  },
};

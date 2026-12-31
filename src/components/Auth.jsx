import { useState } from 'react';
import { api } from '../lib/api.js';

export default function Auth({ onAuth }) {
  const [mode, setMode] = useState('signup');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (mode === 'signup') {
        await api.signup({ name, email, password });
      } else {
        await api.login({ email, password });
      }
      onAuth(await api.me());
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-wrap">
      <div className="brand">
        <div className="brand-mark">1″</div>
        <h1>2027Recap</h1>
        <p className="muted">One 1–10 second video a day. Your whole year, recapped automatically.</p>
      </div>

      <form className="card auth-card" onSubmit={submit}>
        <div className="seg">
          <button type="button" className={mode === 'signup' ? 'on' : ''} onClick={() => { setMode('signup'); setError(''); }}>
            Sign up
          </button>
          <button type="button" className={mode === 'login' ? 'on' : ''} onClick={() => { setMode('login'); setError(''); }}>
            Log in
          </button>
        </div>

        {mode === 'signup' && (
          <label className="field">
            <span>Your name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Maya" autoComplete="name" />
          </label>
        )}
        <label className="field">
          <span>Email</span>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@email.com"
            autoComplete="email"
            required
          />
        </label>
        <label className="field">
          <span>Password</span>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="At least 6 characters"
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            minLength={6}
            required
          />
        </label>

        {error && <p className="error">{error}</p>}

        <button className="btn primary full" disabled={busy} type="submit">
          {busy ? 'One moment…' : mode === 'signup' ? 'Create my account' : 'Log in'}
        </button>
        <p className="tiny muted center">
          {mode === 'signup' ? 'Already have an account? Tap “Log in”.' : 'New here? Tap “Sign up”.'}
        </p>
      </form>
    </div>
  );
}

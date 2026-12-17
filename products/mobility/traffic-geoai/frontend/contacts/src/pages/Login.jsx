import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { auth } from '../api';

export default function Login() {
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    auth
      .me()
      .then((r) => {
        if (r.user) navigate('/contacts', { replace: true });
      })
      .catch(() => {})
      .finally(() => setChecking(false));
  }, [navigate]);

  async function onSubmit(e) {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError('');
    try {
      await auth.login(username, password);
      navigate('/contacts', { replace: true });
    } catch (error) {
      setError(error.status === 401 || error.status === 403
        ? 'Invalid username or password.'
        : 'Sign-in service unavailable. Check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  }

  if (checking) {
    return <div role="status" className="loading">Checking session…</div>;
  }

  return (
    <main className="login-page">
      <div className="login-page-content">
        <div className="login-page-brand">
          <span className="sherp-mark" aria-hidden="true" />
          <h1 className="login-page-title">Geocoded Database</h1>
        </div>
        <div className="login-card card">
          <div className="card-body">
            <p className="muted" style={{ margin: 0 }}>
              Sign in to access the contact list and maps.
            </p>
            {error ? <div role="alert" className="alert alert-warn">{error}</div> : null}
            <form onSubmit={onSubmit} className="form-grid">
              <div>
                <label className="form-label" htmlFor="user">
                  Username
                </label>
                <input
                  id="user"
                  className="input"
                  style={{ width: '100%' }}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required autoComplete="username"
                />
              </div>
              <div>
                <label className="form-label" htmlFor="pass">
                  Password
                </label>
                <input
                  id="pass"
                  type="password"
                  className="input"
                  style={{ width: '100%' }}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required autoComplete="current-password"
                />
              </div>
              <button type="submit" disabled={submitting} aria-busy={submitting} className="btn btn-primary" style={{ width: '100%' }}>
                {submitting ? "Signing in…" : "Sign in"}
              </button>
            </form>
          </div>
        </div>
      </div>
    </main>
  );
}

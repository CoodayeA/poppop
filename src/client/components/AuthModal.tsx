import { useId, useState, type FormEvent } from 'react';
import { loginAccount, registerAccount, type AuthSessionResponse } from '../lib/api';
import { Modal } from './Modals';

export function AuthModal({
  onClose,
  onAuthenticated,
  initialMode = 'login',
}: {
  onClose: () => void;
  onAuthenticated: (session: AuthSessionResponse) => void;
  initialMode?: 'login' | 'register';
}) {
  const titleId = useId();
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [identifier, setIdentifier] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const session =
        mode === 'login'
          ? await loginAccount({ identifier: identifier.trim(), password })
          : await registerAccount({
              username: username.trim(),
              email: email.trim(),
              displayName: displayName.trim() || undefined,
              password,
            });
      onAuthenticated(session);
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not sign in.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal onClose={onClose} labelledBy={titleId}>
      <p className="kicker">caretaker pass</p>
      <h2 id={titleId} className="modal-title">
        {mode === 'login' ? 'Sign in to your clearings' : 'Create a caretaker account'}
      </h2>
      <p className="modal-copy">
        {mode === 'login'
          ? 'Manage your PopPops, rotate API keys, and visit neighbors.'
          : 'Hatch your own PopPop on this server with your own API key (encrypted at rest) or try mock mode free.'}
      </p>
      <div className="auth-switch" role="tablist">
        <button
          type="button"
          className={`auth-tab${mode === 'login' ? ' active' : ''}`}
          onClick={() => {
            setMode('login');
            setError(null);
          }}
        >
          Sign in
        </button>
        <button
          type="button"
          className={`auth-tab${mode === 'register' ? ' active' : ''}`}
          onClick={() => {
            setMode('register');
            setError(null);
          }}
        >
          Create account
        </button>
      </div>
      <form className="composer" onSubmit={submit}>
        {mode === 'login' ? (
          <label className="field">
            <span className="field-label">Username or email</span>
            <input
              type="text"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="cody or you@example.com"
              autoFocus
              required
            />
          </label>
        ) : (
          <>
            <label className="field">
              <span className="field-label">Username</span>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="lowercase_name"
                pattern={'[a-zA-Z0-9_\\-]{3,24}'}
                autoFocus
                required
              />
            </label>
            <label className="field">
              <span className="field-label">Email</span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                required
              />
            </label>
            <label className="field">
              <span className="field-label">
                Display name <span className="optional">optional</span>
              </span>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value.slice(0, 32))}
                placeholder="How your PopPop knows you"
              />
            </label>
          </>
        )}
        <label className="field">
          <span className="field-label">Password</span>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            minLength={8}
            placeholder="At least 8 characters"
            required
          />
        </label>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting ? 'Working…' : mode === 'login' ? 'Sign in' : 'Create account'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
